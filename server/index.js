import express from 'express'
import { createServer } from 'node:http'
import { resolve } from 'node:path'
import { createApp } from './app.js'

process.umask(0o077)
const host = process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT || 3000)
const { app, holidays } = createApp(resolve(process.env.DATA_DIR || 'data'))
const server = createServer(app)
if (process.argv.includes('--dev')) {
  const { createServer: createViteServer } = await import('vite')
  const vite = await createViteServer({
    server: {
      middlewareMode: true,
      hmr: { server },
      fs: { allow: ['src', 'shared', 'public', 'node_modules', 'index.html'] },
    },
  })
  app.use(vite.middlewares)
} else {
  app.use(express.static(resolve('dist')))
}
server.listen(port, host, () => {
  console.log(`LearnOS → http://${host}:${port}`)
  async function sync() {
    try {
      await holidays.refresh()
      // Only the online cache is read here, before any built-in fallback.
      const { years, days } = holidays.read()
      const beijingYear = Number(new Date().toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric' }).slice(0, 4))
      for (const year of [beijingYear, beijingYear + 1]) {
        const cache = years[year]
        if (!cache) {
          console.log(`[holiday-cn] ${year} 暂无在线缓存`)
          continue
        }
        const entries = Object.entries(days).filter(([date, entry]) => (entry.noticeYear ?? Number(date.slice(0, 4))) === year)
        const rest = entries.filter(([, entry]) => entry.rest).length
        console.log(`[holiday-cn] ${year} ${cache.source} ${new Date(cache.updatedAt).toISOString()} 放假 ${rest} 天，补班 ${entries.length - rest} 天`)
      }
    } catch {
      console.warn('节假日同步未完成，继续使用本地日历。')
    }
  }
  sync()
  setInterval(sync, 86_400_000).unref()
})
