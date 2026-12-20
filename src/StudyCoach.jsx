import { useEffect, useRef, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { StudyStrategy } from './StudyStrategy'
import { Modal } from './ui'

export function StudyCoach({ day, ready, configureAI, busy }) {
  const { plan, update, reload } = day
  const { coach, today, version, settings, tasks } = plan
  const { applied, draft, adjustment } = coach
  const [strategy, setStrategy] = useState(false)
  const [open, setOpen] = useState(false)
  const [request, setRequest] = useState('')
  const [working, setWorking] = useState('')
  const [error, setError] = useState('')
  const tried = useRef(false)
  async function run(action) {
    setError('')
    setWorking(action)
    try {
      await update('/day/coach', { action, version, today, id: draft?.id, request: action === 'preview' ? request : '' })
      if (action === 'accept' || action === 'discard') {
        setOpen(false)
        setRequest('')
      }
    } catch (e) {
      setError(e.message)
      if (e.status === 409) reload()
    } finally {
      setWorking('')
    }
  }
  const automatic = ready && settings.autoPlan && !coach.attempted && !!(tasks.length || plan.cards?.due || plan.cards?.fresh || plan.lessons?.next)
  useEffect(() => {
    if (working) return
    if (coach.running) run('wait')
    else if (automatic && !tried.current) {
      tried.current = true
      run('auto')
    }
  }, [automatic, coach.running])
  const protectedTasks = tasks.filter(t => t.completed || t.sessionId || t.started)
  const warning = error && <small role="alert" className="error">{error}</small>
  return (
    <div className="day-coach">
      <div className="row spread wrap">
        <button type="button" className="link" disabled={busy || !!working} onClick={() => ready || draft ? setOpen(true) : configureAI()}>
          <Sparkles />{draft ? '查看 AI 方案' : applied ? '调整 AI 计划' : 'AI 学习规划'}
        </button>
        <button type="button" className="link" disabled={busy || !!working} onClick={() => setStrategy(true)}>四周规划与复盘</button>
        {working && <small role="status">正在规划，原任务仍可使用…</small>}
        {!working && applied && <small>今日上限 {applied.limit} 分钟</small>}
        {!working && !applied && settings.autoPlan && <small>{ready ? '已开启每日自动规划' : 'AI 未连接，沿用常规计划'}</small>}
      </div>
      {strategy && <StudyStrategy {...{ day, ready, configureAI }} close={() => setStrategy(false)} />}
      {coach.week && <p>本周目标 · {coach.week.goal}</p>}
      {applied && <p>{applied.summary}</p>}
      {adjustment && <div className="row wrap">
        <span>{adjustment}</span>
        <button className="link" disabled={!!working || busy} onClick={() => {
          if (!ready) return configureAI()
          setOpen(true)
          run('preview')
        }}>按进度重新规划</button>
      </div>}
      {!open && warning}
      {open && <Modal title="AI 学习规划" onClose={() => setOpen(false)}>
        <div className="coach-editor stack">
          {draft && <>
            <strong>今日方案 · 上限 {draft.limit} 分钟</strong>
            <p>{draft.summary}</p>
            {!!draft.reserved && <small>已用和保留任务共约 {draft.reserved} 分钟。{draft.reserved > draft.limit && '已超过今日上限，保留已有进度，不再新增任务。'}</small>}
            {!!protectedTasks.length && <small>保留已完成或已开始的 {protectedTasks.length} 项。其余任务按下方方案安排。</small>}
            {draft.tasks.map(t => <div className="coach-choice" key={t.key}>
              <strong>{t.subject && t.subject + ' · '}{t.topic}</strong>　{t.activity === 'lesson'
                ? t.category === 'retest' ? '课程复测' : t.lessonId ? '继续上课' : 'AI 新课'
                : t.count + (t.activity === 'cards' ? ' 张' : ' 题')} · 约 {t.minutes} 分钟
              <small>{t.why}</small>
            </div>)}
            {!draft.tasks.length && <small>今天不再追加其他任务。</small>}
            <div className="row wrap">
              <button className="btn primary" disabled={!!working || busy} onClick={() => run('accept')}>采用方案</button>
              <button className="btn" disabled={!!working} onClick={() => run('discard')}>保留原计划</button>
            </div>
          </>}
          <label className="field">今天有什么需求？（可选）
            <textarea rows={3} placeholder="例如，今天只有 20 分钟，优先复习物理" maxLength={500}
              value={request} onChange={e => setRequest(e.target.value)} />
          </label>
          <small>只调整今天，遵守可用时间和考试范围。会向 AI 发送需求、候选学科和考点、错因类别、学习统计和考试进度，消耗 AI 额度。可在「调整计划」开启每日自动规划。</small>
          {warning}
          <div className="row wrap">
            <button className={draft ? 'btn' : 'btn primary'} disabled={!!working || busy}
              onClick={() => run('preview')}><Sparkles />{working ? '正在规划…' : draft ? '重新生成' : '预览方案'}</button>
          </div>
        </div>
      </Modal>}
    </div>
  )
}
