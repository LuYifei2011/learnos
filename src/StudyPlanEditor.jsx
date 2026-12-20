import { useState } from 'react'
import { ChevronRight, Plus, Trash2 } from 'lucide-react'
import { EditorModal } from './ui'
import { requestId } from './api'
import { TopicChecklist } from './TopicChecklist'
import { isRestDay, shiftDate, weekStart } from '../shared/studyDays'
import './roadmap.css'
import './studyPlanEditor.css'

const newGoal = () => ({ id: requestId(), name: '', date: '', topicIds: [] })

// Resetting a level can leave an empty or reordered focus map.
function goalSnapshot(goals) {
  return JSON.stringify(goals.map(({ id, name, date, topicIds, focus }) =>
    [id, name, date, topicIds.map(key => [key, focus?.[key] ?? 0])]))
}

const dayTypes = { work: '工作日', rest: '非工作日' }

function DateExceptions({ today, calendar, overrides, update }) {
  const [date, setDate] = useState(today)
  const dates = Object.keys(overrides).filter(day => day >= today).sort()
  const entry = calendar.days[date]
  const noticeYear = entry?.noticeYear || date.slice(0, 4)
  const source = calendar.years[noticeYear]
  const rest = isRestDay(date, null, calendar.days)
  const alternate = rest ? 'work' : 'rest'
  const valid = date && date >= today && date <= '9999-12-31'
  function restore(day) {
    const next = { ...overrides }
    delete next[day]
    update(next)
  }
  return (
    <details className="plan-exceptions">
      <summary>节假日与调休{dates.length > 0 && ' · 手动调整 ' + dates.length + ' 天'}</summary>
      <div className="row wrap">
        <input type="date" aria-label="调休日期" min={today} max="9999-12-31" value={date}
          onChange={e => setDate(e.target.value)} />
        <button type="button" className="btn" disabled={!valid || !!overrides[date]}
          onClick={() => update({ ...overrides, [date]: alternate })}>
          {overrides[date] ? '已调整' : valid ? '设为' + dayTypes[alternate] : '选择日期'}
        </button>
      </div>
      {valid && <div className="plan-day-info" role="status">
        <div>{entry ? entry.name + (rest ? '放假' : '调休上班') : '按星期安排'} · {rest ? '非工作日' : '工作日'}
          {overrides[date] && '，已手动设为' + dayTypes[overrides[date]]}</div>
        <small>{source ? <>
          <a href={source.notice} target="_blank" rel="noreferrer">{noticeYear} 年国务院办公厅通知</a>
          {source.updatedAt ? ' · holiday-cn 同步于 ' + new Date(source.updatedAt).toLocaleDateString('zh-CN') : ' · 内置日历'}
        </> : '该年度暂无日历，暂按周一至周五工作、周末休息。'}</small>
      </div>}
      {dates.map(day => (
        <div className="row spread" key={day}>
          <span>{day} · {dayTypes[overrides[day]]}</span>
          <button type="button" className="link" aria-label={'恢复自动 ' + day}
            onClick={() => restore(day)}>恢复自动</button>
        </div>
      ))}
    </details>
  )
}

function goalError(goal, original, today) {
  if (!goal.name.trim() || !goal.date || !goal.topicIds.length) return '请填写考试名称、日期并至少选择一个知识点。'
  if (goal.topicIds.length > 3000) return '每场考试最多选择 3000 个知识点。'
  if (goal.date < today && goal.date !== original?.date) return '请选择今天或之后的考试日期。'
}

function usePlanHours(settings, nodes) {
  const [minutes, setMinutes] = useState(String(settings.minutes))
  const [weekend, setWeekend] = useState(String(settings.weekendMinutes))
  const [priority, setPriority] = useState(settings.priority)
  const subjects = new Set(nodes.map(n => n.subject).filter(Boolean))
  return {
    values: { minutes: Number(minutes), weekendMinutes: Number(weekend), priority },
    changed: minutes !== String(settings.minutes) || weekend !== String(settings.weekendMinutes) || priority !== settings.priority,
    fields: (
      <div className="plan-hours">
        <label className="field">工作日（分钟）
          <input type="number" inputMode="numeric" min="5" max="240" required value={minutes}
            onChange={e => setMinutes(e.target.value)} />
        </label>
        <label className="field">非工作日（分钟）
          <input type="number" inputMode="numeric" min="5" max="240" required value={weekend}
            onChange={e => setWeekend(e.target.value)} />
        </label>
        <label className="field">优先学科
          <select value={priority} onChange={e => setPriority(e.target.value)}>
            <option value="">不限学科</option>
            {priority && !subjects.has(priority) && <option value={priority}>{priority}（已失效）</option>}
            {[...subjects].map(s => <option key={s}>{s}</option>)}
          </select>
        </label>
      </div>
    ),
  }
}

export function WeekPlanEditor({ day, current = false, onClose }) {
  // Keep the week and version that were actually presented to the learner.
  const [{ plan, map }] = useState(day)
  const { today, settings, version, calendar } = plan
  const start = shiftDate(weekStart(today), current ? 0 : 7)
  const override = settings.weekOverrides[start]
  const hours = usePlanHours(override || settings, map.nodes.filter(n => n.planExcluded != null))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [restore, setRestore] = useState(false)
  const preview = restore ? settings : hours.values
  const days = Array.from('一二三四五六日', (label, i) => {
    const date = shiftDate(start, i)
    const rest = isRestDay(date, settings.dayOverrides, calendar.days)
    const value = rest ? preview.weekendMinutes : preview.minutes
    const minutes = date < today ? 0 : Number.isInteger(value) && value >= 5 && value <= 240 ? value : null
    return { label, date, rest, minutes }
  })
  const total = days.every(d => d.minutes != null) && days.reduce((sum, d) => sum + d.minutes, 0)
  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const week = { start, current, hours: restore ? null : hours.values }
      await day.update('/day', { version, week }, 'PUT')
      onClose()
    } catch (err) {
      setBusy(false)
      setError(err.message)
    }
  }
  return (
    <EditorModal title={current ? '调整本周计划' : '调整下周计划'} hasChanges={() => restore || hours.changed}
      onClose={busy ? undefined : onClose}>
      <form className="plan-editor" onSubmit={submit} onChange={() => setError('')}>
        <fieldset className="stack" disabled={busy}>
          <div className="row spread wrap">
            <strong>{start} 至 {days.at(-1).date}</strong>
            {!!override && <button type="button" className="link" onClick={() => setRestore(!restore)}>
              {restore ? '继续单独设置' : '恢复常规计划'}
            </button>}
          </div>
          {restore ? <p>保存后恢复常规计划，工作日 {settings.minutes} 分钟，非工作日 {settings.weekendMinutes} 分钟，
            {settings.priority ? settings.priority + '优先' : '不限学科'}。</p> : hours.fields}
          <small className="muted">仅在这一周生效，沿用假期、调休和考试范围。</small>
          <div className="plan-week">
            {days.map(({ label, date, rest, minutes }) =>
              <div key={date} data-rest={rest || undefined}>
                <span>周{label}</span>
                <span>{date.slice(5).replace('-', '/')}</span>
                <b>{minutes || '—'}</b>
                <span>{date < today ? '已过' : rest ? '休息' : '工作'}</span>
              </div>)}
          </div>
          <small className="muted">{total ? (current ? '从今天起' : '下周') + '可用 ' + total + ' 分钟，每天按当日学情安排任务。'
            : '学习时长需为 5–240 分钟的整数。'}</small>
        </fieldset>
        <div className="plan-editor-actions">
          {error && <p className="error" role="alert">{error}</p>}
          <div className="row spread">
            <small className="muted">{current ? '保存后重排今日任务，同考点练习仍计入进度。' : '不改变今天的任务和常规设置。'}</small>
            <button className="btn primary" type="submit" disabled={busy}>{busy ? '正在保存…' : '保存计划'}</button>
          </div>
        </div>
      </form>
    </EditorModal>
  )
}

export function StudyPlanEditor({ settings, nodes, today, calendar, save, onClose, initialGoalId }) {
  const hours = usePlanHours(settings, nodes)
  const [autoPlan, setAutoPlan] = useState(!!settings.autoPlan)
  const [dayOverrides, setDayOverrides] = useState(settings.dayOverrides)
  const addFirst = initialGoalId === 'new' && nodes.length > 0 && settings.goals.length < 12
  const [goals, setGoals] = useState(() => addFirst ? [newGoal(), ...settings.goals] : settings.goals)
  const [active, setActive] = useState(addFirst ? goals[0].id : initialGoalId)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const changed = () => autoPlan !== !!settings.autoPlan || hours.changed || JSON.stringify(dayOverrides) !== JSON.stringify(settings.dayOverrides) ||
    goalSnapshot(goals.filter(g => g.name || g.date || g.topicIds.length)) !== goalSnapshot(settings.goals)
  function add() {
    const goal = newGoal()
    setError('')
    setGoals([goal, ...goals])
    setActive(goal.id)
  }
  async function submit(e) {
    e.preventDefault()
    for (const goal of goals) {
      const message = goalError(goal, settings.goals.find(g => g.id === goal.id), today)
      if (message) {
        setActive(goal.id)
        setError(message)
        return
      }
    }
    setBusy(true)
    setError('')
    try {
      await save({
        ...hours.values, dayOverrides, autoPlan,
        goals: goals.map(g => ({ ...g, name: g.name.trim() })),
      })
    } catch (err) {
      setBusy(false)
      setError(err.message)
    }
  }
  return (
    <EditorModal title="学习计划设置" hasChanges={changed} onClose={busy ? undefined : onClose}>
      <form className="plan-editor" onSubmit={submit} onChange={() => setError('')}>
        <fieldset className="stack" disabled={busy}>
          {hours.fields}
          <label className="row">
            <input type="checkbox" checked={autoPlan} onChange={e => setAutoPlan(e.target.checked)} />
            每天首次打开「今天」时自动用 AI 规划
          </label>
          <small className="muted">开启后，本空间每天最多自动请求一次，发送候选学科和考点、错因类别、学习统计和考试进度，消耗 AI 额度。已开始学习时先预览。</small>
          {Object.keys(settings.weekOverrides).length > 0 &&
            <small className="muted">这里设置常规计划。已有单周安排时，当周优先采用单周设置。</small>}
          <small className="muted">自动识别中国大陆放假和调休安排。学校另有安排时，手动调整优先。</small>
          <DateExceptions key={today} today={today} calendar={calendar} overrides={dayOverrides} update={setDayOverrides} />
          <div className="row spread wrap">
            <strong>考试目标</strong>
            <button className="link" type="button" onClick={add} disabled={!nodes.length || goals.length >= 12}>
              <Plus />添加考试
            </button>
          </div>
          <small className="muted">{nodes.length ? '备考期间只练考试范围内的知识点，考试当天也算在内。' :
            '可以先设置每日时长。学习地图中有知识点后，即可选择考试范围。'}</small>
          {goals.length >= 12 && <small className="muted">最多保留 12 场考试，可先删除已结束的目标。</small>}
          {goals.map(goal => {
            const expanded = goal.id === active
            const update = patch => setGoals(goals.map(g => g === goal ? { ...g, ...patch } : g))
            const original = settings.goals.find(g => g.id === goal.id)
            return (
              <div key={goal.id} className="plan-goal-edit">
                <button className="row" type="button" aria-expanded={expanded}
                  onClick={() => setActive(expanded ? '' : goal.id)}>
                  <ChevronRight size={16} />
                  <span>{goal.name || '新考试'}</span>
                  <small>{goal.date && goal.date + ' · '}{goal.topicIds.length} 个考点</small>
                </button>
                {expanded && <div className="stack">
                  <div className="pair">
                    <label className="field">考试名称
                      <input value={goal.name} placeholder="例如期末考试" maxLength={60} required
                        onChange={e => update({ name: e.target.value })} />
                    </label>
                    <label className="field">考试日期
                      <input type="date" required value={goal.date} max="9999-12-31"
                        min={original?.date < today ? original.date : today}
                        onChange={e => update({ date: e.target.value })} />
                    </label>
                  </div>
                  <TopicChecklist nodes={nodes} topicIds={goal.topicIds}
                    focus={goal.focus} updateFocus={focus => update({ focus })}
                    update={topicIds => {
                      const selected = new Set(topicIds)
                      const focus = Object.fromEntries(Object.entries(goal.focus || {}).filter(([id]) => selected.has(id)))
                      update({ topicIds, focus })
                    }} />
                  <button type="button" className="link error" onClick={() => {
                    setError('')
                    setGoals(goals.filter(g => g !== goal))
                  }}>
                    <Trash2 />删除目标
                  </button>
                </div>}
              </div>
            )
          })}
        </fieldset>
        <div className="plan-editor-actions">
          {error && <p className="error" role="alert">{error}</p>}
          <div className="row spread">
            <small className="muted">保存后按当前学情重排今日任务，今天已做的同考点练习仍计入进度。</small>
            <button className="btn primary" type="submit" disabled={busy}>{busy ? '正在保存…' : '保存计划'}</button>
          </div>
        </div>
      </form>
    </EditorModal>
  )
}
