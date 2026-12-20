import { useEffect, useId, useState } from 'react'
import { ChartColumn, Check, ChevronDown, CircleCheck, ExternalLink, Image } from 'lucide-react'
import { api } from './api'
import { aiTasks, recommendedModel, recommendedTasks } from '../shared/aiTasks'
import { modelEfforts } from '../shared/reasoning'
import { Modal } from './ui'
import './aiSettings.css'

const effortLabels = {
  none: '关闭',
  minimal: '最低',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '极高',
  max: '最高',
}

const actions = {
  remove: ['移除密钥', '将从 LearnOS 移除已保存的 API Key。再次使用时需要重新填写。此操作不会撤销 OpenAI 平台上的密钥。'],
  disconnect: ['撤销套餐授权', 'LearnOS 将停止使用你的 ChatGPT 套餐额度。ChatGPT 订阅和登录关联不受影响。'],
  unlink: ['解除登录关联', '将解除 ChatGPT 登录关联及套餐授权。请确保你可以用 LearnOS 用户名和密码登录。'],
}

function EffortPicker({ levels, defaultLevel, value, onChange, disabled }) {
  return (
    <label className="ai-field">
      思考等级
      <select value={value} disabled={disabled || (!levels.length && !value)} onChange={onChange}>
        <option value="">模型默认{defaultLevel && `（${effortLabels[defaultLevel]}）`}</option>
        {value && !levels.includes(value) && (
          <option value={value} disabled>
            {effortLabels[value]}
            {!disabled && ' · 请重新选择'}
          </option>
        )}
        {levels.map((level) => (
          <option key={level} value={level}>
            {effortLabels[level]} · {level}
          </option>
        ))}
      </select>
    </label>
  )
}

function SignInButton({ user, info, compact }) {
  const [username, setUsername] = useState(info.recent)
  const [returning, setReturning] = useState(Boolean(info.recent))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const local = info.oauth === 'local'
  const choose = local && user.guest

  async function start() {
    setBusy(true)
    setError('')
    try {
      const { url } = await api('/ai/oauth', { username: choose && returning ? username.trim() : undefined })
      location.assign(url)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const hosted = info.oauth === 'self-hosted'
  if (hosted && (user.guest || user.username?.startsWith('@'))) {
    return <small className="muted">先为 LearnOS 账户设置用户名和密码，再在 Mac 的「AI 设置 → ChatGPT 套餐」中授权。iPad 登录同一账户后即可使用。</small>
  }
  if (info.oauth === 'unavailable') {
    return (
      <small className="muted">
        ChatGPT 授权可在部署机器上通过 127.0.0.1 使用。网站登录需要管理员配置 OpenAI 客户端。
      </small>
    )
  }
  return (
    <div className="ai-login">
      {hosted && (
        <small className="muted">
          在 Mac 的 LearnOS 项目目录运行 <code>node scripts/authorize-nas.mjs {location.origin}</code>，然后在同一台 Mac 上继续。授权后可在 iPad 登录此 LearnOS 账户使用套餐。
        </small>
      )}
      {choose && (
        <select
          aria-label="ChatGPT 登录方式"
          value={returning ? 'return' : 'new'}
          onChange={(e) => setReturning(e.target.value === 'return')}
        >
          <option value="new">首次使用 ChatGPT · 保留访客进度</option>
          <option value="return">登录已关联的 LearnOS 账号</option>
        </select>
      )}
      {choose && returning && (
        <input
          aria-label="已关联的 LearnOS 用户名"
          placeholder="已关联的 LearnOS 用户名"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
      )}
      <div className={compact ? 'ai-inline' : 'ai-login'}>
        {compact && <span>重新授权</span>}
        <button
          type="button"
          data-oai-siwc-button=""
          className="ai-signin"
          disabled={busy || (choose && returning && !username.trim())}
          onClick={start}
        >
          {busy ? '正在连接…' : 'Continue with ChatGPT'}
        </button>
        {!compact && (
          <small className="muted">
            {local || hosted
              ? '授权后，出题、批改和提问可使用你的 ChatGPT 套餐额度。'
              : 'ChatGPT 用于登录此网站，AI 学习功能使用你的 API Key。'}
          </small>
        )}
      </div>
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
    </div>
  )
}

export function ChatGPTSignIn({ user }) {
  const [info, setInfo] = useState()
  const [error, setError] = useState('')
  useEffect(() => {
    api('/ai')
      .then(setInfo)
      .catch((err) => setError(err.message))
  }, [])
  if (error)
    return (
      <div className="error" role="alert">
        {error}
      </div>
    )
  return info && <SignInButton user={user} info={info} />
}

function ChatGPTAccount({ user, info, confirm }) {
  const [manage, setManage] = useState(false)
  const panelId = useId()
  const canUnlink = !user.username?.startsWith('@')
  const canManage = info.plan || canUnlink || info.oauth === 'website'
  if (!info.linked) return <SignInButton info={info} user={user} />
  return (
    <div className="ai-account">
      <div className="ai-inline">
        <div className="ai-identity">
          <strong>{info.email || user.username}</strong>
          <small>
            <span>
              <CircleCheck size={14} />
              已关联
            </span>
            {info.plan && (
              <a href="https://chatgpt.com/settings/usage" rel="noreferrer" target="_blank">
                管理用量 <ExternalLink size={13} />
              </a>
            )}
          </small>
        </div>
        {canManage && (
          <button
            type="button"
            className="quiet ai-manage"
            aria-expanded={manage}
            aria-controls={panelId}
            onClick={() => setManage(!manage)}
          >
            管理 <ChevronDown />
          </button>
        )}
      </div>
      {manage && canManage && (
        <div className="ai-actions" id={panelId}>
          {(info.plan || info.oauth === 'website') && <SignInButton user={user} info={info} compact />}
          {(info.plan || canUnlink) && (
            <div className="row wrap">
              {info.plan && (
                <button type="button" className="ai-remove" onClick={() => confirm('disconnect')}>
                  {actions.disconnect[0]}
                </button>
              )}
              {canUnlink && (
                <button type="button" className="ai-remove" onClick={() => confirm('unlink')}>
                  {actions.unlink[0]}
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {!info.plan && info.oauth !== 'website' && <SignInButton info={info} user={user} />}
    </div>
  )
}

function preferences({ provider, model, imageModel, planModel, effort, planEffort, taskModels = {}, planTaskModels = {} }) {
  return { provider, model, imageModel, planModel, effort, planEffort, taskModels, planTaskModels, key: '' }
}

const count = n => n.toLocaleString('zh-CN')
const dollars = n => n > 0 && n < 0.000001 ? '< $0.000001' : '$' + n.toLocaleString('en-US', {
  minimumFractionDigits: 2, maximumFractionDigits: 6,
})

function TokenUsage() {
  const [data, setData] = useState()
  const [period, setPeriod] = useState('month')
  const [error, setError] = useState('')
  useEffect(() => {
    api('/ai/usage').then(setData).catch(err => setError(err.message))
  }, [])
  const rows = data?.[period] ?? []
  const sum = field => rows.reduce((n, row) => n + row[field], 0)
  const unpriced = rows.filter(row => row.provider === 'key').reduce((n, row) => n + row.calls - row.priced, 0)
  return (
    <details className="ai-disclosure">
      <summary>
        <ChartColumn size={17} /> Token 统计
        <small className="muted">{data && '本月 ' + count(data.month.reduce((n, row) => n + row.total, 0))}</small>
        <ChevronDown size={16} />
      </summary>
      {!data ? <small>{error || '读取中…'}</small> : (
        <div className="ai-login ai-usage">
          <div className="segment" role="group" aria-label="统计时段">
            {Object.entries({ today: '今日', month: '本月', all: '累计' }).map(([key, label]) => (
              <button type="button" key={key} aria-pressed={period === key}
                className={period === key ? 'current' : ''} onClick={() => setPeriod(key)}>{label}</button>
            ))}
          </div>
          <div className="ai-inline">
            <strong>{count(sum('total'))} Tokens</strong>
            {!!sum('priced') && <strong>API 估算 {dollars(sum('usd'))}</strong>}
          </div>
          <small className="muted">输入 {count(sum('input'))} · 输出 {count(sum('output'))} · {count(sum('calls'))} 次调用</small>
          {rows.map(row => (
            <div key={row.provider + row.model} className="ai-identity">
              <div className="ai-inline">
                <span>{row.model}</span>
                <span>{row.provider === 'chatgpt' ? 'ChatGPT 套餐' : row.priced ? dollars(row.usd) : '未估价'}</span>
              </div>
              <small className="muted">输入 {count(row.input)} · 输出 {count(row.output)} · {count(row.calls)} 次</small>
            </div>
          ))}
          {!!sum('missing') && <small>{sum('missing')} 次调用未返回完整用量。</small>}
          {!!unpriced && <small>{unpriced} 次 API 调用缺少用量或适用单价，未计入费用。</small>}
          <small className="muted">按北京时间统计启用后的用量。仅按
            <a href="https://developers.openai.com/api/docs/pricing/" target="_blank" rel="noreferrer">标准单价</a>
            估算 API Key 费用（美元），实际金额以账单为准。</small>
        </div>
      )}
    </details>
  )
}

function TaskModels({ plan, form, models, change }) {
  const field = plan ? 'planTaskModels' : 'taskModels'
  const overrides = form[field]
  const count = Object.values(overrides).filter(Boolean).length
  const available = id => models.some(model => model.id === id)
  const canRecommend = !plan || ([recommendedModel, ...Object.values(recommendedTasks)].every(available) &&
    models.find(model => model.id === recommendedModel).efforts.includes('medium'))
  return (
    <details className="ai-disclosure">
      <summary>
        按任务选择模型
        <small className="muted">{count ? count + ' 项单独指定' : '跟随学习模型'}</small>
        <ChevronDown size={16} />
      </summary>
      <div className="ai-login">
        <small className="muted">
          推荐用 Sol 中档学习，Astra 负责进阶题、组卷和复核，Terra 负责基础简批和制卡。选择后保存设置才会生效。
        </small>
        <div className="row wrap">
          <button className="btn" type="button" disabled={!canRecommend}
            onClick={() => change({ [field]: recommendedTasks, [plan ? 'planModel' : 'model']: recommendedModel,
              [plan ? 'planEffort' : 'effort']: 'medium' })}>
            使用推荐配置
          </button>
          <button className="quiet" type="button" onClick={() => change({ [field]: {} })}>全部跟随</button>
        </div>
        {!canRecommend && <small className="muted">推荐配置需要套餐支持 GPT‑6.2 Sol、6.3 Astra 和 6.1 Terra。</small>}
        {Object.entries(aiTasks).map(([task, title]) => {
          const value = overrides[task] || ''
          const fallback = task === 'advanced' ? overrides.practice : task === 'basicGrading' ? overrides.grading : ''
          const placeholder = '跟随' + (fallback || '学习模型')
          const onChange = e => change({ [field]: { ...overrides, [task]: e.target.value } })
          return <label className="ai-field" key={task}>
            {title}
            {plan ? (
              <select value={value} onChange={onChange} disabled={!models.length}>
                <option value="">{placeholder}</option>
                {value && !available(value) && <option value={value} disabled>{value} · 不可用</option>}
                {models.map(model => <option value={model.id} key={model.id}>{model.name}</option>)}
              </select>
            ) : <input value={value} placeholder={placeholder} spellCheck={false} onChange={onChange} />}
          </label>
        })}
        <small className="muted">
          基础简批只处理无需推导、无图片、无草稿和助教交流的基础题首次 AI 批改。单独指定的模型沿用学习思考等级，不支持时使用模型默认等级。深入规划在支持时至少使用高档。
          {!plan && '请确认 API Key 有权使用所填模型，调用按模型计费。'}
        </small>
      </div>
    </details>
  )
}

export function AISettings({ user, onChange, initial }) {
  const keyId = useId()
  const [info, setInfo] = useState(initial)
  const [form, setForm] = useState(() => preferences(initial ?? {}))
  const [models, setModels] = useState([])
  const [catalogError, setCatalogError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('loading')
  const [confirming, setConfirming] = useState('')
  const plan = form.provider === 'chatgpt'

  function load(next) {
    setInfo(next)
    setForm(preferences(next))
  }
  useEffect(() => {
    api('/ai')
      .then(load)
      .catch((err) => setError(err.message))
      .finally(() => setBusy(''))
  }, [])
  useEffect(() => {
    if (!plan || !info?.plan) return
    let active = true
    setCatalogError('')
    api('/ai/models')
      .then((list) => active && setModels(list))
      .catch((err) => active && setCatalogError(err.message))
    return () => {
      active = false
    }
  }, [plan, info?.plan, attempt])

  const update = (name) => (e) => {
    const next = { ...form, [name]: e.target.value }
    if (name === 'model') next.effort = ''
    if (name === 'planModel') next.planEffort = ''
    setForm(next)
    setNotice('')
    setError('')
  }

  async function save(action = 'save') {
    setConfirming('')
    setBusy(action)
    setError('')
    setNotice('')
    try {
      let next
      if (action === 'disconnect' || action === 'unlink') {
        const { revoked } = await api('/ai/disconnect', { unlink: action === 'unlink' })
        next = await api('/ai')
        if (!revoked) setError('本地凭据已移除。远端撤销状态未知，请到 ChatGPT 设置中断开连接。')
        else setNotice(action === 'unlink' ? '已解除 ChatGPT 登录关联' : '已撤销套餐授权，仍可使用 ChatGPT 登录')
      } else if (action === 'remove') {
        next = await api('/ai', { removeKey: true })
        setNotice('已移除密钥')
      } else {
        next = await api('/ai', { ...form, key: form.key.trim() })
        setNotice('已保存设置')
      }
      if (action === 'save') load(next)
      else {
        setInfo(next)
        if (action === 'unlink') setForm({ ...form, planModel: next.planModel, planEffort: next.planEffort, planTaskModels: next.planTaskModels })
      }
      await onChange?.(next)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy('')
    }
  }

  if (!info) return <div className={error ? 'error' : 'muted'}>{error || '正在读取设置…'}</div>
  const keyFields = (
    <div className="field">
      <div className="ai-inline">
        <label htmlFor={keyId}>OpenAI API Key</label>
        {info.hasKey && (
          <button type="button" className="ai-remove" onClick={() => setConfirming('remove')}>
            {actions.remove[0]}
          </button>
        )}
      </div>
      <input
        id={keyId}
        type="password"
        autoComplete="off"
        spellCheck={false}
        value={form.key}
        onChange={update('key')}
        placeholder={info.hasKey ? '已保存，输入新密钥可替换' : '输入密钥'}
      />
      <small className="muted">服务端加密保存{user.guest ? '，绑定此访客' : ''}，按 API 用量计费。</small>
    </div>
  )
  const website = info.oauth === 'website' && !info.plan && !plan
  const selected = form.planModel ? models.find((model) => model.id === form.planModel) : models[0]
  const levels = plan ? (selected?.efforts ?? []) : form.model ? modelEfforts(form.model) : []
  const canConfigure = !plan || info.plan

  return (
    <fieldset className="ai-settings" disabled={Boolean(busy)}>
      {!website && (
        <div className="segment" role="group" aria-label="出题、批改与提问">
          <button
            type="button"
            aria-pressed={!plan}
            className={!plan ? 'current' : ''}
            value="key"
            onClick={update('provider')}
          >
            API Key
          </button>
          <button
            type="button"
            aria-pressed={plan}
            className={plan ? 'current' : ''}
            value="chatgpt"
            onClick={update('provider')}
          >
            ChatGPT 套餐
          </button>
        </div>
      )}

      {plan ? <ChatGPTAccount user={user} info={info} confirm={setConfirming} /> : keyFields}

      {canConfigure && (
        <>
          <div className="ai-models">
            <label className="ai-field">
              学习模型
              {plan ? (
                <select value={form.planModel} onChange={update('planModel')} disabled={!models.length}>
                  <option value="">{models.length ? `默认 · ${models[0].name}` : '默认模型'}</option>
                  {form.planModel && !selected && (
                    <option value={form.planModel} disabled>
                      {form.planModel}
                    </option>
                  )}
                  {models.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.name}
                    </option>
                  ))}
                </select>
              ) : (
                <input value={form.model} onChange={update('model')} spellCheck={false} />
              )}
            </label>
            <EffortPicker
              disabled={plan && !selected}
              levels={levels}
              defaultLevel={plan ? selected?.defaultEffort : undefined}
              value={plan ? form.planEffort : form.effort}
              onChange={update(plan ? 'planEffort' : 'effort')}
            />
            {plan && catalogError ? (
              <small className="error" role="alert">
                {catalogError}{' '}
                <button className="link" type="button" onClick={() => setAttempt(attempt + 1)}>
                  重试
                </button>
              </small>
            ) : plan && !selected ? (
              <small className="muted" role="status">
                {models.length ? '请选择当前账户可用的模型。' : '正在读取模型列表…'}
              </small>
            ) : (
              <small className="muted">
                {levels.length ? '等级因模型而异。提高等级通常增加耗时和用量。' : '使用模型默认设置。'}
              </small>
            )}
          </div>
          <TaskModels plan={plan} form={form} models={models} change={patch => {
            setForm({ ...form, ...patch })
            setNotice('')
            setError('')
          }} />
          <details className="ai-disclosure" key={form.provider}>
            <summary>
              <Image size={17} />
              生图设置
              <small className="muted">{plan ? 'API Key 单独计费' : form.imageModel}</small>
              <ChevronDown size={16} />
            </summary>
            <div className="ai-login">
              {plan && keyFields}
              <label className="ai-field">
                生图模型
                <input value={form.imageModel} onChange={update('imageModel')} spellCheck={false} />
              </label>
            </div>
          </details>
        </>
      )}
      <TokenUsage key={user.id} />
      {website && (
        <details className="ai-disclosure">
          <summary>
            ChatGPT 登录 <small className="muted">{info.linked && '已关联'}</small>
            <ChevronDown size={16} />
          </summary>
          <ChatGPTAccount user={user} info={info} confirm={setConfirming} />
        </details>
      )}
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {(canConfigure || notice) && (
        <footer className="ai-footer">
          {notice && (
            <small role="status">
              <Check size={15} />
              {notice}
            </small>
          )}
          {canConfigure && (
            <button className="btn primary" type="button" onClick={() => save()}>
              {busy === 'save' ? '正在保存…' : '保存设置'}
            </button>
          )}
        </footer>
      )}
      {confirming && (
        <Modal title={actions[confirming][0] + '？'} onClose={() => setConfirming('')}>
          <div className="stack">
            <p>{actions[confirming][1]}</p>
            <div className="row wrap">
              <button className="btn" type="button" onClick={() => setConfirming('')}>取消</button>
              <button className="btn error" type="button" onClick={() => save(confirming)}>{actions[confirming][0]}</button>
            </div>
          </div>
        </Modal>
      )}
    </fieldset>
  )
}
