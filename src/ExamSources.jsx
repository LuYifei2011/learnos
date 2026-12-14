import { useEffect, useState } from 'react'
import { ChevronDown, Plus, X } from 'lucide-react'
import { examModes, maxExamItems } from '../shared/examSources'
import { api } from './api'
import { Attachments } from './Attachments'
import { Modal } from './ui'
import './exam-sources.css'

const outcomes = { wrong: '错题', correct: '答对', unknown: '待核对' }
const key = ({ ref, subject }) => JSON.stringify([ref.threadId, ref.requestId, ref.revision, subject])
const toggle = (values, value) => values.includes(value) ? values.filter(v => v !== value) : [...values, value]
const normalize = s => s.trim().normalize('NFKC').toLowerCase()

// A single paper may reuse a question number across subjects.
function splitExam({ ref, title, at, subjects, items, attachments }) {
  const day = new Date(at - new Date(at).getTimezoneOffset() * 60000).toISOString().slice(0, 10)
  return subjects.map(subject => {
    const scoped = items.filter(i => i.subject === subject)
    const eligible = scoped.filter(i => !i.excluded && i.outcome !== 'unstudied')
    return { ref, title, day, subject, items: eligible, skipped: scoped.length - eligible.length, attachments }
  })
}

function shortcut(ref, subject, papers) {
  const candidates = papers.filter(p => key(p) === key({ ref, subject: p.subject }) &&
    p.items.some(i => i.outcome === 'wrong'))
  const paper = subject.trim() ? candidates.find(p => normalize(p.subject) === normalize(subject))
    : candidates.length === 1 ? candidates[0] : null
  return {
    ref, subject: paper?.subject || subject, attachmentIds: [],
    numbers: paper?.items.filter(i => i.outcome === 'wrong').map(i => i.number) || [],
  }
}

function issue(sources, papers, attachments) {
  if (sources.some(s => {
    const paper = papers.get(key(s))
    return !paper || !s.numbers.length || s.numbers.some(n => !paper.items.some(i => i.number === n)) ||
      s.attachmentIds.some(id => !paper.attachments.some(f => f.id === id))
  })) return '考卷已更改、撤回或选题不可用，请移除后重选。'
  if (sources.reduce((sum, s) => sum + s.numbers.length, 0) > maxExamItems)
    return '最多参考 ' + maxExamItems + ' 道原题，请减少选题。'
  if (new Set([...attachments.map(f => f.id), ...sources.flatMap(s => s.attachmentIds)]).size > 6)
    return '原卷附件与另行上传的附件合计最多 6 个。'
}

function Paper({ paper, source, change, disabled }) {
  const [open, setOpen] = useState(false)
  const { title, subject, items, skipped, day, attachments, ref } = paper
  const { numbers = [], attachmentIds = [] } = source || {}
  const select = numbers => change(numbers.length ? { ref, subject, numbers, attachmentIds } : null)
  return (
    <div className="paper-row">
      <div className="paper-head">
        <label>
          <input type="checkbox" aria-label={title + ' · ' + subject} checked={!!source}
            disabled={!source && (disabled || !items.length)} onChange={() => select(source ? [] : items.map(i => i.number))} />
        </label>
        <button type="button" aria-expanded={open} disabled={!items.length} onClick={() => setOpen(!open)}>
          <span>
            <strong>{title}</strong>
            <small>{subject} · {day} · {items.length} 道可选{skipped > 0 && ' · 跳过未学 ' + skipped + ' 题'}
              {!!attachments.length && ' · ' + attachments.length + ' 个附件'}
            </small>
          </span>
          {!!items.length && <span className={disabled ? 'muted' : 'blue'}>
            {source ? '已选 ' + numbers.length + ' 题' : disabled ? '查看' : '选题'}
          </span>}
          {!!items.length && <ChevronDown size={16} />}
        </button>
      </div>
      {open && !!items.length && (
        <div className="paper-body">
          {!disabled && <small className="muted">切换范围会替换本卷已选题目，也可逐题勾选。</small>}
          <div className="paper-ranges" role="group" aria-label={title + '选题范围'}>
            {Object.entries({ all: '全卷', ...outcomes }).map(([type, label]) => {
              const group = items.filter(i => type === 'all' || i.outcome === type).map(i => i.number)
              return <button type="button" key={type} disabled={disabled || !group.length}
                aria-pressed={!!group.length && group.length === numbers.length && group.every(n => numbers.includes(n))}
                onClick={() => select(group)}>{label} {group.length}</button>
            })}
            {source && <button type="button" onClick={() => select([])}>清空</button>}
          </div>
          {!!attachments.length && (
            <div className="paper-files">
              <small className="muted">勾选后会将整个附件发给 AI 规划和组卷，可能包含未选的题目。请先预览核对。</small>
              {attachments.map(file => (
                <div className="row" key={file.id}>
                  <label>
                    <input type="checkbox" checked={attachmentIds.includes(file.id)} disabled={!source}
                      aria-label={'随附 ' + file.name}
                      onChange={() => change({ ...source, attachmentIds: toggle(attachmentIds, file.id) })} />
                    随附
                  </label>
                  <Attachments attachments={[file]} />
                </div>
              ))}
            </div>
          )}
          {items.map(i => (
            <label className="paper-question" key={i.number}>
              <input type="checkbox" disabled={disabled} checked={numbers.includes(i.number)}
                onChange={() => select(toggle(numbers, i.number))} />
              <span>第 {i.number} 题 · {i.topic}{i.evidence && <small>{i.evidence}</small>}</span>
              <small className={'exam-' + i.outcome}>{outcomes[i.outcome]}</small>
            </label>
          ))}
        </div>
      )}
    </div>
  )
}

function Picker({ papers, initial, subject, attachments, apply }) {
  const [selected, setSelected] = useState(initial)
  const [search, setSearch] = useState('')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [onlySelected, setOnlySelected] = useState(false)
  const rows = [...papers.values()]
  const subjects = [...new Set(rows.map(p => p.subject))]
  const [filter, setFilter] = useState(subjects.find(s => normalize(s) === normalize(subject)) || '')
  const query = normalize(search)
  const byKey = new Map(selected.map(s => [key(s), s]))
  const visible = rows.filter(p => onlySelected ? byKey.has(key(p)) :
    (!filter || p.subject === filter) && (!start || p.day >= start) && (!end || p.day <= end) &&
    (!query || normalize(p.title).includes(query) || p.items.some(i => normalize(i.topic).includes(query))))
  const problem = issue(selected, papers, attachments)
  const count = selected.reduce((sum, s) => sum + s.numbers.length, 0)
  function update(id, source) {
    if (source) byKey.set(id, source)
    else byKey.delete(id)
    setSelected([...byKey.values()])
    if (!byKey.size) setOnlySelected(false)
  }
  return (
    <div className="stack paper-picker" onKeyDown={e => {
      if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.target.matches('input')) e.preventDefault()
    }}>
      {!onlySelected && (
        <div className="paper-filters">
          <input type="search" aria-label="搜索考卷" placeholder="考卷名称或知识点" value={search}
            onChange={e => setSearch(e.target.value)} />
          <select aria-label="筛选学科" value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="">全部学科</option>
            {subjects.map(s => <option key={s}>{s}</option>)}
          </select>
          <label>从<input type="date" value={start} aria-label="考试开始日期" onChange={e => setStart(e.target.value)} /></label>
          <label>至<input type="date" value={end} aria-label="考试结束日期" onChange={e => setEnd(e.target.value)} /></label>
        </div>
      )}
      <div className="row spread wrap">
        <small className="muted">{selected.length
          ? '本次组卷 · ' + selected[0].subject + '，换科请先清空已选。'
          : '勾选整卷，或展开自选题目和原卷附件。每次限同一学科。'}</small>
        {!!selected.length && <button className="link" type="button" onClick={() => setOnlySelected(!onlySelected)}>
          {onlySelected ? '返回全部' : '只看已选'}</button>}
      </div>
      <div className="paper-list">
        {selected.map((s, index) => !papers.has(key(s)) && (
          <div className="paper-summary" key={key(s)}>
            <span>卷{index + 1} · 已更改或撤回</span>
            <button type="button" className="link" onClick={() => update(key(s), null)}>移除</button>
          </div>
        ))}
        {visible.map(p => (
          <Paper key={key(p)} paper={p} source={byKey.get(key(p))}
            disabled={!!selected.length && p.subject !== selected[0].subject} change={source => update(key(p), source)} />
        ))}
        {!visible.length && <p className="muted">{!papers.size
          ? '还没有已确认的考卷。可通过 AI 助手分析并确认考卷，或在练习要求里直接上传。'
          : start && end && start > end ? '开始日期应早于或等于结束日期。' : '没有符合条件的考卷。'}</p>}
      </div>
      <footer>
        {problem && <small className="error" role="alert">{problem}</small>}
        <div className="row wrap">
          <small role="status">已选 {selected.length} 份 · {count} 道题</small>
          {!!selected.length && <button type="button" className="quiet" onClick={() => {
            setSelected([])
            setOnlySelected(false)
          }}>清空已选</button>}
          <button type="button" className="btn primary ml" disabled={!!problem || (!selected.length && !initial.length)}
            onClick={() => apply(selected)}>确定</button>
        </div>
      </footer>
    </div>
  )
}

export default function ExamSources({ config, spaceId, change, attachments = [] }) {
  const [open, setOpen] = useState(false)
  const [result, setResult] = useState()
  const { papers, error } = result?.spaceId === spaceId ? result : {}
  const { examRef, examSources, subject, examMode = examRef ? 'remedy' : 'review', examExpand = false } = config
  const active = open || !!examRef || !!examSources?.length
  useEffect(() => {
    if (!active || result?.spaceId === spaceId) return
    let current = true
    api('/planning/' + spaceId + '/exams').then(exams => {
      if (current) setResult({ spaceId, papers: new Map(exams.flatMap(splitExam).map(p => [key(p), p])) })
    }, e => { if (current) setResult({ spaceId, error: e.message }) })
    return () => { current = false }
  }, [spaceId, active, result])
  function edit() {
    setResult(null)
    setOpen(true)
  }
  const sources = examRef ? [shortcut(examRef, subject, papers ? [...papers.values()] : [])] : examSources || []
  function apply(next, patch) {
    change({
      examRef: undefined, examSources: next.length ? next : undefined,
      examMode: next.length ? examMode : undefined, examExpand: next.length ? examExpand : undefined,
      ...(next.length && !patch && { subject: next[0].subject }), ...patch,
    })
    setOpen(false)
  }
  const problem = papers && sources.length > 0 && (issue(sources, papers, attachments) ||
    (subject.trim() && normalize(sources[0].subject) !== normalize(subject) && '请将练习学科与所选考卷保持一致。') ||
    (examMode === 'remedy' && !sources.some(s => papers.get(key(s)).items.some(i =>
      i.outcome === 'wrong' && s.numbers.includes(i.number))) && '错因补练需要至少一道错题，请调整选题或参考方式。'))
  return (
    <div className="exam-sources">
      {sources.length ? (
        <>
          <div className="row spread">
            <strong>参考考卷 · {sources.length} 份</strong>
            <button className="link" type="button" onClick={edit}>添加或修改</button>
          </div>
          {sources.map((s, index) => {
            const paper = papers?.get(key(s))
            return (
              <div key={key(s)} className="paper-summary">
                <span>{!examRef && '卷' + (index + 1) + ' · '}{paper?.title || (papers ? '考卷不可用' : '参考考卷')}
                  {paper && <small>{paper.day} · {s.subject} · {s.numbers.length} 题
                    {!!s.attachmentIds.length && ' · 随附 ' + s.attachmentIds.length + ' 个原卷附件'}
                  </small>}
                </span>
                <button type="button" className="iconBtn" aria-label={'移除 ' + (paper?.title || '参考考卷')}
                  onClick={() => apply(sources.filter(x => x !== s))}><X /></button>
              </div>
            )
          })}
          <div className="pair">
            <label className="field">参考方式
              <select value={examMode} disabled={!papers || !sources[0].numbers.length}
                onChange={e => apply(sources, { examMode: e.target.value })}>
                {Object.entries(examModes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className="field">出题范围
              <select value={examExpand} disabled={!papers || !sources[0].numbers.length}
                onChange={e => apply(sources, { examExpand: e.target.value === 'true' })}>
                <option value="false">仅限所选题目</option>
                <option value="true">允许 AI 拓展</option>
              </select>
            </label>
          </div>
          {(problem || error) && <small role="alert" className="error">{problem || error}</small>}
        </>
      ) : <button className="link" type="button" onClick={edit}><Plus />添加参考考卷</button>}
      {open && (
        <Modal wide title="选择参考考卷" onClose={() => setOpen(false)}>
          {error ? <div className="row"><span className="error" role="alert">{error}</span>
            <button type="button" className="link" onClick={edit}>重试</button></div>
            : papers ? <Picker {...{ papers, subject, attachments, apply }} initial={sources} />
              : <small className="muted" role="status">正在读取考卷…</small>}
        </Modal>
      )}
    </div>
  )
}
