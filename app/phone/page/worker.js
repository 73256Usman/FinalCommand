// Keeps the empty page on the phone. It opens at once then, and it can say what is wrong when the PC does not answer.
// It never sees a chat: whatever comes from the PC under /api/ goes past it.
const PARTS = ['/', '/page.css', '/page.js', '/inside.js', '/text.js', '/formula.js', '/version.js', '/steps.json', '/icon.png', '/app.webmanifest']
// All of them or none, so parts of two versions never come together.
async function fill() {
  const kept = await caches.open('page')
  await kept.addAll(PARTS.map((place) => new Request(place, { cache: 'reload' })))
  return kept
}
async function part(place, request) {
  const kept = await caches.open('page')
  // The page throws the kept one away when the app on the PC is newer. The next opening brings the new one.
  return (await kept.match(place)) || (place === '/' && (await fill().then(() => kept.match(place), () => null))) || fetch(request)
}
addEventListener('install', (e) => e.waitUntil(fill().then(() => skipWaiting())))
addEventListener('activate', (e) => e.waitUntil(clients.claim()))
addEventListener('fetch', (e) => {
  const { origin, pathname } = new URL(e.request.url)
  if (e.request.method === 'GET' && origin === location.origin && PARTS.includes(pathname)) e.respondWith(part(pathname, e.request))
})
