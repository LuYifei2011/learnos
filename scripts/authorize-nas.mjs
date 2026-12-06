import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { CompactEncrypt, importJWK } from 'jose'
import { callbackPath, continuePath, relayKeyPath, relayOrigin } from '../shared/selfHostedOAuth.js'

export async function createRelay(nas, request = fetch) {
  const response = await request(new URL(relayKeyPath, nas), { redirect: 'error', signal: AbortSignal.timeout(10000) })
  if (!response.ok) throw new Error('无法读取 NAS 授权配置，请核对地址并确认已启用自托管授权。')
  const key = await importJWK(await response.json(), 'RSA-OAEP-256')
  const attempts = new Map()
  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Content-Type', 'text/plain; charset=utf-8')
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'")
    try {
      if (req.method !== 'GET' || req.headers.host !== '127.0.0.1:' + req.socket.localPort) throw new Error()
      const url = new URL(req.url, relayOrigin)
      const state = url.searchParams.get('state')
      if (url.origin !== relayOrigin || !/^[\w-]{43}$/.test(state || '')) throw new Error()
      for (const [id, expires] of attempts) if (expires < Date.now()) attempts.delete(id)
      let next
      if (url.pathname === '/start' && attempts.size < 100) {
        attempts.set(state, Date.now() + 600000)
        next = new URL(continuePath, nas)
        next.searchParams.set('state', state)
      } else if (url.pathname === callbackPath && attempts.delete(state)) {
        const fields = Object.fromEntries(url.searchParams)
        const envelope = await new CompactEncrypt(Buffer.from(JSON.stringify(fields)))
          .setProtectedHeader({ alg: 'RSA-OAEP-256', enc: 'A256GCM' }).encrypt(key)
        next = new URL(callbackPath, nas)
        next.searchParams.set('response', envelope)
      } else throw new Error()
      res.writeHead(303, { Location: next.href }).end()
    } catch {
      res.writeHead(400).end('授权请求无效或已过期。请从 NAS 的 LearnOS 设置重新发起。')
    }
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const nas = new URL(process.argv[2])
    if (!['http:', 'https:'].includes(nas.protocol) || nas.username || nas.password || nas.href !== nas.origin + '/')
      throw new Error('请提供 NAS 的 LearnOS 站点根地址。')
    const server = await createRelay(nas)
    server.on('error', () => { console.error('无法监听本机授权端口 14635。请检查是否已有授权助手运行。'); process.exitCode = 1 })
    server.listen(14635, '127.0.0.1', () => {
      console.log('授权助手已就绪。请在此 Mac 打开 ' + nas.origin + '，登录 LearnOS 后，在 AI 设置中选择 ChatGPT 套餐。授权完成后可按 Ctrl+C 退出。')
    })
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
