import { AIActivity } from './AIActivity'
import { lazy, Suspense, useState } from 'react'
import { ArrowRight, ChevronDown } from 'lucide-react'
import { examModes } from '../shared/examSources'
import { maxWorksheetCount } from '../shared/worksheet'
import { Rich } from './Rich'
import './planning.css'

const ExamSources = lazy(() => import('./ExamSources'))

const modeChoices = [
  ['single', '逐题练习', '即时批改，按作答调整下一题'],
  ['sheet', '整份练习', '首题生成后即可作答，交卷后统一批改'],
  ['plan', '深入规划', 'AI 可参考多份考卷和知识库，核对方案后再组卷'],
]

export function PlanningOptions({ config, spaceId, change, attachments }) {
  const mode = config.worksheet ? (config.planning ? 'plan' : 'sheet') : 'single'
  function select(next) {
    change({
      worksheet: next !== 'single',
      planning: next === 'plan',
      ...(next === 'sheet' && config.count > maxWorksheetCount && { count: maxWorksheetCount }),
    })
  }
  return (
    <>
      <div className="practice-mode" role="group" aria-label="练习模式">
        {modeChoices.filter(([id]) => id !== 'plan' || !config.catalogTopics).map(([id, label, title]) => (
          <label key={id} title={title}>
            <input type="radio" name="practiceMode" checked={mode === id} onChange={() => select(id)} />
            {label}
          </label>
        ))}
      </div>
      {mode === 'plan' && (config.followupOf
        ? <small className="muted">按刚批改的练习组卷，只参考需要补练或验证的题目。</small>
        : <Suspense fallback={<small className="muted">正在加载选卷工具…</small>}>
            <ExamSources {...{ config, change, spaceId, attachments }} />
          </Suspense>)}
    </>
  )
}

const outcomes = { wrong: '有误', correct: '答对', unknown: '待核对', verify: '待验证' }

function PaperReview({ paper, used, mode }) {
  const [open, setOpen] = useState(false)
  const groups = paper.sources || [paper]
  return (
    <details onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>{paper.title} · {mode && examModes[mode] + ' · '}已引用 {used.size} / {paper.items.length} 题</summary>
      {open && groups.map((source, index) => (
        <div key={index} className="review-paper">
          {paper.sources && <strong>卷{index + 1} · {source.title} · {new Date(source.at).toLocaleDateString('zh-CN')}</strong>}
          {!!source.attachments?.length && <small className="muted">
            随附原卷文件 · {source.attachments.map(f => f.name).join('、')}
          </small>}
          {paper.items.filter(i => !i.source || i.source === index + 1).map(i => (
            <div key={i.number}>
              第 {i.originalNumber || i.number} 题 · {i.topic} · {outcomes[i.outcome]}
              {!used.has(i.number) && <span className="muted"> · 未引用</span>}
              {i.evidence && <Rich text={i.evidence} />}
            </div>
          ))}
        </div>
      ))}
    </details>
  )
}

function GroupEvidence({ paper, evidence, change, expand }) {
  const [open, setOpen] = useState(false)
  return (
    <details className="group-evidence" onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>调整来源题目 · 已选 {evidence.length} 题</summary>
      {open && (
        <div>
          {paper.items.map(item => (
            <label key={item.number}>
              <input type="checkbox" checked={evidence.includes(item.number)}
                onChange={e => change(e.target.checked ? [...evidence, item.number] : evidence.filter(n => n !== item.number))} />
              {item.source ? item.number : '第 ' + item.number + ' 题'} · {item.topic} · {outcomes[item.outcome]}
            </label>
          ))}
        </div>
      )}
      <small className="muted">{expand ? '不选来源时，本组将作为拓展题。' : '本组至少要引用一道原题。'}调整后请核对考点和目标。</small>
    </details>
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
  const cited = config.materialIds.map(id => materials.find(m => m.id === id)?.title).filter(Boolean)
  const files = new Set([...config.attachments.map(f => f.id), ...(config.examSources?.flatMap(s => s.attachmentIds) || [])])
  const missingSource = paper && !config.examExpand && config.plan.some(g => !g.evidence.length)
  const valid = config.count <= maxWorksheetCount && config.plan.every(g => g.count > 0 && g.topic.trim() && g.goal.trim())
  return (
    <form className="stack setup-form plan-preview" onSubmit={submit} inert={busy}>
      {proposal.modified
        ? <details><summary>已修改方案 · 查看 AI 原建议</summary><Rich text={reply} /></details>
        : <Rich text={reply} />}
      {config.mix === 'combined' && <small>合成一题 · {config.topics.join('、')}</small>}
      {paper && <PaperReview {...{ paper, used }} mode={config.examMode} />}
      {paper && used.size < paper.items.length && <small className="muted">
        {paper.items.length - used.size} 道原题未引用，展开上方考卷查看。
      </small>}
      <div className="plan-groups">
        {config.plan.map((group, i) => (
          <details key={i}>
            <summary>
              <div>
                <strong>{[group.topic, ...(group.related || [])].join('、')}</strong>
                <small>{[group.kind, group.level, group.evidence.length
                  ? '源题 ' + group.evidence.join('、')
                  : paper && (config.examExpand ? '拓展题' : '请选择来源题目')].filter(Boolean).join(' · ')}</small>
              </div>
              <span>{group.count} 题</span><ChevronDown size={16} />
            </summary>
            <div className="pair">
              {[['topic', '考点'], ['count', '题量'], ['kind', '题型'], ['level', '难度']].map(([key, name]) => (
                <label key={key} className="field">{name}
                  {key === 'topic' && config.topics ?
                    <select disabled={config.mix === 'smart'} value={group.topic} onChange={e => update(i, { topic: e.target.value })}>
                      {config.topics.map(topic => <option key={topic}>{topic}</option>)}
                    </select> :
                    <input value={group[key] || ''} type={key === 'count' ? 'number' : 'text'}
                      readOnly={['combined', 'smart'].includes(config.mix) && ['count', 'kind'].includes(key)}
                      min={1} max={maxWorksheetCount} maxLength={120}
                      onChange={e => update(i, { [key]: key === 'count' ? +e.target.value : e.target.value })} />}
                </label>
              ))}
            </div>
            <label className="field">出题目标
              <textarea rows={3} value={group.goal} maxLength={4000}
                onChange={e => update(i, { goal: e.target.value })} />
            </label>
            {(config.examRef || config.examSources) && <GroupEvidence paper={paper} evidence={group.evidence} expand={config.examExpand}
              change={evidence => update(i, { evidence })} />}
          </details>
        ))}
      </div>
      {!!(cited.length || retrieval.sources.length || retrieval.queries.length || files.size) && (
        <details className="muted">
          <summary>检索与引用 · {cited.length} 份资料 · {files.size} 个附件</summary>
          {retrieval.queries.length > 0 && <p>补查词为「{retrieval.queries.join('、')}」。</p>}
          {retrieval.sources.length > 0 && <p>规划时提供了 {retrieval.sources.map(s => s.title).join('、')}。</p>}
          {cited.length > 0 && <p>组卷将附带 {cited.join('、')}。</p>}
        </details>
      )}
      {!valid && <span className="error">请填写各组考点、目标及题量，总题量最多 {maxWorksheetCount}。</span>}
      {missingSource && <span className="error">仅限所选题目时，每组至少要引用一道原题。</span>}
      {error && <span role="alert" className="error">{error}</span>}
      <footer className="setup-foot">
        <button type="button" className="link" disabled={busy} onClick={back}>返回修改要求</button>
        <button className="btn primary" disabled={busy || !valid || missingSource}>
          {busy ? <AIActivity>正在准备首题</AIActivity> : <>确认组卷 · {config.count} 题 <ArrowRight /></>}
        </button>
      </footer>
    </form>
  )
}
