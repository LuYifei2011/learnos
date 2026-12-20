import { useLayoutEffect, useRef } from 'react'
import { GripHorizontal, Minus } from 'lucide-react'
import { resizeWindow, windowMinimum } from './windowBounds'
import './draftWindow.css'

const clamp = value => Math.min(1, Math.max(0, value))
const moved = () => document.dispatchEvent(new Event('draft-window-move'))

// Keep the same chat subtree mounted when switching layouts. Coordinates are
// fractions of free travel so the handle stays reachable after rotation.
export function DraftWindow({ name, label, hidden, floating, front, setFront, state, setState, children, desk }) {
  const panel = useRef(null)
  const drag = useRef(null)
  const tap = useRef(null)
  const minimum = desk && name === 'question' ? windowMinimum.answer : windowMinimum[name]
  const size = state.sizes?.[name]
  // Keep the first lines of the question readable when opening the draft.
  const position = state.positions[name] ?? {
    x: name === 'question' || (name === 'chat' && 'draft' in state) ? 0 : 1,
    y: name === 'question' || name === 'answer' ? 0 : 1,
  }
  function place({ x, y }, dimensions) {
    const { style } = panel.current
    style.setProperty('--window-x', x * 100 + '%')
    style.setProperty('--window-y', y * 100 + '%')
    for (const key of ['width', 'height']) {
      if (dimensions) style.setProperty('--window-' + key, dimensions[key] + 'px')
      else style.removeProperty('--window-' + key)
    }
    moved()
  }
  function save({ position, size }) {
    setState(previous => {
      const sizes = { ...previous.sizes }
      if (size) sizes[name] = size
      else delete sizes[name]
      return { ...previous, positions: { ...previous.positions, [name]: position }, sizes }
    })
  }
  function reset() {
    if (size) save({ position })
  }
  useLayoutEffect(() => {
    if (!floating || hidden) return
    const node = panel.current
    const raise = () => setFront(name)
    node.addEventListener('draft-window-focus', raise)
    place(position, size)
    const resize = new ResizeObserver(moved)
    resize.observe(node)
    return () => {
      drag.current = null
      node.removeEventListener('draft-window-focus', raise)
      resize.disconnect()
      moved()
    }
  }, [floating, hidden, name, setFront, position.x, position.y, size])
  function grab(e) {
    if (e.button !== 0 || !e.isPrimary || drag.current) return
    const box = panel.current.getBoundingClientRect()
    const parent = panel.current.offsetParent
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = {
      id: e.pointerId, x: e.clientX, y: e.clientY,
      bounds: { width: parent.clientWidth, height: parent.clientHeight },
      size: { width: box.width, height: box.height },
      edge: e.currentTarget.dataset.edge, position, minimum, preferred: size,
    }
  }
  function move(e) {
    const d = drag.current
    if (d?.id !== e.pointerId) return
    const dx = e.clientX - d.x, dy = e.clientY - d.y
    if (!d.frame && Math.hypot(dx, dy) < 3) return
    if (d.edge) {
      d.frame = resizeWindow(d, dx, dy)
    } else {
      const width = d.bounds.width - d.size.width, height = d.bounds.height - d.size.height
      d.frame = { size, position: {
        x: width > 0 ? clamp(position.x + dx / width) : position.x,
        y: height > 0 ? clamp(position.y + dy / height) : position.y,
      } }
    }
    place(d.frame.position, d.frame.size)
  }
  function drop(e) {
    const d = drag.current
    if (d?.id !== e.pointerId) return
    drag.current = null
    if (d.frame) save(d.frame)
    // iPad can suppress dblclick on touch-action: none controls.
    if (!d.frame && !d.edge && e.type === 'pointerup' && e.pointerType !== 'mouse') {
      const last = tap.current
      if (last && e.timeStamp - last.time < 360 && Math.hypot(d.x - last.x, d.y - last.y) < 24) {
        reset()
        tap.current = null
      } else tap.current = { x: d.x, y: d.y, time: e.timeStamp }
    } else tap.current = null
  }
  function nudge(e) {
    const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (!delta) return
    e.preventDefault()
    if (e.currentTarget.dataset.edge) {
      const parent = panel.current.offsetParent
      const { width, height } = panel.current.getBoundingClientRect()
      save({ position, size: {
        width: delta[0] ? Math.min(parent.clientWidth, Math.max(minimum.width, width + delta[0] * 20)) : size?.width ?? width,
        height: delta[1] ? Math.min(parent.clientHeight, Math.max(minimum.height, height + delta[1] * 20)) : size?.height ?? height,
      } })
    } else save({ size, position: { x: clamp(position.x + delta[0] / 10), y: clamp(position.y + delta[1] / 10) } })
  }
  const pointer = { onPointerDown: grab, onPointerMove: move, onPointerUp: drop, onLostPointerCapture: drop }
  return (
    <section ref={panel} aria-label={label} hidden={hidden}
      className={floating ? 'draft-window window-' + name + (front === name ? ' front' : '') : desk ? 'desk-dock' : 'side-content'}
      style={floating ? { minWidth: `min(100%, ${minimum.width}px)`, minHeight: `min(100%, ${minimum.height}px)` } : desk?.style}
      onPointerDownCapture={floating ? () => setFront(name) : undefined}
      onFocusCapture={floating ? () => setFront(name) : undefined}
    >
      {(floating || desk) && (
        <div className="window-bar">
          {floating ? <button className="window-grip" aria-label={'移动' + label + '浮窗'} title="拖动或用方向键移动，双击恢复默认大小"
            {...pointer} onDoubleClick={reset} onKeyDown={nudge}>
            <GripHorizontal size={18} />{label}
          </button> : <strong>{label}</strong>}
          {desk?.controls}
          {!desk && <button className="iconBtn" aria-label={'收起' + label + '浮窗'}
            onClick={() => setState(previous => ({ ...previous, [name]: false }))}>
            <Minus size={18} />
          </button>}
        </div>
      )}
      {children}
      {floating && <>
        {['n', 's', 'e', 'w'].map(edge =>
          <div key={edge} className="window-resize" data-edge={edge} aria-hidden="true" {...pointer} />
        )}
        <button className="window-resize" data-edge="se" aria-label={'调整' + label + '浮窗大小'}
          title="拖动或用方向键调整大小，回车复原" {...pointer} onKeyDown={nudge}
          onClick={e => { if (e.detail === 0) reset() }} />
      </>}
    </section>
  )
}
