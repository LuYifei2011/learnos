import { useLayoutEffect, useRef, useState } from 'react'
import { Columns2, Columns3, Rows2, RotateCw } from 'lucide-react'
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

const wide = matchMedia('(min-width: 1060px)')
export function useTriple(direction) {
  const [fits, setFits] = useState(wide.matches)
  useLayoutEffect(() => {
    const update = () => setFits(wide.matches)
    wide.addEventListener('change', update)
    return () => wide.removeEventListener('change', update)
  }, [])
  return fits && direction === 'triple'
}

export function SplitSettings({ panes, change, close, hasParts, canInline }) {
  const stem = canInline && panes.inStem
  return (
    <Modal title="分栏方向" onClose={close}>
      <div className="stack">
        <div className="segment">
          {canInline && <button aria-pressed={!!stem} className={stem ? 'current' : ''}
            onClick={() => change('stem')}>题干内作答</button>}
          <button aria-pressed={!panes.separate && !stem} className={!panes.separate && !stem ? 'current' : ''}
            onClick={() => change('inline')}>题下作答</button>
          <button aria-pressed={!!panes.separate} className={panes.separate ? 'current' : ''}
            onClick={() => change('separate')}>独立答题卡</button>
        </div>
        <div className="segment split-options">
          {[
            ['auto', RotateCw, '自动'],
            ['columns', Columns2, '左右分栏'],
            ['rows', Rows2, '上下分栏'],
            ['triple', Columns3, '三栏'],
          ].filter(([value]) => !panes.separate || value !== 'triple').map(([value, Icon, label]) => (
            <button key={value} type="button" className={panes.direction === value ? 'current' : ''}
              aria-pressed={panes.direction === value} onClick={() => change(value)}>
              <Icon size={21} />{label}
            </button>
          ))}
        </div>
        <label className="row">
          <input type="checkbox" checked={!!panes.leftHanded} onChange={() => change('hand')} />
          {panes.separate ? '左手模式 · 常用工具靠左' : '左手模式 · 草稿靠左，常用工具靠左'}
        </label>
        {hasParts && (
          <label className="row">
            <input type="checkbox" checked={!!panes.pairParts} onChange={() => change('pairParts')} />
            小问答题区并排显示，空间不足时自动改为单列
          </label>
        )}
        <small className="muted">
          自动模式下，竖屏上下分栏，横屏左右分栏。
          {panes.separate ? '各面板标题栏可交换位置或切换浮窗。拖动浮窗标题移动，拖动边缘调整大小。' :
            '三栏同时显示题目、草稿和助教，窗口宽度不足 1060 像素时暂用双栏。'}
          拖动分隔线调整比例，双击恢复默认。
        </small>
        {panes.separate && <button type="button" className="btn" onClick={() => change('resetDesk')}>
          恢复试卷与答题卡双栏
        </button>}
      </div>
    </Modal>
  )
}

// Reflect the actual divider position, including each pane's minimum usable
// size. Keep the user's preferred ratio when a smaller window clamps it.
export function Divider({ stacked, panes, setPanes, triple, inner = false, desk = false }) {
  const ref = useRef()
  const drag = useRef()
  const lastTap = useRef()
  const [span, setSpan] = useState(0)
  const [moving, setMoving] = useState(null)
  const axis = inner ? 'paper' : triple ? 'question' : stacked ? 'rows' : 'columns'
  const reverse = !stacked && !inner && panes.leftHanded
  const initial = desk ? 50 : inner ? 55 : triple ? 38 : stacked ? 50 : 58
  const size = stacked ? 'height' : 'width'
  const start = stacked ? 'top' : 'left'
  const point = stacked ? 'clientY' : 'clientX'
  const label = stacked ? '高度' : '宽度'
  const cramped = desk && stacked && span < 450
  const min = cramped ? 32 : span ? Math.max(triple ? 20 : 32, Math.ceil((stacked ? 200 : inner ? 310 : 320) * 100 / span)) : 20
  const max = cramped ? 68 : span ? Math.min(triple ? (inner ? 80 : 70) : 68,
    100 - Math.ceil((stacked ? 221 : inner ? 291 : triple ? 621 : 301) * 100 / span)) : 80
  const clamp = value => Math.max(min, Math.min(max, Math.round(value)))
  const ratio = clamp(moving ?? panes[axis] ?? initial)
  useLayoutEffect(() => {
    const parent = ref.current.parentElement
    const measure = () => setSpan(parent.getBoundingClientRect()[size])
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(parent)
    return () => observer.disconnect()
  }, [size])
  useLayoutEffect(() => {
    const parent = ref.current.parentElement
    const owner = inner ? parent.parentElement : parent
    owner.style.setProperty(inner ? '--paper' : stacked ? '--top' : '--left', ratio + '%')
  }, [inner, stacked, ratio])

  function save(value) {
    setPanes(previous => ({ ...previous, [axis]: value }))
  }
  const reset = () => save(initial)
  function move(e) {
    const d = drag.current
    if (d?.id !== e.pointerId) return
    if (d.value == null && Math.abs(e[point] - d.down) < 3) return
    const percent = 100 * (e[point] - d.offset) / span
    d.value = clamp(reverse ? 100 - percent : percent)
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
      aria-label={desk ? '调整分栏' + label : inner ? '调整草稿纸与助教宽度' : '调整题目与草稿纸' + label}
      aria-valuenow={ratio} aria-valuemin={min} aria-valuemax={max}
      aria-valuetext={(desk ? '第一栏占' : inner ? '草稿纸占' : '题目占') + label + '的 ' + ratio + '%'}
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
        if (e.key === (stacked ? 'ArrowUp' : 'ArrowLeft')) save(clamp(ratio - (reverse ? -2 : 2)))
        else if (e.key === (stacked ? 'ArrowDown' : 'ArrowRight')) save(clamp(ratio + (reverse ? -2 : 2)))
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
