import { useEffect, useState } from 'react'
import { ArrowRight, BookOpen, CheckCheck, ChevronRight, NotebookPen, Plus, Target, Timer } from 'lucide-react'
import { api } from './api'
import { Rich } from './Rich'
import { time, sessionName, sourceLabels, masteryLabels, adaptiveEndLabel, phaseLabels } from './ui'
import { PathStats } from './LearningPath'
import { Roadmap } from './Roadmap'
import { topicsOf } from '../shared/topics'
import { mainGoal, repairGoal } from '../shared/adaptive'
import './report.css'

const submitted = (session) => session.items.filter((i) => i.result).length
const inWorksheet = session => session.config.worksheet && !session.submittedAt
const progressCount = session => inWorksheet(session) ? session.items.filter(i => i.answered).length : submitted(session)
const ongoing = (session) => session.progress ? !session.progress.done : submitted(session) < session.config.count
const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short', hour12: false })
const sourceName = config => config.example ? '例题练习' : config.followupOf ? '补偿练习' : config.examRef ? '考卷错题练习' :
  config.worksheet ? '整份练习' : sourceLabels[config.source]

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
  if (!groups.length)
    return (
      <section className="report-empty">
        <BookOpen />
        <div>
          <h2>当前空间还没有练习题</h2>
          <p>先试一道二次函数例题，无需连接 AI。作答会保存到你的学习记录。</p>
          <div className="row wrap example-actions">
            <button className="btn" onClick={example}>试做一道例题<ArrowRight /></button>
            {space.role !== 'viewer' && (
              <button className="link" onClick={() => navigate('library')}>去知识库添加题目</button>
            )}
          </div>
        </div>
      </section>
    )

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
          <button className="btn" onClick={() => practice({ ...group.config, count }, first.id)}>
            开始练习 · {count} 题<ArrowRight />
          </button>
        </div>
      </section>
    </>
  )
}

function ContinuePractice({ session, resume }) {
  const position = session.items.findIndex((i) => i.id === session.currentId)
  const n = progressCount(session)
  const total = session.config.count
  const progress = session.progress
  const phase = progress?.next?.phase
  const value = phase === 'repair' ? progress.repairStreak : progress?.streak ?? n
  const goal = phase === 'repair' ? repairGoal : progress ? mainGoal : total
  return (
    <section className="report-continue">
      <div>
        <small>
          {sourceName(session.config)}{progress && ` · 已提交 ${n} 题，最多 ${total} 题`} · {dateFormat.format(session.updatedAt)}
        </small>
        <h2>{sessionName(session)}</h2>
        <p>
          第 {position + 1} 题 · {session.items[position].title}
        </p>
      </div>
      <div className="report-progress">
        <span>
          {progress ? phaseLabels[phase] + ' · 连对 ' : inWorksheet(session) ? '已作答 ' :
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

function Week({ done }) {
  const counts = new Map()
  for (const r of done) {
    const date = new Date(r.submittedAt).toDateString()
    counts.set(date, (counts.get(date) || 0) + 1)
  }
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
    <div>
      <h2>近 7 天提交题量</h2>
      <div className="report-bars">
        {bars.map((d) => (
          <div key={d.label} aria-label={d.label + '提交 ' + d.count + ' 题'}>
            {d.count > 0 && <strong>{d.count}</strong>}
            <i style={{ height: (d.count / max) * 88 }} />
            {d.label}
          </div>
        ))}
      </div>
    </div>
  )
}

function Statistics({ records, sessions }) {
  const done = records.filter((r) => r.result)
  const checked = done.filter((r) => r.result.correct !== null)
  const correct = checked.filter((r) => r.result.correct)
  const seconds = Math.floor(records.reduce((a, r) => a + r.elapsed, 0) / 1000)
  return (
    <section className="report-statistics" aria-label="练习统计">
      <div className="report-metrics">
        {[
          [NotebookPen, '已提交', done.length, '题'],
          [
            Target,
            '已判题正确率',
            checked.length ? Math.round((correct.length * 100) / checked.length) + '%' : '—',
          ],
          [CheckCheck, '已掌握', done.filter((r) => r.result.mastery === 'mastered').length, '题'],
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
      <div className="report-charts">
        <Week done={done} />
        <PathStats sessions={sessions} />
      </div>
    </section>
  )
}

function SessionList({ sessions, resume }) {
  return (
    <section className="report-list">
      {sessions.map((p) => {
        const n = progressCount(p)
        const complete = !ongoing(p)
        return (
          <button key={p.id} onClick={() => resume(p)}>
            <div>
              <strong>{sessionName(p)}</strong>
              <small>
                {sourceName(p.config)}{p.progress && ' · 自动题量'} · {dateFormat.format(p.updatedAt)}
              </small>
            </div>
            <span className={complete ? (p.progress?.reason === 'limit' ? 'review' : 'muted') : 'blue'}>
              {adaptiveEndLabel(p) || (complete ? '已完成' : p.submittedAt ? '批改未完成' : '进行中')}
              <small>
                {p.progress
                  ? (complete ? `共 ${n} 题` : `已交 ${n} 题 · 最多 ${p.config.count} 题`)
                  : `${n} / ${p.config.count} 题`}
              </small>
            </span>
            <ChevronRight />
          </button>
        )
      })}
    </section>
  )
}

function History({ records, sessions, resume }) {
  const [filter, setFilter] = useState('')
  if (!sessions.length)
    return (
      <section className="report-empty">
        <NotebookPen />
        <div>
          <h2>还没有练习记录</h2>
          <p>开始练习后，可以在这里继续作答或回顾批改与草稿。</p>
        </div>
      </section>
    )
  const filters = { '': '全部练习', open: '未提交', flag: '已标记', uncertain: '不确定', ...masteryLabels }
  const visible = records.filter((r) =>
    filter === 'flag' || filter === 'uncertain'
      ? r[filter]
      : filter === 'open'
        ? !r.result
        : r.result?.mastery === filter
  )
  return (
    <>
      <div className="report-filters" aria-label="筛选记录">
        {Object.entries(filters).map(([key, label]) => (
          <button key={key} aria-pressed={key === filter} onClick={() => setFilter(key)}>
            {label}
          </button>
        ))}
      </div>
      {!filter ? (
        <SessionList sessions={sessions} resume={resume} />
      ) : (
        <section className="report-list">
          {visible.map((r) => (
            <button key={r.id} onClick={() => resume(r.session, r.position)}>
              <div>
                <strong>{r.title}</strong>
                <small>
                  {sessionName(r.session)} · 第 {r.position + 1} 题 · {r.path && phaseLabels[r.path.phase] + ' · '}{time(r.elapsed)}
                </small>
              </div>
              <span className={r.result?.mastery}>{masteryLabels[r.result?.mastery] || '未提交'}</span>
              <ChevronRight />
            </button>
          ))}
          {!visible.length && <p className="report-empty muted">暂无{filters[filter]}的题目</p>}
        </section>
      )}
    </>
  )
}

export function Report({ page, space, sessions, practice, example, resume, setup, navigate, openSetup, exam, material, places, placeKey }) {
  const overview = page === 'dashboard'
  const active = overview && sessions.find(ongoing)
  const recent = sessions.filter((s) => s !== active)
  const records = sessions.flatMap((session) =>
    session.items.map((item, position) => ({ ...item, session, position }))
  )
  return (
    <div className="report">
      <div className="row spread">
        <h1>{overview ? '学习概览' : '学习记录'}</h1>
        <button className={active ? 'btn' : 'btn primary'} onClick={setup}>
          <Plus />
          新建练习
        </button>
      </div>
      {!overview && <History records={records} sessions={sessions} resume={resume} />}
      {active && <ContinuePractice session={active} resume={resume} />}
      {overview && <Roadmap {...{ space, sessions, openSetup, resume, exam, material, places, placeKey }} />}
      {overview && !sessions.length && <FirstPractice {...{ space, practice, example, navigate }} />}
      {overview && records.length > 0 && <Statistics records={records} sessions={sessions} />}
      {overview && recent.length > 0 && (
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
