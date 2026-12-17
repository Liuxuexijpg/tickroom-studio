// The server injects only public, versioned application assets and the static HTML shell.
// No API response, cookie, user input, search parameter or fragment is a cache entry.
const manifest = /*SHELL_MANIFEST*/ null
const prefix = 'tickroom-shell-'
const key = prefix + manifest.key
const assets = new Set(manifest.assets)
self.addEventListener('install', (e) =>
  e.waitUntil(
    (async () => {
      if (!manifest.key || !assets.has('/'))
        throw Error('Offline manifest missing')
      const cache = await caches.open(key)
      await cache.addAll(
        manifest.assets.map(
          (path) =>
            new Request(path, {
              credentials: 'omit',
              cache: 'reload',
              mode: 'same-origin',
              redirect: 'error',
            }),
        ),
      )
      await self.skipWaiting()
    })(),
  ),
)
self.addEventListener('activate', (e) =>
  e.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith(prefix) && name !== key) await caches.delete(name)
      await self.clients.claim()
    })(),
  ),
)
self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin || !assets.has(url.pathname)) return
  if (url.pathname === '/') {
    if (req.mode !== 'navigate') return
    e.respondWith(
      fetch(req).catch(async () => {
        const index = await (await caches.open(key)).match('/')
        return index || Response.error()
      }),
    )
    return
  }
  if (url.search) return
  e.respondWith(
    (async () =>
      (await (await caches.open(key)).match(url.pathname)) || fetch(req))(),
  )
})
