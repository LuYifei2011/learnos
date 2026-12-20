import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, CalendarDays, CheckCircle2, ChevronDown, ChevronRight, Plus, SlidersHorizontal, Target } from 'lucide-react'
import { api } from './api'
import { isRestDay, shiftDate, weekStart } from '../shared/studyDays'
import { Modal, sessionProgress } from './ui'
import { PracticeSelection } from './PracticeSelection'
import { CombinedKind } from './TopicInput'
import { combinedLimit } from '../shared/topics'
import { focusLabels, FocusSummary } from './TopicChecklist'
import { StudyPlanEditor, WeekPlanEditor } from './StudyPlanEditor'
import { StudyCoach } from './StudyCoach'
import './studyPlan.css'

const labels = {
  teach: 'AI 新课', continue: '继续上课', retest: '课程复测', recall: '卡片回忆',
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

function ExamGoal({ goal, edit, nodes, returning, select, sessions, resume, busy, active }) {
  const { name, date, phase, total, covered, weak, steady, days, excluded, missing } = goal
  const [expanded, setExpanded] = useState(returning)
  const heading = useRef()
  const open = sessions.find(s => s.diagnosticGoalId === goal.id && !sessionProgress(s).complete)
  const scope = expanded && new Set(goal.topicIds)
  const gaps = expanded && nodes.filter(n => !n.excluded && n.planCovered === false && scope.has(n.id))
    .sort((a, b) => (goal.focus?.[b.id] || 0) - (goal.focus?.[a.id] || 0))
  useEffect(() => {
    if (returning) heading.current.scrollIntoView({ block: 'center' })
  }, [returning])
  return (
    <div className="day-exam">
      <button type="button" onClick={edit} ref={heading}>
        <strong>{name}</strong>
        <span>{days ? '还有 ' + days + ' 天' : '今天考试'}<ChevronRight size={16} /></span>
      </button>
      <small>{date} · {phase}</small>
      <FocusSummary focus={goal.focus} />
      {!!total && <div className="report-progress">
        <progress value={covered} max={total} aria-label={name + '范围覆盖率'} />
        <div className="row spread wrap">
          <span>已覆盖 {covered} / {total} 个考点</span>
          <b>{Math.round(covered / total * 100)}%</b>
        </div>
        <small>待巩固 {weak} · 近期稳定 {steady}</small>
        {open && open !== active && <button className="link" disabled={busy} onClick={() => resume(open)}>
          继续{open.config.subject}摸底 · {sessionProgress(open).count} / {open.config.count} 题<ChevronRight />
        </button>}
        {total === covered && <small className="mastered">已覆盖全部可练考点</small>}
        {total > covered && <details open={expanded} onToggle={e => setExpanded(e.currentTarget.open)}>
          <summary>未覆盖 {total - covered} 个 · 摸底约 {goal.diagnosticMinutes} 分钟</summary>
          <small>按逐点练习估时，同科考点也可智能分组。</small>
          {expanded && <>
            <button type="button" className="link" disabled={busy} aria-haspopup="dialog"
              onClick={() => select({ goal, gaps })}>按学科摸底<ArrowRight /></button>
            <ul>{gaps.slice(0, 8).map(n => <li key={n.id}>
              {goal.focus?.[n.id] && <span data-focus={goal.focus[n.id]}>{focusLabels[goal.focus[n.id]]} · </span>}
              {n.subject} · {n.topic}
            </li>)}</ul>
            {gaps.length > 8 && <button type="button" className="link" disabled={busy}
              onClick={() => select({ goal, gaps })}>查看全部 {gaps.length} 个考点<ChevronRight /></button>}
          </>}
        </details>}
      </div>}
      {!!(excluded || missing) && <small>
        {[excluded && excluded + ' 个未学', missing && missing + ' 个已失效'].filter(Boolean).join('、')}，暂不安排
      </small>}
    </div>
  )
}

function DayPractice({ goal, gaps, tasks, close, diagnose, practice, busy, ready, configureAI, reload }) {
  const [error, setError] = useState()
  const [mix, setMix] = useState(goal ? 'balanced' : 'smart')
  const [chosen, setChosen] = useState('')
  const [count, setCount] = useState(null)
  const smart = mix === 'smart'
  const combined = mix === 'combined'
  const kind = chosen || (combined ? '单选题' : '')
  const items = goal ? gaps.map(({ id, subject, topic, books, chapters }) => ({
    id, subject, topic, detail: [focusLabels[goal.focus?.[id]], chapters[0] || books[0]].filter(Boolean).join(' · '),
  })) : tasks.map(({ key, subject, topic, category, count, completed, minutes }) => ({
    taskKey: key, subject, topic, minutes: minutes * (count - completed) / count, detail: labels[category] + ' · 还剩 ' + (count - completed) + ' 题',
  }))
  function start(config, selected) {
    setError(null)
    if (!ready) {
      close()
      configureAI()
      return
    }
    if (smart && count !== null && (!Number.isInteger(count) || count < 1 || count > 100))
      return setError(new Error('题量可留空，或填写 1–100 的整数。'))
    if (goal) {
      const options = smart ? { mix, kind, count } : combined ? { combinedKind: kind } : {}
      diagnose(goal.id, selected.map(r => r.id), setError, options)
    } else {
      const minutes = Math.ceil(selected.reduce((sum, r) => sum + r.minutes, 0))
      const request = '今日所选任务预计还可用 ' + minutes + ' 分钟，优先节省时间。'
      practice({ ...config, kind, count: smart ? count : 1, request }, undefined, selected.map(r => r.taskKey), setError)
    }
  }
  return (
    <Modal title={goal ? '考试摸底' : '合并今日练习'} onClose={busy ? undefined : close}>
      <div className="stack day-diagnostic" inert={busy}>
        {goal && <strong>{goal.name}</strong>}
        <div className="segment" role="group" aria-label={goal ? '摸底方式' : '合并方式'}>
          {Object.entries({ ...(goal && { balanced: '逐点练习' }), smart: '智能综合', combined: '合成一题' })
            .map(([key, name]) => <button key={key} type="button" aria-pressed={mix === key}
              className={mix === key ? 'current' : ''} onClick={() => { setMix(key); setError(null) }}>{name}</button>)}
        </div>
        {smart || combined ? <>
          <p>{smart ? 'AI 按关联性分组，能一起考的放在同一题，其余单独考。' :
            '选同科 2–' + combinedLimit + ' 个相关考点，全部放在一道题里。'}大题按小问批改，各考点按作答计进度。</p>
          <div className="pair">
            <CombinedKind kind={kind} change={setChosen} automatic={smart} />
            {smart && <label className="field">题量（可留空）
              <input type="number" inputMode="numeric" min="1" max="100" placeholder="自动" value={count ?? ''}
                onChange={e => setCount(e.target.value === '' ? null : e.target.valueAsNumber)} />
            </label>}
          </div>
        </> : <p>仅列出未覆盖的可练考点。每点一道 AI 新题，逐题生成。答错也计入覆盖，掌握情况另行统计。</p>}
        <PracticeSelection items={items} action={!ready ? '连接 AI' : goal ? '开始摸底' : 'AI 出题'} onConfirm={start}
          {...(smart || combined ? { mix, minSelected: 2, maxSelected: combined ? combinedLimit : 100,
            estimate: () => combined ? '共 1 道' + kind : count == null ? 'AI 自动安排题量' : '共 ' + count + ' 题' } :
            { countFor: n => n, estimate: n => n + ' 题 · 约 ' + Math.round(goal.diagnosticMinutes * n / gaps.length) + ' 分钟' })} />
        {error && <div role="alert" className="row wrap">
          <span className="error">{error.message}</span>
          {error.status === 409 && <button className="link" onClick={() => { close(); reload() }}>刷新考试范围</button>}
        </div>}
      </div>
    </Modal>
  )
}

function taskAction(task, { ready, configureAI, practice, retry, resume, sessions, recall, openLessons }) {
  const { subject, topic, request, completed, count, bankCount, last, retryId } = task
  if (task.activity === 'lesson') {
    const text = completed ? '回看' : task.category === 'retest' ? '去复测' : task.lessonId ? '继续上课' : '开始新课'
    return { text, click: () => openLessons(task.lessonId ? { id: task.lessonId } : { subject, topic }) }
  }
  if (task.activity === 'cards') return completed === count
    ? { text: '查看卡片', click: () => recall(false) }
    : { text: '开始回忆', click: () => recall(task.remainingIds) }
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

function TaskList({ tasks, exams, busy, active, activeTask, ...actions }) {
  const [expanded, setExpanded] = useState(false)
  const next = active ? activeTask : tasks.find(t => t.completed < t.count)
  const finished = tasks.filter(t => t.completed === t.count).sort((a, b) => (b.last?.at || 0) - (a.last?.at || 0))
  const upcoming = tasks.filter(t => t.completed < t.count)
  // An in-progress task takes the place of the separate resume card. Keep it
  // within the preview even if the assigned order would put it below the fold.
  const ordered = activeTask ? [activeTask, ...tasks.filter(t => t !== activeTask)] : tasks
  const preview = activeTask ? ordered.slice(0, 3) :
    [...finished.slice(0, Math.max(1, 3 - upcoming.length)), ...upcoming].slice(0, 3)
  return (
    <div className="day-tasks">
      {(expanded || tasks.length <= 3 ? ordered : preview).map(task => {
        const { id, subject, topic, category, reason, count, completed, minutes, goalIds } = task
        const done = completed === count
        const { text, click } = taskAction(task, actions)
        const target = exams.length > 1 && exams.find(g => g.id === goalIds[0])
        return (
          <div className="day-task" key={id} data-done={done || undefined}>
            {done ? <CheckCircle2 aria-label="已完成" size={20} /> : <span>{ordered.indexOf(task) + 1}</span>}
            <div>
              <strong>{subject && subject + ' · '}{topic}</strong>
              <small>{task.focus && <span data-focus={task.focus}>{focusLabels[task.focus]} · </span>}
                {labels[category]} · {task.activity !== 'lesson' && <>{completed > 0 && completed + '/'}{count}
                  {task.activity === 'cards' ? ' 张' : ' 题'} · </>}约 {minutes} 分钟
                {task.samples && ' · 据最近 ' + task.samples + ' 题估算'}
                {target && ' · ' + target.name}</small>
              {!done && (task.why || (!completed && category !== 'unseen')) && <small>{task.why || reason}</small>}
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

export function StudyPlan({ day, recall, openLessons, diagnose, returnGoal, ...actions }) {
  const { plan, map, error, reload, update } = day
  const [editor, setEditor] = useState(null)
  const [selection, setSelection] = useState(null)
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
  const ongoing = new Set(actions.sessions.filter(s => !sessionProgress(s).complete).map(s => s.id))
  const pending = tasks.filter(t => !t.activity && t.completed < t.count && !ongoing.has(t.sessionId))
  const combinable = pending.filter(t => pending.some(other => other !== t && other.subject === t.subject))
  const plannedCards = tasks.some(t => t.activity === 'cards')
  const plannedLessons = tasks.some(t => t.activity === 'lesson')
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
          <small>{source && source + ' · '}{rest ? '非工作日' : '工作日'} · {plan.coach?.applied ? '常规' : '可用'} {plan.minutes} 分钟</small>
          {tasks.length > 0 && <small>{done === tasks.length ? '今日任务已完成' : '已完成 ' + done + ' / ' + tasks.length + ' 项'} · 预计 {minutes} 分钟</small>}
        </div>
        <div className="row wrap">
          {!!combinable.length && <button type="button" className="link" disabled={actions.busy}
            aria-haspopup="dialog" onClick={() => setSelection({ tasks: combinable })}>合并练习<ArrowRight /></button>}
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
      {plan.coach && <StudyCoach key={today} day={day} {...actions} />}
      {(tasks.length > 0 || exams.length > 0 || nodes.length > 0) && <div className="day-content">
        {!!exams.length && <aside>
          <h3 className="row"><Target size={17} />考试目标</h3>
          {exams.map(goal => <ExamGoal key={goal.id} goal={goal} nodes={nodes} edit={() => edit(goal.id)}
            returning={goal.id === returnGoal} select={setSelection} {...actions} />)}
        </aside>}
        {tasks.length ? <TaskList key={today} {...{ tasks, exams, openLessons, recall, ...actions }} /> :
          <p className="day-empty">{exams.length ? '考试范围内暂无可练考点，请检查考试范围和未学标记。'
            : '暂无可安排的练习，请检查学习地图中的未学标记。'}</p>}
      </div>}
      {lessons && <div className="day-cards row spread wrap">
        <div className="row wrap">
          <strong>{plannedLessons ? '全部课程' : 'AI 新课'}</strong>
          {!plannedLessons && lessons.next && <span>{lessons.next.subject} · {lessons.next.topic}</span>}
          {!!lessons.due && <small>到期复测 {lessons.due} 节</small>}
          {!!lessons.active && <small>在学 {lessons.active} 节</small>}
          {lessons.nextDate && <small>下次复测 {lessons.nextDate}</small>}
        </div>
        <button className="link" onClick={() => openLessons(plannedLessons ? undefined : lessons.next && { id: lessons.next.id })}>
          {plannedLessons ? '查看课程' : lessons.due ? '去复测' : lessons.active ? '继续上课' : '查看课程'}<ChevronRight />
        </button>
      </div>}
      {cards && <div className="day-cards row spread wrap">
        <div className="row wrap">
          <strong>{plannedCards ? '全部记忆卡片' : '记忆卡片'}</strong>
          <small>到期 {cards.due} · 新卡 {cards.fresh} · 已自评 {cards.reviewed} 张</small>
          {cards.retryAt && <small>下次重试 {new Date(cards.retryAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</small>}
        </div>
        {!!(cards.due || cards.fresh) && <button className="link" onClick={() => recall()}>{plannedCards ? '回忆全部待学卡' : '开始回忆'}<ChevronRight /></button>}
      </div>}
      {selection && <DayPractice {...selection} {...actions} {...{ diagnose, reload }} close={() => setSelection(null)} />}
      {editor?.week ? <WeekPlanEditor day={day} current={editor.week === 'current'} onClose={() => setEditor(null)} /> :
        editor && <StudyPlanEditor {...editor} {...{ nodes, today, calendar, save }} onClose={() => setEditor(null)} />}
    </section>
  )
}
