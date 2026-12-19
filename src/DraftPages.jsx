import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowRight, Check, GripVertical, LayoutGrid, MessageSquareText } from 'lucide-react'
import { paperBackground, usePaperStyle } from './DraftPaper'
import { draftRevision, thumbnailView } from './draftThumbnails'
import { drawStroke, historyAt, visibleInk } from './inkHistory'
import { maxDraftPages } from '../shared/ink'
import { useDark } from './theme'
import { Modal } from './ui'
import './draftPages.css'

function Thumbnail({ page, number, current, log, turns, annotations, selection, paperStyle, onSelect }) {
  const canvas = useRef(null)
  const dark = useDark()
  const [empty, setEmpty] = useState(false)
  const { strokes, marked, historical } = useMemo(() => {
    const { ink, source, historical } = draftRevision(log, page, turns, selection)
    return {
      strokes: historyAt(ink, page).strokes,
      marked: !!source || annotations?.some(mark => mark.page === page),
      historical,
    }
  }, [log, page, turns, selection, annotations])

  useEffect(() => {
    const board = canvas.current
    const ctx = board.getContext('2d')
    ctx.clearRect(0, 0, board.width, board.height)
    const view = thumbnailView(strokes, board.width, board.height)
    if (!view) {
      setEmpty(true)
      return
    }
    setEmpty(false)
    // Avoid making a page-sized bitmap. Give large journals a few frames
    // to render, so the controls are usable as soon as the dialog opens.
    let index = 0
    let frame = requestAnimationFrame(paint)
    function paint() {
      const until = performance.now() + 2
      while (index < strokes.length) {
        const stroke = strokes[index++]
        // Keep thin marks visible when the ink spans many screen widths.
        const size = Math.max(stroke.size, (view.scale < 0.1 ? 4 : 2) / view.scale)
        const line = size === stroke.size ? stroke : { ...stroke, size }
        drawStroke(ctx, line, view.scale, dark, Infinity, undefined, view)
        if (index % 16 === 0 && performance.now() >= until) {
          frame = requestAnimationFrame(paint)
          return
        }
      }
      setEmpty(!visibleInk(ctx))
    }
    return () => cancelAnimationFrame(frame)
  }, [strokes, dark])

  return (
    <button type="button" aria-label={'跳至第 ' + number + ' 页'} aria-current={current ? 'page' : undefined}
      aria-description={[historical && '历史笔迹', empty && '空白', marked && '有批注'].filter(Boolean).join('，')}
      onClick={() => onSelect(page)}>
      <span className="draft-thumbnail" style={paperBackground(paperStyle, 0.5)}>
        <canvas ref={canvas} width={384} height={256} aria-hidden="true" />
        {empty && <span>空白</span>}
      </span>
      <span className="draft-page-label">
        第 {number} 页
        {historical && <small>历史</small>}
        {marked && <MessageSquareText size={16} aria-label="有批注" />}
        {current && <Check size={16} aria-hidden="true" />}
      </span>
    </button>
  )
}

function PageGrid({ page, book, manage, copyInk, ...props }) {
  const grid = useRef(null)
  const drag = useRef()
  const [target, setTarget] = useState(null)
  const [remove, setRemove] = useState(null)
  const [paperStyle] = usePaperStyle()
  const { order, removed } = book
  const full = order.length >= maxDraftPages
  useEffect(() => {
    const frame = requestAnimationFrame(() => grid.current?.querySelector('[aria-current]')?.focus())
    return () => cancelAnimationFrame(frame)
  }, [])
  function navigate(event) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const buttons = [...grid.current.querySelectorAll('.draft-tile > button')]
    const index = buttons.indexOf(event.target)
    if (index < 0) return
    const columns = buttons.filter(button => button.parentElement.offsetTop === buttons[0].parentElement.offsetTop).length
    const next = {
      ArrowLeft: index - 1, ArrowRight: index + 1,
      ArrowUp: index - columns, ArrowDown: index + columns,
      Home: 0, End: order.length - 1,
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    buttons[next]?.focus()
  }
  function move(e) {
    if (drag.current?.id !== e.pointerId) return
    const tile = document.elementFromPoint(e.clientX, e.clientY)?.closest('.draft-tile')
    const i = tile && [...grid.current.children].indexOf(tile)
    drag.current.index = i
    setTarget(i)
  }
  function end(e) {
    if (drag.current?.id !== e.pointerId) return
    const { index, source } = drag.current
    drag.current = null
    setTarget(null)
    if (e.type === 'pointerup' && index != null) manage('move', source, index)
  }
  return <>
    {manage && <div className="page-commands">
      <button type="button" className="btn" disabled={full} onClick={() => manage('insert', page, order.indexOf(page) + 1)}>在当前页后插入</button>
      <button type="button" className="btn" disabled={full} onClick={() => manage('duplicate', page, order.indexOf(page) + 1)}>复制当前页</button>
      {copyInk && <button type="button" className="btn" onClick={copyInk}>套索复制</button>}
      {removed.length > 0 && <button type="button" className="link" onClick={() => manage('restore')}>撤销删除</button>}
    </div>}
    <div className="draft-pages" ref={grid} onKeyDown={navigate}>
      {order.map((id, i) => (
        <div className="draft-tile" key={id} data-target={i === target || undefined}>
          <Thumbnail page={id} number={i+1} current={page === id} paperStyle={paperStyle} {...props} />
          {manage && <div className="page-row">
            <button type="button" className="page-drag" aria-label={'拖动第 ' + (i+1) + ' 页排序'}
              onPointerDown={e => {
                if (!e.isPrimary) return
                e.currentTarget.setPointerCapture(e.pointerId)
                drag.current = { id: e.pointerId, source: id }
                setTarget(i)
              }} onPointerMove={move} onPointerUp={end} onLostPointerCapture={end}><GripVertical size={17}/></button>
            <button type="button" aria-label={'前移第 ' + (i+1) + ' 页'} disabled={!i}
              onClick={() => manage('move', id, i-1)}><ArrowLeft size={16}/></button>
            <button type="button" aria-label={'后移第 ' + (i+1) + ' 页'} disabled={i === order.length-1}
              onClick={() => manage('move', id, i+1)}><ArrowRight size={16}/></button>
            <button type="button" className="remove-page" disabled={order.length === 1}
              aria-label={'删除第 ' + (i+1) + ' 页'} onClick={() => {
                if (remove === id) { manage('delete', id); setRemove(null) }
                else setRemove(id)
              }}>{remove === id ? '确认' : '删除'}</button>
          </div>}
        </div>
      ))}
    </div>
    {manage && <small className="muted">拖动手柄排序，也可以点箭头。{full ? '已达 8 页上限。' : removed.length
      ? '重新利用已删除页的空间后，该页将无法恢复。' : '复制页保留笔迹，不复制助教批注。'}</small>}
  </>
}

export function DraftPages({ page, book, disabled, prepare, onSelect, onLasso, ...props }) {
  const pages = book.order.length
  const position = book.order.indexOf(page) + 1
  const trigger = useRef(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (open) return () => trigger.current?.focus({ preventScroll: true })
  }, [open])
  function choose(target) {
    setOpen(false)
    if (target !== page) onSelect(target)
  }
  return (
    <>
      <button ref={trigger} type="button" className="draft-pages-trigger" disabled={disabled} aria-label="草稿纸缩略图"
        aria-description={'第 ' + position + ' 页，共 ' + pages + ' 页'} aria-haspopup="dialog" aria-expanded={open}
        title="查看草稿纸缩略图" onClick={() => prepare(() => setOpen(true))}>
        <LayoutGrid size={15} />
        <span>{position || "历史"} / {pages} 页</span>
      </button>
      {open && !disabled && createPortal(
        <Modal title="草稿纸缩略图" wide={pages > 2} onClose={() => setOpen(false)}>
          <PageGrid page={page} book={book} onSelect={choose} copyInk={onLasso && (() => { setOpen(false); onLasso() })} {...props} />
        </Modal>,
        document.body
      )}
    </>
  )
}
