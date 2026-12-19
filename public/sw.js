const prefix = 'learnos-shell-'
const version = prefix + (new URL(self.location.href).searchParams.get('build') || '1')
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(version).then(async (cache) => {
      await cache.addAll(['/', '/tutor.webp', '/mark.svg', '/app.webmanifest'])
      const html = await (await cache.match('/')).text()
      const assets = [...html.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g)].map((m) => m[1])
      await cache.addAll(assets)
    })
  )
})
self.addEventListener('activate', (e) => {
  // Wait for pages controlled by the previous worker to close before retiring its assets.
  e.waitUntil(caches.keys().then(async (names) => {
    await Promise.all(names.filter(name => name.startsWith(prefix) && name !== version).map(name => caches.delete(name)))
    await self.clients.claim()
  }))
})
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.search) return
  const asset = url.pathname.startsWith('/assets/')
  if (!asset && !['/', '/tutor.webp', '/mark.svg', '/app.webmanifest'].includes(url.pathname)) return
  e.respondWith(
    (async () => {
      const cache = await caches.open(version)
      const stored = await cache.match(e.request)
      if (asset && stored) return stored
      try {
        const response = await fetch(e.request)
        if (response.ok) await cache.put(e.request, response.clone())
        return response
      } catch {
        return stored || Response.error()
      }
    })()
  )
})
