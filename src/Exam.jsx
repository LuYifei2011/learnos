import { TopicPicker } from './TopicPicker'
import { SuggestInput, stages } from './SuggestInput'
import { useMemo, useState } from 'react'
import { ArrowUpRight, ChevronDown, ClipboardCheck, Pencil, Plus, Trash2 } from 'lucide-react'
import { api } from './api'
import { EditorModal } from './ui'
import { Rich } from './Rich'
import { Attachments } from './Attachments'
import { CauseFields, CauseSummary } from './CauseFields'
import { examCause, examSourceRevision } from '../shared/examSources'
import { topicsOf } from '../shared/topics'
import './exam.css'

const labels = { correct: '答对', wrong: '有误', unknown: '待核对', unstudied: '尚未学' }
function date(at) {
  const local = new Date(at)
  return new Date(at - local.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

function ItemEditor({ item, change, remove, materials, spaceId }) {
  const options = useMemo(() => {
    const topics = new Set()
    for (const m of materials) {
      if (m.subject && item.subject && m.subject !== item.subject) continue
      for (const topic of topicsOf(m)) topics.add(topic)
      const required = m.meta?.roadmap?.prerequisites
      if (!Array.isArray(required)) continue
      for (const entry of required) {
        const topic = entry?.topic ?? entry
        if (typeof topic === 'string' && topic.trim()) topics.add(topic.trim())
      }
    }
    return [...topics]
  }, [materials, item.subject])
  function field(label, value, set, limit, sugg) {
    return (
      <label className="field">{label}
        {sugg ? <SuggestInput items={sugg} value={value || ''} maxLength={limit} onValueChange={set} />
          : <input value={value || ''} maxLength={limit} onChange={e => set(e.target.value)} />}
      </label>
    )
  }
  function parentHint(topic, parent, clear) {
    return parent && <small className="muted">
      建议将「{topic}」归入「{parent}」 <button className="link" type="button" onClick={clear}>移除建议</button>
    </small>
  }
  function browse(value, patch) {
    return <TopicPicker spaceId={spaceId} subject={item.subject || ''} fixedSubject={!!item.subject?.trim()}
      value={value} getValue={node => node.topic.length <= 120 && node.subject.length <= 80 && node.topic}
      onPick={(subject, topic) => change({ subject, ...patch(topic) })} />
  }
  const clearGapParent = { ...item.gap, parent: undefined }
  return (
    <div className="exam-edit">
      <div className="exam-fields">
        {field('题号', item.number, number => change({ number }), 40)}
        {field('学科', item.subject, subject => change({ subject, parent: undefined, gap: clearGapParent }), 80, materials.map(m => m.subject))}
        {field('学段', item.stage, stage => change({ stage }), 80, stages)}
        <label className="field">作答情况
          <select value={item.outcome} onChange={e => change({ outcome: e.target.value })}>
            {Object.entries(labels).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
          </select>
        </label>
      </div>
      <div>
        {field('知识点', item.topic, topic => change({ topic, parent: undefined }), 120, options)}
        {browse(item.topic, topic => ({ topic, parent: undefined }))}
      </div>
      {parentHint(item.topic, item.parent, () => change({ parent: undefined }))}
      {item.outcome === 'wrong' && (
        <div className="exam-fields two">
          <div>
            {field('待验证的前置知识（可选）', item.gap?.focus, focus => change({ gap: { ...clearGapParent, focus } }), 120, options)}
            {browse(item.gap?.focus, focus => ({ gap: { ...clearGapParent, focus } }))}
          </div>
          {field('前置学段', item.gap?.stage, stage => change({ gap: { ...item.gap, stage } }), 80, stages)}
        </div>
      )}
      {item.outcome === 'wrong' && parentHint(item.gap?.focus, item.gap?.parent, () => change({ gap: clearGapParent }))}
      <label className="field">作答或批改依据
        <textarea rows={2} value={item.evidence} maxLength={500} onChange={e => change({ evidence: e.target.value })} />
      </label>
      {item.outcome === 'wrong' && (
        <CauseFields cause={item.cause} value={item.attribution} onChange={attribution => change({ attribution })} />
      )}
      <button type="button" className="quiet" onClick={remove}><Trash2 />移除这题</button>
    </div>
  )
}

function ExamEditor({ pair, path, materials, spaceId, finish, close }) {
  const { exam } = pair
  const [title, setTitle] = useState(exam.title)
  const [day, setDay] = useState(date(exam.at))
  const [items, setItems] = useState(exam.items)
  const [selected, setSelected] = useState(-1)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save(confirmed) {
    if (busy) return
    const incomplete = items.findIndex(i => i.outcome === 'wrong' && i.attribution?.note && !i.attribution.codes.length)
    if (confirmed && incomplete >= 0) {
      setSelected(incomplete)
      setError('第 ' + items[incomplete].number + ' 题请为备注选择错因，或清空备注。')
      return
    }
    setError('')
    setBusy(true)
    const at = day === date(exam.at) ? exam.at : Date.parse(day + 'T00:00:00')
    try {
      const updated = await api(path, { requestId: pair.requestId, revision: exam.revision, title, at, items, confirmed }, 'PUT')
      finish(updated)
      close()
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }
  function add() {
    const { subject = '', stage = '' } = items.at(-1) || {}
    setItems([...items, { number: '', subject, stage, topic: '', outcome: 'unknown', evidence: '' }])
    setSelected(items.length)
  }
  function edit(i, changes) {
    const item = { ...items[i], ...changes }
    item.cause = examCause(exam.items, item)
    setItems(items.with(i, item))
  }

  return (
    <EditorModal wide title="核对考卷" onClose={busy ? undefined : close}
      hasChanges={() => title !== exam.title || day !== date(exam.at) || JSON.stringify(items) !== JSON.stringify(exam.items)}>
      <form className="exam-editor" inert={busy} onSubmit={e => { e.preventDefault(); save(true) }}>
        <div className="exam-fields two">
          <label className="field">试卷名称
            <input required maxLength={160} value={title} onChange={e => setTitle(e.target.value)} />
          </label>
          <label className="field">考试日期
            <input type="date" required max={date(Date.now())} value={day} onChange={e => setDay(e.target.value)} />
          </label>
        </div>
        <Attachments attachments={pair.attachments} />
        <small className="muted">点击题目可改正识别结果，或为错题记录错因。记录考卷不会自动采纳 AI 错因建议。「待核对」「尚未学」不计入薄弱点。</small>
        <ol>
          {items.map((item, i) => (
            <li key={i}>
              <button type="button" className="exam-item" aria-expanded={selected === i} onClick={() => setSelected(selected === i ? -1 : i)}>
                <span>{item.number || '题号'}</span>
                <strong>{item.topic || '填写知识点'}</strong>
                <span className={'exam-' + item.outcome}>{labels[item.outcome]}</span>
                {selected === i ? <ChevronDown /> : <Pencil />}
              </button>
              {selected === i ? (
                <ItemEditor item={item} materials={materials} spaceId={spaceId}
                  change={fields => edit(i, fields)}
                  remove={() => { setItems(items.filter((_, n) => n !== i)); setSelected(-1) }}
                />
              ) : (
                <div className="exam-detail">
                  <small>{[item.stage, item.subject || '未填学科'].filter(Boolean).join(' · ')}
                    {item.parent && ' · 建议归入 ' + item.parent}
                    {item.outcome === 'wrong' && item.gap?.focus && ' · 待验证 ' + [item.gap.stage, item.gap.parent && item.gap.parent + ' ›', item.gap.focus].filter(Boolean).join(' ')}
                  </small>
                  {item.evidence && <Rich text={item.evidence} />}
                  {item.outcome === 'wrong' && <CauseSummary cause={item.cause} value={item.attribution} />}
                </div>
              )}
            </li>
          ))}
        </ol>
        {items.length < 100 && <button type="button" className="link" onClick={add}><Plus />补录题目</button>}
        <footer>
          {error && <p role="alert" className="error">{error}</p>}
          <div className="row spread wrap">
            {exam.confirmed && <button type="button" className="quiet" onClick={() => save(false)}>撤回记录</button>}
            <button className="btn primary ml" disabled={!items.length}>
              {busy ? '正在保存…' : exam.confirmed ? '保存更改' : '确认记入学习地图'}
            </button>
          </div>
        </footer>
      </form>
    </EditorModal>
  )
}

export function Exam({ pair, path, materials, spaceId, finish, showMap, busy, openSetup, threadId }) {
  const [editing, setEditing] = useState(false)
  const { exam } = pair
  const wrong = exam.items.filter(i => i.outcome === 'wrong')
  function practice() {
    openSetup({
      worksheet: true, planning: true, subject: wrong[0].subject,
      examRef: { threadId, requestId: pair.requestId, revision: examSourceRevision(exam) },
      count: Math.min(12, Math.max(2, wrong.filter(i => i.subject === wrong[0].subject).length * 2)),
    })
  }
  const counts = Object.keys(labels)
    .map(name => [labels[name], exam.items.filter(i => i.outcome === name).length])
    .filter(([, n]) => n)
    .map(([label, n]) => label + ' ' + n)
  return (
    <section className="exam-result" aria-label="考卷记录">
      <div>
        <small><ClipboardCheck size={16} /> {exam.confirmed ? '已记入学习地图' : '待确认 · 未记入学习地图'}</small>
        <h3>{exam.title}</h3>
        <small>{counts.join(' · ')}</small>
      </div>
      <div className="row wrap">
        <button className={exam.confirmed ? 'btn' : 'btn primary'} disabled={busy} onClick={() => setEditing(true)}>
          {exam.confirmed ? '查看与修改' : '核对并记录'}
        </button>
        {exam.confirmed && <button className="link" onClick={showMap}>学习地图<ArrowUpRight /></button>}
        {exam.confirmed && wrong.length > 0 && (
          <button className="btn primary" disabled={busy} onClick={practice}>按错题出练习</button>
        )}
      </div>
      {editing && <ExamEditor {...{ pair, path, materials, spaceId, finish }} close={() => setEditing(false)} />}
    </section>
  )
}
