import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { questionZoom, zoomTarget } from './questionZoom'
import './questionZoom.css'

const interactive = 'a, button, input, textarea, select, [contenteditable=true], .blank-answer, .graph-interactive, .ink-tools'

function fingers([a, b]) {
  return {
    x: (a.clientX + b.clientX) / 2,
    y: (a.clientY + b.clientY) / 2,
    distance: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
  }
}

export function useQuestionZoom(sheet, item, mode, graded, enabled) {
  const [visualZoom, setVisualZoom] = useState(1)
  const controls = useRef()
  const setZoom = useCallback(value => controls.current?.(value), [])
  const resetZoom = useCallback(() => setZoom(1), [setZoom])
  useLayoutEffect(() => {
    if (!enabled) return
    const panel = sheet.current
    const plane = panel.querySelector('.question-zoom-plane')
    const frame = plane.parentElement
    let pinch, tap, lastTap, timer, scroll
    // WebKit clips the first few pixels of horizontal scroll when only a
    // transform overflows the panel. Reserve both axes in normal layout.
    function reserve() {
      const zoom = questionZoom(plane)
      frame.style.paddingRight = zoom === 1 ? '' : plane.offsetWidth * (zoom - 1) + 'px'
      frame.style.paddingBottom = zoom === 1 ? '' : plane.offsetHeight * (zoom - 1) + 'px'
    }
    function publish() {
      clearTimeout(timer)
      setVisualZoom(questionZoom(plane))
    }
    function move(event) {
      const previous = questionZoom(plane)
      const { zoom, left, top } = zoomTarget(panel, plane.getBoundingClientRect(), previous, event, scroll)
      if (zoom !== previous) {
        plane.dataset.zoom = zoom
        plane.style.transform = zoom === 1 ? '' : 'scale(' + zoom + ')'
        reserve()
        // Keep React and the answer tree off the per-frame gesture path.
        clearTimeout(timer)
        timer = setTimeout(publish, 100)
      }
      panel.scrollLeft = zoom === 1 ? 0 : left
      panel.scrollTop = top
      scroll = zoom === 1 ? null : { left, top, scrollLeft: panel.scrollLeft, scrollTop: panel.scrollTop }
      if (zoom !== previous) panel.dispatchEvent(new Event('question-zoom-change'))
    }
    function center(value) {
      if (value === questionZoom(plane)) return
      const box = panel.getBoundingClientRect()
      move({ x: box.left + box.width / 2, y: box.top + box.height / 2, factor: value / questionZoom(plane) })
      publish()
    }
    function resetAt(x, y) {
      if (questionZoom(plane) === 1) return
      const target = document.elementFromPoint(x, y)
      if (!plane.contains(target) || target.closest(interactive)) return
      move({ x, y, factor: 1 / questionZoom(plane) })
      publish()
    }
    function native({ detail }) {
      if (detail.kind === 'reset') resetAt(detail.x, detail.y)
      else if (detail.kind === 'move') move(detail)
    }
    function start(e) {
      tap = null
      if (e.touches.length === 1) {
        if (!e.target.closest(interactive)) tap = { x: e.touches[0].clientX, y: e.touches[0].clientY, at: e.timeStamp }
        return
      }
      lastTap = null
      if (e.touches.length !== 2 || !Array.from(e.touches).every(t =>
        plane.contains(t.target ?? e.target) && t.touchType !== 'stylus')) return
      if (e.cancelable) e.preventDefault()
      pinch = fingers(e.touches)
      plane.dispatchEvent(new Event('question-pinch-start'))
    }
    function drag(e) {
      if (tap && Math.hypot(e.touches[0].clientX - tap.x, e.touches[0].clientY - tap.y) > 10) tap = null
      if (!pinch || e.touches.length !== 2) return
      if (e.cancelable) e.preventDefault()
      const next = fingers(e.touches)
      move({ ...next, dx: next.x - pinch.x, dy: next.y - pinch.y, factor: next.distance / pinch.distance })
      pinch = next
    }
    function end(e) {
      if (pinch) publish()
      pinch = null
      if (tap && e.type === 'touchend' && e.timeStamp - tap.at < 300) {
        if (lastTap && tap.at - lastTap.at < 350 && Math.hypot(tap.x - lastTap.x, tap.y - lastTap.y) < 24) {
          resetAt(tap.x, tap.y)
          lastTap = null
        } else lastTap = tap
      }
      tap = null
    }
    function wheel(e) {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      move({ x: e.clientX, y: e.clientY, factor: Math.exp(-e.deltaY * 0.01) })
    }
    function doubleClick(e) { resetAt(e.clientX, e.clientY) }

    controls.current = center
    const resize = new ResizeObserver(reserve)
    resize.observe(plane)
    const controller = new AbortController()
    const { signal } = controller
    plane.addEventListener('touchstart', start, { passive: false, signal })
    plane.addEventListener('touchmove', drag, { passive: false, signal })
    plane.addEventListener('touchend', end, { signal })
    plane.addEventListener('touchcancel', end, { signal })
    plane.addEventListener('wheel', wheel, { passive: false, signal })
    plane.addEventListener('dblclick', doubleClick, { signal })
    panel.addEventListener('native-question-gesture', native, { signal })
    return () => {
      controller.abort()
      resize.disconnect()
      controls.current = null
      center(1)
      clearTimeout(timer)
    }
  }, [sheet, item, mode, graded, enabled])
  return { visualZoom, setZoom: enabled ? setZoom : undefined, resetZoom }
}
