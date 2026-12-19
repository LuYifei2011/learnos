import { useLayoutEffect, useRef, useState } from 'react'
import { Columns2, Rows2, RotateCw } from 'lucide-react'
import { Modal } from './ui'

export const compactPractice = matchMedia('(width < 46.25em)')
const fitsRows = matchMedia('(width >= 46.25em) and (height >= 36.25em)')

export function useStacked(direction) {
  const [fits, setFits] = useState(fitsRows.matches)
  const [portrait, setPortrait] = useState(window.innerHeight > window.innerWidth)
  useLayoutEffect(() => {
    let width = window.innerWidth
    function update() {
      // A docked keyboard can make the portrait viewport wider than it
      // is tall. Avoid flipping the panes while the learner is typing.
      const typing = document.activeElement?.matches('input, textarea, [contenteditable=true]')
      if (width === window.innerWidth && typing) return
      width = window.innerWidth
      setPortrait(window.innerHeight > width)
    }
    // In WebKit an existing media query updates *after* the resize event.
    const fit = () => setFits(fitsRows.matches)
    fitsRows.addEventListener('change', fit)
    window.addEventListener('resize', update)
    return () => {
      fitsRows.removeEventListener('change', fit)
      window.removeEventListener('resize', update)
    }
  }, [])
  return fits && (direction === 'rows' || (direction === 'auto' && portrait))
}

export function SplitSettings({ direction, change, close }) {
  return (
    <Modal title="分栏方向" onClose={close}>
      <div className="stack">
        <div className="segment split-options">
          {[
            ['auto', RotateCw, '自动'],
            ['columns', Columns2, '左右分栏'],
            ['rows', Rows2, '上下分栏'],
          ].map(([value, Icon, label]) => (
            <button key={value} type="button" className={direction === value ? 'current' : ''}
              aria-pressed={direction === value} onClick={() => change(value)}>
              <Icon size={21} />{label}
            </button>
          ))}
        </div>
        <small className="muted">
          自动模式下，竖屏时题目在上，横屏时题目在左。窗口过矮时暂用左右分栏。
          拖动分隔线调整比例，双击恢复默认。
        </small>
      </div>
    </Modal>
  )
}

// Reflect the actual divider position, including each pane's minimum usable
// size. Keep the user's preferred ratio when a smaller window clamps it.
export function Divider({ stacked, panes, setPanes }) {
  const ref = useRef()
  const drag = useRef()
  const lastTap = useRef()
  const [span, setSpan] = useState(0)
  const [moving, setMoving] = useState(null)
  const axis = stacked ? 'rows' : 'columns'
  const size = stacked ? 'height' : 'width'
  const start = stacked ? 'top' : 'left'
  const point = stacked ? 'clientY' : 'clientX'
  const label = stacked ? '高度' : '宽度'
  const min = span ? Math.max(32, Math.ceil((stacked ? 200 : 320) * 100 / span)) : 32
  const max = span ? Math.min(68, 100 - Math.ceil((stacked ? 221 : 300) * 100 / span)) : 68
  const clamp = value => Math.max(min, Math.min(max, Math.round(value)))
  const ratio = clamp(moving ?? panes[axis])
  useLayoutEffect(() => {
    const parent = ref.current.parentElement
    const measure = () => setSpan(parent.getBoundingClientRect()[size])
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(parent)
    return () => observer.disconnect()
  }, [size])
  useLayoutEffect(() => {
    ref.current.parentElement.style.setProperty(stacked ? '--top' : '--left', ratio + '%')
  }, [stacked, ratio])

  function save(value) {
    setPanes(previous => ({ ...previous, [axis]: value }))
  }
  const reset = () => save(stacked ? 50 : 58)
  function move(e) {
    const d = drag.current
    if (d?.id !== e.pointerId) return
    if (d.value == null && Math.abs(e[point] - d.down) < 3) return
    d.value = clamp(100 * (e[point] - d.offset) / span)
    setMoving(d.value)
  }
  function end(e) {
    const d = drag.current
    if (d?.id !== e.pointerId) return
    if (e.type === 'pointerup') move(e)
    drag.current = null
    setMoving(null)
    if (d.value != null) save(d.value)
    // WebKit may suppress dblclick on touch-action: none.
    if (d.value == null && e.type === 'pointerup' && e.pointerType !== 'mouse') {
      const last = lastTap.current
      if (last && e.timeStamp - last.time < 360 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 24) {
        reset()
        lastTap.current = null
      } else lastTap.current = { x: e.clientX, y: e.clientY, time: e.timeStamp }
    } else lastTap.current = null
  }
  return (
    <div className="divider" ref={ref} role="separator" tabIndex={0}
      aria-label={'调整题目与草稿纸' + label}
      aria-valuenow={ratio} aria-valuemin={min} aria-valuemax={max}
      aria-valuetext={'题目占' + label + '的 ' + ratio + '%'}
      aria-orientation={stacked ? 'horizontal' : 'vertical'}
      title={'拖动调整' + label + '，双击或按回车恢复'}
      onPointerDown={e => {
        if (!e.isPrimary || e.button !== 0 || !span) return
        e.preventDefault()
        e.currentTarget.focus({ preventScroll: true })
        e.currentTarget.setPointerCapture(e.pointerId)
        const container = e.currentTarget.parentElement.getBoundingClientRect()
        const grab = e[point] - e.currentTarget.getBoundingClientRect()[start]
        drag.current = { id: e.pointerId, down: e[point], offset: container[start] + grab }
      }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onDoubleClick={reset}
      onKeyDown={e => {
        if (e.ctrlKey || e.metaKey || e.altKey) return
        if (e.key === (stacked ? 'ArrowUp' : 'ArrowLeft')) save(clamp(ratio - 2))
        else if (e.key === (stacked ? 'ArrowDown' : 'ArrowRight')) save(clamp(ratio + 2))
        else if (e.key === 'Home') save(min)
        else if (e.key === 'End') save(max)
        else if (e.key === 'Enter') reset()
        else return
        e.preventDefault()
      }}
    >
      <span aria-hidden="true" />
    </div>
  )
}
