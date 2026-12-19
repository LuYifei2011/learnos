import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ListTree, Search } from 'lucide-react'
import { api } from './api'
import { Modal } from './ui'
import { TopicIndex, topicIndex, subjectLabel } from './TopicTree'
import { learningDirectory, routeSteps } from '../shared/directory'
import { bookLabels } from '../shared/chapters'
import { TopicChecklist } from './TopicChecklist'
import { searchText, catalogLimit } from '../shared/topics'
import './roadmap.css'
import './topicPicker.css'

const normalize = text => searchText(text.trim()).toLowerCase()

function Directory({ nodes, subject, value, getValue, choose, fixedSubject }) {
  const [query, setQuery] = useState('')
  const [folds, setFolds] = useState(new Map())
  const list = useRef(null)
  const search = useRef(null)
  const index = useMemo(() => topicIndex(nodes), [nodes])
  const labels = useMemo(() => bookLabels(new Set(nodes.flatMap(n => n.books))), [nodes])
  const routes = useMemo(() => routeSteps(nodes), [nodes])
  const choices = useMemo(() => {
    const result = new Map()
    for (const node of nodes) {
      const name = getValue ? getValue(node, index) : node.topic
      if (name) result.set(node, name)
    }
    return result
  }, [nodes, getValue, index])
  const subjects = useMemo(() => new Set([...choices.keys()].map(subjectLabel)), [choices])
  const [filter, setFilter] = useState(() =>
    fixedSubject || subjects.has(subject.trim()) ? subject.trim() : '')
  useEffect(() => {
    if (matchMedia('(pointer: fine)').matches) search.current.focus()
  }, [])
  const term = normalize(query)
  const matches = new Set()
  let active
  for (const [node, name] of choices) {
    if (filter && subjectLabel(node) !== filter) continue
    if (term && ![name, node.topic, node.subject, node.stage, ...node.aliases, ...node.books, ...node.books.map(b => labels.get(b)), ...node.chapters]
      .some(text => normalize(text).includes(term))) continue
    matches.add(node)
    if (name === value || node.aliases.includes(value)) active ??= node
  }
  const directory = learningDirectory({ routes, index, matches, labels, search: term })
  useEffect(() => {
    const current = list.current.querySelector('[aria-current]')
    if (current && !query) current.scrollIntoView({ block: 'nearest' })
    else list.current.scrollTop = 0
  }, [query, filter])

  return (
    <div className="topic-picker">
      <div className="topic-tools">
        <label className="road-search">
          <Search size={16} />
          <input ref={search} type="search" aria-label="搜索知识点" placeholder="知识点、别名、教材或章节"
            value={query} onChange={e => { setQuery(e.target.value); setFolds(new Map()) }} />
        </label>
        {!fixedSubject && <select aria-label="按学科筛选" value={filter}
          onChange={e => { setFilter(e.target.value); setFolds(new Map()) }}>
          <option value="">全部学科</option>
          {[...subjects].map(name => <option key={name}>{name}</option>)}
        </select>}
      </div>
      <div className="row">
        <small className="muted" role="status">{fixedSubject && filter && filter + ' · '}{matches.size} 个知识点</small>
        <button type="button" className="link ml" onClick={() => setFolds(new Map([['*', true]]))}>全部展开</button>
        <button type="button" className="link" onClick={() => setFolds(new Map([['*', false]]))}>全部收起</button>
      </div>
      <div className="road-topics" ref={list}>
        {matches.size ? <TopicIndex {...{ directory, active, folds, setFolds }}
          filtered={!!term} selectable={choices} choose={(node, step) => choose(node.subject, choices.get(node), node, step)} />
          : <p className="muted">{term ? '没有匹配的知识点，试试其他关键词。' : '当前范围暂无可选知识点。'}</p>}
      </div>
    </div>
  )
}

function MultiDirectory({ nodes, subject, values, getValue, choose, close, purpose }) {
  const [filter, setFilter] = useState(subject.trim())
  const [selected, setSelected] = useState(values)
  const choices = useMemo(() => nodes.filter(n => (!getValue || getValue(n)) &&
    (!filter || n.subject === filter)), [nodes, filter, getValue])
  const byName = new Map()
  const byId = new Map()
  for (const node of choices) {
    for (const name of [node.topic, ...node.aliases]) {
      const key = name.normalize('NFKC')
      byName.set(key, byName.has(key) && byName.get(key) !== node.id ? null : node.id)
    }
    byId.set(node.id, getValue ? getValue(node) : node.topic)
  }
  // Never overwrite an existing card label when two labels are aliases
  // of the same map node. Keep the second as a separate typed selection.
  const extra = []
  const used = new Set()
  const ids = selected.map(name => {
    const match = byName.get(name.normalize('NFKC'))
    const id = match && !used.has(match) ? match : 'custom:' + name
    used.add(id)
    if (!byId.has(id)) extra.push({ id, subject: filter, topic: name, aliases: [], books: [], chapters: [],
      materials: [], status: 'unseen' })
    byId.set(id, name)
    return id
  })
  function update(next, subjectName) {
    if (next.length && !filter) setFilter(subjectName)
    setSelected(next.map(id => byId.get(id)))
  }
  const over = selected.length > catalogLimit.count || selected.join('').length + filter.length > catalogLimit.characters
  return (
    <div className="multi-directory">
      <select aria-label="按学科筛选" value={filter} disabled={!!selected.length && !!filter}
        onChange={e => setFilter(e.target.value)}>
        <option value="">全部学科</option>
        {[...new Set([filter, ...nodes.map(n => n.subject)])].filter(Boolean).map(s => <option key={s}>{s}</option>)}
      </select>
      <TopicChecklist nodes={extra.length ? choices.concat(extra) : choices} topicIds={ids} purpose={purpose}
        update={update} onClear={() => setSelected([])} />
      {over && <small className="error" role="alert">最多选 {catalogLimit.count} 个知识点，含学科最多 {catalogLimit.characters} 字。</small>}
      <div className="row">
        <button type="button" className="link ml" onClick={close}>取消</button>
        <button type="button" className="btn primary" disabled={over}
          onClick={() => choose(filter, selected)}>确定（{selected.length}）</button>
      </div>
    </div>
  )
}

function PickerDialog({ spaceId, close, ...props }) {
  const [nodes, setNodes] = useState(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let cancelled = false
    api('/roadmap/' + spaceId).then(data => {
      if (!cancelled) setNodes(data.nodes)
    }).catch(e => {
      if (!cancelled) setError(e.message)
    })
    return () => { cancelled = true }
  }, [spaceId, attempt])
  return (
    <Modal title="浏览全部知识点" onClose={close}>
      {error ? <p role="alert">{error} <button type="button" className="link"
        onClick={() => { setError(''); setAttempt(attempt + 1) }}>重试</button></p>
        : !nodes ? <p role="status">正在加载学习地图…</p>
        : props.values ? <MultiDirectory nodes={nodes} {...props} close={close} />
        : <Directory nodes={nodes} {...props} />}
    </Modal>
  )
}

export function TopicPicker({ onPick, ...props }) {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  return (
    <>
      <button type="button" className="link browse-topics" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <ListTree size={15} />浏览全部知识点
      </button>
      {open && createPortal(<PickerDialog {...props} close={close}
        choose={(...selection) => { onPick(...selection); close() }} />, document.body)}
    </>
  )
}
