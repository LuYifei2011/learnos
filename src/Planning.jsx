import { useEffect, useState } from 'react'
import { ArrowRight, ChevronDown } from 'lucide-react'
import { api } from './api'
import { Rich } from './Rich'
import './planning.css'

const modeChoices = [
  ['single', '逐题练习', '即时批改，按作答调整下一题'],
  ['sheet', '整份练习', '首题生成后即可作答，交卷后统一批改'],
  ['plan', '深入规划', 'AI 可补查知识库、分析错题，核对方案后再组卷'],
]

function ExamSource({ config, spaceId, change }) {
  const [exams, setExams] = useState()
  const [error, setError] = useState('')
  useEffect(() => {
    api('/planning/' + spaceId + '/exams').then(setExams, e => setError(e.message))
  }, [spaceId])
  const key = ref => ref ? JSON.stringify([ref.threadId, ref.requestId, ref.revision]) : ''
  const value = key(config.examRef)
  const stale = value && exams && !exams.some(e => key(e.ref) === value)
  if (error) return <span role="alert" className="error">{error}</span>
  return (
    <label className="field">
      考卷错题
      <select value={value} onChange={e => {
        const exam = exams?.find(i => key(i.ref) === e.target.value)
        change({ examRef: exam?.ref, ...(exam?.subjects.length === 1 && { subject: exam.subjects[0] }) })
      }}>
        <option value="">{exams?.length === 0 ? '暂无已确认的错题，可直接上传试卷' : '不附加考卷记录'}</option>
        {stale && <option value={value}>考卷已修改或撤回，请重新选择</option>}
        {exams?.map(e => (
          <option key={key(e.ref)} value={key(e.ref)}>
            {e.title} · {new Date(e.at).toLocaleDateString('zh-CN')} · {e.wrong} 道错题
          </option>
        ))}
      </select>
    </label>
  )
}

export function PlanningOptions({ config, spaceId, change }) {
  const mode = config.worksheet ? (config.planning ? 'plan' : 'sheet') : 'single'
  function select(next) {
    change({
      worksheet: next !== 'single',
      planning: next === 'plan',
      count: next === 'single' ? config.count : Math.min(20, config.count),
    })
  }
  return (
    <>
      <div className="practice-mode" role="group" aria-label="练习模式">
        {modeChoices.map(([id, label, title]) => (
          <label key={id} title={title}>
            <input type="radio" name="practiceMode" checked={mode === id} onChange={() => select(id)} />
            {label}
          </label>
        ))}
      </div>
      {mode === 'plan' && (config.followupOf
        ? <small className="muted">按刚批改的练习组卷，只参考需要补练或验证的题目。</small>
        : <ExamSource {...{ config, change, spaceId }} />)}
    </>
  )
}

export function PlanPreview({ proposal, setProposal, submit, busy, error, back, materials }) {
  const { config, reply, paper, retrieval } = proposal
  function update(i, patch) {
    const plan = config.plan.with(i, { ...config.plan[i], ...patch })
    const count = plan.reduce((total, g) => total + g.count, 0)
    setProposal({ ...proposal, modified: true, config: { ...config, plan, count } })
  }
  const used = new Set(config.plan.flatMap(g => g.evidence))
  const omitted = paper?.items.filter(i => !used.has(i.number)) || []
  const cited = config.materialIds.map(id => materials.find(m => m.id === id)?.title).filter(Boolean)
  const valid = config.count <= 20 && config.plan.every(g => g.count > 0 && g.topic.trim() && g.goal.trim())
  return (
    <form className="stack setup-form plan-preview" onSubmit={submit} inert={busy}>
      {proposal.modified
        ? <details><summary>已修改方案 · 查看 AI 原建议</summary><Rich text={reply} /></details>
        : <Rich text={reply} />}
      {paper && (
        <details>
          <summary>{paper.title} · 来源题目 {used.size} / {paper.items.length}</summary>
          {paper.items.map(i => (
            <div key={i.number}>
              <strong>第 {i.number} 题 · {i.topic}</strong>
              <Rich text={i.evidence} />
            </div>
          ))}
        </details>
      )}
      {!!omitted.length && <span className="muted">本次未覆盖原卷第 {omitted.map(i => i.number).join('、')} 题</span>}
      <div className="plan-groups">
        {config.plan.map((group, i) => (
          <details key={i}>
            <summary>
              <div>
                <strong>{group.topic}</strong>
                <small>{[group.kind, group.level, group.evidence.length > 0 &&
                  '原卷第 ' + group.evidence.join('、') + ' 题'].filter(Boolean).join(' · ')}</small>
              </div>
              <span>{group.count} 题</span><ChevronDown size={16} />
            </summary>
            <div className="pair">
              {[['topic', '考点'], ['count', '题量'], ['kind', '题型'], ['level', '难度']].map(([key, name]) => (
                <label key={key} className="field">{name}
                  <input value={group[key] || ''} type={key === 'count' ? 'number' : 'text'}
                    min={1} max={20} maxLength={120}
                    onChange={e => update(i, { [key]: key === 'count' ? +e.target.value : e.target.value })} />
                </label>
              ))}
            </div>
            <label className="field">出题目标
              <textarea rows={3} value={group.goal} maxLength={4000}
                onChange={e => update(i, { goal: e.target.value })} />
            </label>
          </details>
        ))}
      </div>
      {!!(cited.length || retrieval.sources.length || retrieval.queries.length || config.attachments.length) && (
        <details className="muted">
          <summary>检索与引用 · {cited.length} 份资料 · {config.attachments.length} 个附件</summary>
          {retrieval.queries.length > 0 && <p>补查词为「{retrieval.queries.join('、')}」。</p>}
          {retrieval.sources.length > 0 && <p>规划时提供了 {retrieval.sources.map(s => s.title).join('、')}。</p>}
          {cited.length > 0 && <p>组卷将附带 {cited.join('、')}。</p>}
        </details>
      )}
      {!valid && <span className="error">请填写各组考点、目标及题量，总题量最多 20。</span>}
      {error && <span role="alert" className="error">{error}</span>}
      <footer className="setup-foot">
        <button type="button" className="link" disabled={busy} onClick={back}>返回修改要求</button>
        <button className="btn primary" disabled={busy || !valid}>
          {busy ? '正在准备首题…' : '确认组卷 · ' + config.count + ' 题'} <ArrowRight />
        </button>
      </footer>
    </form>
  )
}
