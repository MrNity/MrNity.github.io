const scopeUrl = new URL(self.registration.scope)

const CACHE_PREFIX =
  `game-calendar-images:${scopeUrl.pathname}:`

const CACHE_NAME = `${CACHE_PREFIX}v1`
const MAX_IMAGES = 180

function allowedImage(rawUrl) {
  try {
    const url = new URL(rawUrl, self.registration.scope)

    return (
      url.origin === scopeUrl.origin &&
      (/^\/cdn\/[\w-]+\/items\/[\w-]+\.(png|webp|jpe?g)$/i.test(url.pathname) ||
        url.pathname.startsWith(`${scopeUrl.pathname}data/games/`) ||
        url.pathname.startsWith(`${scopeUrl.pathname}assets/`)) &&
      /\.(svg|png|jpe?g|webp|avif|gif)$/i.test(url.pathname)
    )
  } catch {
    return false
  }
}

// Сериализуем записи, чтобы ограничение размера не ломалось
// при одновременной загрузке нескольких картинок.
let writeQueue = Promise.resolve()

function storeImage(request, response) {
  writeQueue = writeQueue
    .catch(() => {})
    .then(async () => {
      const cache = await caches.open(CACHE_NAME)
      await cache.put(request, response)

      const keys = await cache.keys()
      const extra = keys.length - MAX_IMAGES

      for (const key of keys.slice(0, Math.max(0, extra))) {
        await cache.delete(key)
      }
    })

  return writeQueue
}

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys()

      await Promise.all(
        names
          .filter((name) =>
            name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME,
          )
          .map((name) => caches.delete(name)),
      )

      await self.clients.claim()
    })(),
  )
})

self.addEventListener('fetch', (event) => {
  if (
    event.request.method !== 'GET' ||
    !allowedImage(event.request.url)
  ) {
    return
  }

  const task = (async () => {
    let cached

    try {
      const cache = await caches.open(CACHE_NAME)
      cached = await cache.match(event.request)
    } catch {
      // Cache Storage может быть недоступен.
    }

    if (cached) {
      return { response: cached, persistence: Promise.resolve() }
    }

    const response = await fetch(event.request)

    const persistence = response.ok
      ? storeImage(event.request, response.clone()).catch(() => {})
      : Promise.resolve()

    return { response, persistence }
  })()

  event.respondWith(task.then((result) => result.response))

  event.waitUntil(
    task
      .then((result) => result.persistence)
      .catch(() => {}),
  )
})

self.addEventListener('message', (event) => {
  if (event.data?.type !== 'CACHE_IMAGES') return

  const urls = Array.isArray(event.data.urls)
    ? [...new Set(event.data.urls)]
        .filter((url) => typeof url === 'string' && allowedImage(url))
        .slice(0, MAX_IMAGES)
    : []

  event.waitUntil(
    (async () => {
      // Последовательно: не создаём десятки параллельных запросов.
      for (const url of urls) {
        try {
          const cache = await caches.open(CACHE_NAME)
          if (await cache.match(url)) continue

          const response = await fetch(url)

          if (response.ok) {
            await storeImage(url, response)
          }
        } catch {
          // Одна недоступная иконка не прерывает прогрев остальных.
        }
      }
    })(),
  )
})
