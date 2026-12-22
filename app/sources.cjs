// Public reference endpoints. The desktop also mediates Work-mode searches.
const dns = require('node:dns').promises,
  net = require('node:net'),
  https = require('node:https')
const convert = require('./vendor/reader.cjs')
const blocked = new net.BlockList()
for (const range of [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '192.88.99.0/24',
  '192.168.0.0/16',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/3',
]) {
  const [ip, bits] = range.split('/')
  blocked.addSubnet(ip, +bits)
}
function permitted(input) {
  let u
  try {
    u = new URL(input)
  } catch {
    throw Error('Paste the full https:// address.')
  }
  if (
    u.protocol !== 'https:' ||
    u.port ||
    u.username ||
    u.password ||
    !u.hostname.includes('.') ||
    net.isIP(u.hostname) ||
    /\.(local|lan|internal|localhost|home|test|invalid|onion)\.?$/i.test(u.hostname) ||
    u.href.length > 2048
  )
    throw Error('Use a public HTTPS page with a domain name and no embedded credentials.')
  u.hash = ''
  return u
}
async function readPublic(input, depth = 0, review) {
  const u = permitted(input)
  if (review) await review(u.href, depth)
  const addrs = await dns.lookup(u.hostname, { family: 4, all: true })
  if (!addrs.length || addrs.some((x) => !net.isIPv4(x.address) || blocked.check(x.address)))
    throw Error('Only public web pages are supported.')
  const res = await new Promise((resolve, reject) => {
    const req = https.get(
      u,
      {
        agent: false,
        family: 4,
        lookup: (_h, _o, cb) => cb(null, addrs[0].address, 4),
        signal: AbortSignal.timeout(14000),
        headers: {
          'User-Agent': 'FinalCommand/1.0 (local reference reader)',
          Accept: 'text/html, text/plain, application/json, text/markdown',
          'Accept-Encoding': 'identity',
        },
      },
      resolve,
    )
    req.on('error', reject)
  })
  if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
    res.destroy()
    if (depth >= 3) throw Error('Too many redirects.')
    return readPublic(new URL(res.headers.location, u).href, depth + 1, review)
  }
  if (res.statusCode !== 200) {
    res.destroy()
    throw Error(
      'The source returned HTTP ' + res.statusCode + '. Try another public source or attach a file.',
    )
  }
  const type = res.headers['content-type']?.split(';')[0].trim().toLowerCase()
  if (
    ![
      'application/json',
      'application/vnd.github+json',
      'application/ld+json',
      'application/xml',
      'text/xml',
      'text/html',
      'application/xhtml+xml',
      'text/plain',
      'text/markdown',
      'text/csv',
    ].includes(type)
  ) {
    res.destroy()
    throw Error('Use public HTML or text. Attach PDFs with the paperclip.')
  }
  const parts = []
  let length = 0
  for await (const b of res) {
    length += b.length
    if (length > 4000000) {
      res.destroy()
      throw Error('Page exceeds 4 MB. Paste the relevant passage instead.')
    }
    parts.push(b)
  }
  return { url: u.href, raw: Buffer.concat(parts).toString('utf8'), type }
}
async function source(mode, value, review) {
  const q = String(value).trim()
  if (!q || q.length > (mode === 'read' ? 2048 : 400)) throw Error('Enter a shorter search or page address.')
  if (mode === 'wiki') {
    const { raw } = await readPublic(
      'https://en.wikipedia.org/w/api.php?action=opensearch&format=json&limit=6&search=' +
        encodeURIComponent(q),
    )
    const r = JSON.parse(raw)
    return r[1].map((title, i) => ({ title, url: r[3][i] }))
  }
  if (mode === 'papers') {
    const { raw } = await readPublic(
      'https://api.crossref.org/works?rows=6&select=title,author,issued,DOI,URL,container-title&query.bibliographic=' +
        encodeURIComponent(q),
    )
    return JSON.parse(raw).message.items.map((p) => {
      const title = p.title?.[0] || p.DOI,
        year = p.issued?.['date-parts']?.[0]?.[0] || '',
        authors = (p.author || [])
          .slice(0, 8)
          .map((a) => a.name || [a.given, a.family].filter(Boolean).join(' '))
          .join(', ')
      return {
        title,
        url: p.URL,
        citation: [authors, year, title, p['container-title']?.[0], p.URL].filter(Boolean).join('. '),
      }
    })
  }
  if (mode === 'read') {
    return page(await readPublic(q, 0, review))
  }
  throw Error('Unknown source type.')
}
function page({ url, raw, type }) {
  const links = [],
    seen = new Set([url])
  const html = type.includes('html')
  const text = html
    ? convert(raw, {
        wordwrap: false,
        formatters: {
          publicLink: (element, walk, builder) => {
            const a = element.attribs?.href
            if (a && links.length < 100 && a.length <= 2048 && !a.startsWith('#')) {
              try {
                const target = permitted(new URL(a, url).href)
                if (
                  !seen.has(target.href) &&
                  !/\b(?:access_token|token|code|password|secret|api_key|key|signature)=/i.test(target.search)
                ) {
                  const label = (n, depth) =>
                    depth > 6
                      ? ''
                      : n.type === 'text'
                        ? n.data
                        : (n.children || [])
                            .slice(0, 12)
                            .map((c) => label(c, depth + 1))
                            .join(' ')
                  const title = label(element, 0).replace(/\s+/g, ' ').trim().slice(0, 120)
                  if (title) {
                    seen.add(target.href)
                    links.push({ title, url: target.href })
                  }
                }
              } catch {}
            }
            walk(element.children, builder)
          },
        },
        baseElements: {
          selectors: ['article', 'main', 'body'],
          orderBy: 'selectors',
          returnDomByDefault: true,
        },
        selectors: ['script', 'style', 'nav', 'footer', 'form', 'img', 'iframe', 'noscript', 'svg', 'button']
          .map((selector) => ({ selector, format: 'skip' }))
          .concat([
            {
              selector: 'table',
              format: 'dataTable',
              options: { maxColumnWidth: 120, uppercaseHeaderCells: false },
            },
            { selector: 'a', format: 'publicLink' },
          ]),
      })
    : raw
  if (!text.trim() || text.includes('\x00'))
    throw Error('No usable text was returned. Try pasting an excerpt.')
  return {
    title: new URL(url).hostname,
    url,
    links,
    text: text.slice(0, 150000),
    partial: text.length > 150000,
  }
}
module.exports = { source, permitted, readPublic, page }
