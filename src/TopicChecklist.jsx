import { useMemo, useState } from 'react'
import { ChevronRight, Search } from 'lucide-react'
import { statusLabel, topicIndex } from './TopicTree'
import { learningDirectory, routeSteps } from '../shared/directory'
import { bookLabels } from '../shared/chapters'
import { searchText } from '../shared/topics'
import './topicChecklist.css'

export const focusLabels = ['普通', '重点', '核心重点']

export function FocusSummary({ focus }) {
  const levels = Object.values(focus || {})
  if (!levels.length) return null
  const core = levels.filter(level => level === 2).length
  return <small className="focus-summary">
    {core > 0 && <span data-focus="2">核心重点 {core}</span>}
    {levels.length > core && <span data-focus="1">重点 {levels.length - core}</span>}
  </small>
}

export function TopicChecklist({ nodes, topicIds, update, onClear, purpose = '练习', focus = {}, updateFocus }) {
  const [query, setQuery] = useState('')
  const [onlySelected, setOnlySelected] = useState(false)
  const [folds, setFolds] = useState(new Map())
  const index = useMemo(() => topicIndex(nodes), [nodes])
  const labels = useMemo(() => bookLabels(new Set(nodes.flatMap(n => n.books))), [nodes])
  const routes = useMemo(() => routeSteps(nodes), [nodes])
  const selected = useMemo(() => new Set(topicIds), [topicIds])
  const filter = onlySelected ? selected : null
  const search = searchText(query.trim()).toLowerCase()
  const { roots } = useMemo(() => {
    const matches = new Set(nodes.filter(n => (!filter || filter.has(n.id)) &&
      (!search || [n.subject, n.topic, n.stage, ...n.aliases, ...n.books, ...n.books.map(b => labels.get(b)), ...n.chapters]
        .some(label => label && searchText(label).toLowerCase().includes(search)))))
    return learningDirectory({ routes, index, matches, labels, search })
  }, [nodes, routes, index, labels, search, filter])
  const missing = topicIds.filter(id => !index.has(id)).length
  const skipped = topicIds.filter(id => index.get(id)?.node.excluded).length

  function select(points, checked) {
    const next = new Set(selected)
    for (const node of points) {
      if (checked) next.add(node.id)
      else next.delete(node.id)
    }
    update([...next], points[0].subject)
    if (!next.size) setOnlySelected(false)
  }
  function branch(row, depth) {
    const { node, children, key } = row
    const title = node ? node.topic : row.title
    const points = node ? [node] : [...row.nodes]
    const chosen = points.filter(n => selected.has(n.id))
    const count = chosen.length
    const level = focus[chosen[0]?.id] ?? 0
    const mixed = updateFocus && chosen.some(n => (focus[n.id] ?? 0) !== level)
    function setLevel(value) {
      const next = { ...focus }
      for (const { id } of chosen) {
        if (value) next[id] = value
        else delete next[id]
      }
      updateFocus(next)
    }
    const expanded = folds.get(key) ?? folds.get('*') ?? (!!search || onlySelected || depth < 2 || !!node)
    return (
      <li key={key} style={{ '--depth': Math.min(depth, 6) }}>
        <div className="road-row">
          {!!children.length && (
            <button type="button" className="road-fold" aria-expanded={expanded}
              aria-label={(expanded ? '收起' : '展开') + title}
              onClick={() => setFolds(new Map(folds).set(key, !expanded))}>
              <ChevronRight size={16} />
            </button>
          )}
          <label className={'road-topic' + (node ? '' : ' road-group')} data-context={row.context}>
            <input type="checkbox" checked={count === points.length} disabled={row.context}
              ref={el => { if (el) el.indeterminate = count > 0 && count < points.length }}
              onChange={e => select(points, e.target.checked)} />
            <span>{title}</span>
            <small>{node ? row.context ? '上位' : statusLabel(node) : count + ' / ' + points.length}</small>
          </label>
          {updateFocus && !!count && !row.context && (
            <select className="topic-focus" aria-label={(node ? '设置重点' : '批量设置重点') + ' · ' + title}
              data-focus={mixed ? '' : level} value={mixed ? '' : level}
              onChange={e => setLevel(Number(e.target.value))}>
              {mixed && <option value="" disabled>多种等级</option>}
              {focusLabels.map((label, i) => <option key={i} value={i}>{label}</option>)}
            </select>
          )}
        </div>
        {expanded && children.length > 0 && <ul>{children.map(child => branch(child, depth + 1))}</ul>}
      </li>
    )
  }
  return (
    <div className="plan-scope">
      <div className="row spread wrap">
        <strong>{!onClear && '考试范围 · '}已选 {selected.size} 个知识点</strong>
        {updateFocus && <FocusSummary focus={focus} />}
        {onClear && <button type="button" className="link ml" disabled={!selected.size}
          onClick={() => { onClear(); setOnlySelected(false) }}>清空</button>}
        <label className="row">
          <input type="checkbox" checked={onlySelected} onChange={e => {
            setOnlySelected(e.target.checked)
            setFolds(new Map())
          }} />只看已选
        </label>
      </div>
      {updateFocus && <small className="muted">
        勾选后可在章节右侧批量设置重点，也可逐点调整。{search ? '只调整匹配的已选考点。' : '薄弱的重点优先练，已稳定的间隔复测。'}
      </small>}
      {onClear && <div className="row wrap">
        <small className="muted">限同一学科</small>
        <button type="button" className="link ml" onClick={() => setFolds(new Map([['*', true]]))}>全部展开</button>
        <button type="button" className="link" onClick={() => setFolds(new Map([['*', false]]))}>全部收起</button>
      </div>}
      <div className="plan-catalog">
        <label className="road-search">
          <Search size={16} />
          <input type="search" value={query} aria-label={onClear ? '搜索知识点' : '搜索考试范围'} placeholder="搜索学科、教材、章节或知识点"
            onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.preventDefault() }}
            onChange={e => { setQuery(e.target.value); setFolds(new Map()) }} />
        </label>
        <div className="road-topics">
          {roots.length ? <ul>{roots.map(row => branch(row, 0))}</ul> :
            <p className="muted">{!nodes.length ? '学习地图暂无可选知识点。' :
              onlySelected && !selected.size ? '还没选择知识点。' : '没有匹配的知识点。'}</p>}
        </div>
      </div>
      <small className="muted">{search || onlySelected ? '批选仅作用于筛选结果。' : '勾选学科、教材或章节可批量选择，重复考点只计一次。'}
        {skipped > 0 && ('其中 ' + skipped + ' 个标为未学，' + (onClear ? '手动选择后也会纳入本次' + purpose + '。' : '暂不安排练习。'))}</small>
      {missing > 0 && <div className="row wrap">
        <small className="review">{missing} 个知识点已不在学习地图中。</small>
        <button type="button" className="link" onClick={() => update(topicIds.filter(id => index.has(id)))}>
          移除失效项
        </button>
      </div>}
    </div>
  )
}
