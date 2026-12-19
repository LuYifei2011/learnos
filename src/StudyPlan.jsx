import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, CalendarDays, CheckCircle2, ChevronDown, ChevronRight, Plus, SlidersHorizontal, Target } from 'lucide-react'
import { api } from './api'
import { isRestDay, shiftDate, weekStart } from '../shared/studyDays'
import { sessionProgress } from './ui'
import { StudyPlanEditor, WeekPlanEditor } from './StudyPlanEditor'
import './studyPlan.css'

const labels = {
  mistake: '错题补练', verify: '疑点验证', review: '到期复习', unseen: '基础摸底', challenge: '进阶挑战',
}

// A plan, its exam summary and the visible learning map share one snapshot.
export function useStudyDay(spaceId) {
  const [data, setData] = useState({})
  const [error, setError] = useState('')
  const serial = useRef(0)
  async function update(path, body, method = 'POST') {
    const id = ++serial.current
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    const result = await api('/roadmap/' + spaceId + path, { ...body, timeZone }, method)
    if (id === serial.current) {
      setData(result)
      setError('')
    }
    return result
  }
  function reload() {
    setError('')
    update('/day').catch(e => setError(e.message))
  }
  useEffect(() => {
    const cards = data.plan?.cards
    if (!spaceId || !cards?.retryAt) return
    const timer = setTimeout(reload, cards.retryAt - cards.now + 100)
    return () => clearTimeout(timer)
  }, [spaceId, data.plan?.cards])
  useEffect(() => {
    if (!spaceId) return
    reload()
    let date = new Date().toDateString()
    function checkDay() {
      const current = new Date().toDateString()
      if (!document.hidden && current !== date) {
        date = current
        reload()
      }
    }
    const timer = setInterval(checkDay, 30000)
    document.addEventListener('visibilitychange', checkDay)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', checkDay)
    }
  }, [spaceId])
  return { ...data, error, reload, update }
}

function ExamGoal({ goal, edit, nodes }) {
  const { name, date, phase, total, covered, weak, steady, days, excluded, missing } = goal
  const [expanded, setExpanded] = useState(false)
  const scope = expanded && new Set(goal.topicIds)
  const gaps = expanded && nodes.filter(n => !n.excluded && !n.planCovered && scope.has(n.id))
  return (
    <div className="day-exam">
      <button type="button" onClick={edit}>
        <strong>{name}</strong>
        <span>{days ? '还有 ' + days + ' 天' : '今天考试'}<ChevronRight size={16} /></span>
      </button>
      <small>{date} · {phase}</small>
      {!!total && <div className="report-progress">
        <progress value={covered} max={total} aria-label={name + '范围覆盖率'} />
        <div className="row spread wrap">
          <span>已覆盖 {covered} / {total} 个考点</span>
          <b>{Math.round(covered / total * 100)}%</b>
        </div>
        <small>待巩固 {weak} · 近期稳定 {steady}</small>
        {total > covered && <details onToggle={e => setExpanded(e.currentTarget.open)}>
          <summary>未覆盖 {total - covered} 个 · 摸底约 {goal.diagnosticMinutes} 分钟</summary>
          <small>按每个考点先做一道题估算，含已排入今日计划的考点。</small>
          {expanded && <ul>{gaps.map(n => <li key={n.id}>{n.subject} · {n.topic}</li>)}</ul>}
        </details>}
      </div>}
      {!!(excluded || missing) && <small>
        {[excluded && excluded + ' 个未学', missing && missing + ' 个已失效'].filter(Boolean).join('、')}，暂不安排
      </small>}
    </div>
  )
}

function taskAction(task, { ready, configureAI, practice, retry, resume, sessions }) {
  const { subject, topic, request, completed, count, bankCount, last, retryId } = task
  if (completed === count) return { text: '回看', click: () => resume({ id: last.sessionId }, last.position) }
  const active = sessions.find(s => s.id === task.sessionId && !sessionProgress(s).complete)
  if (active) return { text: '继续练习', click: () => resume(active) }
  const remaining = count - completed
  if (ready) return {
    text: 'AI 出题',
    click: () => practice({ source: 'generate', subject, topic, count: remaining, request }, undefined, task.key),
  }
  if (retryId) return { text: '重练原题', click: () => retry([retryId], task.key) }
  if (bankCount) return {
    text: '题库练习',
    click: () => practice({ source: 'bank', subject, topic, count: Math.min(bankCount, remaining),
      primaryOnly: true, localGrading: true }, undefined, task.key),
  }
  return { text: '连接 AI', click: configureAI }
}

function TaskList({ tasks, exams, busy, ...actions }) {
  const [expanded, setExpanded] = useState(false)
  const next = tasks.find(t => t.completed < t.count)
  const finished = tasks.filter(t => t.completed === t.count).sort((a, b) => b.last.at - a.last.at)
  const upcoming = tasks.filter(t => t.completed < t.count)
  const preview = [...finished.slice(0, Math.max(1, 3 - upcoming.length)), ...upcoming].slice(0, 3)
  return (
    <div className="day-tasks">
      {(expanded || tasks.length <= 3 ? tasks : preview).map(task => {
        const { id, subject, topic, category, reason, count, completed, minutes, goalIds } = task
        const done = completed === count
        const { text, click } = taskAction(task, actions)
        const target = exams.length > 1 && exams.find(g => g.id === goalIds[0])
        return (
          <div className="day-task" key={id} data-done={done || undefined}>
            {done ? <CheckCircle2 aria-label="已完成" size={20} /> : <span>{tasks.indexOf(task) + 1}</span>}
            <div>
              <strong>{subject} · {topic}</strong>
              <small>{labels[category]} · {completed > 0 && completed + '/'}{count} 题 · 约 {minutes} 分钟
                {target && ' · ' + target.name}</small>
              {!done && !completed && category !== 'unseen' && <small>{reason}</small>}
            </div>
            <button type="button" className={task === next ? 'btn primary' : 'link'}
              onClick={click} disabled={busy} aria-label={text + ' · ' + topic}>
              {text}{done ? <ChevronRight /> : <ArrowRight />}
            </button>
          </div>
        )
      })}
      {tasks.length > 3 && <button className="link day-expand" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? '收起' : '全部 ' + tasks.length + ' 项'}<ChevronDown />
      </button>}
    </div>
  )
}

export function StudyPlan({ day, recall, openLessons, ...actions }) {
  const { plan, map, error, reload, update } = day
  const [editor, setEditor] = useState(null)
  const nodes = useMemo(() => map?.nodes.filter(n => n.planExcluded != null)
    .map(n => n.excluded === n.planExcluded ? n : { ...n, excluded: n.planExcluded }), [map])
  const warning = error && <div className="row wrap" role="alert">
    <span className="error">{error}</span>
    <button className="link" onClick={reload}>重新加载计划和地图</button>
  </div>
  if (!plan) return warning || <p className="muted">正在读取今日计划和学习地图…</p>
  const { settings, tasks, today, calendar, cards, lessons } = plan
  const monday = weekStart(today)
  const rest = isRestDay(today, settings.dayOverrides, calendar.days)
  const holiday = calendar.days[today]
  const source = settings.dayOverrides[today] ? '手动调整' : holiday && holiday.name + (rest ? '放假' : '调休上班')
  const exams = plan.goals.filter(g => g.days >= 0)
    .map(g => ({ ...settings.goals.find(s => s.id === g.id), ...g })).sort((a, b) => a.days - b.days)
  const done = tasks.filter(t => t.completed === t.count).length
  const minutes = tasks.reduce((sum, t) => sum + t.minutes, 0)
  function edit(initialGoalId) {
    setEditor({ initialGoalId, version: plan.version, settings })
  }
  async function save(next) {
    await update('/day', { settings: next, version: editor.version }, 'PUT')
    setEditor(null)
  }
  return (
    <section className="study-day" aria-label="每日学习计划">
      {warning}
      <div className="day-head row spread wrap">
        <div className="row wrap">
          <h2 className="row"><CalendarDays size={19} />今日计划</h2>
          <small>{source && source + ' · '}{rest ? '非工作日' : '工作日'} · 可用 {plan.minutes} 分钟</small>
          {tasks.length > 0 && <small>{done === tasks.length ? '练习已完成' : '已完成 ' + done + ' / ' + tasks.length + ' 项'} · 预计 {minutes} 分钟</small>}
        </div>
        <div className="row wrap">
          {settings.weekOverrides[monday] && <button type="button" className="link" onClick={() => setEditor({ week: 'current' })}>
            本周单独安排<ChevronRight />
          </button>}
          {settings.weekOverrides[shiftDate(monday, 7)] && <button type="button" className="link" onClick={() => setEditor({ week: 'next' })}>
            下周单独安排<ChevronRight />
          </button>}
          {!!nodes.length && settings.goals.length < 12 &&
            <button type="button" className="link" onClick={() => edit('new')}><Plus />添加考试</button>}
          <button type="button" className="link" onClick={() => edit('')}><SlidersHorizontal />调整计划</button>
        </div>
      </div>
      <div className="day-content">
        {!!exams.length && <aside>
          <h3 className="row"><Target size={17} />考试目标</h3>
          {exams.map(goal => <ExamGoal key={goal.id} goal={goal} nodes={nodes} edit={() => edit(goal.id)} />)}
        </aside>}
        {tasks.length ? <TaskList key={today} {...{ tasks, exams, ...actions }} /> :
          <p className="day-empty">{exams.length ? '考试范围内暂无可练考点，请检查考试范围和未学标记。'
            : nodes.length ? '暂无可安排的练习，请检查学习地图中的未学标记。'
              : '导入带知识点的资料或完成练习后，即可自动安排每日任务，也可以按考试范围备考。'}</p>}
      </div>
      {lessons && <div className="day-cards row spread wrap">
        <div className="row wrap">
          <strong>AI 新课</strong>
          {lessons.next && <span>{lessons.next.subject} · {lessons.next.topic}</span>}
          {!!lessons.due && <small>到期复测 {lessons.due} 节</small>}
          {!!lessons.active && <small>在学 {lessons.active} 节</small>}
          {lessons.nextDate && <small>下次复测 {lessons.nextDate}</small>}
        </div>
        <button className="link" onClick={() => openLessons(lessons.next && { id: lessons.next.id })}>
          {lessons.due ? '去复测' : lessons.active ? '继续上课' : '查看课程'}<ChevronRight />
        </button>
      </div>}
      {cards && <div className="day-cards row spread wrap">
        <div className="row wrap">
          <strong>主动回忆</strong>
          <small>到期 {cards.due} · 新卡 {cards.fresh} · 已自评 {cards.reviewed} 张</small>
          {cards.retryAt && <small>下次重试 {new Date(cards.retryAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</small>}
        </div>
        {!!(cards.due || cards.fresh) && <button className="link" onClick={recall}>开始回忆<ChevronRight /></button>}
      </div>}
      {editor?.week ? <WeekPlanEditor day={day} current={editor.week === 'current'} onClose={() => setEditor(null)} /> :
        editor && <StudyPlanEditor {...editor} {...{ nodes, today, calendar, save }} onClose={() => setEditor(null)} />}
    </section>
  )
}
