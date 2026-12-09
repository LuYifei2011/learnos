import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, ChevronLeft, Maximize, Minus, Plus, Search } from 'lucide-react'
import { fitPage, homeView, moveView } from './draftViewport'
import { statusLabel, subjectLabel } from './TopicTree'
import './roadmapOverview.css'

const cardWidth = 152
const cardHeight = 48
const columnGap = 34
const rowGap = 30
const margin = 16

// Place prerequisites and parents before their dependents. Cyclic links still
// render, even when they cannot impose an ordering within the remaining layer.
function layers(nodes, index) {
  const ids = new Set(nodes.map(n => n.id))
  const following = new Map(nodes.map(n => [n.id, []]))
  const remaining = new Map()
  for (const node of nodes) {
    const before = new Set([node.parentId, ...index.get(node.id).from.keys()].filter(id => ids.has(id)))
    remaining.set(node.id, before.size)
    for (const id of before) following.get(id).push(node)
  }
  let ready = nodes.filter(n => !remaining.get(n.id))
  const rows = []
  while (ready.length) {
    rows.push(ready)
    const next = []
    for (const n of ready) {
      remaining.delete(n.id)
      for (const child of following.get(n.id)) {
        const count = remaining.get(child.id) - 1
        remaining.set(child.id, count)
        if (!count) next.push(child)
      }
    }
    ready = next
  }
  if (remaining.size) rows.push(nodes.filter(n => remaining.has(n.id)))
  return rows
}

function layout(groups, expanded, index) {
  const cards = new Map()
  const headers = []
  let y = margin
  let width = cardWidth + margin * 2
  for (const [name, members] of groups) {
    const roots = members.filter(n => !n.parentId)
      .sort((a, b) => index.get(b.id).children.length - index.get(a.id).children.length)
    const visible = expanded.has(name) ? members : (roots.length ? roots : members).slice(0, 3)
    headers.push({ name, y, count: members.length })
    y += 40
    const columns = Math.min(6, Math.ceil(Math.sqrt(visible.length)))
    for (const layer of layers(visible, index)) {
      layer.forEach((node, i) => {
        const x = margin + (i % columns) * (cardWidth + columnGap)
        cards.set(node.id, { node, x, y: y + Math.floor(i / columns) * (cardHeight + rowGap) })
        width = Math.max(width, x + cardWidth + margin)
      })
      y += Math.ceil(layer.length / columns) * (cardHeight + rowGap)
    }
    y += margin
  }
  const links = []
  for (const [id, card] of cards) {
    const { node, from } = index.get(id)
    const add = (source, kind) => {
      if (cards.has(source)) links.push({ from: cards.get(source), to: card, kind })
    }
    if (node.parentId) add(node.parentId, 'parent')
    for (const [source, kind] of from) add(source, kind)
  }
  return { cards, headers, links, width, height: y }
}

function wire(from, to) {
  if (from.y === to.y) {
    const x = from.x + cardWidth / 2
    const end = to.x + cardWidth / 2
    return 'M' + x + ',' + from.y + ' C' + x + ',' + (from.y - 22) + ' ' + end + ',' + (to.y - 22) + ' ' + end + ',' + to.y
  }
  const forward = from.y < to.y
  const x = from.x + cardWidth / 2
  const end = to.x + cardWidth / 2
  const y = from.y + (forward ? cardHeight : 0)
  const bottom = to.y + (forward ? 0 : cardHeight)
  const mid = (y + bottom) / 2
  return `M${x},${y} C${x},${mid} ${end},${mid} ${end},${bottom}`
}

function gesture(points) {
  const [a, b] = points.values()
  if (!b) return { center: a, distance: 0 }
  return { center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, distance: Math.hypot(a.x - b.x, a.y - b.y) }
}

export function RoadmapOverview({ nodes, index, subject, active, select }) {
  const groups = useMemo(() => {
    const grouped = new Map()
    for (const node of nodes) {
      const group = subjectLabel(node)
      if (!grouped.has(group)) grouped.set(group, [])
      grouped.get(group).push(node)
    }
    return grouped
  }, [nodes])
  const [expanded, setExpanded] = useState(() => new Set(subject ? [subject] : []))
  const [query, setQuery] = useState('')
  const [view, setView] = useState(homeView)
  const viewport = useRef(null)
  const pointers = useRef(new Map())
  const dragged = useRef(false)
  const [location, setLocation] = useState(0)
  const firstLayout = useRef(true)
  const name = active && subjectLabel(active)
  useLayoutEffect(() => {
    if (name) setExpanded(previous => previous.has(name) ? previous : new Set([...previous, name]))
  }, [name])
  const graph = useMemo(() => layout(groups, expanded, index), [groups, expanded, index])
  const neighbors = active && index.get(active.id)
  const point = active && graph.cards.get(active.id)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const element = viewport.current
    const observer = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight }))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const center = { x: size.width / 2, y: size.height / 2 }
  useLayoutEffect(() => {
    if (!size.width) return
    if (firstLayout.current) {
      firstLayout.current = false
      const fitted = fitPage({ left: 0, top: 0, width: graph.width, height: graph.height }, size.width, size.height)
      if (!point && fitted.scale >= 0.65) setView(fitted)
    }
    if (!point) return
    setView(v => {
      const scale = Math.max(0.85, v.scale)
      return { left: point.x + cardWidth / 2 - size.width / (2 * scale),
        top: point.y + cardHeight / 2 - size.height / (2 * scale), scale }
    })
  }, [point, size.width, size.height, graph.width, graph.height, location])

  useEffect(() => {
    const element = viewport.current
    function wheel(e) {
      e.preventDefault()
      const rect = element.getBoundingClientRect()
      const at = { x: e.clientX - rect.left, y: e.clientY - rect.top }
      const units = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? element.clientHeight : 1
      setView(v => moveView(v, at, at, Math.exp(-Math.max(-200, Math.min(200, e.deltaY * units)) / 500)))
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  }, [])

  function resultsFor(value) {
    const term = value.trim().toLowerCase()
    if (!term) return []
    return nodes.filter(n => [n.topic, ...n.aliases].some(s => s.toLowerCase().includes(term)))
  }
  const results = useMemo(() => resultsFor(query), [nodes, query])
  const result = results.findIndex(n => n.id === active?.id)
  function locate(node) {
    select(node?.id || '')
    setLocation(n => n + 1)
  }
  function search(value) {
    setQuery(value)
    const match = resultsFor(value)[0]
    if (match) locate(match)
  }
  function advance(delta) {
    if (!results.length) return
    const start = result < 0 && delta < 0 ? 0 : result
    locate(results[(start + results.length + delta) % results.length])
  }
  function fit() {
    setView(fitPage({ left: 0, top: 0, width: graph.width, height: graph.height }, size.width, size.height))
  }
  function toggleGroup(group) {
    const next = new Set(expanded)
    if (next.delete(group)) {
      if (name === group) select('')
    } else next.add(group)
    setExpanded(next)
  }
  function localPoint(e) {
    const rect = viewport.current.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }
  function down(e) {
    if (e.button !== 0 || pointers.current.size >= 2) return
    if (!pointers.current.size) dragged.current = false
    else dragged.current = true
    const at = localPoint(e)
    pointers.current.set(e.pointerId, at)
    e.target.setPointerCapture(e.pointerId)
  }
  function move(e) {
    const points = pointers.current
    const old = points.get(e.pointerId)
    if (!old) return
    const at = localPoint(e)
    if (!dragged.current && Math.hypot(at.x - old.x, at.y - old.y) < 4) return
    dragged.current = true
    const before = gesture(points)
    points.set(e.pointerId, at)
    const after = gesture(points)
    setView(v => moveView(v, before.center, after.center, before.distance && after.distance ? after.distance / before.distance : 1))
  }
  const zoom = factor => setView(v => moveView(v, center, center, factor))
  const allOpen = expanded.size === groups.size
  return <div className="map-overview">
    <div className="overview-tools">
      <label className="overview-search"><Search size={16} />
        <input type="search" value={query} aria-label="搜索并定位知识点" placeholder="搜索知识点或别名"
          onChange={e => search(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) advance(e.shiftKey ? -1 : 1) }} />
      </label>
      {query.trim() && <div className="overview-results">
        <small role="status">{results.length ? (result < 0 ? results.length + ' 个匹配' : (result + 1) + ' / ' + results.length) : '无匹配知识点'}</small>
        {results.length > 1 && <>
          <button aria-label="上一个匹配知识点" onClick={() => advance(-1)}><ChevronLeft /></button>
          <button aria-label="下一个匹配知识点" onClick={() => advance(1)}><ChevronRight /></button>
        </>}
      </div>}
      {!subject && <button className="link" onClick={() => {
        select(''); setQuery(''); setExpanded(new Set(allOpen ? [] : groups.keys())); setView(homeView)
      }}>{allOpen ? '收起全部' : '全部展开'}</button>}
      <div className="overview-zoom">
        <button aria-label="缩小知识点图" onClick={() => zoom(0.8)}><Minus /></button>
        <output>{Math.round(view.scale * 100)}%</output>
        <button aria-label="放大知识点图" onClick={() => zoom(1.25)}><Plus /></button>
        <button title="适应画布" aria-label="适应画布" onClick={fit}><Maximize /></button>
      </div>
    </div>
    <div ref={viewport} className="overview-viewport" tabIndex={0} role="region" aria-label="知识点图，可用方向键平移"
      onPointerDown={down} onPointerMove={move} onLostPointerCapture={e => pointers.current.delete(e.pointerId)}
      onPointerUp={e => pointers.current.delete(e.pointerId)} onPointerCancel={e => pointers.current.delete(e.pointerId)}
      onClickCapture={e => { if (e.detail && dragged.current) { e.stopPropagation(); e.preventDefault() } }}
      onKeyDown={e => {
        const delta = { ArrowUp: [0, 60], ArrowDown: [0, -60], ArrowLeft: [60, 0], ArrowRight: [-60, 0] }[e.key]
        if (delta) { e.preventDefault(); setView(v => moveView(v, { x: 0, y: 0 }, { x: delta[0], y: delta[1] })) }
      }}>
      <div className="overview-world" data-selection={Boolean(active) || undefined} style={{ width: graph.width, height: graph.height,
        transform: `scale(${view.scale}) translate(${-view.left}px, ${-view.top}px)` }}>
        <svg width={graph.width} height={graph.height} aria-hidden="true">
          <defs>{['normal', 'selected'].map(type => <marker key={type} id={'overview-arrow-' + type}
            viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0 0 L8 4 L0 8Z" fill={type === 'selected' ? 'var(--blue)' : 'var(--muted)'} /></marker>)}</defs>
          {graph.links.map(({ from, to, kind }) => {
            const selected = active && (from.node.id === active.id || to.node.id === active.id)
            return <path key={JSON.stringify([from.node.id, to.node.id, kind])} d={wire(from, to)} className="overview-edge"
              data-kind={kind} data-selected={selected || undefined} markerEnd={'url(#overview-arrow-' + (selected ? 'selected' : 'normal') + ')'} />
          })}
        </svg>
        {graph.headers.map(h => <div key={h.name} className="overview-group" style={{ left: margin, top: h.y }}>
          {subject ? <strong>{h.name}</strong> : <button aria-expanded={expanded.has(h.name)} onClick={() => { setQuery(''); toggleGroup(h.name) }}>
            {expanded.has(h.name) ? <ChevronDown /> : <ChevronRight />}{h.name}</button>}
          <small>{h.count} 个知识点</small></div>)}
        {[...graph.cards.values()].map(({ node, x, y }) => <button key={node.id} className="overview-node"
          style={{ left: x, top: y, width: cardWidth, height: cardHeight }} data-status={node.status}
          title={[subjectLabel(node), node.topic, statusLabel(node)].join(' · ')} aria-current={node.id === active?.id || undefined}
          data-neighbor={neighbors && (neighbors.from.has(node.id) || neighbors.to.has(node.id) || node.id === active.parentId || node.parentId === active.id) || undefined}
          onFocus={e => { if (e.currentTarget.matches(':focus-visible')) locate(node) }}
          onClick={() => { setQuery(''); locate(node) }}>
          <i className="road-dot" aria-label={statusLabel(node)} /><span>{node.topic}</span>
        </button>)}
      </div>
    </div>
    <div className="overview-legend"><span>资料前置</span><span>作答关联</span><span>知识层级</span></div>
  </div>
}
