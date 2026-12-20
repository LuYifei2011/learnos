import { draftBook, pageLabel } from '../shared/ink'
import { useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { requestId } from './api'
import { maxDraftPages, pageBounds } from './draftViewport'
import { lockedInk } from './inkHistory'
import { questionExclusions, tapQuestion } from './instantInk'
import { expandNativeEdit, layoutQuestion, nativeEvents, nativePaper } from './nativeInk'
import { anchorNativeChanges, questionPlacement } from './questionInk'

const sessions = new Map()
const removals = new Set()
if (window.webkit?.messageHandlers?.learnOSInk) {
  window.learnOSInkChanged = (token, distance, tap, raiseWindow) => {
    const session = sessions.get(token)
    if (raiseWindow) session?.raise()
    else if (tap) session?.tap(tap)
    else if (distance) session?.scroll(distance)
    else session?.save()
  }
  window.learnOSReferencePosition = (token, x, y, zoom) => sessions.get(token)?.position(x, y, zoom)
  window.learnOSQuestionGesture = (token, detail) => sessions.get(token)?.gesture(detail)
}

export async function flushNativeInk() {
  await Promise.all([...removals, ...Array.from(sessions.values(), s => s.flush())])
}

// UIKit may still be completing a stroke when a rotation tears down its
// canvas. Give it time to finish, then always release the old view.
async function remove(post, question) {
  if (question && window.learnOSInstantInk) {
    for (let i = 0; i < 40; i++) {
      const result = await post('remove', { waitForLift: true })
      if (!result?.drawing) return result
      await new Promise(resolve => setTimeout(resolve, 50))
    }
  }
  return post('remove')
}

// Anchor both native views to the visual viewport. Clip to the question's
// scrollport, leaving the fixed header, footer and other panes interactive.
function track(board, tools, current, post, fail, onVisibility) {
  const viewport = window.visualViewport
  const workspace = board.closest('.workspace')
  const panel = board.closest('.question-scroll')
  const dialog = board.closest('dialog')
  let previous, frame, visible
  function layout() {
    frame = null
    const { width, height, offsetLeft, offsetTop } = viewport
    if (!width || !height) return
    const rect = node => {
      const r = node.getBoundingClientRect()
      return [r.left - offsetLeft, r.top - offsetTop, r.width, r.height]
    }
    const { dark, native, paperStyle } = current.current
    const hidden = native.hidden || board.closest('[inert], [hidden]') ||
      (dialog && !dialog.open) || [...document.querySelectorAll('dialog[open]')].some(el => el !== dialog)
    // The same draft board moves between the split, full screen and a
    // floating panel without unmounting or losing PencilKit's undo stack.
    const owner = board.closest('.draft-window')
    const container = panel || owner
    const clip = hidden ? [0, 0, 0, 0] : container ? rect(container) : [0, 0, width, height]
    if (!hidden && dialog) {
      const top = dialog.querySelector('.modal-head').getBoundingClientRect().bottom - offsetTop
      const bottom = dialog.getBoundingClientRect().bottom - offsetTop
      clip[1] = Math.max(0, top)
      clip[3] = Math.max(0, Math.min(height, bottom) - clip[1])
    }
    // The question toolbar lives in a portal above the scrolling content.
    const toolClip = !hidden && panel && !panel.contains(tools) ? [0, 0, width, height] : clip
    const update = { board: rect(board), tools: rect(tools), clip, toolClip, dark, viewport: width }
    if (workspace?.hasAttribute('data-left')) update.leftHanded = true
    if (paperStyle) update.paperStyle = paperStyle
    if (!hidden && !dialog && workspace) {
      // All floating panels cover the main board and handwritten blanks.
      // The floating draft itself is occluded only by a panel above it.
      const panes = [...workspace.querySelectorAll('.draft-window:not([hidden])')]
      const above = owner ? panes.filter(p => p !== owner && !owner.classList.contains('front') &&
        (p.classList.contains('front') || owner.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING)) : panes
      if (above.length) {
        update.windows = above.map(rect)
        if (owner) update.raiseOnTouch = true
      }
    }
    const layer = board.parentElement?.querySelector(':scope > .reference-layer')
    if (layer && !hidden) {
      const cards = [...layer.querySelectorAll('.reference-card')].map(rect)
      update.windows = [...(update.windows ?? []), ...cards]
      update.referenceCount = cards.length
      update.trackPaper = layer.hasAttribute('data-track-paper')
    }
    const content = board.parentElement?.querySelector(':scope > .ink-content')
    if (content?.closest('.ink-instant')) update.exclusions = questionExclusions(content)
    const state = JSON.stringify(update)
    if (previous !== state) {
      previous = state
      post('layout', update).catch(fail)
      const shown = clip[2] > 0 && clip[3] > 0 && update.board[2] > 0 && update.board[3] > 0
      if (visible !== shown) {
        visible = shown
        onVisibility(shown)
      }
    }
  }
  function refresh() {
    frame ??= requestAnimationFrame(layout)
  }
  const resize = new ResizeObserver(refresh)
  for (const element of [board, tools, panel, document.body]) if (element) resize.observe(element)
  const observer = new MutationObserver(refresh)
  observer.observe(document.body, { subtree: true, childList: true, attributeFilter: ['hidden', 'class', 'open', 'inert', 'data-left', 'data-track-paper'] })
  document.addEventListener('scroll', refresh, true)
  document.addEventListener('draft-window-move', refresh)
  // CSS transforms affect client rectangles without resizing the paper.
  panel?.addEventListener('question-zoom-change', refresh)
  viewport.addEventListener('resize', refresh)
  viewport.addEventListener('scroll', refresh)
  layout()
  return {
    refresh,
    stop() {
      resize.disconnect()
      observer.disconnect()
      document.removeEventListener('scroll', refresh, true)
      document.removeEventListener('draft-window-move', refresh)
      panel?.removeEventListener('question-zoom-change', refresh)
      viewport.removeEventListener('resize', refresh)
      viewport.removeEventListener('scroll', refresh)
      cancelAnimationFrame(frame)
    },
  }
}

export function useNativeInk({ native, enabled, board, content, layer, page, log, strokes, dark, onEvent, dimensions, toolbarSlot, paperStyle }) {
  const key = layer + '/' + page
  const transfer = layer === 'draft' && log.findLast(e => e.page === page && (e.transfer || e.reset))?.at
  const tools = useRef(null)
  const tracking = useRef(null)
  const current = useRef(null)
  const closing = useRef(null)
  const warned = useRef(null)
  const revealed = useRef(null)
  const capacityWarnings = useRef(new Map())
  const [failed, setFailed] = useState(null)
  const [mounted, setMounted] = useState(null)
  const [referenceView, setReferenceView] = useState(null)
  const question = layer === 'question'
  // The first blank can expand and move later fields while the question
  // still fits in the same scrollport. Match Ink's child resize events too.
  const questionLayout = question ? dimensions : null
  const width = question ? dimensions.width : 0
  const height = question ? dimensions.height : 0
  const active = !!native && enabled && failed !== key
  const item = native?.item
  const sketch = native?.sketch
  const ready = !sketch || (dimensions.width > 0 && dimensions.height > 0)
  useLayoutEffect(() => {
    current.current = { native, dark, log, strokes, onEvent, paperStyle }
    tracking.current?.refresh()
  })
  useLayoutEffect(() => {
    if (!active || !ready || !tools.current || (question && (!width || !height))) return
    const { native, onEvent } = current.current
    const node = board.current
    const slot = tools.current
    const token = requestId()
    const post = (action, payload) => native.bridge.postMessage({ token, action, ...payload })
    const notify = error => native.notify(error.message || '原生手写暂不可用。')
    let paper, closed = false, sequence = 0
    function accept(result) {
      if (!result || result.seq <= sequence) return
      result = expandNativeEdit(paper.previous, result)
      const at = Date.now()
      const events = nativeEvents(paper, result, at)
      const { id, data, strokes } = result
      const { left, top, request: { width, height } } = paper
      if (question && content.current) anchorNativeChanges(events, content.current, width)
      sequence = result.seq
      paper.previous = strokes
      paper.count += events.length
      const version = [paper.count, at, left, top].join('/')
      if (events.length) {
        const drawing = strokes.length ? { id, data, width, height, left, top } : null
        flushSync(() => onEvent(events, { key, drawing }))
      }
      if (layer === 'draft' && !sketch && !closed && Number.isFinite(result.capacity)) {
        // Alert once per threshold, not on every subsequent pen lift.
        const level = result.capacity >= .95 ? 95 : result.capacity >= .8 ? 80 : 0
        if (level > (capacityWarnings.current.get(page) ?? 0)) {
          const { order } = draftBook(current.current.log)
          const hint = order.length >= maxDraftPages ? '请切换到有余量的页面。' : '建议另起一页继续书写。'
          native.notify(pageLabel(order, page) + '笔迹容量已用 ' + Math.floor(result.capacity * 100) + '%，' + hint)
        }
        capacityWarnings.current.set(page, level)
      }
      if (!closed) return post('ack', { seq: sequence, version, empty: !strokes.length })
    }
    function fail(error) {
      if (closed) return
      notify(error)
      setFailed(key)
    }
    async function mount(flatten = false) {
      const { native, log, strokes, dark } = current.current
      paper = nativePaper(log, strokes, layer, page, flatten)
      const saved = native.drawings?.[key]
      const req = paper.request
      function backdrop() {
        if (question && warned.current !== req.id) {
          warned.current = req.id
          native.notify('原有圈画无法在当前布局恢复编辑，暂时作为底图显示。')
        }
        return mount(true)
      }
      if (question) {
        layoutQuestion(paper, width, height, questionPlacement(content.current))
        if (req.placements && !window.learnOSInstantInk) return backdrop()
      } else if (!req.id && layer === 'draft' && !paper.backdrop.length) {
        // Start at 1:1 in this split. Reserve enough height for portrait,
        // including after a later resize to the narrowest draft pane.
        req.width = node.clientWidth || 480
        req.height = Math.max(1664, 4 * req.width, node.clientHeight)
      } else if (!req.id && layer !== 'draft') {
        // A blank may be opened after pinching. Store unscaled paper units
        // so changing zoom doesn't resize the nib or alter the saved drawing.
        const first = layer === 'blank' && log.find(e => e.type === 'stroke')
        req.width = first?.width || node.clientWidth || 500
        req.height = first?.height || node.clientHeight || 136
      }
      const nav = log.at(-1)
      if (layer === 'draft' && nav?.transfer && nav !== revealed.current) {
        // A prior viewport can be far away from the newly inserted content.
        const copied = strokes.filter(s => s.at === nav.at)
        const crop = copied.find(s => s.tool === 'excerpt')
        const [x,y,w,h] = Array.isArray(nav.reveal) ? nav.reveal : []
        const box = [x,y,w,h].every(Number.isFinite) ? { left:x, top:y, width:w, height:h }
          : pageBounds(crop ? [crop] : copied, page)
        req.reveal = [box.left - paper.left - 8, box.top - paper.top - 8, Math.min(1,
          (node.clientWidth || 480) / (box.width + 24), (node.clientHeight || 600) / (box.height + 24))]
        revealed.current = nav
      }
      const result = await post(sketch ? 'mountSketch' : 'mount', {
        ...req, dark, supportsKeep: true, extendVertically: layer === 'draft' && !sketch, ...(!sketch && { item }),
        ...(saved && saved.id === req.id && { data: saved.data }),
        ...(!question && paper.backdrop.length && { background: lockedInk(paper, dark) }),
      })
      if (closed) return
      // Earlier clients ignore unknown actions. Keep their web canvas.
      if (sketch && result !== true) return setFailed(key)
      if (result?.missing && !flatten) return backdrop()
      const flush = (automatic = false) => post('flush', { automatic }).then(accept)
      sessions.set(token, {
        flush, save: () => flush(true).catch(notify),
        position: (x, y, scale) => {
          if (!closed && scale > 0 && [x,y,scale].every(Number.isFinite))
            setReferenceView({ key, left: x + paper.left, top: y + paper.top, scale })
        },
        raise: () => node.closest('.draft-window:not([hidden])')?.dispatchEvent(new Event('draft-window-focus')),
        tap: ([x, y]) => question && content.current && tapQuestion(content.current, x, y, req),
        scroll: dy => node.closest('.question-scroll')?.scrollBy(0, dy),
        gesture: detail => {
          const panel = node.closest('.question-scroll')
          if (!panel || node.closest('[inert], [hidden]')) return
          const { offsetLeft, offsetTop } = window.visualViewport
          panel.dispatchEvent(new CustomEvent('native-question-gesture', {
            detail: { ...detail, x: detail.x + offsetLeft, y: detail.y + offsetTop },
          }))
        },
      })
      tracking.current = track(node, slot, current, post, fail, visible => {
        setMounted({ key, backdrop: paper.backdrop, visible })
      })
    }
    // Never remount from a stale drawing ID. The previous remove can carry
    // a whole unsaved edit. During divider drags, paint the web strokes and
    // rebuild PencilKit only once the size settles.
    async function start() {
      if (closing.current) await closing.current
      if (closed) return
      closing.current = null
      await mount()
    }
    const open = () => start().catch(fail)
    const timer = question && closing.current ? setTimeout(open, 90) : null
    if (timer === null) open()
    return () => {
      closed = true
      clearTimeout(timer)
      if (!paper) return
      sessions.delete(token)
      tracking.current?.stop()
      tracking.current = null
      setMounted(null)
      setReferenceView(null)
      const done = remove(post, question).then(result => { if (!sketch) return accept(result) })
      removals.add(done)
      closing.current = done.catch(notify).finally(() => removals.delete(done))
    }
  }, [active, ready, sketch, item, key, layer, page, transfer, questionLayout, toolbarSlot, board, content])
  const present = active && mounted?.key === key
  return { active, tools, view: referenceView?.key === key ? referenceView : null, backdrop: present ? mounted.backdrop : null, covered: present && mounted.visible && layer === 'draft' }
}
