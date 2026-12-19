import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, LayoutGrid, MessageSquareText } from 'lucide-react'
import { paperBackground, usePaperStyle } from './DraftPaper'
import { draftRevision, thumbnailView } from './draftThumbnails'
import { drawStroke, historyAt, visibleInk } from './inkHistory'
import { useDark } from './theme'
import { Modal } from './ui'
import './draftPages.css'

function Thumbnail({ page, current, log, turns, annotations, selection, paperStyle, onSelect }) {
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
    <button type="button" aria-label={'跳至第 ' + page + ' 页'} aria-current={current ? 'page' : undefined}
      aria-description={[historical && '历史笔迹', empty && '空白', marked && '有批注'].filter(Boolean).join('，')}
      onClick={() => onSelect(page)}>
      <span className="draft-thumbnail" style={paperBackground(paperStyle, 0.5)}>
        <canvas ref={canvas} width={384} height={256} aria-hidden="true" />
        {empty && <span>空白</span>}
      </span>
      <span className="draft-page-label">
        第 {page} 页
        {historical && <small>历史</small>}
        {marked && <MessageSquareText size={16} aria-label="有批注" />}
        {current && <Check size={16} aria-hidden="true" />}
      </span>
    </button>
  )
}

function PageGrid({ page, pages, ...props }) {
  const grid = useRef(null)
  const [paperStyle] = usePaperStyle()
  useEffect(() => {
    // Modal attaches the dialog to the top layer after mounting its children.
    const frame = requestAnimationFrame(() => {
      const el = grid.current
      const target = el.querySelector('[aria-current]') ?? el.firstElementChild
      target.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [])
  function navigate(event) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const buttons = [...grid.current.children]
    const index = buttons.indexOf(event.target)
    const columns = buttons.filter(button => button.offsetTop === buttons[0].offsetTop).length
    const next = {
      ArrowLeft: index - 1, ArrowRight: index + 1,
      ArrowUp: index - columns, ArrowDown: index + columns,
      Home: 0, End: pages - 1,
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    buttons[next]?.focus()
  }
  return (
    <div className="draft-pages" ref={grid} onKeyDown={navigate}>
      {Array.from({ length: pages }, (_, i) => (
        <Thumbnail key={i} page={i + 1} current={page === i + 1} paperStyle={paperStyle} {...props} />
      ))}
    </div>
  )
}

export function DraftPages({ page, pages, disabled, prepare, onSelect, ...props }) {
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
        aria-description={'第 ' + page + ' 页，共 ' + pages + ' 页'} aria-haspopup="dialog" aria-expanded={open}
        title="查看草稿纸缩略图" onClick={() => prepare(() => setOpen(true))}>
        <LayoutGrid size={15} />
        <span>{page} / {pages} 页</span>
      </button>
      {open && !disabled && createPortal(
        <Modal title="草稿纸缩略图" wide={pages > 2} onClose={() => setOpen(false)}>
          <PageGrid page={page} pages={pages} onSelect={choose} {...props} />
        </Modal>,
        document.body
      )}
    </>
  )
}
