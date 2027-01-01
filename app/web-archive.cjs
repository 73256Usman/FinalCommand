'use strict'
// Private to one project. No background requests, cookies, remote credentials, or model-supplied URLs.
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto')
const desc = {
  save_reference: 'Save a public article for offline use in this project. Review each destination.',
  find_reference: 'Search saved articles offline for an exact phrase, with a link, date and text excerpt.',
  reference_changes: 'Check a saved page for changes to its extracted content after approval.',
  list_references: 'List the most recent saved articles in this project.',
  remove_reference: 'Remove a saved page from this project after confirmation.',
}
function canonical(url) {
  const u = new URL(require('./reader.cjs').cleanURL(url))
  u.hash = ''
  for (const k of Array.from(u.searchParams.keys())) {
    if (/^(utm_[a-z_]+|fbclid|gclid|mc_eid|mc_cid)$/i.test(k)) u.searchParams.delete(k)
    else if (
      /secret|auth|password|session|key|code|token|access|signed|credential|signature|email|nonce/i.test(k)
    )
      throw Error('Use an address without sign-in information.')
  }
  if (u.href.length > 520 || /[\r\n\x00-\x1f]|%0[ad]/i.test(u.href))
    throw Error('Use a short public address.')
  return u.href
}
function parse(text) {
  if (typeof text !== 'string' || text.length > 520 || /[\r\n\x00-\x1f]/.test(text)) return
  const s = text
    .replace(/[“”]/g, '"')
    .trim()
    .replace(/^(?:hey[ ,]+)?(?:(?:can (?:u|you)|please|pls) )?/i, '')
    .replace(/[.?!]$/, '')
  let m = s.match(
    /^(archive|save reference|save article|check changes (?:to|on|for)|check for changes (?:to|on|at)|remove reference|forget reference) (https:\/\/[^\s<>"']+)$/i,
  )
  if (m) {
    try {
      return {
        name: /^check/i.test(m[1])
          ? 'reference_changes'
          : /^(?:remove|forget)/i.test(m[1])
            ? 'remove_reference'
            : 'save_reference',
        url: canonical(m[2]),
      }
    } catch {
      return
    }
  }
  const kept = keeping(s)
  if (kept) return kept
  if (/^(?:list|show|review) (?:my |the )?(?:saved (?:pages|sources|references)|source archive)$/i.test(s) || LISTED.test(s))
    return { name: 'list_references' }
  m = s.match(
    /^(?:search|find in) (?:my |the )?(?:saved (?:pages|sources|references)|archive) (?:for )?"([\p{L}\p{N}_ .-]{2,96})"$/iu,
  )
  const query = m ? m[1] : plain(s)
  if (query && /[\p{L}\p{N}]/u.test(query)) return { name: 'find_reference', query }
}
// How people say it (issue 407): "save this page for me so i can read it later: https://...", "what pages did i save", "is there something about
// documentation in the pages i saved". Nothing else may stand in the message, so "save this page as a pdf" stays a job for the model.
const SITE = '(?:(?:web ?)?(?:pages?|sites?)|articles?|links?|sources?|references?|urls?)', SAVED = `(?:saved ${SITE}|(?:the )?${SITE} (?:that |which )?(?:i|we)(?: have|['’]ve)? (?:already )?saved)`
const LATER = `(?:for (?:me|us|later|offline(?: reading| use)?|later reading|reading later)|offline|(?:so (?:that )?(?:i|we) (?:can|could) |to )(?:read|open|look at|check|find|see|use)(?: (?:it|this))?(?: (?:again|later|offline|tomorrow|tonight))*|(?:to|in|into) (?:my |the )?saved ${SITE})`
const KEEP = new RegExp(`^(?:save|archive|bookmark|store|keep)(?: (?:this|the|that|a|following))*(?<what> ${SITE})?(?<why>(?:,? ${LATER})*)(?:,? (?:please|pls|thanks|thank you))*[ :,-]*$`, 'i')
function keeping(s) {
  const found = s.match(/https?:\/\/[^\s<>"']+/gi) || []
  if (found.length !== 1) return
  const url = found[0].replace(/[.,;:!?]+$/, ''), m = KEEP.exec(s.replace(found[0], ' ').replace(/\s+/g, ' ').trim())
  // "Save https://example.org/data.csv" wants the file.
  if (!m || !(m.groups.what || m.groups.why) || /^[^?]*\/[^/?]+\.(?!html?$|php$|aspx?$)[a-z][a-z\d]{1,4}$/i.test(url.replace(/[?#].*$/, ''))) return
  try { return { name: 'save_reference', url: canonical(url) } } catch {}
}
const NOW = '(?: (?:so far|already|yet|here|in this project|until now|please|pls))*'
const LISTED = new RegExp(`^(?:(?:what|which) ${SITE} (?:did (?:i|we) save|have (?:i|we) saved|(?:i|we)(?: have|['’]ve)? saved|are saved)|(?:what|which) saved ${SITE} (?:do (?:i|we) have|are there)|(?:can i see|what are|show|list|open|see|give)(?: me)?(?: all)?(?: of)?(?: my| the)? ${SAVED}|(?:do i have|are there)(?: any)? saved ${SITE}|(?:have i|did i) saved? any ${SITE}|my saved ${SITE})${NOW}$`, 'i')
// The same search without quotes. "The archive" alone can also be a folder, so here the saved pages have to be named.
const TERM = `(?:the (?:word|phrase|term) )?(['"]?)([\\p{L}\\p{N}_ .-]{2,96}?)\\1`, AMONG = `(?:any |one |all )?(?:of )?(?:my |the )?${SAVED}`, ON = '(?:about|on|mentioning|that (?:mentions|says)|with|regarding)'
const ABOUT = [
  `(?:search|check|look in|look through|look at|go through) ${AMONG} for (?:(?:something|anything) ${ON} )?${TERM}`,
  `(?:is|was) there (?:something|anything|any ${SITE}|an? ${SITE}) ${ON} ${TERM} (?:in|among|on) ${AMONG}`,
  `(?:find|search|search for|look for|look up) (?:(?:something|anything|everything) ${ON} )?${TERM} (?:in|among|on) ${AMONG}`,
  `(?:do|does|did) ${AMONG} (?:mention|talk about|say (?:something|anything) about|have (?:something|anything) about) ${TERM}`,
  `(?:what|which)(?: of)? (?:my |the )?${SAVED} (?:mentions?|talks? about|(?:is|are) about) ${TERM}`,
  `(?:did i save|have i saved) (?:any|an?) ${SITE} ${ON} ${TERM}`,
].map((re) => new RegExp(`^${re}(?: please| pls)?$`, 'iu'))
// The app answers such a search by itself, so a request that goes on after the phrase, or asks a question, is left to the model.
function plain(s) {
  const m = s.match(
    /^(?:search|find in) (?:my |the )?saved (?:pages|sources|references) for (?:the (?:word|phrase|term) )?('?)([\p{L}\p{N}_ .-]{2,96}?)\1(?: please| pls)?[.?!]?$/iu,
  ), said = m || ABOUT.map((re) => re.exec(s)).find(Boolean)
  if (!said || /^(?:who|what|when|where|which|why|how|whether|if|(?:any|some|every)(?:thing|one|where)?|all|information|info|mentions?)\b/i.test(said[2])) return
  if (/(?:^| )(?:and|or|then|but|also|plus|to|using|via)(?: |$)|[.] /i.test(said[2])) return
  // "About it" and "about sales in report.docx" mean something that the archive does not know.
  if (!m && /^(?:it|this|that|them|these|those)\b|(?:^| )(?:in|from) /i.test(said[2])) return
  return said[2].trim()
}
async function handle(x, { home, project, check, ask, signal }, read = require('./sources.cjs').readPublic) {
  const id = project()?.id
  if (!id || !home || !path.isAbsolute(home)) throw Error('Choose a project before using its saved sources.')
  const key = crypto.createHash('sha256').update(id).digest('hex')
  const folder = path.join(home, 'storages'),
    file = path.join(folder, 'references.sqlite')
  const verify = async () => {
    await check()
    if (project()?.id !== id || fs.realpathSync.native(folder).toLowerCase() !== folder.toLowerCase())
      throw Error('The project or storage folder changed.')
    for (const f of [file, file + '-journal', file + '-wal', file + '-shm']) {
      const st = fs.lstatSync(f, { throwIfNoEntry: false })
      if (st && (!st.isFile() || st.nlink !== 1 || st.isSymbolicLink() || st.size > 128 * 1024 ** 2))
        throw Error('Check the local source archive in Storage.')
    }
  }
  await verify()
  if (!fs.existsSync(file) && x.name !== 'save_reference')
    return { label: 'Saved sources', evidence: 'No pages have been saved yet.' }
  const bridge = require('./pro-bridge.cjs')
  return bridge.scratch(async (dir) => {
    const call = async (action, extra = {}) => {
      await verify()
      const r = await bridge.local(
        dir,
        path.resolve(__dirname, '../runtime/python/python.exe'),
        ['-I', '-B', '-m', 'fc_archive'],
        {
          signal,
          input: JSON.stringify({ file, key, action, url: x.url, query: x.query, ...extra }),
          timeout: 50000,
        },
      )
      if (r.error) throw Error(r.error)
      return r
    }
    let report
    if (x.name === 'save_reference' || x.name === 'reference_changes') {
      if (x.name === 'reference_changes' && !(await call('exists')).exists)
        throw Error('Save this page before checking for changes.')
      const source = await read(x.url, 0, async (url, depth) => {
        const link = canonical(url)
        if (depth > 0 && link !== url && new URL(url).search)
          throw Error('Review the canonical destination before saving this redirect.')
        await ask(
          depth
            ? 'Follow this redirect?'
            : x.name === 'reference_changes'
              ? 'Check this page for updates?'
              : 'Save this public source?',
          link +
            '\n\nThe site receives a public request. Extracted text, its URL and the time will stay in this project on the SSD.',
          'Continue',
        )
        await verify()
      })
      if (source.raw.length > 1500000) throw Error('Use a smaller article of up to 1.5 million characters.')
      report = await call('save', { html: source.raw, final: canonical(source.url), kind: source.type })
    } else {
      if (x.name === 'remove_reference')
        await ask(
          'Remove saved page?',
          x.url + '\nChat messages and previous backups are unchanged.',
          'Remove',
        )
      report = await call(x.name)
    }
    await verify()
    return {
      label: 'Saved sources',
      evidence: report.text.slice(0, 6800),
      partial: report.text.length > 6800,
      observed: new Date().toISOString(),
    }
  })
}
module.exports = { parse, handle, desc, canonical }
