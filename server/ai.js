import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { aiTasks, taskModel } from '../shared/aiTasks.js'
import { initUsage } from './aiUsage.js'
import { initOAuth } from './oauth.js'
import { modelEfforts, reasoningEfforts } from '../shared/reasoning.js'

const defaultModel = 'gpt-6.2-sol'
const imageModel = 'gpt-image-2.5-flare'
const error = (message, status = 400) => Object.assign(new Error(message), { status })

function vault(dataDir) {
  const path = join(dataDir, 'ai.key')
  try {
    writeFileSync(path, randomBytes(32), { flag: 'wx', mode: 0o600 })
  } catch (err) {
    if (err.code !== 'EEXIST') throw err
  }
  const key = readFileSync(path)
  return {
    seal(owner, value) {
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key, iv)
      cipher.setAAD(Buffer.from(owner))
      const data = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()])
      return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64')
    },
    open(owner, encrypted) {
      if (!encrypted) return null
      try {
        const data = Buffer.from(encrypted, 'base64')
        const cipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12))
        cipher.setAAD(Buffer.from(owner))
        cipher.setAuthTag(data.subarray(12, 28))
        return JSON.parse(Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString())
      } catch {
        throw error('无法读取凭据，请恢复与数据库配套的 ai.key 或重新授权。', 503)
      }
    },
  }
}

// Upstream responses can quote the submitted key or learning material.
function providerError(status, code, requestId) {
  const explanations = {
    400: '请检查模型是否支持所选思考等级、本题的内容和输出格式。',
    401: '请检查 API Key 或重新授权 ChatGPT。',
    403: '当前账号、地区或工作区没有使用权限。',
    404: '请检查模型名称和访问权限。',
    429: '已达到用量或频率限制，请查看对应账户的用量设置。',
  }
  const details = [status]
  if (/^[a-z][a-z0-9_]{1,80}$/.test(code || '')) details.push(code)
  if (/^req_[\w-]{1,100}$/.test(requestId || '')) details.push(requestId)
  return error(`OpenAI 请求失败（${details.join(' · ')}）。${explanations[status] || '请稍后重试。'}`, 502)
}

async function request(token, path, body) {
  let response
  try {
    response = await fetch(`https://api.openai.com/v1/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(body ? 240_000 : 15_000),
    })
  } catch {
    throw error('无法连接 OpenAI 或请求超时。', 502)
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => null)
    throw providerError(response.status, payload?.error?.code, response.headers.get('x-request-id'))
  }
  return response
}

// A partial SSE stream must never be committed as a completed grade.
async function readText(response, onDelta, metrics) {
  let buffer = ''
  let output = ''
  try {
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      const lines = (buffer + chunk).split('\n')
      buffer = lines.pop()
      for (const line of lines) {
        if (!line.startsWith('data:') || line.slice(5).trim() === '[DONE]') continue
        const event = JSON.parse(line.slice(5))
        if (event.type === 'response.output_text.delta') {
          metrics.delta(event.delta)
          output += event.delta
          onDelta?.(event.delta)
        }
        if (event.type === 'response.refusal.done') throw error('模型拒绝了本次回答，请调整请求。', 422)
        if (event.type === 'response.failed' || event.type === 'response.incomplete' || event.type === 'error') {
          metrics.failed(event.response)
          throw providerError(502, event.response?.error?.code ?? event.code, response.headers.get('x-request-id'))
        }
        if (event.type === 'response.completed') {
          metrics.completed(event.response)
          if (!output.trim()) throw error('未收到完整的 AI 回答，请重试。', 502)
          return output.trim()
        }
      }
    }
  } catch (err) {
    if (err.status) throw err
  }
  throw error('未收到完整的 AI 回答，请重试。', 502)
}

function modelName(value, fallback) {
  if (!value) return fallback
  if (typeof value !== 'string' || !/^[\w.:-]{1,200}$/.test(value)) throw error('请输入有效的模型 ID')
  return value
}

async function catalog(token) {
  const response = await request(token, 'models')
  const data = await response.json().catch(() => null)
  const models = (data?.models ?? []).filter((item) => item.visibility === 'list' && item.slug)
  if (!models.length) throw error('此 ChatGPT 账户尚无可用模型，请检查套餐权限。', 422)
  return models.map((item) => {
    const levels = item.supported_reasoning_levels
    const efforts = Array.isArray(levels)
      ? [...new Set(levels.map((level) => level?.effort ?? level).filter((v) => reasoningEfforts.includes(v)))]
      : modelEfforts(item.slug)
    const fast = item.service_tiers?.find?.(tier => ['priority', 'fast'].includes(tier?.id))
    return {
      id: item.slug,
      name: item.display_name ?? item.slug,
      fastTier: fast?.id || (item.additional_speed_tiers?.includes('fast') ? 'priority' : ''),
      efforts,
      defaultEffort: efforts.includes(item.default_reasoning_level) ? item.default_reasoning_level : '',
    }
  })
}

function checkEffort(effort, levels) {
  if (effort !== '' && !levels.includes(effort))
    throw error('当前模型不支持这个思考等级，请在 AI 设置中重新选择。')
  return effort
}

function routes(value, fallback) {
  if (value === undefined) return fallback
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw error('请检查各任务的模型设置')
  const result = {}
  for (const [task, model] of Object.entries(value)) {
    if (!Object.hasOwn(aiTasks, task) || typeof model !== 'string') throw error('请检查任务名称或模型 ID')
    if (model) result[task] = modelName(model)
  }
  return JSON.stringify(result)
}

function taskOptions(value, fallback) {
  if (value === undefined) return JSON.parse(fallback || '{}')
  const object = v => v && typeof v === 'object' && !Array.isArray(v)
  if (!object(value)) throw error('请检查任务设置')
  const options = {}
  for (const [task, entry] of Object.entries(value)) {
    if (!Object.hasOwn(aiTasks, task) || !object(entry) ||
        Object.keys(entry).some(key => !['effort', 'speed'].includes(key)))
      throw error('请检查任务名称或设置项')
    const { effort = '', speed = '' } = entry
    if (effort !== 'default') checkEffort(effort, reasoningEfforts)
    if (!['', 'standard', 'fast'].includes(speed)) throw error('请检查快速模式')
    if (effort || speed) options[task] = { effort, speed }
  }
  return options
}

// Only inherit the model from a parent task. Never silently inherit a fast request.
function taskTier(task, option, choice) {
  if (option.effort && option.effort !== 'default' && !choice.efforts.includes(option.effort))
    throw error(`「${aiTasks[task]}」的模型不支持所选思考等级，请重新选择。`)
  if (option.speed === 'standard') return 'default'
  if (option.speed !== 'fast') return undefined
  if (!choice.fastTier) throw error(`「${aiTasks[task]}」的模型未提供快速模式，请重新选择。`)
  return choice.fastTier
}

export function initAI(app, db, dataDir, core) {
  const secrets = vault(dataDir)
  const measure = initUsage(app, db, core)
  db.exec(`CREATE TABLE IF NOT EXISTS ai_settings (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL DEFAULT 'key',
    api_key TEXT, model TEXT, image_model TEXT, plan_model TEXT, effort TEXT, plan_effort TEXT,
    task_models TEXT, plan_task_models TEXT, task_options TEXT, plan_task_options TEXT
  )`)
  const columns = db.prepare('PRAGMA table_info(ai_settings)').all()
  for (const name of ['effort', 'plan_effort', 'task_models', 'plan_task_models', 'task_options', 'plan_task_options']) {
    if (!columns.some((column) => column.name === name)) db.exec(`ALTER TABLE ai_settings ADD COLUMN ${name} TEXT`)
  }
  const oauth = initOAuth(app, db, core, secrets)
  // The first 16 base64 characters contain only the random IV from seal().
  // It changes on every grant and token refresh, even for the same account.
  const grant = db.prepare('SELECT substr(tokens, 1, 16) AS iv FROM openai_accounts WHERE user_id=?')
  const catalogs = new Map()
  function planCatalog(id, token, refresh = false) {
    const iv = grant.get(id)?.iv
    if (!iv) throw error('授权状态已更改，请重试。', 409)
    const cached = catalogs.get(id)
    if (cached?.iv === iv && (!refresh || !cached.expiry)) return cached.promise
    clearTimeout(cached?.expiry)
    const entry = { iv }
    catalogs.set(id, entry)
    const discard = () => {
      if (catalogs.get(id) === entry) catalogs.delete(id)
    }
    entry.promise = catalog(token)
      .then((models) => {
        if (grant.get(id)?.iv !== iv) throw error('授权状态已更改，请重试。', 409)
        entry.expiry = setTimeout(discard, 5 * 60_000).unref()
        return models
      })
      .catch((err) => {
        discard()
        throw err
      })
    return entry.promise
  }

  function settings(id) {
    return db.prepare('SELECT * FROM ai_settings WHERE user_id = ?').get(id) ?? { provider: 'key' }
  }

  function ready(id) {
    const row = settings(id)
    return row.provider === 'key' ? Boolean(row.api_key) : oauth.enabled(id)
  }

  function status(req) {
    const row = settings(req.user.id)
    return {
      ready: ready(req.user.id),
      provider: row.provider,
      hasKey: Boolean(row.api_key),
      model: row.model || defaultModel,
      imageModel: row.image_model || imageModel,
      planModel: row.plan_model || '',
      effort: row.effort || '',
      planEffort: row.plan_effort || '',
      taskModels: JSON.parse(row.task_models || '{}'),
      planTaskModels: JSON.parse(row.plan_task_models || '{}'),
      taskOptions: JSON.parse(row.task_options || '{}'),
      planTaskOptions: JSON.parse(row.plan_task_options || '{}'),
      ...oauth.status(req),
    }
  }

  function apiKey(id, row) {
    if (!row.api_key) throw error('请先在 AI 设置中保存 OpenAI API Key。', 422)
    return secrets.open(`key:${id}`, row.api_key)
  }

  app.get('/api/ai', core.auth, (req, res) => res.json(status(req)))
  app.post('/api/ai', core.auth, async (req, res) => {
    const id = req.user.id
    const row = settings(id)
    const { provider, key, removeKey, imageModel: image } = req.body
    if (removeKey === true) {
      db.prepare('UPDATE ai_settings SET api_key=NULL WHERE user_id=?').run(id)
      return res.json(status(req))
    }
    if (!['key', 'chatgpt'].includes(provider)) throw error('请选择有效的 AI 服务')
    if (provider === 'chatgpt' && !oauth.enabled(id)) throw error('请先授权使用 ChatGPT 套餐额度。')
    if (key && (typeof key !== 'string' || !/^[!-~]{8,1024}$/.test(key))) throw error('请检查密钥格式')
    const model = modelName(req.body.model ?? row.model, defaultModel)
    const planModel = modelName(req.body.planModel ?? row.plan_model, '')
    const effort = req.body.effort ?? (model === row.model ? row.effort : '') ?? ''
    const planEffort = req.body.planEffort ?? (planModel === row.plan_model ? row.plan_effort : '') ?? ''
    const taskModels = routes(req.body.taskModels, row.task_models ?? null)
    const planTaskModels = routes(req.body.planTaskModels, row.plan_task_models ?? null)
    const options = taskOptions(req.body.taskOptions, row.task_options)
    const planOptions = taskOptions(req.body.planTaskOptions, row.plan_task_options)
    const overrides = JSON.parse(planTaskModels || '{}')
    const requested = Object.values(overrides)
    const apiModels = JSON.parse(taskModels || '{}')
    for (const [task, option] of Object.entries(options)) {
      taskTier(task, option, { efforts: modelEfforts(taskModel(apiModels, task) || model), fastTier: 'fast' })
    }
    if (provider === 'chatgpt' && (requested.length || Object.keys(planOptions).length)) {
      const models = await planCatalog(id, await oauth.token(id))
      if (requested.some(name => !models.some(m => m.id === name)))
        throw error('部分任务模型已不可用，请重新选择或恢复跟随。')
      if (planModel && !models.some(m => m.id === planModel)) throw error('请选择可用的学习模型')
      if (JSON.stringify(settings(id)) !== JSON.stringify(row))
        throw error('AI 设置已变化，请刷新后重试。', 409)
      checkEffort(planEffort, (models.find(m => m.id === planModel) || models[0]).efforts)
      for (const [task, option] of Object.entries(planOptions)) {
        const name = taskModel(overrides, task) || planModel
        taskTier(task, option, models.find(m => m.id === name) || models[0])
      }
    }
    const encrypted = key ? secrets.seal(`key:${id}`, key) : row.api_key
    db.prepare(
      `INSERT INTO ai_settings(user_id,provider,api_key,model,image_model,plan_model,effort,plan_effort,
          task_models,plan_task_models,task_options,plan_task_options)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET provider=excluded.provider,
      api_key=excluded.api_key, model=excluded.model, image_model=excluded.image_model, plan_model=excluded.plan_model,
      effort=excluded.effort, plan_effort=excluded.plan_effort,
      task_models=excluded.task_models, plan_task_models=excluded.plan_task_models,
      task_options=excluded.task_options, plan_task_options=excluded.plan_task_options`
    ).run(
      id,
      provider,
      encrypted ?? null,
      model,
      modelName(image ?? row.image_model, imageModel),
      planModel,
      checkEffort(effort, modelEfforts(model)),
      checkEffort(planEffort, reasoningEfforts), taskModels, planTaskModels, JSON.stringify(options), JSON.stringify(planOptions)
    )
    res.json(status(req))
  })
  app.get('/api/ai/models', core.auth, async (req, res) => {
    const id = req.user.id
    res.json(await planCatalog(id, await oauth.token(id), req.query.warm !== '1'))
  })
  app.post('/api/ai/image', core.auth, async (req, res) => {
    const { spaceId, prompt } = req.body
    const id = req.user.id
    core.space(id, spaceId, true)
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 12000)
      throw error('请填写 12000 字以内的图片描述')
    const row = settings(id)
    const token = apiKey(id, row)
    const model = row.image_model || imageModel
    const data = await measure({ id, provider: 'key', model, task: 'image' }, async metrics => {
      const response = await request(token, 'images/generations', { model, prompt, output_format: 'png', size: '1024x1024' })
      const result = await response.json().catch(() => null)
      if (result) metrics.completed(result)
      if (!result?.data?.[0]?.b64_json) throw error('OpenAI 未返回有效图片。', 502)
      return result
    })
    res.json({ url: core.saveAsset(id, spaceId, `data:image/png;base64,${data.data[0].b64_json}`) })
  })

  async function ask(id, { system, prompt, task, images = [], json = false, deep = false, onDelta }) {
    const row = settings(id)
    const saved = row.provider === 'chatgpt' ? row.plan_task_models : row.task_models
    const override = taskModel(JSON.parse(saved || '{}'), task)
    const settingsByTask = row.provider === 'chatgpt' ? row.plan_task_options : row.task_options
    const option = JSON.parse(settingsByTask || '{}')[task] || {}
    let token, model, effort, levels, tier
    if (row.provider === 'chatgpt') {
      token = await oauth.token(id)
      model = override || row.plan_model
      effort = option.effort === 'default' ? '' : option.effort || row.plan_effort || ''
      if (!model || effort || deep || override || option.speed) {
        const models = await planCatalog(id, token)
        const choice = model ? models.find((m) => m.id === model) : models[0]
        if (!choice) throw error('所选模型已不可用，请在 AI 设置中重新选择。', 422)
        model = choice.id
        tier = taskTier(task, option, choice)
        if (override && !option.effort && !choice.efforts.includes(effort)) effort = ''
        checkEffort(effort, choice.efforts)
        levels = choice.efforts
      }
    } else {
      token = apiKey(id, row)
      model = override || row.model || defaultModel
      effort = option.effort === 'default' ? '' : option.effort || row.effort
      levels = modelEfforts(model)
      tier = taskTier(task, option, { efforts: levels, fastTier: 'fast' })
      if (override && !levels.includes(effort)) effort = ''
    }
    // The planning request alone may raise effort. Unknown API-key models
    // keep the user's setting until we know they accept this parameter.
    if (deep && !option.effort && levels !== reasoningEfforts && levels?.includes('high') &&
        reasoningEfforts.indexOf(effort) < reasoningEfforts.indexOf('high')) effort = 'high'
    const content = [{ type: 'input_text', text: json ? prompt + '\n仅返回 JSON 对象。' : prompt }]
    for (const image of images) content.push({ type: 'input_image', image_url: image })
    return measure({ id, provider: row.provider, task, model, effort, tier }, async metrics => {
      const response = await request(token, 'responses', {
        model,
        reasoning: effort ? { effort } : undefined,
        service_tier: tier,
        store: false,
        stream: true,
        instructions: system,
        input: [{ role: 'user', content }],
        text: json ? { format: { type: 'json_object' } } : undefined,
      })
      return readText(response, onDelta, metrics)
    })
  }
  return { ready, ask }
}
