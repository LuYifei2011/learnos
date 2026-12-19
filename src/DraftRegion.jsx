import { useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { Focus, Hand, Minus, Plus, Scan, X } from 'lucide-react'
import { captureBounds, fitPage, maxDraftPages, selectRegion, strokeBounds } from './draftViewport'
import { buffer, drawStroke, historyAt, visibleInk } from './inkHistory'
import { useDraftViewport } from './useDraftViewport'
import { draftBook, pageLabel } from '../shared/ink'
import { selectionMatrix, transformedLines } from './selectionTransform'
import { lassoIndices, pasteInk, transformInk } from './draftTransfer'
import { originalStrokes, selectionView } from './draftOriginal'
import { Transcription } from './Transcription'
import { Modal } from './ui'
import { useDark } from './theme'
import './draftRegion.css'

const identity = { scale: 1, angle: 0, dx: 0, dy: 0 }
const shortcuts = [
  ['检查错误', '请检查选区内的推导和计算，指出最早出错的一步并解释原因。如果没有错误，请说明判断依据。'],
  ['转 LaTeX', '请按原来的行序将选区中的手写公式转成可复制的 LaTeX 源码，放在代码块中。看不清的符号单独标明。'],
  ['解释这一步', '请解释选区内这一步用到的条件、公式和中间过程，暂时不要给出后续答案。'],
]

function revision(page, events) {
  const edits = events.filter(e => e.layer === 'draft' && e.page === page && e.type !== 'page')
  return { page, count: edits.length, at: edits.at(-1)?.at }
}

export function isCurrentSelection(region, events) {
  if (!region || !draftBook(events).order.includes(region.page)) return false
  const { count, at } = revision(region.page, events)
  return !!count && count === region.count && at === region.at
}

// Only remember where the selection was. Rebuild the image from the
// recovered journal, never from an untrusted URL in local storage.
export function restoreSelection(metadata, events) {
  if (!metadata) return null
  const { page, count, at, left, top, width, height } = metadata
  if (!Number.isInteger(page) || page < 1 || page > maxDraftPages ||
      !Number.isSafeInteger(at) || at < 0 || !Number.isSafeInteger(count) || count < 1 ||
      ![left, top, width, height].every(n => Number.isFinite(n) && Math.abs(n) <= Number.MAX_SAFE_INTEGER) ||
      width <= 0 || height <= 0 || !Array.isArray(events)) return null
  try {
    if (!isCurrentSelection(metadata, events)) return null
    const { strokes } = historyAt(events.filter(e => e.layer === 'draft'), page)
    const paper = captureBounds(strokes, page)
    if (left < paper.left || top < paper.top ||
        left + width > paper.left + paper.width + 1e-6 || top + height > paper.top + paper.height + 1e-6) return null
    const region = { page, count, at, left, top, width, height }
    return { ...region, image: snapshot(strokes, region) }
  } catch {
    return null
  }
}

function paint(canvas, strokes, view, scale, dark) {
  const ctx = canvas.getContext('2d')
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  for (const stroke of strokes) {
    const box = strokeBounds(stroke)
    if (box.right < view.left || box.bottom < view.top ||
        box.left > view.left + canvas.width / scale || box.top > view.top + canvas.height / scale) continue
    drawStroke(ctx, stroke, scale, dark, Infinity, undefined, view)
  }
  return ctx
}

// Render the original strokes again at the crop resolution. The thumbnail,
// the native canvas and the numbered full-page image may all be zoomed out.
function snapshot(strokes, region) {
  const scale = Math.min(4, 1536 / Math.max(region.width, region.height))
  const canvas = buffer(region.width * scale, region.height * scale)
  try {
    const ctx = paint(canvas, strokes, region, scale, false)
    if (!visibleInk(ctx)) throw new Error('框内没有笔迹，请重新框选。')
    ctx.globalCompositeOperation = 'destination-over'
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    const limit = 2 * 1024 * 1024
    let image = canvas.toDataURL('image/png')
    if (image.length > limit) image = canvas.toDataURL('image/jpeg', 0.88)
    if (image.length > limit || image === 'data:,') throw new Error('无法生成选区图片，请缩小范围后重试。')
    return image
  } finally {
    canvas.width = 0
  }
}

export function OriginalSheet({ events, selection, number, close }) {
  const canvas = useRef(null)
  const drag = useRef(null)
  const dark = useDark()
  const [size, setSize] = useState({ width: 0, height: 0 })
  const { width, height } = size
  const strokes = useMemo(() => originalStrokes(events, selection), [events, selection])
  const focus = selectionView(selection, width, height)
  const viewport = useDraftViewport(canvas, !!strokes, width + '/' + height, focus, drag)
  const { view } = viewport
  useLayoutEffect(() => {
    if (!canvas.current) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setSize({ width, height })
    })
    observer.observe(canvas.current)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    if (!strokes || !width || !height) return
    const ratio = Math.min(devicePixelRatio || 1, 3, Math.sqrt(4_000_000 / (width * height)))
    canvas.current.width = Math.round(width * ratio)
    canvas.current.height = Math.round(height * ratio)
    paint(canvas.current, strokes, view, ratio * view.scale, dark)
  }, [strokes, width, height, view.left, view.top, view.scale, dark])
  return <Modal wide title={'提问时的原稿' + (number ? ' · 第 ' + number + ' 页' : '')} onClose={close}>
    {!strokes ? <p>找不到这次提问对应的笔迹版本。</p> :
      <div className="draft-region original-sheet">
        <div className="region-prompt">
          <button className="btn" onClick={() => viewport.setView(focus)}>定位选区</button>
          <button className="btn" onClick={() => viewport.setView(fitPage(captureBounds(strokes, selection.page), width, height))}>查看整页</button>
          <button className="iconBtn" aria-label="缩小" onClick={() => viewport.zoom(.8)}><Minus /></button>
          <button className="iconBtn" aria-label="放大" onClick={() => viewport.zoom(1.25)}><Plus /></button>
        </div>
        <div className="region-paper">
          <canvas className="pan" ref={canvas} aria-label="提问时的草稿" onPointerDown={e => {
            e.currentTarget.setPointerCapture(e.pointerId)
            viewport.start(e, true)
          }} onPointerMove={viewport.move} onPointerUp={viewport.end}
          onPointerCancel={viewport.end} onLostPointerCapture={viewport.end} />
          <div className="region-box" style={{
            left: (selection.left - view.left) * view.scale, top: (selection.top - view.top) * view.scale,
            width: selection.width * view.scale, height: selection.height * view.scale,
          }} />
        </div>
        <small>这是提问时的只读版本。拖动或双指缩放查看上下文，关闭后继续当前练习。</small>
      </div>}
  </Modal>
}

function DraftRegion({ itemId, book, page, log, strokes, close, onCard, onAsk, startLasso, paste, drawings, bridge }) {
  const [scan, setScan] = useState()
  const [lasso, setLasso] = useState(startLasso)
  const [path, setPath] = useState([])
  const [indices, setIndices] = useState([])
  const [edit, setEdit] = useState(null)
  const [duplicate, setDuplicate] = useState(false)
  const matrix = useMemo(() => edit && selectionMatrix(strokes, indices, edit), [edit, indices, strokes])
  const preview = useMemo(() => {
    if (!matrix) return strokes
    const selected = new Set(indices)
    const keep = duplicate ? strokes : strokes.filter((_, i) => !selected.has(i))
    return keep.concat(transformedLines(strokes, indices, matrix))
  }, [strokes, indices, matrix, duplicate])
  const [busy, setBusy] = useState(false)
  const [target, setTarget] = useState(book.order.length < maxDraftPages ? 0 : book.order.find(p => p !== page))
  const canvas = useRef(null)
  const drag = useRef(null)
  const dark = useDark()
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [region, setRegion] = useState(null)
  const [prompt, setPrompt] = useState('')
  const [error, setError] = useState('')
  const paper = useMemo(() => captureBounds(strokes, page), [strokes, page])
  const { width, height } = size
  const fit = useMemo(() => fitPage(paper, width, height), [paper, width, height])
  const viewport = useDraftViewport(canvas, true, width + '/' + height, fit, drag)
  const { view, hand } = viewport
  const empty = !strokes.some(s => s.tool !== 'eraser')

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      drag.current = null
      setSize({ width, height })
    })
    observer.observe(canvas.current)
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    if (!width || !height) return
    const board = canvas.current
    const ratio = Math.min(devicePixelRatio || 1, 3, Math.sqrt(4_000_000 / (width * height)))
    board.width = Math.round(width * ratio)
    board.height = Math.round(height * ratio)
    paint(board, preview, view, ratio * view.scale, dark)
  }, [width, height, view, dark, preview])

  function point(e) {
    const rect = canvas.current.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }

  function resetLasso() {
    setPath([])
    setIndices([])
    setEdit(null)
    setError('')
  }

  async function copy() {
    if (busy || !indices.length) return
    setBusy(true)
    try {
      const operation = matrix
        ? await transformInk({ log, page, indices, matrix, duplicate, drawings, bridge: window.learnOSTransform && bridge })
        : await pasteInk({ log, book, page, indices, target, bridge, drawings })
      paste(operation.changes, operation.edit)
      close()
    } catch (e) {
      setBusy(false)
      setError(e.message || '复制失败，请重试。')
    }
  }

  function start(e) {
    if (busy || empty || e.button > 1 || (drag.current?.pen && e.pointerType === 'touch')) return
    canvas.current.setPointerCapture(e.pointerId)
    e.preventDefault()
    setError('')
    if (viewport.start(e, hand)) {
      // A second finger turns an unfinished rectangle into a pinch.
      if (drag.current && !edit) lasso ? resetLasso() : setRegion(drag.current.previous)
      drag.current = null
      return
    }
    if (lasso && !edit) resetLasso()
    drag.current = {
      edit,
      path: [], id: e.pointerId, from: point(e), view: viewport.freeze(), previous: region, pen: e.pointerType === 'pen',
    }
    if (lasso) move(e)
  }

  function move(e) {
    if (viewport.move(e) || drag.current?.id !== e.pointerId) return
    const { from, view } = drag.current
    if (drag.current.edit) {
      const start = drag.current.edit
      const to = point(e)
      setEdit({ ...start, dx: start.dx + (to.x - from.x) / view.scale, dy: start.dy + (to.y - from.y) / view.scale })
      return
    }
    if (lasso) {
      const { x, y } = point(e)
      const path = drag.current.path
      const next = { x: view.left + x / view.scale, y: view.top + y / view.scale }
      const prev = path.at(-1)
      if (!prev || Math.hypot(next.x - prev.x, next.y - prev.y) * view.scale > 2) {
        path.push(next)
        setPath(path.slice())
      }
      return
    }
    setRegion(selectRegion(from, point(e), view, paper, size))
  }

  function end(e) {
    if (viewport.end(e) || drag.current?.id !== e.pointerId) return
    if (e.type === 'pointerup') {
      move(e)
      if (lasso && !drag.current.edit) setIndices(lassoIndices(strokes, drag.current.path))
    } else if (drag.current.edit) setEdit(drag.current.edit)
    else if (lasso) resetLasso()
    else setRegion(drag.current.previous)
    drag.current = null
  }

  function confirm(message, card = false) {
    if (!region || drag.current) return
    let image
    try {
      image = snapshot(strokes, region)
    } catch (e) {
      return setError(e.message)
    }
    if (message === 'scan') return setScan(image)
    // Remove the modal's inert backdrop before focusing the chat input.
    flushSync(close)
    if (card) onCard(image)
    else onAsk({ ...revision(page, log), ...region, image }, message)
  }

  return (
    <Modal wide title={(edit ? '变换选区 · ' : lasso ? '套索复制 · ' : '框选追问 · ') + pageLabel(book.order, page)} onClose={busy ? undefined : close}>
      <div className="draft-region">
        <div className="region-tools">
          <small role="status" className={error ? 'error' : 'muted'}>
            {error || (empty ? '这一页还没有笔迹。' : hand ? '拖动平移，切回选取后可重新圈选。' : edit ? '拖动画面移动选区，双指调整视野。' : lasso ? '圈住整笔后可复制或变换，双指可平移或缩放。' : '拖动框选要问的步骤，双指可平移或缩放。')}
          </small>
          <div className="row">
            {paste && <button type="button" className="lasso-mode" aria-pressed={lasso && !hand} disabled={busy}
              onClick={() => { setLasso(true); viewport.setHand(false); setRegion(null) }}>{edit ? '移动选区' : '套索复制'}</button>}
            <button type="button" className="iconBtn" aria-label="框选" aria-pressed={!hand && !lasso} onClick={() => { setLasso(false); resetLasso(); viewport.setHand(false) }}><Scan /></button>
            <button type="button" className="iconBtn" aria-label="平移" aria-pressed={hand} onClick={() => viewport.setHand(true)}><Hand /></button>
            <button type="button" className="iconBtn" aria-label="缩小" onClick={() => viewport.zoom(0.8)}><Minus /></button>
            <button type="button" className="iconBtn" aria-label="放大" onClick={() => viewport.zoom(1.25)}><Plus /></button>
            <button type="button" className="iconBtn" aria-label="显示全部笔迹" onClick={() => viewport.setView(fit)}><Focus /></button>
          </div>
        </div>
        <div className="region-paper">
          <canvas ref={canvas} aria-label="框选草稿" className={hand ? 'pan' : ''}
            onPointerDown={start} onPointerMove={move} onPointerUp={end}
            onPointerCancel={end} onLostPointerCapture={end} onContextMenu={e => e.preventDefault()} />
          {lasso && path.length > 1 && <svg className="lasso-overlay" aria-hidden="true">
            <polygon points={path.map(({ x, y }) => {
              const [a,b,c,d,tx,ty] = matrix ?? [1,0,0,1,0,0]
              return [(a*x + c*y + tx - view.left) * view.scale, (b*x + d*y + ty - view.top) * view.scale].join(',')
            }).join(' ')} />
          </svg>}
          {region && (
            <div className="region-box" style={{
              left: (region.left - view.left) * view.scale,
              top: (region.top - view.top) * view.scale,
              width: region.width * view.scale,
              height: region.height * view.scale,
            }} />
          )}
        </div>
        {edit ? <div className="row wrap selection-edit">
          <label>缩放 <input aria-label="选区缩放" type="range" min="25" max="400" value={Math.round(edit.scale * 100)}
            onChange={e => setEdit({ ...edit, scale: Number(e.target.value) / 100 })} /> {Math.round(edit.scale * 100)}%</label>
          <label>旋转 <input aria-label="选区旋转" type="range" min="-180" max="180" value={edit.angle}
            onChange={e => setEdit({ ...edit, angle: Number(e.target.value) })} /> {edit.angle}°</label>
          <label><input type="checkbox" checked={duplicate} onChange={e => setDuplicate(e.target.checked)} /> 保留原笔迹</label>
          <button className="btn" disabled={busy} onClick={() => { setEdit(null); setError('') }}>取消变换</button>
          <button className="btn primary" disabled={busy || (!duplicate && !edit.angle && edit.scale === 1 && !edit.dx && !edit.dy)}
            onClick={copy}>{duplicate ? '确认复制' : '应用变换'}</button>
        </div> : lasso ? <>
          <div className="region-prompt row wrap">
            <button className="btn" disabled={!indices.length || busy} onClick={() => {
              setDuplicate(false); setEdit(identity); viewport.setHand(false)
            }}>变换选区</button>
            <button className="btn" disabled={!indices.length || busy} onClick={() => {
              setDuplicate(true); setEdit(identity); viewport.setHand(false)
            }}>原地复制</button>
            <select aria-label="粘贴目标" disabled={busy} value={target} onChange={e => setTarget(Number(e.target.value))}>
              {book.order.length < maxDraftPages && <option value={0}>新建下一页</option>}
              {book.order.map((id, i) => id !== page && <option key={id} value={id}>第 {i + 1} 页</option>)}
            </select>
            <button className="btn primary" disabled={!indices.length || busy} onClick={copy}>
              {busy ? '正在复制…' : '粘贴到目标页'}
            </button>
          </div>
          <small className="muted" role="status">已选 {indices.length} 笔，粘贴在目标页已有内容下方。原页保留。
            {bridge && drawings?.['draft/' + page] ? '原生笔迹可继续编辑。' : '网页笔迹在 iPad 原生画布中作为底图。'}</small>
        </> : <>
        {scan && createPortal(<Transcription image={scan} itemId={itemId} close={() => setScan(null)} />, document.body)}
        <div className="region-actions">
          {shortcuts.map(([label, message]) =>
            <button key={label} className="btn" disabled={!region} onClick={() => confirm(message)}>{label}</button>)}
          {itemId && <button className="btn" disabled={!region} onClick={() => confirm('scan')}>识别手写</button>}
          {onCard && <button className="btn" disabled={!region} onClick={() => confirm('', true)}>制作复习卡</button>}
        </div>
        <div className="region-prompt">
          <select aria-label="追问方式" value={prompt} onChange={e => setPrompt(e.target.value)}>
            <option value="">自己提问</option>
            <option>这一步对吗？</option>
            <option>从这里给我提示</option>
            <option>为什么可以这样变形？</option>
            <option>帮我检查计算</option>
            <option>把这一步转成 LaTeX</option>
          </select>
          <button type="button" className="btn primary" disabled={!region} onClick={() => confirm(prompt)}>加入追问</button>
        </div>
        <small className="muted">追问发送时附上选区、各页草稿、圈画和手写答案。制卡仅带入选区。</small>
        </>}
      </div>
    </Modal>
  )
}

export function DraftRegionButton({ prepare, ref, ...props }) {
  const [open, setOpen] = useState(false)
  useImperativeHandle(ref, () => ({ lasso: () => setOpen('lasso') }))
  return (
    <>
      <button type="button" className="region-ask" title="框选追问" aria-label="框选追问" onClick={() => prepare(() => setOpen(true))}>
        <Scan size={17} /><span>框选追问</span>
      </button>
      {open && createPortal(<DraftRegion startLasso={open === 'lasso'} {...props} close={() => setOpen(false)} />, document.body)}
    </>
  )
}

export function RegionPreview({ order, region, onRemove }) {
  const [open, setOpen] = useState(false)
  const label = pageLabel(order, region.page) + '选区'
  return (
    <div className="region-preview">
      <button type="button" onClick={() => setOpen(true)} aria-label={'查看' + label}>
        <img src={region.image} alt="" />{label}
      </button>
      {onRemove && <button type="button" className="iconBtn" onClick={onRemove} aria-label="移除选区"><X /></button>}
      {open && createPortal(
        <Modal wide title={label} onClose={() => setOpen(false)}>
          <img className="region-detail" src={region.image} alt={label} />
        </Modal>, document.body
      )}
    </div>
  )
}
