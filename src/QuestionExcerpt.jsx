import { useEffect, useMemo, useRef, useState } from 'react'
import { draftBook, historyAt, maxDraftPages } from '../shared/ink'
import { pageBounds, questionImage } from './inkHistory'
import { destination } from './draftTransfer'
import { prepareExcerpt } from './excerpts'
import { Modal } from './ui'
import './questionExcerpt.css'

function cropBox(from, to) {
  return {
    left: Math.min(from.x, to.x), top: Math.min(from.y, to.y),
    width: Math.abs(from.x - to.x), height: Math.abs(from.y - to.y),
  }
}

export function QuestionExcerpt({ sheet, events, drawings, active, onAdd, close }) {
  const log = useMemo(() => events.filter(e => e.layer === 'draft'), [events])
  const book = useMemo(() => draftBook(log), [log])
  const pages = book.order
  const canAdd = pages.length < maxDraftPages
  const current = pages.includes(active) ? active : pages[0]
  const [target, setTarget] = useState(() => canAdd && historyAt(log, current).strokes.length ? 0 : current)
  const [pan, setPan] = useState(false)
  const [width, setWidth] = useState(360)
  const [image, setImage] = useState(null)
  const [box, setBox] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const preview = useRef(null)
  const drag = useRef(null)
  useEffect(() => {
    let live = true
    const content = sheet.current.querySelector('.ink-content')
    questionImage(content, true).then(canvas => {
      if (!live) return
      preview.current.appendChild(canvas)
      setImage(canvas)
    }).catch(() => live && setError('无法读取题面，请等图片加载后重试。'))
    return () => { live = false }
  }, [sheet])

  function point(e) {
    const r = image.getBoundingClientRect()
    const clamp = n => Math.max(0, Math.min(1, n))
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) }
  }
  function move(e) {
    if (drag.current?.id === e.pointerId) setBox(cropBox(drag.current.from, point(e)))
  }
  const valid = image && box && box.width * image.width >= 10 && box.height * image.height >= 10
  async function add() {
    if (!valid || busy) return
    setBusy(true)
    try {
      const at = Date.now()
      const { changes, page } = destination(log, book, current, target, at)
      const nav = changes.pop()
      const strokes = target ? historyAt(log, page).strokes : []
      const bounds = pageBounds(strokes, page)
      const key = 'draft/' + page
      const drawing = target && drawings?.[key]
      const crop = document.createElement('canvas')
      crop.width = Math.round(box.width * image.width)
      crop.height = Math.round(box.height * image.height)
      const ctx = crop.getContext('2d')
      ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--surface').trim() || 'white'
      ctx.fillRect(0, 0, crop.width, crop.height)
      ctx.drawImage(image, -box.left * image.width, -box.top * image.height)
      const excerpt = { image: crop.toDataURL('image/jpeg', .94) }
      if (excerpt.image.length > 2 * 1024 * 1024) throw new Error('选区过大，请缩小范围。')
      const w = Math.min(width, drawing ? drawing.width - 24 : width, 1400 * crop.width / crop.height)
      const h = w * crop.height / crop.width
      const paperX = (drawing ? drawing.left : bounds.left) + 12
      const paperY = Math.max(drawing ? drawing.top : 0, bounds.top + bounds.height) + 18
      if (w < 1 || (drawing && !window.learnOSLongDraft && paperY + h > drawing.top + drawing.height))
        throw new Error('这页下方没有足够空间，请换一页。')
      await prepareExcerpt(excerpt)
      const tag = target && log.findLast(e => e.page === page && e.type !== 'page')?.native
      const count = drawing && tag?.id === drawing.id ? tag.count : 0
      // Native undo operates on the editable suffix. Insert the bitmap just
      // beneath that suffix without changing any original PKStroke.
      for (let i = 0; i < count; i++) changes.push({ type: 'undo', layer: 'draft', page, at })
      changes.push({
        type: 'stroke', tool: 'excerpt', layer: 'draft', excerpt, at, page,
        width: w, height: h, paperX, paperY, color: '#000000', size: 1,
        points: [[0,0,.5,0], [w,h,.5,0]],
      })
      if (count) {
        for (const { native, ...stroke } of strokes.slice(-count)) changes.push({ ...stroke, at })
        const height = Math.max(drawing.height, Math.ceil(paperY + h - drawing.top + 16))
        changes.at(-1).native = { ...tag, height }
        changes.push({ ...nav, transfer: true })
        onAdd(changes, { key, drawing: { ...drawing, height } })
        return
      }
      changes.push({ ...nav, transfer: true })
      onAdd(changes)
    } catch (e) {
      setError(e.message || '摘录失败，请重新选择。')
      setBusy(false)
    }
  }

  return <Modal wide title="摘录题面" onClose={busy ? undefined : close}>
    <div className="stack">
      <div className="row wrap">
        {image && <button type="button" className="btn" aria-pressed={pan} onClick={() => setPan(!pan)}>
          {pan ? '切回框选' : '滚动长题'}
        </button>}
        <small className="muted">{pan ? '上下滑动查看题面，找到要摘录的部分后切回框选。' : image ? '拖动框选题图、公式或已知条件。摘录会放在目标页已有内容下方，可以在上面写字。' : '正在准备题面…'}</small>
      </div>
      <div className="excerpt-scroll">
        <div className="excerpt-source" data-pan={pan || undefined}
          onPointerDown={e => {
            if (pan || !image || !e.isPrimary || e.button !== 0) return
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = { id: e.pointerId, from: point(e) }
            setBox(null)
            setError('')
          }} onPointerMove={move} onPointerUp={e => {
            move(e)
            if (drag.current?.id === e.pointerId) drag.current = null
          }} onLostPointerCapture={() => { drag.current = null }}>
          <div ref={preview} />
          {box && <div className="region-box" style={{ left: box.left * 100 + '%', top: box.top * 100 + '%',
            width: box.width * 100 + '%', height: box.height * 100 + '%' }} />}
        </div>
      </div>
      <div className="row wrap">
        <label>摘录宽度 <input type="range" min="120" max="720" step="20" value={width}
          onChange={e => setWidth(Number(e.target.value))} /> {width}</label>
        <select aria-label="摘录目标" value={target} onChange={e => { setTarget(Number(e.target.value)); setError('') }}>
          {canAdd && <option value={0}>新建下一页</option>}
          {pages.map((p,i) => <option key={p} value={p}>第 {i+1} 页{p === current ? '（当前）' : ''}</option>)}
        </select>
        <button className="btn primary ml" disabled={!valid || busy} onClick={add}>放到草稿纸</button>
      </div>
      {error && <small role="alert" className="error">{error}</small>}
    </div>
  </Modal>
}
