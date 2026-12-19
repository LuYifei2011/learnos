import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { EyeOff, GripHorizontal, Layers, Minus, Pin, Plus, X } from 'lucide-react'
import { createPortal } from 'react-dom'
import { Rich } from './Rich'
import { Redox } from './Redox'
import { Modal } from './ui'
import { requestId } from './api'
import './draftReferences.css'

const clamp = (v,lo,hi) => Math.max(lo, Math.min(hi,v))
const blank = { cards: [], pin: null }

// Keep only pointers to existing chat entries on the device. Neither the
// reference text nor its geometry belongs to the answer or grading bitmap.
function restore(key, chat) {
  try {
    const saved = JSON.parse(localStorage.getItem(key))
    const known = card => card && chat.some(pair => pair.requestId === card.source)
    if (Array.isArray(saved?.cards)) return {
      cards: saved.cards.filter(c => known(c) && Number.isFinite(c.zoom) && typeof c.id === 'string'),
      pin: known(saved.pin) ? saved.pin : null,
    }
  } catch { /* Device storage can be unavailable. */ }
  return blank
}

export function useDraftReferences(session, item, events, notify) {
  const key = 'practice/references/' + JSON.stringify([session.userId,session.spaceId,item.id])
  const [notes, setNotes] = useState(() => restore(key, item.chat))
  const warned = useRef(false)
  useEffect(() => {
    try {
      if (notes.pin || notes.cards.length) localStorage.setItem(key, JSON.stringify(notes))
      else localStorage.removeItem(key)
    } catch {
      if (!warned.current) notify('参考层暂时只能在当前页面使用。')
      warned.current = true
    }
  }, [key, notes])
  function sheet(page) {
    const generation = events.filter(e => e.layer === 'draft' && e.page === page && e.reset).length
    return page + '/' + generation
  }
  function change(id, patch) {
    setNotes(old => {
      if (id === 'pin') return { ...old, pin: patch && { ...old.pin, ...patch } }
      const cards = patch ? old.cards.map(c => c.id === id ? { ...c, ...patch } : c) : old.cards.filter(c => c.id !== id)
      return { ...old, cards }
    })
  }
  function toggle(source) {
    setNotes(old => ({ ...old, pin: old.pin?.source === source ? null : { id: 'pin', source, zoom: 1 } }))
  }
  function add(source, part, page) {
    const at = sheet(page)
    if (notes.cards.filter(c => c.sheet === at).length >= 8) {
      notify('这一页已有 8 条参考，请先删除一条。')
      return false
    }
    const card = { id: requestId(), source, part, sheet: at, zoom: 1 }
    setNotes(old => ({ ...old, cards: [...old.cards, card] }))
    return true
  }
  return {
    pin: notes.pin, toggle, add, change, chat: item.chat,
    onPage(page) {
      const at = sheet(page)
      return notes.cards.filter(c => c.sheet === at)
    },
  }
}

function ReferenceBody({ pair, part }) {
  if (part == null || part === -1) return <Rich text={pair.reply} />
  const entry = pair.board?.[part]
  if (!entry) return null
  if (entry.reaction) return <Redox reaction={entry.reaction} />
  const block = entry.redraw ?? entry.block
  return <Rich text={entry.standalone || entry.text} blocks={block && [block]} values={{}} />
}

export function ReferencePicker({ pair, add, close }) {
  const [part, setPart] = useState(-1)
  return <Modal title="插入草稿参考层" onClose={close}>
    <div className="stack">
      <select aria-label="参考内容" value={part} onChange={e => setPart(Number(e.target.value))}>
        <option value={-1}>助教回复</option>
        {pair.board?.map((entry, i) => (entry.redraw || entry.block || entry.text || entry.reaction || entry.standalone) &&
          <option key={i} value={i}>板书 {i+1} · {entry.redraw || entry.block ? '图形' : entry.reaction ? '反应式' : '推导'}</option>)}
      </select>
      <div className="reference-preview"><ReferenceBody pair={pair} part={part} /></div>
      <small>参考层仅在本机显示，不进入回放、批改或追问图片。可拖动标题栏、缩放或隐藏。</small>
      <button type="button" className="btn primary" onClick={() => add(pair.requestId, part)}>插入当前草稿页</button>
    </div>
  </Modal>
}

function ReferenceCard({ card, pair, view, change, index, width, height, front, raise }) {
  const pinned = card.id === 'pin'
  const drag = useRef(null)
  const root = useRef(null)
  const [moving, setMoving] = useState()
  const zoom = clamp(card.zoom * (pinned ? 1 : view.scale / (card.initialScale || view.scale)), .55, 2.5)
  const w = Math.min(width - 12, Math.max(202, 286 * zoom))
  const h = Math.min(height - 12, Math.max(92, Math.min(260 * zoom, height * .46)))
  const initial = pinned
    ? { x: width - w - 6, y: 6 }
    : { x: Math.min(12 + index * 18, width-w-6), y: Math.min(12 + index * 42, height-h-6) }
  function fromScreen({ x, y }) {
    return pinned ? { x, y } : { x: view.left + x/view.scale, y: view.top + y/view.scale }
  }
  const at = moving ?? (card.x == null ? initial : pinned ? {
    x: clamp(card.x, 4, width-w-4), y: clamp(card.y, 4, height-h-4),
  } : { x: (card.x-view.left)*view.scale, y: (card.y-view.top)*view.scale })
  useLayoutEffect(() => {
    if (!pinned && card.x == null && width > 0 && height > 0)
      change(card.id, { ...fromScreen(initial), initialScale: view.scale })
  }, [card.x, width, height, view])
  useLayoutEffect(() => {
    const refresh = () => document.dispatchEvent(new Event('draft-window-move'))
    const resize = new ResizeObserver(refresh)
    resize.observe(root.current)
    refresh()
    return () => { resize.disconnect(); refresh() }
  }, [at.x, at.y, w, h])
  function move(e) {
    const start = drag.current
    if (e.pointerId !== start?.id) return
    const position = { x: clamp(start.x + e.clientX-start.clientX, 0, width-w),
      y: clamp(start.y + e.clientY-start.clientY, 0, height-root.current.offsetHeight) }
    if (e.type === 'pointermove') setMoving(position)
    else {
      drag.current = null
      setMoving(null)
      if (e.type === 'pointerup') change(card.id, fromScreen(position))
    }
  }
  function scale(by) { change(card.id, { zoom: clamp(Math.round((card.zoom + by)*10)/10, .6, 2) }) }
  return <section ref={root} className="reference-card" data-pin={pinned || undefined}
    onPointerDownCapture={() => raise(card.id)}
    style={{ left: at.x, top: at.y, width: w, maxHeight: h, zIndex: front === card.id ? 20 : index+2 }}>
    <div className="reference-bar">
      <button type="button" className="reference-grip" aria-label={pinned ? '移动固定提示' : '移动参考'}
        onPointerDown={e => {
          if (e.button || !e.isPrimary) return
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { ...at, id:e.pointerId, clientX:e.clientX, clientY:e.clientY }
        }} onPointerMove={move} onPointerUp={move} onLostPointerCapture={move} onPointerCancel={move}
        onKeyDown={e => {
          const delta = { ArrowUp:[0,-12], ArrowDown:[0,12], ArrowLeft:[-12,0], ArrowRight:[12,0] }[e.key]
          if (!delta) return
          e.preventDefault()
          change(card.id, fromScreen({ x: at.x+delta[0], y: at.y+delta[1] }))
        }}>
        {pinned ? <Pin /> : <GripHorizontal />} {pinned ? '提示' : '参考'}
      </button>
      <button type="button" aria-label="缩小参考" disabled={card.zoom <= .6} onClick={() => scale(-.2)}><Minus /></button>
      <button type="button" aria-label="放大参考" disabled={card.zoom >= 2} onClick={() => scale(.2)}><Plus /></button>
      <button type="button" aria-label="隐藏参考" onClick={() => change(card.id,{ hidden:true })}><EyeOff /></button>
      <button type="button" aria-label={pinned ? '取消固定' : '删除参考'} onClick={() => change(card.id,null)}><X /></button>
    </div>
    <div className="reference-content"><div style={{ zoom }}><ReferenceBody pair={pair} part={card.part} /></div></div>
  </section>
}

export function ReferenceLayer({ notes, cards, view, width, height }) {
  const [front, raise] = useState()
  return <div className="reference-layer" data-track-paper={cards.some(c => c.id !== 'pin' && !c.hidden) || undefined}>
    {width > 12 && height > 12 && cards.map((card, index) => {
      const pair = notes.chat.find(p => p.requestId === card.source)
      if (!pair || card.hidden || (!view && card.id !== 'pin')) return null
      return <ReferenceCard key={card.id} {...{card,pair,index,width,height,view,front,raise}} change={notes.change} />
    })}
  </div>
}

export function ReferenceMenu({ notes, cards }) {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" aria-label="管理参考层" onClick={() => setOpen(true)}><Layers size={17} /></button>
    {open && createPortal(<Modal title="管理参考层" onClose={() => setOpen(false)}>
      <div className="stack">
        {cards.map(card => {
          const pair = notes.chat.find(p => p.requestId === card.source)
          return <div className="reference-row" key={card.id}>
            <small>{card.id === 'pin' ? '固定提示' : '本页参考'} · {pair?.reply.slice(0,40)}</small>
            <button className="btn" onClick={() => notes.change(card.id,{ hidden: !card.hidden })}>{card.hidden ? '显示' : '隐藏'}</button>
            <button className="btn" onClick={() => {
              notes.change(card.id,{ hidden:false, x:null, y:null, initialScale:null, zoom:1 })
              setOpen(false)
            }}>移到眼前</button>
            <button className="link" onClick={() => { notes.change(card.id,null); if (cards.length === 1) setOpen(false) }}>移除</button>
          </div>
        })}
      </div>
    </Modal>,document.body)}
  </>
}
