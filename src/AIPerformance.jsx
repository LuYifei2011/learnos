import { useEffect, useState } from 'react'
import { Activity, ChevronDown, RefreshCw } from 'lucide-react'
import { aiTasks } from '../shared/aiTasks'
import { api } from './api'

const tasks = { ...aiTasks, image: '图片生成', other: '其他调用' }
const speeds = { default: '标准', priority: '快速 (priority)', fast: '快速 (fast)' }
const count = n => n.toLocaleString('zh-CN')
const mean = (ms, n) => n ? (ms / n / 1000).toFixed(2) + ' 秒' : '—'
const speed = tier => Object.hasOwn(speeds, tier) ? speeds[tier] : tier
const effort = (labels, level) => Object.hasOwn(labels, level) ? labels[level] : level

function Result({ row, labels }) {
  const image = row.task === 'image'
  const requested = effort(labels, row.effort) || '模型默认'
  const actual = effort(labels, row.actualEffort) || '未回报'
  return (
    <div className="ai-identity">
      <div className="ai-inline">
        <strong>{tasks[row.task]}</strong>
        <small className="muted">{row.provider === 'chatgpt' ? 'ChatGPT 套餐' : 'API Key'}</small>
      </div>
      <div>{row.model}{!image && row.actualModel !== row.model && ' → ' + (row.actualModel || '未回报')}</div>
      {!image && (
        <small className="muted">
          思考 {requested} → {actual} · 速度 {speed(row.tier) || '跟随服务'} → {speed(row.actualTier) || '未回报'}
        </small>
      )}
      <div className="ai-metrics">
        <div><small>完成 / 失败</small>{count(row.completed)} / {count(row.failed)}</div>
        {!image && <div><small>平均首段</small>{mean(row.firstMs, row.firstCount)}</div>}
        <div><small>平均耗时</small>{mean(row.elapsedMs, row.completed)}</div>
      </div>
      <small>共 {count(row.total)} Tokens · 输入 {count(row.input)} · 输出 {count(row.output)}</small>
      {!!(row.cached || row.reasoning) &&
        <small className="muted">其中缓存命中 {count(row.cached)} · 推理 {count(row.reasoning)}</small>}
      {!!row.failed && <small>失败平均耗时 {mean(row.failedMs, row.failed)}</small>}
      {!!row.missing && <small className="muted">{count(row.missing)} 次用量不完整，仅累计已回报的数值。</small>}
    </div>
  )
}

function Statistics({ labels }) {
  const [period, setPeriod] = useState('month')
  const [task, setTask] = useState('')
  const [model, setModel] = useState('')
  const [version, refresh] = useState(0)
  const [data, setData] = useState()
  const [error, setError] = useState('')
  useEffect(() => {
    let current = true
    setData(undefined)
    setError('')
    api('/ai/performance?period=' + period).then(rows => {
      if (current) setData(rows)
    }).catch(err => { if (current) setError(err.message) })
    return () => { current = false }
  }, [period, version])
  const rows = (data || []).filter(r => (!task || task === r.task) && (!model || model === r.model))
  const models = [...new Set((data || []).map(r => r.model))].sort()
  const sum = key => rows.reduce((n, r) => n + r[key], 0)
  return (
    <div className="ai-login ai-usage">
      <div className="ai-inline">
        <div className="segment" role="group" aria-label="性能统计时段">
          {Object.entries({ today: '今日', month: '本月', all: '累计' }).map(([key, name]) => (
            <button type="button" key={key} aria-pressed={period === key} className={period === key ? 'current' : ''}
              onClick={() => { if (key !== period) setModel(''); setPeriod(key) }}>{name}</button>
          ))}
        </div>
        <button type="button" className="ai-refresh" onClick={() => refresh(v => v + 1)}>
          <RefreshCw size={14} /> 刷新
        </button>
      </div>
      {!data ? <small>{error || '读取中…'}</small> : !data.length ? (
        <small className="muted">这段时间还没有调用记录。功能启用后，新的 AI 请求会按任务汇总。</small>
      ) : (
        <>
          <div className="ai-filters">
            <select aria-label="筛选任务" value={task} onChange={e => setTask(e.target.value)}>
              <option value="">全部任务</option>
              {Object.entries(tasks).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
            </select>
            <select aria-label="筛选请求模型" value={model} onChange={e => setModel(e.target.value)}>
              <option value="">全部模型</option>
              {models.map(name => <option key={name}>{name}</option>)}
            </select>
          </div>
          {rows.length ? (
            <strong>完成 {count(sum('completed'))} 次 · 失败 {count(sum('failed'))} 次 · {count(sum('total'))} Tokens</strong>
          ) : <small>没有符合筛选条件的调用。</small>}
          <small className="muted">箭头表示请求值 → 服务端回报值。从发出请求计时，首段计至首段非空文本，耗时计至响应完成。均值仅含完成的请求，排除前期准备。</small>
          {rows.map(row => <Result key={JSON.stringify([row.provider, row.task, row.model, row.effort, row.tier,
            row.actualModel, row.actualEffort, row.actualTier])} row={row} labels={labels} />)}
        </>
      )}
      <small className="muted">按北京时间统计启用后的模型请求。分批组卷和重试分别计次，完成不代表内容已通过校验。</small>
    </div>
  )
}

export function AIPerformance({ labels }) {
  const [open, setOpen] = useState(false)
  return (
    <details className="ai-disclosure" onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>
        <Activity size={17} /> AI 性能统计
        <small className="muted">按任务与模型</small>
        <ChevronDown size={16} />
      </summary>
      {open && <Statistics labels={labels} />}
    </details>
  )
}
