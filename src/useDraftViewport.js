import { useLayoutEffect, useRef, useState } from 'react'
import { moveView } from './draftViewport'

const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)

export function useDraftViewport(canvas, enabled, key, initial, drawing) {
  const [views, setViews] = useState({})
  const view = views[key] ?? initial
  const live = useRef(view)
  const pointers = useRef(new Map())
  const navigating = useRef(false)
  const [hand, setHand] = useState(false)

  useLayoutEffect(() => {
    live.current = view
  }, [view])
  useLayoutEffect(() => {
    pointers.current.clear()
    navigating.current = false
  }, [enabled, key])

  function setView(next) {
    live.current = next
    setViews((prev) => ({ ...prev, [key]: next }))
  }

  function local(e) {
    const rect = canvas.current.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }

  useLayoutEffect(() => {
    if (!enabled) return
    const node = canvas.current
    function wheel(e) {
      e.preventDefault()
      if (drawing.current || pointers.current.size) return
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? node.clientHeight : 1
      const at = local(e)
      if (e.ctrlKey || e.metaKey) {
        setView(moveView(live.current, at, at, Math.exp(-e.deltaY * unit * 0.01)))
      } else {
        setView(moveView(live.current, at, {
          x: at.x - (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit,
          y: at.y - (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * unit,
        }))
      }
    }
    node.addEventListener('wheel', wheel, { passive: false })
    return () => node.removeEventListener('wheel', wheel)
  }, [canvas, enabled, key, drawing])

  function start(e, panOnly) {
    if (!enabled) return false
    const touch = e.pointerType === 'touch'
    // A Pencil can take over from a resting finger.
    if (e.pointerType === 'pen') {
      pointers.current.clear()
      navigating.current = false
      if (!panOnly && !hand) return false
    }
    if (!touch && !panOnly && !hand && e.button !== 1) return false
    pointers.current.set(e.pointerId, local(e))
    canvas.current.setPointerCapture(e.pointerId)
    if (panOnly || hand || !touch || pointers.current.size > 1) navigating.current = true
    return navigating.current
  }

  function move(e) {
    const contacts = pointers.current
    if (!contacts.has(e.pointerId)) return false
    const before = [...contacts.values()]
    contacts.set(e.pointerId, local(e))
    if (!navigating.current) return false
    const after = [...contacts.values()]
    if (after.length === 1) setView(moveView(live.current, before[0], after[0]))
    else {
      const [a, b] = before
      const [c, d] = after
      const factor = Math.max(1, distance(c, d)) / Math.max(1, distance(a, b))
      setView(moveView(live.current, midpoint(a, b), midpoint(c, d), factor))
    }
    return true
  }

  function end(e) {
    if (!pointers.current.delete(e.pointerId)) return false
    const handled = navigating.current
    if (!pointers.current.size) navigating.current = false
    return handled
  }

  function zoom(factor) {
    if (drawing.current) return
    const center = { x: canvas.current.clientWidth / 2, y: canvas.current.clientHeight / 2 }
    setView(moveView(live.current, center, center, factor))
  }

  return { view, setView, hand, setHand, start, move, end, zoom }
}
