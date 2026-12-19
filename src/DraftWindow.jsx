import { useLayoutEffect, useRef } from 'react'
import { GripHorizontal, Minus } from 'lucide-react'
import './draftWindow.css'

const clamp = value => Math.min(1, Math.max(0, value))
const moved = () => document.dispatchEvent(new Event('draft-window-move'))

// Keep the same chat subtree mounted when switching layouts. Coordinates are
// fractions of free travel so the handle stays reachable after rotation.
export function DraftWindow({ name, label, hidden, floating, front, setFront, state, setState, children }) {
  const panel = useRef(null)
  const drag = useRef(null)
  const position = state.positions[name] ?? (name === 'question' ? { x: 0, y: 0 } : { x: 1, y: 1 })
  function place({ x, y }) {
    panel.current.style.setProperty('--window-x', x * 100 + '%')
    panel.current.style.setProperty('--window-y', y * 100 + '%')
    moved()
  }
  function save(point) {
    setState(previous => ({ ...previous, positions: { ...previous.positions, [name]: point } }))
  }
  useLayoutEffect(() => {
    if (!floating || hidden) return
    place(position)
    const resize = new ResizeObserver(moved)
    resize.observe(panel.current)
    return () => {
      resize.disconnect()
      moved()
    }
  }, [floating, hidden, position.x, position.y])
  function grab(e) {
    if (e.button !== 0 || !e.isPrimary) return
    const box = panel.current.getBoundingClientRect()
    const parent = panel.current.offsetParent
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = {
      id: e.pointerId, x: e.clientX, y: e.clientY,
      width: parent.clientWidth - box.width, height: parent.clientHeight - box.height,
    }
  }
  function move(e) {
    const d = drag.current
    if (d?.id !== e.pointerId) return
    d.point = {
      x: d.width > 0 ? clamp(position.x + (e.clientX - d.x) / d.width) : position.x,
      y: d.height > 0 ? clamp(position.y + (e.clientY - d.y) / d.height) : position.y,
    }
    place(d.point)
  }
  function drop(e) {
    if (drag.current?.id !== e.pointerId) return
    if (drag.current.point) save(drag.current.point)
    drag.current = null
  }
  function nudge(e) {
    const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (!delta) return
    e.preventDefault()
    save({ x: clamp(position.x + delta[0] / 10), y: clamp(position.y + delta[1] / 10) })
  }
  return (
    <section ref={panel} aria-label={label} hidden={hidden}
      className={floating ? 'draft-window window-' + name + (front === name ? ' front' : '') : 'side-content'}
      onPointerDownCapture={floating ? () => setFront(name) : undefined}
      onFocusCapture={floating ? () => setFront(name) : undefined}
    >
      {floating && (
        <div className="window-bar">
          <button className="window-grip" aria-label={'移动' + label + '浮窗'} title="拖动或用方向键移动"
            onPointerDown={grab} onPointerMove={move} onLostPointerCapture={drop} onKeyDown={nudge}>
            <GripHorizontal size={18} />{label}
          </button>
          <button className="iconBtn" aria-label={'收起' + label + '浮窗'}
            onClick={() => setState(previous => ({ ...previous, [name]: false }))}>
            <Minus size={18} />
          </button>
        </div>
      )}
      {children}
    </section>
  )
}
