import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { Bookmark, ChevronRight, ListChecks, NotebookPen, Search, X } from 'lucide-react'
import { historyGroups, isMistake, pendingMistakes, retryLimit, subjectOf } from '../shared/study'
import { causeLabels } from '../shared/mistakeCauses'
import { adaptiveEndLabel, masteryLabels, phaseLabels, sessionName, sessionProgress, sourceName, studyDate, time } from './ui'
import './history.css'

const pageSize = 60
const filters = {
  flag: '已标记', uncertain: '不确定',
  disputes: '纠错待处理', resolved: '纠错已解决',
  open: '未提交', pending: '待批改', ...masteryLabels,
}

export function SessionList({ sessions, resume }) {
  return (
    <section className="report-list">
      {sessions.map(p => {
        const { writing, count, complete } = sessionProgress(p)
        const single = p.config.count === 1
        const title = sessionName(p)
        const source = sourceName(p.config) + (p.progress ? ' · 自动题量' : '')
        return (
          <button key={p.id} onClick={() => resume(p)}>
            <div>
              <strong>{single ? p.items[0].title : title}</strong>
              <small>
                {single && title + ' · '}{source} · <time dateTime={new Date(p.updatedAt).toISOString()}>{studyDate.format(p.updatedAt)}</time>
              </small>
            </div>
            <span className={complete ? (p.progress?.reason === 'limit' ? 'review' : 'muted') : 'blue'}>
              {adaptiveEndLabel(p) || (complete ? '已完成' : p.submittedAt ? '批改未完成' : '进行中')}
              <small>
                {p.progress
                  ? (complete ? `共 ${count} 题` : `已交 ${count} 题 · 最多 ${p.config.count} 题`)
                  : (writing ? '已答 ' : p.submittedAt ? '已批 ' : '') + `${count} / ${p.config.count} 题`}
              </small>
            </span>
            <ChevronRight />
          </button>
        )
      })}
    </section>
  )
}

function QuestionInfo({ record }) {
  const { session, result, submittedAt, flag, path, tags, position, correction, excluded } = record
  const detail = [subjectOf(record), tags[0] || session.config.topic, '第 ' + (position + 1) + ' 题',
    path && phaseLabels[path.phase], time(record.elapsed), record.attribution?.codes.map(code => causeLabels[code]).join('、'),
    correction && (correction.status === 'open' ? filters.disputes : filters.resolved), correction?.category]
  const verdict = !result ? (submittedAt != null ? '待批改' : '未提交') :
    result.skipped ? (session.config.worksheet ? '未作答' : '还不会') :
    result.correct === false ? '答错' : result.reasoningValid === false ? '推导有误' :
    result.correct ? '答对' : ''
  return (
    <>
      <div>
        <strong>{flag && <Bookmark size={15} aria-label="已标记" />}{record.title}</strong>
        <small>{detail.filter(Boolean).join(' · ')}</small>
      </div>
      <div className="history-verdict">
        <span className={excluded ? 'muted' : isMistake(record) ? 'error' : result?.mastery || 'muted'}>
          {excluded && result ? '不计学情' : [verdict, masteryLabels[result?.mastery]].filter(Boolean).join(' · ')}
        </span>
        <small>{studyDate.format(submittedAt ?? session.updatedAt)}</small>
      </div>
    </>
  )
}

export function History({ mode = 'records', ...props }) {
  return <HistoryList key={mode + '/' + props.placeKey} notebook={mode === 'mistakes'} {...props} />
}

function HistoryList({ notebook, records, places, placeKey, resume, retry, busy, setup }) {
  const [place] = useState(() => places.get(placeKey) || {})
  const [filter, setFilter] = useState(notebook ? 'mistakes' : place.filter || 'sessions')
  const [query, setQuery] = useState(place.query || '')
  const [onlyPending, setOnlyPending] = useState(place.onlyPending || false)
  const [limit, setLimit] = useState(place.limit || pageSize)
  const [selection, setSelection] = useState(null)
  const [onlySelected, setOnlySelected] = useState(false)
  const source = useMemo(() => notebook ? records.filter(isMistake) : records, [notebook, records])
  const subjects = useMemo(() => [...new Set(source.map(subjectOf).filter(Boolean))], [source])
  const [subject, setSubject] = useState(() => subjects.includes(place.subject) ? place.subject : '')
  const groups = useMemo(() => historyGroups(source, subject, query), [source, subject, query])
  const pending = useMemo(() => notebook && pendingMistakes(records), [notebook, records])
  const remaining = useMemo(() => notebook ? groups.mistakes.filter(record => pending.has(record)) : [],
    [groups, pending, notebook])
  const grouped = filter === 'sessions'
  const mistakes = notebook && !onlySelected
  const cleared = mistakes && onlyPending && groups.mistakes.length > 0 && !remaining.length
  const visible = onlySelected ? selection : mistakes && onlyPending ? remaining : groups[filter]
  const rows = visible.slice(0, limit)
  const eligible = selection && visible.filter(r => r.result && !selection.includes(r))
  const canSelect = (grouped ? groups.all : visible).some(r => r.result)
  const room = retryLimit - (selection?.length || 0)

  // Save only the browsing position, never an unfinished selection or a copy of the records.
  useEffect(() => {
    Object.assign(place, { filter, query, subject, limit, onlyPending })
    places.set(placeKey, place)
  }, [place, places, placeKey, filter, query, subject, limit, onlyPending])
  useLayoutEffect(() => {
    const remember = () => { place.scrollY = window.scrollY }
    const frame = requestAnimationFrame(() => {
      window.scrollTo(0, place.scrollY || 0)
      window.addEventListener('scroll', remember)
    })
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', remember)
    }
  }, [place])

  function change(key) {
    setOnlySelected(false)
    setFilter(key)
    setLimit(pageSize)
  }
  function reset() {
    change(notebook ? 'mistakes' : grouped ? 'sessions' : 'all')
    setOnlyPending(false)
    setQuery('')
    setSubject('')
  }
  function toggle(record) {
    if (selection.includes(record)) {
      setSelection(selection.filter(r => r !== record))
      if (selection.length === 1) setOnlySelected(false)
    } else if (room) setSelection([...selection, record])
  }
  if (!source.length)
    return (
      <section className="report-empty">
        <NotebookPen />
        <div>
          <h2>{notebook ? '还没有练习错题' : '还没有练习记录'}</h2>
          <p>{notebook ? '批改后，答案或推导有误的题目会收在这里，可以勾选重练。'
            : '开始练习后，可以在这里继续作答、回看批改和草稿。'}</p>
          {setup && <button className="link" onClick={setup} disabled={busy}>新建练习<ChevronRight /></button>}
        </div>
      </section>
    )

  return (
    <div className="history" inert={busy}>
      <div className="history-controls">
        <div className="history-search" role="search" aria-label={notebook ? '搜索错题' : '搜索学习记录'}>
          <div>
            <Search size={18} />
            <input type="search" aria-label="搜索题目、知识点、错因、备注或批改反馈" placeholder="题目、知识点或错因"
              value={query} onChange={e => {
                setQuery(e.target.value)
                change(filter)
              }} />
            {query && <button className="iconBtn" aria-label="清空搜索" onClick={() => {
              setQuery('')
              change(filter)
            }}><X /></button>}
          </div>
          <select value={subject} aria-label="记录学科" onChange={e => {
            setSubject(e.target.value)
            change(filter)
          }}>
            <option value="">全部学科</option>
            {subjects.map(s => <option key={s}>{s}</option>)}
          </select>
        </div>
        {!notebook && <div className="history-filters" role="group" aria-label="查看学习记录">
          <button aria-pressed={grouped} disabled={!!selection} onClick={() => change('sessions')}>按练习</button>
          <button aria-pressed={!grouped} onClick={() => change(grouped ? 'all' : filter)}>按题目</button>
          <div className="history-condition">
            <select aria-label="筛选题目" value={grouped ? 'all' : filter} onChange={e => change(e.target.value)}>
              <option value="all">{filters[filter] ? '全部题目' : '筛选题目'}</option>
              {Object.entries(filters).map(([key, label]) => {
                if (['pending', 'disputes', 'resolved'].includes(key) && !groups[key].length && filter !== key) return null
                return <option key={key} value={key}>{label}（{groups[key].length}）</option>
              })}
            </select>
            {filters[filter] && <button className="iconBtn" aria-label="清除题目筛选" onClick={() => change('all')}>
              <X />
            </button>}
          </div>
        </div>}
      </div>
      <div className="history-tools">
        {mistakes ? (
          <div className="row wrap">
            <small role="status">共 {groups.mistakes.length} 道错题</small>
            <label className="history-pending">
              <input type="checkbox" checked={onlyPending} onChange={e => {
                setOnlyPending(e.target.checked)
                setLimit(pageSize)
              }} />
              只看待重练 {remaining.length}
            </label>
          </div>
        ) : (
          <small role="status">{onlySelected ? '按重练顺序排列' :
            '共 ' + visible.length + (grouped ? ' 组练习' : ' 道题')}</small>
        )}
        {selection ? (
          <div className="row">
            {onlySelected
              ? <button className="link" onClick={() => setOnlySelected(false)}>返回选题</button>
              : !!eligible.length && room > 0 && <button className="link" onClick={() => {
                setSelection([...selection, ...eligible.slice(0, room)])
              }}>{eligible.length > room ? '选前 ' + room + ' 题' : '全选可重练题'}</button>}
            {!!selection.length && <button className="quiet" onClick={() => {
              setSelection([])
              setOnlySelected(false)
            }}>清空已选</button>}
          </div>
        ) : canSelect && (
          <button className="btn" onClick={() => {
            if (grouped) change('all')
            setSelection([])
          }}><ListChecks />选题重练</button>
        )}
      </div>
      {selection ? <small className="history-hint">按勾选顺序重练，有订正版时采用订正版。使用参考答案核对或自评。</small> :
        mistakes && <small className="history-hint">错题包括答案或推导有误的作答。待重练仅保留每道题最近一次错误，之后独立答对即移出。</small>}
      {!visible.length ? (
        <div className="report-empty">
          <Search />
          <div>
            <h2>{cleared ? '当前范围内没有待重练的错题' : '没有符合条件的记录'}</h2>
            {cleared
              ? <button className="link" onClick={() => setOnlyPending(false)}>查看全部错题记录</button>
              : <button className="link" onClick={reset}>清除筛选</button>}
          </div>
        </div>
      ) : grouped ? <SessionList sessions={rows} resume={resume} /> : (
        <section className="history-questions" aria-label="题目记录">
          {rows.map(record => selection ? (
            <label key={record.id}>
              <input type="checkbox" checked={selection.includes(record)}
                disabled={!record.result || (!room && !selection.includes(record))} onChange={() => toggle(record)} />
              <QuestionInfo record={record} />
            </label>
          ) : (
            <button key={record.id} onClick={() => resume(record.session, record.position)}>
              <QuestionInfo record={record} />
              <ChevronRight size={16} />
            </button>
          ))}
        </section>
      )}
      {limit < visible.length && <button className="btn history-more" onClick={() => setLimit(limit + pageSize)}>
        加载更多（剩余 {visible.length - limit}）
      </button>}
      {selection && (
        <div className="history-selection">
          <button className="link" aria-pressed={onlySelected} disabled={!selection.length}
            onClick={() => setOnlySelected(!onlySelected)}>
            已选 {selection.length} / {retryLimit} <ChevronRight />
          </button>
          <button className="quiet ml" onClick={() => {
            setSelection(null)
            setOnlySelected(false)
          }}>取消</button>
          <button className="btn primary" disabled={!selection.length}
            onClick={() => retry(selection.map(record => record.id))}>开始重练<ChevronRight /></button>
        </div>
      )}
    </div>
  )
}
