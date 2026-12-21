let currentUser
export function requestId() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(16)).join('-')
}
export function identify(id) {
  currentUser = id
}
export async function api(path, body, method = body === undefined ? 'GET' : 'POST', onReply) {
  const headers = {}
  if (onReply) headers.Accept = 'application/x-ndjson'
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (currentUser && path !== '/me') headers['X-LearnOS-User'] = currentUser
  let res
  try {
    const payload = JSON.stringify(body)
    // Let a small final progress update finish during a reload. Larger batches
    // exceed the browser's keepalive budget and are retried from IndexedDB.
    const keepalive =
      method === 'PUT' && path.startsWith('/items/') && document.hidden && new Blob([payload]).size < 60 * 1024
    res = await fetch('/api' + path, { method, headers, body: payload, cache: 'no-store', keepalive })
  } catch {
    throw new Error('暂时无法连接服务器，请检查网络后重试')
  }
  if (onReply && res.ok && res.headers.get('content-type')?.startsWith('application/x-ndjson'))
    return readReply(res.body, onReply)
  const data = await res.json()
  if (!res.ok) throw Object.assign(new Error(data.error || '操作失败'), { status: res.status })
  return data
}

async function readReply(body, onReply) {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = '', reply = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      const lines = (buffer + value).split('\n')
      buffer = lines.pop()
      for (const line of lines) {
        const event = JSON.parse(line)
        if (event.error) throw Object.assign(new Error(event.error), { status: event.status })
        if (event.done?.pairs) return event.done
        // A lookup starts another round. Never append it to a provisional answer.
        if (event.lookup) reply = ''
        else if (typeof event.delta === 'string') reply += event.delta
        else throw new Error()
        onReply({ reply, lookup: event.lookup })
      }
    }
  } catch (err) {
    if (err.status) throw err
  } finally {
    reader.cancel().catch(() => {})
  }
  throw new Error('回答传输中断，请重新发送。')
}
