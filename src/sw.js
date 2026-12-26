// Keeps a copy of the app for when there's no network. The build puts FILES,
// a list of everything in it, and VERSION before this.
/* global FILES, VERSION */

// Other projects can share this origin, and so its caches.
const PREFIX = 'crew-stars-'
const CACHE = PREFIX + VERSION
/** How long to wait for the latest page before making do with the copy. */
const PATIENCE_MS = 5000

self.addEventListener('install', event => {
  self.skipWaiting()
  event.waitUntil(caches.open(CACHE).then(cache =>
    cache.addAll(FILES.map(file => new Request(file, {cache: 'no-cache'})))))
})

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(names => Promise.all(
    names.filter(name => name.startsWith(PREFIX) && name !== CACHE).map(name => caches.delete(name))
  )))
})

// Always the latest page if possible, as different versions can't play together.
const getPage = async url => {
  try {
    const response = await fetch(url, {cache: 'no-cache', signal: AbortSignal.timeout(PATIENCE_MS)})
    if (response.ok) return response
  } catch {
    // Fall back on the copy.
  }
  return (await caches.match('./', {cacheName: CACHE})) ?? fetch(url)
}

self.addEventListener('fetch', event => {
  const {request} = event
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return
  if (request.mode === 'navigate') event.respondWith(getPage(request.url))
  // The page's check for a newer version has to be a real one.
  else if (request.url !== self.registration.scope) {
    event.respondWith(caches.match(request, {cacheName: CACHE}).then(copy => copy ?? fetch(request)))
  }
})
