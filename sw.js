importScripts('/offline-files.js')

const prefix = 'mrnity-pages-'
const cacheName = prefix + VERSION
const images = 'mrnity-images-v1'
const root = new URL(self.registration.scope).pathname === '/'
const paths = new Set(FILES.map(file => new URL(file, self.location.origin).pathname))

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName)
    const files = root ? FILES : FILES.filter(file =>
      new URL(file, self.location.origin).href.startsWith(self.registration.scope))
    await cache.addAll(files.map(file => new Request(file, { cache: 'reload' })))
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    if (root) {
      for (const key of await caches.keys()) {
        if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key)
      }
    }
    await self.clients.claim()
  })())
})

// Warm portraits separately so a missing photo never blocks app installation.
self.addEventListener('message', event => {
  if (event.data !== 'cache-portraits' || !self.registration.scope.endsWith('/voiceovers/')) return
  event.waitUntil((async () => {
    const cache = await caches.open(images)
    const pending = PORTRAITS.slice()
    async function download() {
      while (pending.length) {
        const path = pending.pop()
        try {
          if (await cache.match(path)) continue
          const response = await fetch(path)
          if (response.ok) await cache.put(path, response)
        } catch { return }
      }
    }
    await Promise.all(Array.from({ length: 4 }, download))
  })())
})

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  let path = url.pathname
  if (request.mode === 'navigate') {
    if (paths.has(path + '/index.html')) {
      event.respondWith(Response.redirect(new URL(path + '/' + url.search, url), 302))
      return
    }
    if (path.endsWith('/')) path += 'index.html'
  }
  if (paths.has(path)) {
    event.respondWith(caches.open(cacheName).then(async cache =>
      (await cache.match(path)) || fetch(request)))
  } else if (request.destination === 'image' && path.startsWith('/voiceovers/data/')) {
    event.respondWith((async () => {
      const cache = await caches.open(images)
      const cached = await cache.match(request)
      if (cached) return cached
      const response = await fetch(request)
      if (response.ok) await cache.put(request, response.clone()).catch(() => {})
      return response
    })())
  }
})
