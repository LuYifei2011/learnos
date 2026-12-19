import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, BookOpen, ChartNoAxesCombined, CheckCheck, ChevronRight, NotebookPen, NotebookTabs, Plus, Target, Timer } from 'lucide-react'
import { api } from './api'
import { Rich } from './Rich'
import { sessionName, sourceName, sessionProgress, studyDate, phaseLabels } from './ui'
import { SessionList } from './History'
import { isMistake } from '../shared/study'
import { bankExample } from '../shared/bankExample'
import { PathStats } from './LearningPath'
import { Roadmap } from './Roadmap'
import { StudyPlan, useStudyDay } from './StudyPlan'
import { topicsOf } from '../shared/topics'
import { mainGoal, repairGoal } from '../shared/adaptive'
import './report.css'

function topicGroups(materials) {
  const groups = new Map()
  for (const item of materials) {
    if (!item.question) continue
    const config = { subject: item.subject, topic: topicsOf(item)[0] || '', source: 'bank' }
    const id = JSON.stringify([config.subject, config.topic])
    if (!groups.has(id)) groups.set(id, { id, config, first: item, count: 0 })
    groups.get(id).count++
  }
  return [...groups.values()]
}

export function ExamplePreview({ example, navigate }) {
  const { subject, title, tags, question } = bankExample[0]
  return (
    <section className="example-preview">
      <div className="example-intro">
        <div className="row"><BookOpen size={18} />例题预览 · {subject} · {tags[0]}</div>
        <h2>{title}</h2>
        <Rich text={question.prompt} />
      </div>
      <Rich blocks={question.blocks} values={{}} />
      <div className="example-start">
        <div className="row wrap">
          <button className="btn primary" onClick={example}>试做一道例题<ArrowRight /></button>
          {navigate && (
            <button className="link" onClick={() => navigate('library')}>去知识库添加题目<ChevronRight /></button>
          )}
        </div>
        <small>无需 AI，提交后可查看解析。作答会保存到学习记录。</small>
      </div>
    </section>
  )
}

function FirstPractice({ space, practice, example, navigate }) {
  const [groups, setGroups] = useState(null)
  const [selected, setSelected] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    api('/spaces/' + space.id + '/materials')
      .then((items) => setGroups(topicGroups(items)))
      .catch((e) => setError(e.message))
  }, [space.id])

  if (error)
    return (
      <p role="alert" className="error">
        {error}
      </p>
    )
  if (!groups) return <p className="muted">正在读取题库…</p>
  if (!groups.length) return <ExamplePreview example={example} navigate={space.role === 'viewer' ? undefined : navigate} />

  const group = groups[selected]
  const { first } = group
  const { kind, level, prompt, blocks } = first.question
  const count = Math.min(10, group.count)
  return (
    <>
      <p className="report-intro">新建练习让 AI 选题或出题，也可直接从题库开始。</p>
      <section className="report-bank">
        <div className="report-topics">
          <h2>
            <BookOpen size={18} />
            题库练习
          </h2>
          {groups.length === 1 ? (
            <p className="report-topic">
              {sessionName(group)} · {group.count} 题
            </p>
          ) : (
            <>
              <div>
                {groups.map((g, i) => (
                  <button
                    key={g.id}
                    aria-pressed={i === selected}
                    title={sessionName(g)}
                    onClick={() => setSelected(i)}
                  >
                    <span>{sessionName(g)}</span>
                    <small>{g.count} 题</small>
                  </button>
                ))}
              </div>
              <select aria-label="练习内容" value={selected} onChange={(e) => setSelected(Number(e.target.value))}>
                {groups.map((g, i) => (
                  <option key={g.id} value={i}>
                    {sessionName(g)}（{g.count} 题）
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
        <div className="report-sample" key={first.id}>
          <div className="report-question">
            <small>{['第 1 题', kind, level].filter(Boolean).join(' · ')}</small>
            <h2>{first.title}</h2>
            <Rich text={prompt} />
          </div>
          {blocks?.length > 0 && (
            <div className="report-illustration">
              <Rich blocks={blocks} values={{}} />
            </div>
          )}
          <button className="btn primary" onClick={() => practice({ ...group.config, count }, first.id)}>
            开始练习 · {count} 题<ArrowRight />
          </button>
        </div>
      </section>
    </>
  )
}

export function ContinuePractice({ session, resume }) {
  const position = session.items.findIndex((i) => i.id === session.currentId)
  const { count: n, writing } = sessionProgress(session)
  const total = session.config.count
  const progress = session.progress
  const phase = progress?.next?.phase
  const value = phase === 'repair' ? progress.repairStreak : progress?.streak ?? n
  const goal = phase === 'repair' ? repairGoal : progress ? mainGoal : total
  return (
    <section className="report-continue">
      <div>
        <small>
          {sourceName(session.config)}{progress && ` · 已提交 ${n} 题，最多 ${total} 题`} · {studyDate.format(session.updatedAt)}
        </small>
        <h2>{sessionName(session)}</h2>
        <p>
          第 {position + 1} 题 · {session.items[position].title}
        </p>
      </div>
      <div className="report-progress">
        <span>
          {progress ? phaseLabels[phase] + ' · 连对 ' : writing ? '已作答 ' :
            session.submittedAt ? '已批改 ' : '已提交 '}{value} / {goal} 题
        </span>
        <progress value={value} max={goal} aria-label={progress ? '连续独立答对题数' : '练习进度'} />
      </div>
      <button className="btn primary" onClick={() => resume(session)}>
        {session.submittedAt ? '继续批改' : '继续练习'}
        <ArrowRight />
      </button>
    </section>
  )
}

function Week({ counts }) {
  const bars = Array.from({ length: 7 }, (_, i) => {
    const date = new Date()
    date.setDate(date.getDate() + i - 6)
    return {
      label: i === 6 ? '今天' : date.getMonth() + 1 + '/' + date.getDate(),
      count: counts.get(date.toDateString()) || 0,
    }
  })
  const max = Math.max(...bars.map((day) => day.count))
  if (!max) return null
  return (
    <div className="report-week">
      <h2>近 7 天提交 <b>{bars.reduce((total, d) => total + d.count, 0)}</b> 题</h2>
      <div className="report-bars">
        {bars.map((d) => (
          <div key={d.label} role="img" aria-label={d.label + '提交 ' + d.count + ' 题'}>
            {d.count > 0 && <strong>{d.count}</strong>}
            <i style={{ height: (d.count / max) * 30 }} />
            {d.label}
          </div>
        ))}
      </div>
    </div>
  )
}

function Statistics({ records, navigate }) {
  const done = records.filter(r => r.submittedAt != null)
  const counts = new Map()
  for (const r of done) {
    const date = new Date(r.submittedAt).toDateString()
    counts.set(date, (counts.get(date) || 0) + 1)
  }
  const submitted = counts.get(new Date().toDateString()) || 0
  const mistakes = records.filter(isMistake).length
  const checked = done.filter(r => !r.excluded && typeof r.result?.correct === 'boolean')
  const correct = checked.filter((r) => r.result.correct)
  const seconds = Math.floor(records.reduce((a, r) => a + r.elapsed, 0) / 1000)
  return (
    <section className="report-statistics" aria-label="练习统计">
      <div className="report-summary row spread wrap">
        <div className="row wrap">
          <h2>学习概况</h2>
          <small>今日提交 {submitted} 题</small>
        </div>
        <div className="row wrap">
          {mistakes > 0 && (
            <button className="link" onClick={() => navigate('mistakes')}>
              <NotebookTabs />错题本 · {mistakes} 题
            </button>
          )}
          <button className="link" onClick={() => navigate('trends')}>
            <ChartNoAxesCombined />趋势与周报<ChevronRight />
          </button>
        </div>
      </div>
      <div className="report-metrics">
        {[
          [NotebookPen, '累计提交', done.length, '题'],
          [
            Target,
            '已判题正确率',
            checked.length ? Math.round((correct.length * 100) / checked.length) + '%' : '—',
          ],
          [CheckCheck, '已掌握', done.filter((r) => !r.excluded && r.result?.mastery === 'mastered').length, '题'],
          [Timer, '累计作答', Math.floor(seconds / 60), '分 ' + (seconds % 60) + ' 秒'],
        ].map(([Icon, label, value, unit]) => (
          <div key={label}>
            <span>
              <Icon size={16} />
              {label}
            </span>
            <strong>{value}</strong> {unit}
          </div>
        ))}
      </div>
      <Week counts={counts} />
    </section>
  )
}

export function Report({
  space, sessions, practice, example, resume, retry, busy, setup, navigate, openSetup, exam, material,
  places, placeKey, mapRef, ready, configureAI, recall, openLessons, diagnose, returnGoal,
}) {
  const day = useStudyDay(space.id)
  const { plan } = day
  const active = sessions.find(s => !sessionProgress(s).complete)
  const activeTask = active && plan?.tasks.find(t => t.sessionId === active.id && t.completed < t.count)
  const showFirst = !sessions.length && (plan ? !plan.tasks.length && !plan.goals.some(g => g.days >= 0) &&
    !plan.lessons?.next && !plan.cards?.due && !plan.cards?.fresh : day.error)
  const recent = sessions.filter(s => s !== active)
  const records = useMemo(() => sessions.flatMap(session => session.items), [sessions])

  return (
    <div className="report">
      <div className="row spread">
        <h1>今天</h1>
        <button className="btn" onClick={setup}><Plus />新建练习</button>
      </div>
      {active && (plan || day.error) && !activeTask && <ContinuePractice session={active} resume={resume} />}
      <StudyPlan {...{ day, sessions, active, activeTask, ready, configureAI, busy, practice, resume, retry, recall,
        openLessons, diagnose, returnGoal }} />
      {showFirst && <FirstPractice {...{ space, practice, example, navigate }} />}
      {day.map && <Roadmap {...{ day, space, sessions, openSetup, openLessons, resume, exam, places, placeKey, mapRef }}
        material={id => material(id, day.reload)} />}
      {records.length > 0 && <Statistics {...{ records, navigate }} />}
      <PathStats sessions={sessions} />
      {recent.length > 0 && (
        <div>
          <div className="report-recent row spread">
            <h2>最近练习</h2>
            <button className="link" onClick={() => navigate('history')}>
              全部记录
              <ChevronRight />
            </button>
          </div>
          <SessionList sessions={recent.slice(0, 4)} resume={resume} />
        </div>
      )}
    </div>
  )
}
