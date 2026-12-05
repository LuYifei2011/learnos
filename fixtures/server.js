import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../server/app.js'
import { bankExample } from '../shared/bankExample.js'

export async function withBank(call) {
  const user = await call('/me')
  await call('/spaces/' + user.spaces[0].id + '/import', { items: [...bankExample].reverse() })
  return user
}

export async function setup(t, provider) {
  const dir = mkdtempSync(join(tmpdir(), 'learnos-test-'))
  const { app, db } = createApp(dir, provider)
  const server = app.listen(0, '127.0.0.1')
  t.after(() => {
    server.close()
    db.close()
    rmSync(dir, { recursive: true })
  })
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port
  const request = fetch

  function client(token) {
    const cookies = new Map()
    return async function call(path, data, method = data === undefined ? 'GET' : 'POST') {
      const headers = { cookie: [...cookies.values()].join('; ') }
      if (token) headers.authorization = 'Bearer ' + token
      if (data !== undefined) headers['content-type'] = 'application/json'
      const res = await request(base + '/api' + path, { method, headers, body: JSON.stringify(data) })
      for (const header of res.headers.getSetCookie()) {
        const [cookie] = header.split(';')
        cookies.set(cookie.split('=')[0], cookie)
      }
      if (!res.ok) throw Object.assign(Error((await res.json()).error), { status: res.status })
      return res.headers.get('content-type')?.startsWith('image/') ? await res.arrayBuffer() : await res.json()
    }
  }
  return { client, db, base }
}
