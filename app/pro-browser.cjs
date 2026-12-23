'use strict'
// Each browser receives one reviewed page through an in-memory proxy. No account or host file access.
const http = require('node:http'),
  { randomUUID } = require('node:crypto')
const { mcp } = require('./pro-bridge.cjs')
module.exports = async function preview(dir, html, { kind, button, signal, trace }) {
  const route = '/' + randomUUID()
  let url
  let served = 0
  const proxy = http.createServer((req, res) => {
    if (req.url === '/favicon.ico') {
      res.writeHead(204)
      res.end()
      return
    }
    if ((req.url !== url && req.url !== route) || req.method !== 'GET' || served >= 8) {
      res.writeHead(403)
      res.end()
      return
    }
    served++
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy':
        "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'; worker-src 'none'",
    })
    res.end(html)
  })
  proxy.on('connect', (_req, s) => s.destroy())
  proxy.on('upgrade', (_req, s) => s.destroy())
  await new Promise((resolve, reject) => {
    proxy.once('error', reject)
    proxy.listen(0, '127.0.0.1', resolve)
  })
  url = 'http://127.0.0.1:' + proxy.address().port + route
  const clean = (s) =>
    s
      .replaceAll(url, '(preview)')
      .replaceAll(dir, '(temporary)')
      .replace(/(?:### )?page url: .*/gi, '')
      .trim()
  const once = () =>
    mcp(
      dir,
      kind,
      { signal, proxy: 'http://127.0.0.1:' + proxy.address().port, trace },
      async ({ call }) => {
        const get = async (n, a = {}) => {
          const v = await call(n, a)
          trace?.(n + ' ' + v.content.slice(0, 330))
          if (/^(?:### Error|Error:|Error executing tool)/i.test(v.content))
            throw Error('Browser action did not complete. Check the page and try again.')
          return v.content
        }
        if (kind === 'playwright') {
          await get('browser_navigate', { url })
          if (!served) throw Error('The isolated page could not load.')
          let snap = await get('browser_snapshot')
          if (button) {
            const matches = snap
              .split('\n')
              .map((line) => line.match(/^\s*-\s*button "([^"]+)"[^\n]*?\[ref=(e\d+)\]/))
              .filter((m) => m && m[1].toLowerCase() === button.toLowerCase())
            if (matches.length !== 1)
              throw Error(
                'No unique button with that label. Check the page without a click to see its controls.',
              )
            await get('browser_click', { target: matches[0][2], element: matches[0][1] })
            snap = await get('browser_snapshot')
          }
          if (!snap.trim() || /chrome-error:|ERR_(?:FAILED|BLOCKED)|\b403 Forbidden\b/.test(snap))
            throw Error('The preview was blocked or left the page.')
          return clean(
            snap.includes('### Snapshot')
              ? snap
                  .split('### Snapshot')
                  .at(-1)
                  .replace(/^\s*r\d+\s*/, '')
              : snap,
          )
            .replace(/\s*\[ref=e\d+\]/g, '')
            .replace(/^```yaml\s*|\s*```$/g, '')
            .slice(0, 4600)
        }
        const pages = await get('list_pages')
        const id = pages.match(/(?:^|\n)\s*(\d+):\s*about:blank/i)?.[1]
        if (!id) throw Error('No isolated browser tab was available.')
        const pageId = Number(id)
        await get('navigate_page', { pageId, type: 'url', url, timeout: 12000 })
        if (!served) throw Error('The isolated page could not load.')
        const snap = await get('take_snapshot', { pageId })
        const log = await get('list_console_messages', { pageId, pageSize: 20 })
        return clean(snap).slice(0, 2300) + '\n\n' + clean(log).slice(0, 2300)
      },
    )
  try {
    // The first start of the browser on a PC can be slow. If the page was never asked for, nothing happened yet, so it is safe to try again.
    return await once().catch((e) => {
      if (served || signal?.aborted) throw e
      trace?.('second try: ' + e.message)
      return once()
    })
  } finally {
    proxy.close()
    proxy.closeAllConnections()
  }
}
