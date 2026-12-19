import express from 'express'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { initCore } from './core.js'
import { initAI } from './ai.js'
import { initPractice } from './practice.js'
import { initAttachments } from './attachments.js'
import { initAssistant } from './assistant.js'
import { initRoadmap } from './roadmap.js'
import { initPlanning } from './planning.js'
import { initPracticeSuggestions } from './practiceSuggestions.js'
import { initHolidaySync } from './holidaySync.js'
import { initStudyTrends } from './studyTrends.js'
import { initMistakeCauses } from './mistakeCauses.js'
import { initCards } from './cards.js'
import { initLessons } from './lessons.js'

export function createApp(dataDir, provider = initAI) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(join(dataDir, 'learnos.sqlite'))
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000')
  const app = express()
  app.disable('x-powered-by')
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' })
    next()
  })
  app.use(
    '/api',
    (req, res, next) => {
      res.set('Cache-Control', 'no-store')
      next()
    },
    express.json({ limit: '32mb' })
  )
  const core = initCore(app, db, dataDir)
  core.holidays = initHolidaySync(db)
  Object.assign(core, initAttachments(app, db, core))
  const ai = provider(app, db, dataDir, core)
  Object.assign(core, initPractice(app, db, core, ai))
  initAssistant(app, db, core, ai)
  initCards(app, db, core, ai)
  initLessons(app, db, core, ai)
  initRoadmap(app, db, core, ai)
  initStudyTrends(app, db, core, ai)
  initMistakeCauses(app, db, core)
  initPracticeSuggestions(app, db, core, ai)
  initPlanning(app, db, core, ai)
  app.use('/api', (req, res) => res.status(404).json({ error: '接口不存在' }))
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err)
    if (!err.status) console.error(err.name, err.code || '', err.stack?.split('\n').slice(1, 3).join('\n'))
    const error =
      err.status === 413
        ? '内容太大，请减小文件或拆分批次'
        : err.type === 'entity.parse.failed'
          ? '无效的 JSON'
          : err.status
            ? err.message
            : '服务暂时出错，请稍后重试'
    res.status(err.status || 500).json({ error })
  })
  return { app, db, holidays: core.holidays }
}
