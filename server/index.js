import express from 'express'
import { createServer } from 'node:http'
import { resolve } from 'node:path'
import { createApp } from './app.js'

process.umask(0o077)
const host = process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT || 3000)
const { app } = createApp(resolve(process.env.DATA_DIR || 'data'))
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
server.listen(port, host, () => console.log(`LearnOS → http://${host}:${port}`))
