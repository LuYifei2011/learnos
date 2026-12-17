import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, List, ListTree, Search } from 'lucide-react'
import { Modal } from './ui'

export const statusLabels = { review: '待巩固', verify: '待验证', steady: '近期稳定', unseen: '未评估' }
export const statusLabel = (node) => (node.excluded ? '未学' : statusLabels[node.status])
export const stageLabel = (node) => (node.stageSource === 'practice' ? '推测' + node.stage : node.stage)
export const subjectLabel = (node) => node.subject || '未分类'
const origins = { material: '资料指定', ai: 'AI 推测', name: '按名称推测', manual: '手动指定' }

export function ancestors(node, index) {
  const path = []
  for (let up = index.get(node.parentId); up; up = index.get(up.node.parentId)) path.push(up.node)
  return path.reverse()
}

function groupName(node, book, labels) {
  if (book && !node.books.includes(book)) return { full: '册外关联', label: '册外关联' }
  const source = node.materials.find((m) => m.chapter && (!book || m.book === book))
  const title = !book && (source?.book || node.books[0])
  const chapter = source?.chapter
  const join = (...parts) => parts.filter(Boolean).join(' · ')
  return {
    full: join(subjectLabel(node), title, chapter),
    label: join(subjectLabel(node), labels.get(title), chapter?.replace(/^(专题\s*\d+)\s+[^·]+\s*·\s*(?=第.+?单元)/u, '$1 · ')),
  }
}

export function TopicDirectory({ active, query, search, chapter, children }) {
  const [open, setOpen] = useState(false)
  const topics = useRef(null)
  useEffect(() => {
    const list = topics.current
    const current = list.querySelector('[aria-current]')
    if (!current) return
    const row = current.getBoundingClientRect()
    const area = list.getBoundingClientRect()
    if (row.top < area.top || row.bottom > area.bottom) {
      list.scrollTop += row.top - area.top - (list.clientHeight - row.height) / 2
    }
  }, [active, open, query, chapter])

  return (
    <nav className="road-index" aria-label="知识点目录" data-open={open || !active}>
      <button className="road-index-toggle" aria-expanded={open || !active} onClick={() => setOpen(!open)}>
        <List size={17} /> 知识点目录 <ChevronDown size={16} />
      </button>
      <div className="road-index-body">
        <label className="road-search">
          <Search size={16} />
          <input type="search" placeholder="搜索知识点或章节" value={query} onChange={(e) => search(e.target.value)} />
        </label>
        <div className="road-topics" ref={topics}>
          {children(() => setOpen(false))}
        </div>
      </div>
    </nav>
  )
}

export function topicIndex(nodes) {
  const index = new Map(nodes.map(node => [node.id, { node, children: [] }]))
  for (const node of nodes) index.get(node.parentId)?.children.push(node)
  return index
}

export function TopicIndex({ labels, index, matches, book, active, choose, collapsed, setCollapsed, selectable }) {

  // Include ancestors as navigable context, without adding them to the filter counts.
  const tree = new Set(matches)
  const groups = new Map()
  for (const node of tree) {
    const parent = index.get(node.parentId)
    if (parent) tree.add(parent.node)
    else {
      const { full, label } = groupName(node, book, labels)
      if (!groups.has(full)) groups.set(full, { label, roots: [] })
      groups.get(full).roots.push(node)
    }
  }
  function branch(node, depth) {
    const children = index.get(node.id).children.filter(n => tree.has(n))
    const visible = !collapsed.has(node.id)
    const context = !matches.has(node)
    const label = context ? '上位' : !node.materials.length ? '库外' : book && !node.books.includes(book) ? '册外' : ''
    return (
      <li key={node.id} style={{ '--depth': Math.min(depth, 4) }}>
        <div className="road-row">
          {children.length > 0 && (
            <button
              type="button" className="road-fold"
              aria-expanded={visible}
              aria-label={(visible ? '收起' : '展开') + node.topic}
              onClick={() => {
                const next = new Set(collapsed)
                if (visible) next.add(node.id)
                else next.delete(node.id)
                setCollapsed(next)
              }}
            >
              <ChevronRight size={16} />
            </button>
          )}
          <button
            type="button" className="road-topic"
            disabled={selectable && !selectable.has(node)}
            aria-current={active === node || undefined}
            onClick={() => choose(node)}
            data-status={node.status}
            data-context={context}
            title={[node.topic, statusLabel(node), context && '当前筛选外的上位知识点'].filter(Boolean).join(' · ')}
          >
            <i className="road-dot" aria-label={statusLabel(node)} />
            <span>{node.topic}</span>
            {label && <small>{label}</small>}
          </button>
        </div>
        {visible && children.length > 0 && (
          <ul>{children.map(child => branch(child, depth + 1))}</ul>
        )}
      </li>
    )
  }
  return [...groups].map(([name, { label, roots }]) => (
    <div key={name}>
      <small title={name}>{label}</small>
      <ul>{roots.map(node => branch(node, 0))}</ul>
    </div>
  ))
}

function ParentPicker({ node, index, save, close }) {
  const original = node.parentSource === 'manual' ? node.parentId || '' : null
  const [parent, setParent] = useState(original)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [search, setSearch] = useState('')
  const banned = new Set([node])
  for (const n of banned) for (const child of index.get(n.id).children) banned.add(child)
  const candidates = Array.from(index.values(), entry => entry.node)
    .filter(n => n.subject === node.subject && !banned.has(n))
  const query = search.trim().toLowerCase()
  const matches = candidates.filter(n => n.id === parent || !query ||
    [n.topic, ...n.aliases, ...n.books].some(label => label.toLowerCase().includes(query)))

  async function apply() {
    setError('')
    setBusy(true)
    try {
      await save(node.id, parent)
      close()
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }
  const origin = origins[node.parentSource] || '自动归类'
  return (
    <Modal title="调整知识点归类" onClose={busy ? undefined : close}>
      <div className="stack road-parent-picker">
        <div>
          <strong>{node.topic}</strong>
          <p className="muted">{origin} · {index.get(node.parentId)?.node.topic || '独立知识点'}</p>
        </div>
        {candidates.length > 12 && (
          <input type="search" placeholder="搜索上位知识点或教材" value={search}
            onChange={e => setSearch(e.target.value)} />
        )}
        <label className="field">
          上位知识点
          <select value={parent ?? 'auto'} disabled={busy}
            onChange={e => setParent(e.target.value === 'auto' ? null : e.target.value)}>
            <option value="auto">自动归类</option>
            <option value="">设为独立知识点</option>
            {matches.map(n => <option key={n.id} value={n.id}>{n.topic}</option>)}
          </select>
        </label>
        <small>归类仅对你生效。各知识点保留原有记录，分别评估掌握情况。</small>
        {error && <p role="alert" className="error">{error}</p>}
        <button className="btn primary ml" disabled={parent === original || busy} onClick={apply}>保存</button>
      </div>
    </Modal>
  )
}

export function TopicTrail({ node, index, choose, save, pending, outside }) {
  const [editing, setEditing] = useState(false)
  const path = ancestors(node, index)
  const origin = origins[node.parentSource]
  const metadata = [subjectLabel(node), stageLabel(node), outside || (!node.materials.length && '知识库外')]
  return (
    <div className="road-trail">
      <small>{metadata.filter(Boolean).join(' · ')}</small>
      {path.length > 0 && (
        <nav aria-label="上位知识点">
          <small>上位</small>
          {path.map((n, i) => (
            <button key={n.id} onClick={() => choose(n)}>
              {i > 0 && <ChevronRight size={14} />}
              {n.topic}
            </button>
          ))}
        </nav>
      )}
      <button disabled={pending} onClick={() => setEditing(true)} aria-label="调整知识点归类"
        title={(origin ? origin + ' · ' : '') + '调整上位知识点'}>
        <ListTree size={15} />
        {node.parentSource === 'ai' ? 'AI 归类' : node.parentSource === 'name' ? '按名称归类' : '归类'}
      </button>
      {editing && <ParentPicker {...{node, index, save}} close={() => setEditing(false)} />}
    </div>
  )
}

export function Subtopics({ nodes, book, choose }) {
  if (!nodes.length) return null
  return (
    <nav className="road-children" aria-label="细分知识点">
      <small>细分 {nodes.length}</small>
      <div>
        {nodes.map(n => (
          <button key={n.id} data-status={n.status} onClick={() => choose(n)}
            title={[statusLabel(n), origins[n.parentSource]].filter(Boolean).join(' · ')}>
            {n.topic}
            {!!book && !!n.books.length && !n.books.includes(book) && <small>册外</small>}
            <small className="road-child-status">{statusLabel(n)}</small>
            <ChevronRight size={14} />
          </button>
        ))}
      </div>
    </nav>
  )
}
