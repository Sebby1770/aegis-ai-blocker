// CACHE and FILES are generated for each web build by offline-build.ts.
// Install the full static site atomically. A failed download or a mixed
// deployment must leave the last working version in control.
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE)
      const requests = Object.entries(FILES).map(
        ([path, integrity]) =>
          new Request(path, {
            integrity,
            mode: 'same-origin',
            credentials: 'omit',
            cache: 'reload',
            redirect: 'error',
          }),
      )
      try {
        await cache.addAll(requests)
      } catch (error) {
        await caches.delete(CACHE)
        throw error
      }
    })(),
  )
})

// Wait for open tabs to close naturally before retiring their lazy chunks.
// Other applications can share this origin and own unrelated caches.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys()
      for (const name of names) {
        if (name === 'aegis-v1' || (name !== CACHE && /^aegis-shell-[0-9a-f]{64}$/.test(name))) {
          await caches.delete(name)
        }
      }
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('message', (event) => {
  if (event.data !== 'aegis:check-shell') return
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE)
      const saved = new Set((await cache.keys()).map((request) => new URL(request.url).pathname))
      const ready = Object.keys(FILES).every((name) => saved.has(name))
      event.source?.postMessage({ type: 'aegis:shell', ready })
    })(),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (
    url.origin !== self.location.origin ||
    request.method !== 'GET' ||
    request.headers.has('Authorization') ||
    request.headers.has('Range') ||
    /^\/api(?:\/|$)/.test(url.pathname)
  )
    return

  // Never store navigation URLs (including magic links), personalized HTML,
  // runtime downloads or API data. Only return the pristine build shell.
  const route =
    /^\/(?:app(?:\/.*)?|install|catalog|features|faq|philosophy|pricing|privacy|terms|refunds|support|changelog|security)?\/?$/
  const path =
    request.mode === 'navigate' && route.test(url.pathname)
      ? '/index.html'
      : url.search
        ? null
        : url.pathname
  if (!path || !Object.hasOwn(FILES, path)) return

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE)
      return (await cache.match(path, { ignoreVary: true })) ?? fetch(request)
    })(),
  )
})
