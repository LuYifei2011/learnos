import { useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { requestId } from './api'
import { lockedInk } from './inkHistory'
import { nativeEvents, nativePaper } from './nativeInk'
import { anchorStroke } from './questionInk'

const sessions = new Map()
if (window.webkit?.messageHandlers?.learnOSInk) {
  window.learnOSInkChanged = (token, distance) => {
    const session = sessions.get(token)
    if (distance) session?.scroll(distance)
    else session?.save()
  }
}

export async function flushNativeInk() {
  await Promise.all([...sessions.values()].map(s => s.flush()))
}

// Anchor both native views to the visual viewport. Clip to the question's
// scrollport, leaving the fixed header, footer and other panes interactive.
function track(board, tools, current, post, fail) {
  const viewport = window.visualViewport
  const panel = board.closest('.question-scroll')
  const dialog = board.closest('dialog')
  let previous, frame
  function layout() {
    frame = null
    const { width, height, offsetLeft, offsetTop } = viewport
    if (!width || !height) return
    const rect = node => {
      const r = node.getBoundingClientRect()
      return [r.left - offsetLeft, r.top - offsetTop, r.width, r.height]
    }
    const { dark, native } = current.current
    const hidden = native.hidden || board.closest('[inert], [hidden]') ||
      (dialog && !dialog.open) || [...document.querySelectorAll('dialog[open]')].some(el => el !== dialog)
    const clip = hidden ? [0, 0, 0, 0] : panel ? rect(panel) : [0, 0, width, height]
    if (!hidden && dialog) {
      const top = dialog.querySelector('.modal-head').getBoundingClientRect().bottom - offsetTop
      const bottom = dialog.getBoundingClientRect().bottom - offsetTop
      clip[1] = Math.max(0, top)
      clip[3] = Math.max(0, Math.min(height, bottom) - clip[1])
    }
    // The question toolbar lives in a portal above the scrolling content.
    const toolClip = !hidden && panel && !panel.contains(tools) ? [0, 0, width, height] : clip
    const update = { board: rect(board), tools: rect(tools), clip, toolClip, dark, viewport: width }
    const state = JSON.stringify(update)
    if (previous !== state) {
      previous = state
      post('layout', update).catch(fail)
    }
  }
  function refresh() {
    frame ??= requestAnimationFrame(layout)
  }
  const resize = new ResizeObserver(refresh)
  for (const element of [board, tools, panel, document.body]) if (element) resize.observe(element)
  const observer = new MutationObserver(refresh)
  observer.observe(document.body, { subtree: true, childList: true, attributeFilter: ['hidden', 'class', 'open', 'inert'] })
  document.addEventListener('scroll', refresh, true)
  viewport.addEventListener('resize', refresh)
  viewport.addEventListener('scroll', refresh)
  layout()
  return {
    refresh,
    stop() {
      resize.disconnect()
      observer.disconnect()
      document.removeEventListener('scroll', refresh, true)
      viewport.removeEventListener('resize', refresh)
      viewport.removeEventListener('scroll', refresh)
      cancelAnimationFrame(frame)
    },
  }
}

export function useNativeInk({ native, enabled, board, content, layer, page, log, strokes, dark, onEvent, dimensions, toolbarSlot }) {
  const key = layer + '/' + page
  const tools = useRef(null)
  const tracking = useRef(null)
  const current = useRef(null)
  const [failed, setFailed] = useState(null)
  const [mounted, setMounted] = useState(null)
  const question = layer === 'question'
  const width = question ? dimensions.width : 0
  const height = question ? dimensions.height : 0
  const active = !!native && enabled && failed !== key
  const item = native?.item
  const sketch = native?.sketch
  const ready = !sketch || (dimensions.width > 0 && dimensions.height > 0)
  useLayoutEffect(() => {
    current.current = { native, dark, log, strokes, onEvent }
    tracking.current?.refresh()
  })
  useLayoutEffect(() => {
    if (!active || !ready || !tools.current || (question && (!width || !height))) return
    const { native, log, strokes, dark, onEvent } = current.current
    const node = board.current
    const slot = tools.current
    const token = requestId()
    const post = (action, payload) => native.bridge.postMessage({ token, action, ...payload })
    const notify = error => native.notify(error.message || '原生手写暂不可用。')
    let paper, closed = false, sequence = 0
    function accept(result) {
      if (!result || result.seq <= sequence) return
      if (result.append) result.strokes = paper.previous.concat(result.strokes)
      const at = Date.now()
      const events = nativeEvents(paper, result, at)
      const { id, data, strokes } = result
      const { left, top, request: { width, height } } = paper
      if (question && content.current) {
        for (const event of events) if (event.type === 'stroke') anchorStroke(event, content.current)
      }
      sequence = result.seq
      paper.previous = strokes
      paper.count += events.length
      const version = [paper.count, at, left, top].join('/')
      if (events.length) {
        const drawing = strokes.length ? { id, data, width, height, left, top } : null
        flushSync(() => onEvent(events, { key, drawing }))
      }
      if (!closed) return post('ack', { seq: sequence, version, empty: !strokes.length })
    }
    function fail(error) {
      if (closed) return
      notify(error)
      setFailed(key)
    }
    async function mount(flatten = false) {
      paper = nativePaper(log, strokes, layer, page, flatten)
      const saved = native.drawings?.[key]
      const req = paper.request
      if (question && req.id && (req.width !== width || req.height !== height)) return mount(true)
      if (!req.id && layer === 'draft' && !paper.backdrop.length) {
        // Start at 1:1 in this split. Reserve enough height for portrait,
        // including after a later resize to the narrowest draft pane.
        req.width = node.clientWidth || 480
        req.height = Math.max(1664, 4 * req.width, node.clientHeight)
      } else if (!req.id && layer !== 'draft') {
        const rect = node.getBoundingClientRect()
        req.width = question ? width : Math.max(1, rect.width || 500)
        req.height = question ? height : Math.max(1, rect.height || 136)
      }
      const result = await post(sketch ? 'mountSketch' : 'mount', {
        ...req, dark, ...(!sketch && { item }),
        ...(saved && saved.id === req.id && { data: saved.data }),
        ...(!question && paper.backdrop.length && { background: lockedInk(paper, dark) }),
      })
      if (closed) return
      // Earlier clients ignore unknown actions. Keep their web canvas.
      if (sketch && result !== true) return setFailed(key)
      if (result?.missing && !flatten) return mount(true)
      const flush = (automatic = false) => post('flush', { automatic }).then(accept)
      sessions.set(token, {
        flush, save: () => flush(true).catch(notify),
        scroll: dy => node.closest('.question-scroll')?.scrollBy(0, dy),
      })
      tracking.current = track(node, slot, current, post, fail)
      setMounted({ key, backdrop: paper.backdrop })
    }
    mount().catch(fail)
    return () => {
      closed = true
      sessions.delete(token)
      tracking.current?.stop()
      tracking.current = null
      setMounted(null)
      post('remove').then(result => { if (!sketch) return accept(result) }).catch(notify)
    }
  }, [active, ready, sketch, item, key, layer, page, question, width, height, toolbarSlot, board, content])
  return { active, tools, backdrop: active && mounted?.key === key ? mounted.backdrop : null }
}
