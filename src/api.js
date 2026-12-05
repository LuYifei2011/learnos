let currentUser
export function requestId() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(16)).join('-')
}
export function identify(id) {
  currentUser = id
}
export async function api(path, body, method = body === undefined ? 'GET' : 'POST') {
  const headers = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (currentUser && path !== '/me') headers['X-LearnOS-User'] = currentUser
  let res
  try {
    const payload = JSON.stringify(body)
    // Let a small final progress update finish during a reload. Larger batches
    // exceed the browser's keepalive budget and are retried from IndexedDB.
    const keepalive =
      document.hidden && method === 'PUT' && path.startsWith('/items/') && new Blob([payload]).size < 60 * 1024
    res = await fetch('/api' + path, { method, headers, body: payload, cache: 'no-store', keepalive })
  } catch {
    throw new Error('暂时无法连接服务器，请检查网络后重试')
  }
  const data = await res.json()
  if (!res.ok) throw Object.assign(new Error(data.error || '操作失败'), { status: res.status })
  return data
}
