const release = new URL(self.location.href).searchParams.get('v')
const releaseQuery = release ? '?v=' + encodeURIComponent(release) : ''
importScripts('/offline-files.js' + releaseQuery)

const prefix = 'mrnity-pages-'
const cacheName = prefix + VERSION
const images = 'mrnity-images-v1'
const root = new URL(self.registration.scope).pathname === '/'
const paths = new Set(FILES.map(file => new URL(file, self.location.origin).pathname))

const tasks = '/everydaytasks/'
const taskFiles = FILES.filter(path => path.startsWith(tasks) &&
  !/\.(ttf|eot|woff)$|primeicons-.*\.svg$/.test(path))
const scope = new URL(self.registration.scope).pathname
const core = root
  ? ['/offline.js', ...taskFiles]
  : FILES.filter(path => path.startsWith(scope))

// An unavailable file in another project must not block CheckTasks.
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName)
    await Promise.all(core.map(async path => {
      const response = await load(cache, path)
      if (!response.ok || !(await cache.match(path))) throw new Error('Offline file unavailable: ' + path)
    }))
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

const loading = new Map()
async function load(cache, path) {
  const cached = await cache.match(path)
  if (cached) return cached
  if (!loading.has(path)) {
    const work = (async () => {
      // Give mutable URLs the same release ID as the manifest, even behind a CDN.
      const versioned = path.endsWith('.html') || path === '/offline.js' || path.startsWith('/shared/')
      const response = await fetch(versioned ? path + releaseQuery : path, { cache: 'no-cache', signal: AbortSignal.timeout(15000) })
      if (response.ok) await cache.put(path, response.clone()).catch(() => {})
      return response
    })()
    loading.set(path, work.finally(() => loading.delete(path)))
  }
  return (await loading.get(path)).clone()
}

let warming
async function warm(cache, current) {
  const existing = new Set((await cache.keys()).map(req => new URL(req.url).pathname))
  const queue = [...paths].filter(path => !existing.has(path))
  const priority = path => {
    if (path.startsWith(current)) return 0
    if (/^\/(index.html|styles\/|images\/)/.test(path)) return 1
    return 2
  }
  queue.sort((a,b) => priority(a) - priority(b))
  async function next() {
    while (queue.length) {
      try { await load(cache, queue.shift()) } catch { /* Retry on reconnect. */ }
    }
  }
  await Promise.all(Array.from({ length: 5 }, next))
  // Retain the previous offline copy until the new version is complete.
  if ((await cache.keys()).length >= paths.size) {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key)
    }
  }
}

self.addEventListener('message', event => {
  if (event.data !== 'prepare-offline' || !root) return
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName)
    const folder = new URL(event.source.url).pathname.split('/')[1]
    const current = folder ? '/' + folder + '/' : '/index.html'
    if (current === tasks) {
      const files = await Promise.all(core.map(path => cache.match(path)))
      event.source.postMessage({ offline: files.every(Boolean) ? 'ready' : 'error' })
    }
    if (!self.navigator.onLine) return
    if (!warming) warming = warm(cache, current).finally(() => { warming = null })
    await warming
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
  // The download manifest must never be pinned to the installed offline release.
  if (path.startsWith('/tracker/updates/')) return
  if (path === '/offline.js' && url.searchParams.has('v') && url.searchParams.get('v') !== release) return
  if (request.mode === 'navigate') {
    if (/^\/everydaytasks\/(manage|settings)(\/index\.html|\/)?$/.test(path)) {
      path = tasks + 'index.html'
    }
    if (paths.has(path + '/index.html')) {
      event.respondWith(Response.redirect(new URL(path + '/' + url.search, url), 302))
      return
    }
    if (path.endsWith('/')) path += 'index.html'
  }
  // A previous worker may still list the placeholder at /tracker/index.html.
  // Revalidate navigations independently of the manifest, with a local fallback.
  if (root && request.mode === 'navigate' && path.startsWith('/tracker/') && path.endsWith('/index.html')) {
    event.respondWith((async () => {
      try {
        const response = await fetch(request, { cache: 'no-cache', signal: AbortSignal.timeout?.(9000) })
        if (response.ok && response.headers.get('content-type')?.includes('text/html')) {
          const copy = response.clone()
          await caches.open(cacheName).then(cache => cache.put(path, copy)).catch(() => {})
          return response
        }
        return (await caches.match(path)) || response
      } catch {
        return (await caches.open(cacheName).then(cache => cache.match(path))) ||
          (await caches.match(path)) || Response.error()
      }
    })())
    return
  }
  if (paths.has(path)) {
    event.respondWith((async () => {
      try {
        // A cached entry page would keep registering its old worker forever.
        // Discover the latest build online, keeping the complete offline copy intact.
        const entry = ['/index.html', '/sleeptracker/index.html', '/everydaytasks/index.html'].includes(path)
        if (root && entry && request.mode === 'navigate' && self.navigator.onLine) {
          try {
            const response = await fetch(path + '?check=' + Math.floor(Date.now() / 60000), {
              cache: 'no-store', signal: AbortSignal.timeout(path === '/index.html' ? 3000 : 1200)
            })
            if (response.ok && response.headers.get('content-type')?.includes('text/html')) return response
          } catch { /* Fall back to the installed release. */ }
        }
        return await load(await caches.open(cacheName), path)
      } catch {
        for (const key of await caches.keys()) {
          if (!key.startsWith(prefix) || key === cacheName) continue
          const fallback = await caches.match(path, { cacheName: key })
          if (fallback) return fallback
        }
        return Response.error()
      }
    })())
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
