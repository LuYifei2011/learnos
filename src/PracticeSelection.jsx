import { useMemo, useState } from 'react'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { catalogLimit, searchText } from '../shared/topics'
import './practiceSelection.css'

// A batch must fit both the per-practice question limit and the topic
// budget. Include the current lesson in every batch of related topics.
function subjectsFor(items) {
  const subjects = new Map()
  for (const item of items) {
    const subject = item.subject?.trim() || ''
    const topic = item.topic?.trim()
    if (!topic || topic.length > 4000 || subject.length > 4000) continue
    if (!subjects.has(subject)) subjects.set(subject, new Map())
    const byName = subjects.get(subject)
    const key = topic.normalize('NFKC')
    if (!byName.has(key) || item.required) byName.set(key, { ...item, topic, key })
  }
  return [...subjects].map(([subject, byName]) => {
    const rows = [...byName.values()]
    const fixed = rows.filter(r => r.required)
    const base = subject.length + fixed.reduce((sum, r) => sum + r.topic.length, 0)
    const batches = [fixed.slice()]
    let size = base
    for (const row of rows) {
      if (row.required) continue
      if (batches.at(-1).length > fixed.length &&
          (!subject || batches.at(-1).length === 100 || size + row.topic.length > catalogLimit.characters)) {
        batches.push(fixed.slice())
        size = base
      }
      batches.at(-1).push(row)
      size += row.topic.length
    }
    return { subject, total: rows.length, batches }
  })
}

const normalize = s => searchText(s).toLowerCase()

function Batch({ subject, rows, action, onConfirm, mix = 'balanced', countFor, minSelected = 1, maxSelected = 100, estimate }) {
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState(() => new Set(rows.slice(0, Math.min(10, maxSelected)).map(r => r.key)))
  const search = normalize(query.trim())
  const matches = rows.filter(r => !search || normalize(r.topic + ' ' + (r.detail || '')).includes(search))
  const optional = matches.filter(r => !r.required)
  const selected = rows.filter(r => r.required || picked.has(r.key))
  const tooMany = selected.length > maxSelected
  const all = optional.every(r => picked.has(r.key))
  const count = Math.min(100, countFor ? countFor(selected.length) : Math.max(3, selected.length))
  function toggle(entries, checked) {
    const next = new Set(picked)
    for (const entry of entries) {
      if (checked) next.add(entry.key)
      else next.delete(entry.key)
    }
    setPicked(next)
  }
  function confirm() {
    // Only send the chosen labels into setup. Evidence, notes and private
    // exam identifiers never become reusable practice settings.
    const topics = selected.map(r => r.topic)
    const fields = topics.length > 1 ? { topics, topic: '', mix } : { topic: topics[0] }
    onConfirm({ subject, ...fields, source: 'generate', count }, selected)
  }
  return <>
    {rows.length > 8 && <input type="search" value={query} aria-label="搜索本组考点"
      placeholder="搜索本组考点" onChange={e => setQuery(e.target.value)} />}
    <div className="row wrap">
      <strong aria-live="polite">已选 {selected.length} / {rows.length} 个考点</strong>
      {optional.length > 1 && <button type="button" className="link ml"
        onClick={() => toggle(optional, !all)}>
        {all ? '取消全选' : '全选'}{search ? '匹配项' : ''}
      </button>}
    </div>
    <div className="practice-choices">
      {matches.map(row => <div key={row.key}>
        <label>
          <input type="checkbox" checked={!!row.required || picked.has(row.key)} disabled={row.required}
            onChange={e => toggle([row], e.target.checked)} />
          <span>{row.topic}{row.detail && <small>{row.detail}</small>}</span>
        </label>
        {row.onEvidence && <button className="link" type="button" aria-label={'查看依据 · ' + row.topic}
          onClick={row.onEvidence}>依据<ArrowUpRight /></button>}
      </div>)}
      {!matches.length && <p className="muted">本组没有匹配的考点。</p>}
    </div>
    <div className="row wrap">
      <small className={tooMany ? 'error' : 'muted'}>{tooMany ? '请减少到 ' + maxSelected + ' 个考点以内' :
        selected.length < minSelected ? '请至少选择 ' + minSelected + ' 个考点' :
        estimate ? estimate(count) : '预设 ' + count + ' 题，可在下一步调整'}</small>
      <button className="btn primary ml" type="button" disabled={tooMany || selected.length < minSelected} onClick={confirm}>
        {action}<ArrowRight />
      </button>
    </div>
  </>
}

export function PracticeSelection({ items, ...props }) {
  const subjects = useMemo(() => subjectsFor(items), [items])
  const [course, setCourse] = useState(0)
  const [batch, setBatch] = useState(0)
  if (!subjects.length) return <p className="muted">暂无可练习的考点。</p>
  const { subject, batches } = subjects[course] || subjects[0]
  const rows = batches[batch] || batches[0]
  return (
    <div className="practice-selection">
      {subjects.length > 1 ? <label className="field">练习学科
        <select value={course} onChange={e => { setCourse(Number(e.target.value)); setBatch(0) }}>
          {subjects.map((s, i) => <option key={s.subject} value={i}>{s.subject || '未分类'} · {s.total} 个考点</option>)}
        </select>
      </label> : <strong>{subject || '未分类'}</strong>}
      {batches.length > 1 && <label className="field">分组练习
        <select value={batch} onChange={e => setBatch(Number(e.target.value))}>
          {batches.map((part, i) => <option key={i} value={i}>
            第 {i + 1} 组 · {part.find(r => !r.required)?.topic}{part.length > 1 && ' 至 ' + part.at(-1).topic}
          </option>)}
        </select>
      </label>}
      <Batch key={JSON.stringify([subject, batch])} {...{ rows, subject, ...props }} />
    </div>
  )
}
