import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight, ChartNoAxesCombined, ChevronLeft, ChevronRight, CircleHelp, Clock3, SlidersHorizontal, Sparkles,
} from 'lucide-react'
import { AIActivity } from './AIActivity'
import { PracticeSelection } from './PracticeSelection'
import { api } from './api'
import { statusLabels } from './TopicTree'
import { Modal, studyDate, time } from './ui'
import { shiftDate } from '../shared/studyDays'
import './studyTrends.css'

const groups = { independent: '独立新题', repeat: '原题重复', assisted: '使用助教', self: '自评' }
const metrics = { independent: '独立正确率', day: '隔日保持率', weekRetention: '隔周保持率', recurrence: '错题复发率' }
const charts = { ...metrics, count: '作答题量', elapsed: '作答用时' }
const dayNames = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
const percent = ({ hits, total }) => total ? Math.round(hits * 100 / total) + '%' : '—'
const dateLabel = date => Number(date.slice(5, 7)) + '/' + Number(date.slice(8))
const samples = {
  independent: r => r.group === 'independent' && r.correct !== null,
  day: r => r.retention === 'day',
  weekRetention: r => r.retention === 'week',
  recurrence: r => r.recurrence,
}

function duration(ms) {
  if (ms > 0 && ms < 1000) return '<1秒'
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return seconds + '秒'
  return Math.round(seconds / 6) / 10 + '分'
}

function WeekFilter({ data, load, disabled }) {
  const { week, currentWeek, earliestWeek, subjects, subject } = data
  const start = earliestWeek < week ? earliestWeek : week
  const options = useMemo(() => {
    const list = []
    for (let date = currentWeek; date >= start; date = shiftDate(date, -7)) {
      const end = shiftDate(date, 6)
      const label = date.slice(0, 4) + '/' + dateLabel(date) + ' – ' + dateLabel(end)
      list.push(<option value={date} key={date}>{date === currentWeek && '本周 · '}{label}</option>)
    }
    return list
  }, [currentWeek, start])
  return (
    <div className="trend-filter row wrap">
      <div className="row">
        <button className="iconBtn" aria-label="上一周" disabled={disabled || week <= earliestWeek}
          onClick={() => load(shiftDate(week, -7), subject)}><ChevronLeft /></button>
        <select aria-label="周报日期" disabled={disabled} value={week}
          onChange={e => load(e.target.value, subject)}>{options}</select>
        <button className="iconBtn" aria-label="下一周" disabled={disabled || week === currentWeek}
          onClick={() => load(shiftDate(week, 7), subject)}><ChevronRight /></button>
      </div>
      <select aria-label="周报学科" disabled={disabled} value={subject} onChange={e => load(week, e.target.value)}>
        <option value="">全部学科</option>
        {subject && !subjects.includes(subject) && <option>{subject}</option>}
        {subjects.map(s => <option key={s}>{s}</option>)}
      </select>
      {week !== currentWeek && <button className="link" disabled={disabled} onClick={() => load(currentWeek, subject)}>回到本周</button>}
    </div>
  )
}

function Measures({ current, previous, inspect }) {
  return (
    <section className="trend-measures" aria-label="与前一周对比">
      {Object.entries(metrics).map(([key, label]) => {
        const rate = current[key]
        const prior = previous[key]
        return (
          <button key={key} disabled={!rate.total} onClick={() => inspect(label, samples[key])}>
            <span>{label}{!!rate.total && <ChevronRight size={16} />}</span>
            <div><strong>{percent(rate)}</strong>
              <small>{rate.total ? (key === 'recurrence' ? '再错 ' : '答对 ') + rate.hits + '/' + rate.total : '暂无样本'}</small>
            </div>
            <small>前一周 {prior.total ? percent(prior) + ' · ' + prior.hits + '/' + prior.total : '—'}</small>
          </button>
        )
      })}
    </section>
  )
}

function Bars({ rows, max, select }) {
  return (
    <div className="trend-bars">
      {rows.map(({ label, value, text, sample, active, disabled, title }, index) =>
        <button key={index} disabled={disabled} aria-label={title} title={title}
          aria-current={active || undefined} onClick={() => select(index)}>
          <span>{text}</span>
          <span className="trend-bar"><i style={{ height: (max ? value * 100 / max : 0) + '%' }} /></span>
          <b>{label}</b>
          <small>{sample}</small>
        </button>
      )}
    </div>
  )
}

function WeekBars({ data, metric, load }) {
  const { weeks, week, earliestWeek, subject } = data
  const ratios = metric in metrics || metric === 'recall'
  const label = metric === 'recall' ? '卡片自评记住了' : charts[metric]
  const weekly = weeks.map(w => {
    const rate = w[metric]
    const text = ratios ? percent(rate) : metric === 'count' ? w.count + '题' : duration(w.elapsed)
    const sample = ratios ? rate.total ? rate.hits + '/' + rate.total : '' :
      metric === 'count' ? duration(w.elapsed) : w.count + '题'
    return {
      value: ratios ? rate.total ? rate.hits / rate.total : 0 : rate, text, label: dateLabel(w.week),
      sample, active: w.week === week, disabled: w.week === week || w.week < earliestWeek,
      title: w.week + ' 起 · ' + label + ' ' + text + ' ' + sample,
    }
  })
  return <Bars rows={weekly} max={ratios ? 1 : Math.max(...weekly.map(w => w.value))}
    select={i => load(weeks[i].week, subject)} />
}

function Charts({ data, metric, choose, load, inspect }) {
  const { weeks, days, today } = data
  const current = weeks.at(-1)
  const daily = days.map((d, i) => ({
    value: d.elapsed, label: dayNames[i], text: d.count ? duration(d.elapsed) : '—',
    sample: d.date > today ? '' : d.count + '题',
    active: d.date === today, disabled: !d.count,
    title: dateLabel(d.date) + ' · ' + d.count + ' 题 · ' + duration(d.elapsed),
  }))
  return (
    <div className="trend-columns trend-charts">
      <section>
        <div className="row spread wrap">
          <h2 className="row"><ChartNoAxesCombined size={19} />六周趋势</h2>
          <select aria-label="趋势指标" value={metric} onChange={e => choose(e.target.value)}>
            {Object.entries(charts).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </div>
        <WeekBars {...{ data, metric, load }} />
      </section>
      <section>
        <div className="row spread wrap">
          <h2 className="row"><Clock3 size={19} />每日用时</h2>
          <small>学习 {current.activeDays} 天 · {current.count} 题 · 共 {duration(current.elapsed)}</small>
        </div>
        <Bars rows={daily} max={Math.max(...daily.map(d => d.value))}
          select={i => inspect(dateLabel(days[i].date), r => r.date === days[i].date)} />
      </section>
    </div>
  )
}

function Rate({ rate }) {
  return <span>{percent(rate)}{!!rate.total && <small>{rate.hits}/{rate.total}</small>}</span>
}

function Recall({ data, current, previous, load }) {
  const { total, hits, hard, again } = current.recall
  return (
    <div className="trend-columns">
      <section>
        <div className="row spread wrap">
          <h2>主动回忆与综合应用</h2>
          <small>每张卡每天只计首次自评</small>
        </div>
        <div className="trend-table">
          <small><span>学习方式</span><span>所选周</span><span>前一周</span></small>
          <div><span>卡片 · 记住了</span><Rate rate={current.recall} /><Rate rate={previous.recall} /></div>
          <div><span>独立新题 · 答对</span><Rate rate={current.independent} /><Rate rate={previous.independent} /></div>
        </div>
        {!!total && <small className="trend-recall">所选周 · 记住了 {hits} 次，模糊 {hard} 次，忘了 {again} 次</small>}
      </section>
      <section>
        <div className="row spread wrap">
          <h2 className="row"><ChartNoAxesCombined size={19} />六周回忆趋势</h2>
          <small>自评「记住了」的比例</small>
        </div>
        <WeekBars {...{ data, load }} metric="recall" />
      </section>
    </div>
  )
}

function Results({ current, previous, inspect }) {
  return (
    <section>
      <div className="row spread wrap">
        <h2>作答方式</h2>
        {!!current.count && <button className="link" onClick={() => inspect('全部作答')}>回看 {current.count} 题<ChevronRight /></button>}
      </div>
      <div className="trend-table">
        <small><span>方式 · 题量</span><span>所选周正确率</span><span>前一周</span></small>
        {Object.entries(groups).map(([key, label]) =>
          <button key={key} disabled={!current[key].count} onClick={() => inspect(label, r => r.group === key)}>
            <span>{label} · {current[key].count}</span>
            <Rate rate={current[key]} />
            <Rate rate={previous[key]} />
            {!!current[key].count && <ChevronRight size={16} />}
          </button>
        )}
      </div>
    </section>
  )
}

function MoreRows({ rows, render }) {
  const [limit, setLimit] = useState(5)
  return (
    <>
      {rows.slice(0, limit).map(render)}
      {rows.length > limit && <button className="link" onClick={() => setLimit(limit + 20)}>查看更多（剩余 {rows.length - limit}）</button>}
    </>
  )
}

function Changes({ changes, previous, openEvidence, openSetup }) {
  const [selecting, setSelecting] = useState(false)
  const count = previous.transitions.reduce((sum, t) => sum + t.count, 0)
  const items = changes.filter(c => c.practiceStatus).map(({ subject, topic, to, practiceStatus, evidence }) => ({
    subject, topic,
    detail: (to !== practiceStatus ? '所选周' + statusLabels[to] + ' · ' : '') + '当前' + statusLabels[practiceStatus],
    onEvidence: () => { setSelecting(false); openEvidence(evidence) },
  }))
  function practice(config) {
    setSelecting(false)
    openSetup({ ...config, request: '换用不同情境的新题检验所选知识点，题面不提示解法。' })
  }
  return (
    <section>
      <div className="row spread wrap">
        <h2>掌握状态变化</h2>
        {!!items.length && <button className="link" aria-haspopup="dialog" onClick={() => setSelecting(true)}>
          补练薄弱考点 · {items.length}<ChevronRight />
        </button>}
      </div>
      <small>{changes.length} 个考点 · 前一周 {count} 个 · 含已确认考卷</small>
      {!changes.length && <p className="muted">这一周没有考点的掌握状态发生变化。</p>}
      <MoreRows rows={changes} render={({ subject, topic, from, to, evidence }, i) =>
        <button key={i} className="trend-source" onClick={() => openEvidence(evidence)}>
          <span>{[subject, topic].filter(Boolean).join(' · ')}
            <small>{evidence.title}{evidence.kind === 'exam' && ' · 题号 ' + evidence.number}</small>
          </span>
          <span className="row">{statusLabels[from]}<ArrowRight size={14} />
            <b data-to={to}>{statusLabels[to]}</b>
          </span>
          <ChevronRight size={16} />
        </button>
      } />
      {selecting && <Modal title="周报补练" onClose={() => setSelecting(false)}>
        <div className="stack">
          <small>所选周转为待巩固或待验证、目前仍需补练的考点。多选时优先练习当前待巩固的考点。</small>
          <PracticeSelection items={items} mix="weak" action="设置补练" onConfirm={practice}
            countFor={n => Math.min(100, n * 2 + 1)} />
        </div>
      </Modal>}
    </section>
  )
}

function Pace({ kinds, inspect }) {
  return (
    <section>
      <div className="row spread wrap">
        <h2>同类题平均用时</h2>
        <small>仅统计独立新题</small>
      </div>
      {!kinds.length && <p className="muted">完成独立新题后，可以按学科和题型比较用时。</p>}
      {!!kinds.length && <div className="trend-table">
        <small><span>学科 · 题型</span><span>所选周</span><span>前一周</span></small>
        <MoreRows rows={kinds} render={({ subject, kind, count, elapsed, previousElapsed, previousCount }, i) => {
          const label = [subject, kind].filter(Boolean).join(' · ') || '未分类'
          return (
            <button key={i} disabled={!count}
              onClick={() => inspect(label, r => r.group === 'independent' && r.subject === subject && r.kind === kind)}>
              <span>{label}</span>
              <span>{count ? duration(elapsed / count) : '—'}{!!count && <small>{count} 题</small>}</span>
              <span>{previousCount ? duration(previousElapsed / previousCount) : '—'}{!!previousCount && <small>{previousCount} 题</small>}</span>
              {!!count && <ChevronRight size={16} />}
            </button>
          )
        }} />
      </div>}
    </section>
  )
}

function Evidence({ detail, close, openEvidence }) {
  const { label, rows } = detail
  function open({ sessionId, position }) {
    close()
    openEvidence({ kind: 'practice', sessionId, position })
  }
  return (
    <Modal title={label + ' · 作答依据（' + rows.length + '）'} onClose={close}>
      <div className="trend-evidence">
        <MoreRows rows={rows} render={(r, i) =>
          <div key={i}>
            <button className="trend-source" onClick={() => open(r)}>
              <span>{r.title}
                <small>{[r.subject, r.topic, groups[r.group], time(r.elapsed)].filter(Boolean).join(' · ')}</small>
                <small>{studyDate.format(r.at)}</small>
              </span>
              {r.correct === null ? <span className="muted">待判断</span>
                : r.correct ? <span className="mastered">答对</span> : <span className="error">有误</span>}
              <ChevronRight size={16} />
            </button>
            {r.previous && <button className="link" onClick={() => open(r.previous)}>
              上次{r.previous.correct ? '答对' : '答错'} · {r.previous.date} · {r.previous.title}<ChevronRight />
            </button>}
          </div>
        } />
      </div>
    </Modal>
  )
}

function Definitions({ close }) {
  return (
    <Modal title="统计说明" onClose={close}>
      <div className="trend-help stack">
        <p>以设备时区的周一到周日为一周，按提交日统计当时的作答用时。当前周只统计到现在。跳过、未批改和纠错时排除的作答不计入。</p>
        <p><b>独立正确率</b>　同一学科第一次做的题，排除使用助教和自评后按答案和推导判断对错。不确定或超时也计入。无法判断对错的题只计题量和用时。</p>
        <p><b>作答方式</b>　按使用助教、自评、原题重复、独立新题的顺序分组，每次作答只算一组。对照题量和样本数一起看，小样本的百分比波动较大。</p>
        <p><b>隔日、隔周保持率</b>　同一主考点上次独立新题答对后，间隔 1–6 天或至少 7 天再做独立新题的答对比例。</p>
        <p><b>错题复发率</b>　同一主考点上次独立新题答错后，再做独立新题时又出错的比例。</p>
        <p><b>主动回忆</b>　每张卡每天只取首次自评，按当时的学科统计「记住了」的比例。卡片自评单独统计，不影响练习正确率和学习地图。</p>
        <p><b>掌握状态变化</b>　按学习地图规则比较周初和周末的状态，包含已确认的考卷。</p>
      </div>
    </Modal>
  )
}

function Summary({ ready, configureAI, path, data, busy }) {
  const [summary, setSummary] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  async function summarize() {
    if (!ready) return configureAI()
    setPending(true)
    setError('')
    setSummary('')
    try {
      const { week, subject, timeZone } = data
      const result = await api(path + '/summary', { week, subject, timeZone })
      setSummary(result.summary)
    } catch (e) {
      setError(e.message)
    } finally {
      setPending(false)
    }
  }
  return (
    <section className="trend-summary">
      <div className="row spread wrap">
        <div>
          <h2 className="row"><Sparkles size={18} />AI 周报总结</h2>
          <small>仅向 OpenAI 发送所选周及前一周的练习和地图汇总统计，不含卡片、原题、作答和考点名称。</small>
        </div>
        <button className="btn" disabled={busy || pending} onClick={summarize}>
          {pending ? <AIActivity>正在总结</AIActivity> : !ready ? '连接 AI' : summary ? '重新总结' : '生成 AI 总结'}
        </button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {summary && <p role="status">{summary}</p>}
    </section>
  )
}

export function StudyTrends({ spaceId, ready, configureAI, openEvidence, openSetup, adjustPlan, busy, places, placeKey }) {
  const [place] = useState(() => places.get(placeKey) || {})
  const [metric, setMetric] = useState(place.metric || 'independent')
  const [data, setData] = useState()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [detail, setDetail] = useState()
  const path = '/study/' + spaceId + '/trends'
  async function load(week, subject) {
    setLoading(true)
    setError('')
    try {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
      const next = await api(path, { timeZone, week, subject })
      Object.assign(place, { week: next.week === next.currentWeek ? undefined : next.week, subject })
      places.set(placeKey, place)
      setData({ ...next, timeZone })
    } catch (e) {
      setError({ message: e.message, week, subject })
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { load(place.week, place.subject || '') }, [path])
  function inspect(label, keep) {
    setDetail({ label, rows: keep ? data.records.filter(keep) : data.records })
  }
  const current = data?.weeks.at(-1)
  const previous = data?.weeks.at(-2)
  const practice = data?.weeks.some(w => w.count)
  const recall = data?.weeks.some(w => w.recall?.total)
  const compare = !!(current?.count || previous?.count)
  const close = () => setDetail(null)
  return (
    <div className="study-trends">
      <div className="row spread wrap">
        <h1>学习趋势与周报</h1>
        <button className="btn" disabled={busy} onClick={adjustPlan}><SlidersHorizontal />调整下周计划</button>
      </div>
      {error && <div role="alert" className="row wrap">
        <span className="error">{error.message}</span>
        <button className="link" onClick={() => load(error.week, error.subject)}>重新加载</button>
      </div>}
      {loading && !data && <p className="muted" role="status">正在读取学习趋势…</p>}
      {data && <>
        <div className="row spread wrap trend-tools">
          <WeekFilter {...{ data, load }} disabled={busy || loading} />
          <button className="link" onClick={() => setDetail('help')}><CircleHelp />统计说明</button>
        </div>
        <div className="trend-report" aria-busy={loading} inert={busy || loading} key={data.week + data.subject}>
          {!current.count && !current.recall?.total && <section className="trend-empty" role="status">
            <ChartNoAxesCombined size={28} />
            <div>
              <h2>所选周还没有可统计的练习</h2>
              <p>完成一次练习并批改后，就能查看正确率、用时和作答依据。隔天做同一考点的新题，还能了解记住了多少。</p>
            </div>
          </section>}
          {compare && <Measures {...{ current, previous, inspect }} />}
          {practice && <Charts {...{ data, metric, load, inspect }} choose={key => { place.metric = key; setMetric(key) }} />}
          {recall && <Recall {...{ data, current, previous, load }} />}
          {!!(current.count || data.changes.length) && <Summary {...{ ready, configureAI, path, data, busy }} />}
          {(compare || data.changes.length > 0 || previous.transitions.length > 0) && <div className="trend-columns">
            {compare && <div>
              <Results {...{ current, previous, inspect }} />
              <Pace kinds={data.kinds} inspect={inspect} />
            </div>}
            <Changes changes={data.changes} {...{ previous, openEvidence, openSetup }} />
          </div>}
        </div>
      </>}
      {detail === 'help' ? <Definitions close={close} /> : detail && <Evidence {...{ detail, close, openEvidence }} />}
    </div>
  )
}
