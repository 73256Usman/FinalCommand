'use strict'
// From a few words or a link to the right model file for this PC. Nothing is saved here.
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  crypto = require('node:crypto')
const weights = require('./model-weights.cjs')
const MiB = 1048576
const gb = (bytes) => (bytes / 1e9).toFixed(bytes < 1e10 ? 1 : 0) + ' GB'

// ---- What the person wants ----
const FAMILY =
  'qwen|qwq|llama|gemma|mistral|ministral|mixtral|magistral|devstral|codestral|phi|deepseek|glm|granite|nemotron|gpt[- ]?oss|ornith|lfm|bonsai|smollm|olmo|exaone|hermes|command[- ]r|falcon|internlm|kimi|minimax|ernie|hunyuan|seed[- ]oss|starcoder|jamba|mellum|solar|tulu|apertus'
// These also name rocks, rockets and people, so the message has to be about nothing else or say that a model is meant.
const COMMON = /^(?:solar|falcon|granite|phi|hermes|ernie|gemma|mistral|llama|kimi|command[- ]r)\b/i
const ALONE = /^\W*(?:(?:models?|please|now|instead|again|on (?:my|this) (?:pc|computer|laptop)|for me)\W*)*$/i
const NAMED = new RegExp(`\\b(?:${FAMILY})[\\w.:-]*(?:[ -](?:v?\\d[\\w.:-]*|e\\d+b|a\\d+b|it|instruct|coder|chat|flash|mini|small|nano|large|medium|vl|next|max|pro|air|r\\d[\\w.-]*))*`, 'i')
const GET = /\b(?:install|download|get|grab|fetch|add|pull|plug ?in|set ?up|load|try(?: out)?|use|switch to|put|want|need|recommend|give)\b/i
const TAKE = /\b(?:install|download|grab|fetch|pull|plug ?in|set ?up)\b/i
const OTHER =
  /\b(?:how (?:do|can|would|should|does|to)|why|explain|write|script|function|class|code (?:that|to|which)|program|tutorial|django|rails|sqlalchemy|prisma|orm|schema|data model|3d|cad|sketchup|blender|stl|financial model|pricing model|car model|excel|spreadsheet)\b/i
const QUANT = /\b(?:UD-)?I?Q\d(?:_[A-Z0-9]+)*\b/i
const clip = (s) => s.replace(/[)\]}>.,;:!?'"]+$/, '')
const LINK = /(?:https?:\/\/|\b(?:hf\.co|huggingface\.co|modelscope\.cn|modelscope\.ai|ollama\.com)\/)[^\s"'`<>]+/i

// A place on the web where a model lies. Any other https address counts when it ends in .gguf.
function source(text) {
  const s = String(text || '')
  const run = /\bollama\s+(?:run|pull)\s+([\w./:-]+)/i.exec(s)?.[1]
  if (run && !/^(?:hf\.co|huggingface\.co)\//i.test(run)) return ollama(clip(run))
  const cli = /(?:^|\s)-hf(?:-repo)?\s+([\w.-]+\/[\w.-]+)(?::([\w-]+))?/.exec(s)
  if (cli) return { site: 'huggingface', repo: cli[1], quant: cli[2] }
  const raw = clip(LINK.exec(s)?.[0] || '')
  if (!raw) return null
  let u, p
  try {
    u = new URL(/^https?:/i.test(raw) ? raw : 'https://' + raw)
    p = decodeURIComponent(u.pathname).split('/').filter(Boolean)
  } catch {
    return null
  }
  const host = u.hostname.toLowerCase().replace(/^www\./, '')
  if (host === 'huggingface.co' || host === 'hf.co') {
    if (p.length < 2 || /^(?:datasets|spaces|docs|blog|papers|collections|api|settings|join|login|models|organizations|learn|posts|tasks|chat)$/i.test(p[0])) return null
    const [name, quant] = p[1].split(':')
    if (['blob', 'resolve', 'raw'].includes(p[2]) && p.length > 4) return { site: 'huggingface', repo: p[0] + '/' + name, revision: p[3], file: p.slice(4).join('/') }
    const shown = u.searchParams.get('show_file_info') // The address after a click on a file of the page.
    return { site: 'huggingface', repo: p[0] + '/' + name, quant, file: /\.gguf$/i.test(shown || '') ? shown : undefined, revision: p[2] === 'tree' ? p[3] : undefined, folder: p[2] === 'tree' ? p.slice(4).join('/') : undefined }
  }
  if (host === 'modelscope.cn' || host === 'modelscope.ai') {
    const m = p[0] === 'models' ? p.slice(1) : null
    if (!m || m.length < 2) return null
    const file = u.searchParams.get('filePath') || (m[2] === 'resolve' ? m.slice(4).join('/') : m[2] === 'file' && m[3] === 'view' ? m.slice(5).join('/') : '')
    return { site: 'modelscope', host, repo: m[0] + '/' + m[1], file: file || undefined }
  }
  if (host === 'ollama.com') return p[0] === 'library' && p[1] ? ollama(p[1]) : p.length >= 2 && !/^(?:blog|search|docs|download)$/.test(p[0]) ? ollama(p[0] + '/' + p[1]) : null
  if (/\.gguf$/i.test(u.pathname)) return { site: 'direct', url: u.href, file: p.at(-1) }
  return null
}
const ollama = (name) => {
  const [repo, tag = 'latest'] = name.split(':')
  return { site: 'ollama', repo: repo.includes('/') ? repo : 'library/' + repo, tag }
}
// A short request for a model. Work with other kinds of models and questions of how something is done stay out.
function wants(text) {
  const s = String(text || '').trim()
  if (!s || s.length > 1200) return null
  // "Stop it, don't download the model" says the same twice. "Stop, don't cancel the download" does not.
  const stop = /^\W*(?:(?:please|can you|could you|pls|now)\W+)*(?:stop|cancel|abort)\b(.*)$/is.exec(s)?.[1].replace(WHY, '').replace(/\b(?:do not|don['’]?t)\s+(?=download|install|load)/gi, '')
  if (/\b(?:download|install|model)/i.test(stop) && only(stop, STOPPING)) return { op: 'cancel' }
  if (s.length < 120 && /\b(?:how far|progress|status|how long|done|finished|ready)\b/i.test(s) && /\b(?:model (?:download|install\w*)|download(?:ing)? (?:of )?(?:the |my )?model|install\w* (?:the |my )?model)\b/i.test(s)) return { op: 'progress' }
  if (/\b(?:don['’]?t|do not|never)\s+(?:\w+\s+)?(?:install|download|get|fetch|pull|set ?up|add)\b/i.test(s)) return null
  const link = source(s)
  const quant = QUANT.exec(s.replace(LINK, ' '))?.[0]
  if (link) {
    const rest = s.replace(/\bollama\s+(?:run|pull)\b/i, ' install ').replace(LINK, ' ').replace(/(?:^|\s)(?:llama-(?:server|cli)\s+)?-hf\s+\S+/, ' install ').trim()
    if (OTHER.test(rest.split(THEN)[0])) return null
    if (GET.test(rest) && !/\b(?:summari[sz]e|compare|review|what (?:is|does)|tell me|read)\b/i.test(rest)) return { op: 'install', link, quant, more: compound(rest) }
    // Only the link: the person is asked before gigabytes are loaded.
    return /[a-z]{3}/i.test(rest.replace(/\b(?:here|hey|hi|hello|this|that|model|please|link|the|is|one|check|it|out|for|me|thanks|thank|you)\b/gi, '')) ? null : { op: 'install', link, quant, bare: true }
  }
  // The model has to be what is asked for, right after the verb. "Download the report and use the small model" is other work.
  const first = s.split(THEN)[0]
  if (first.length > 260 || OTHER.test(first)) return null
  const more = compound(s), lead = LEAD.exec(first)
  if (!lead) return null
  const rest = first.slice(lead.index + lead[0].length), take = TAKE.test(lead[0])
  const name = NAMED.exec(rest)
  const page = /^([\w.-]+)\/([\w.-]+)(?::([\w-]+))?(?=[\s,.!?]|$)/.exec(rest)
  if (page && !/\.\w{1,5}$/.test(page[2].replace(/\.gguf$/i, '').replace(/\.\d\w*$/, '')) && (/gguf/i.test(page[2]) || NAMED.test(page[2]))) return { op: 'install', link: { site: 'huggingface', repo: page[1] + '/' + page[2], quant: page[3] }, quant, more }
  if (name?.index === 0) {
    const after = rest.slice(name[0].length)
    if (/^\W*(?:api|key|library|package|sdk|extension|plugin|desktop|app|dataset|data|paper|values?|coefficients?|section|file|results?|docs?|website|logo|account|client|server)\b/i.test(after)) return null
    // "Add Hermes 3 bags to the list" names no model. After any other verb than install, only words of such an order may follow.
    if (!/\binstall\b/i.test(lead[0]) && !only(/\b(?:download|pull)\b/i.test(lead[0]) ? after.replace(FOR, '') : after.replace(ALSO, ' '), AFTER)) return null
    if (!/\d|\w[ -]\w/.test(name[0]) && !/\b(?:model|llm|ai)\b/i.test(first)) return null
    // "In Q4" belongs to the name. Behind "install" only a noun such as "sticker" shows that something else is meant. Behind "download" every word was looked at above.
    const left = after.replace(new RegExp(`(?:\\b(?:in|as|at|with)\\s+)?${QUANT.source}`, 'i'), ' '), alone = ALONE.test(left)
    if (COMMON.test(name[0]) && !alone && !(take && (!/\binstall\b/i.test(lead[0]) || /^\s*(?:[^\w\s]|(?:for|from|in|with|on|as|that|which|and|at|to|via|locally|so)\b)/i.test(left))) && !/\b(?:models?|llm|ai|gguf|\d+(?:\.\d+)?b)\b/i.test(first)) return null
    const asked = { op: 'install', name: name[0].replace(QUANT, '').replace(/[-_. ]+$/, ''), quant, more, ...(!alone && { wider: true }) }
    // "Use X" may mean a model that is already here. Only a missing one is looked up.
    return take || /\b(?:get|add)\b/i.test(lead[0]) ? asked : !more && alone ? { ...asked, missing: true } : null
  }
  if (!/^(?:models?|llms?|ai)\b(?!\s+(?:section|card|file|name|class|parameter|field|chapter|page|table|column|to the|in the|of the|from the|paper|policy|report|tool|app|agent|assistant))/i.test(rest)) return null
  // "The new model kitchen" and "the best AI pictures" are no models. Only a noun behind the word says so.
  if (!/^(?:models?|llms?|ai(?: models?)?)(?=\W*$|\s*[^\w\s]|\s+(?:for|on|that|thats|which|to|with|without|and|or|but|so|as|than|because|please|pls|asap|rn|now|today|again|here|there|around|locally|available|possible|ever|out|from|by|at|you|u|it|i|we|my|this|the|your|can|could|fits|runs|works|in|under|below|over|up|of)\b)/i.test(rest)) return null
  const own = /\b(?:my|this|the) (?:pc|computer|laptop|device|machine|system)\b/i.test(first)
  if (!/\b(?:ai|local|language|llm|gguf|coding|chat)\b/i.test(lead[0] + rest.split(/\s/)[0]) && !/\b(?:best|better|good|fast\w*|strong\w*|small\w*|big\w*|smart\w*|right|new|another)\b/i.test(lead[0]) && !(take && /^\W*$/.test(rest.replace(/^\w+/, '').replace(/\b(?:please|for me|now)\b/gi, ''))) && !own) return null
  if (/\b(?:use|try|load|switch to|give|find|recommend|put)\b/i.test(lead[0]) && !/\b(?:install|download)\b/i.test(first)) return null
  return { op: 'install', best: true, small: /\b(?:small\w*|fast\w*|light\w*|tiny)\b/i.test(first), quant, more }
}
const LEAD = new RegExp(String.raw`\b(?:(?:install|download|grab|fetch|pull|plug ?in|set ?up|get|add|load|try(?: out)?|use|switch to|find|recommend|give|put)\b(?:\s+(?:and|install|download|use|set ?up))*(?:\s+(?:me|us|up|a|an|the|this|that|new|newest|latest|another|some|good|best|better|great|small(?:er|est)?|bigg?(?:er|est)?|large(?:r|st)?|fast(?:er|est)?|strong(?:er|est)?|smart(?:er|est)?|light|lightweight|tiny|right|other|possible|local|language|open|source|coding|chat|vision|reasoning|gguf|llm(?= model)|ai(?= (?:model|llm))|version of))*(?:\s+(?:model|llm)(?=\s*:|\s+(?:called|named|(?:${FAMILY}))))?(?:\s+(?:called|named))?)[\s:]+(?=\S)`, 'i')
const NAMES = new RegExp(NAMED.source + '|' + QUANT.source, 'gi')
// Only names of models and these words? Checked word by word, because one pattern for all of it takes minutes with a long list.
const only = (s, words) => (s.replace(NAMES, ' ').match(/[\p{L}\p{N}']+/gu) || []).every((w) => words.test(w))
const WHY = /[\s,;.!-]+(?:because|since|it(?:'?s| is| takes)|i (?:changed|do not|don'?t|no longer)|never ?mind)\b.*$/is
const STOPPING = /^(?:stop|cancel|abort|(?:download|install)\w*|loading|getting|pulling|fetching|all|of|the|this|that|it|my|new|current|running|ai|models?|please|pls|now|again|thanks?|you|for|me)$/i
// "Download X for my homework": what follows says why, not what.
const FOR = /\b(?:for|with|so|because|since|as|it|and (?:install|load|try|test|run|start|set ?up|switch))\b.*$/is
const ALSO = /\band (?:install|load|try|test|run|start|set ?up|switch to)(?: (?:it|that|this))?\b/gi
const AFTER = /^(?:the|one|small\w*|big\w*|large\w*|fast\w*|tiny|models?|llms?|gguf|version|quant\w*|please|pls|now|today|instead|again|too|here|locally|offline|asap|thanks?|you|if|possible|can|[2-8]bit|[2-8]|bits?|b?f(?:16|32)|in|as|an?|second|for|me|us|coding|chat\w*|work|working|writing|on|to|onto|my|this|pc|computer|laptop|machine|device|system|drive|app|from|via|hugging|face|huggingface|hf|co|com|ollama|modelscope|unsloth|bartowski|web|internet|and|base|distill\w*|thinking|reasoning|plus|abliterated|uncensored|scout|maverick|qat)$/i
const THEN = /[,.;]?\s+(?:and then|then|after (?:that|this)|and (?=(?:write|create|make|tell|explain|open|build|summari[sz]e|help|use)\b))/i
const compound = (s) => THEN.test(s)

// ---- Looking it up ----
class Problem extends Error {}
// Every refusal says what happened, why, and what helps.
const refused = (host, status) =>
  status === 401 || status === 403
    ? `${host} only gives this file to people who signed in or accepted its terms. Another copy of the model often works: tell me its name and I look for one.`
    : status === 404 || status === 410
      ? `The file is no longer at this address on ${host}. Please check the link, or tell me the name of the model.`
      : status === 429
        ? `${host} has had too many requests and asks for a pause. Please try again in a few minutes.`
        : status >= 500
          ? `${host} has a problem of its own right now (answer ${status}). Please try again later.`
          : `${host} refused the request (answer ${status}). Please try again later or use another link.`
// Why nothing arrives: this PC is offline, or only that one site does not answer.
const silent = async (host, e) => {
  const status = Number(/^answer (\d{3})$/.exec(e?.message || '')?.[1])
  if (status) return refused(host, status)
  const online = await Promise.any(['huggingface.co', 'www.microsoft.com'].map((h) => net.lookup(h).then((r) => r.length || Promise.reject()))).catch(() => 0)
  return online ? `${host} does not answer, although the internet works. Please try again later. A firewall or VPN can also block it.` : 'This PC has no internet connection right now. Please connect it and try again.'
}
// The way to the web follows Windows: the certificates it trusts (antivirus programs and company networks add
// their own) and the proxy it uses. Prepared once, with the first request, so the start stays quick.
let way
async function prepare(proxyFor = (url) => (process.versions.electron && !process.env.ELECTRON_RUN_AS_NODE ? require('electron').session.defaultSession.resolveProxy(url) : '')) {
  try {
    const tls = require('node:tls'), known = tls.getCACertificates('default')
    tls.setDefaultCACertificates([...new Set([...known, ...tls.getCACertificates('system')])])
  } catch {}
  try {
    const at = /^(?:PROXY|HTTPS) ([^\s;]+)/.exec((await proxyFor('https://huggingface.co/')) || '')?.[1]
    if (at) require('node:http').setGlobalProxyFromEnv({ HTTPS_PROXY: 'http://' + at, NO_PROXY: 'localhost,127.0.0.1,::1' })
    return at || ''
  } catch {
    return ''
  }
}
const net = { fetch: async (...a) => (await (way ??= prepare()), fetch(...a)), lookup: (host) => require('node:dns').promises.lookup(host, { all: true }) }
const OWN = /^(?:0|10|127|169\.254|192\.168|172\.(?:1[6-9]|2\d|3[01])|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.|^(?:::1?$|f[cd]|fe[89ab]|::ffff:)/i
const SITES = /(?:^|\.)(?:huggingface\.co|hf\.co|modelscope\.cn|modelscope\.ai|ollama\.ai|ollama\.com)$/
// Every step of the way has to be https on the public web. A link must never reach a device in the home network.
async function follow(url, options = {}) {
  for (let n = 0; n < 6; n++) {
    const u = new URL(url)
    if (u.protocol !== 'https:' || u.username || u.password) throw new Problem('Only links that start with https are used.')
    if (!SITES.test(u.hostname)) {
      const all = await net.lookup(u.hostname.replace(/^\[|\]$/g, '')).catch(() => [])
      if (!all.length) throw Object.assign(new Problem(`${u.hostname} was not found. Please check the link and the internet connection.`), { lost: true })
      if (all.some((a) => OWN.test(a.address))) throw new Problem('This link leads into a private network, not to a public page.')
    }
    const r = await net.fetch(u.href, { ...options, redirect: 'manual' })
    if (![301, 302, 303, 307, 308].includes(r.status)) return r
    const next = r.headers.get('location')
    await r.body?.cancel()
    if (!next) throw Error('answer without an address')
    url = new URL(next, u).href
  }
  throw new Problem('This link leads in a circle.')
}
async function ask(url, options = {}) {
  let last
  for (let i = 0; i < 3; i++) {
    try {
      const r = await follow(url, { signal: AbortSignal.timeout(25000), ...options })
      if (r.status === 429 || r.status >= 500) throw Error('answer ' + r.status)
      return r
    } catch (e) {
      if (e instanceof Problem) throw e
      last = e
      await new Promise((r) => setTimeout(r, 400 * (i + 1)))
    }
  }
  throw new Problem(await silent(new URL(url).hostname, last), { cause: last })
}
async function json(url, what) {
  const r = await ask(url)
  if (r.status === 401 || r.status === 403 || r.status === 404) {
    await r.body?.cancel()
    return null
  }
  if (!r.ok) throw new Problem(refused(new URL(url).hostname, r.status))
  return r.json()
}
const HF = 'https://huggingface.co'
const inPath = (p) => p.split('/').map(encodeURIComponent).join('/')
async function listing(at) {
  if (at.site === 'direct') return [{ path: at.file, size: 0, url: at.url }]
  if (at.site === 'huggingface') {
    const rev = encodeURIComponent(at.revision || 'main'), rows = []
    let url = `${HF}/api/models/${inPath(at.repo)}/tree/${rev}?recursive=1`
    for (let n = 0; url && n < 6; n++) {
      const r = await ask(url)
      if (r.status === 401 || r.status === 403 || r.status === 404) return null
      if (!r.ok) throw new Problem(refused('huggingface.co', r.status))
      rows.push(...(await r.json()))
      const next = /<([^>]+)>;\s*rel="next"/.exec(r.headers.get('link') || '')?.[1]
      url = next && new URL(next).origin === HF ? next : ''
    }
    return rows.filter((f) => f.type === 'file').map((f) => ({ path: f.path, size: f.lfs?.size ?? f.size, sha256: f.lfs?.oid, url: `${HF}/${inPath(at.repo)}/resolve/${rev}/${inPath(f.path)}` }))
  }
  if (at.site === 'modelscope') {
    const base = `https://${at.host || 'modelscope.cn'}`
    const d = await json(`${base}/api/v1/models/${inPath(at.repo)}/repo/files?Revision=master&Recursive=true`, 'The files of ' + at.repo)
    return d?.Data?.Files?.filter((f) => f.Type === 'blob').map((f) => ({ path: f.Path, size: f.Size, sha256: f.Sha256, url: `${base}/models/${inPath(at.repo)}/resolve/master/${inPath(f.Path)}` })) || null
  }
  const base = `https://registry.ollama.ai/v2/${inPath(at.repo)}`
  const d = await json(`${base}/manifests/${encodeURIComponent(at.tag)}`, 'This model')
  if (!d) return null
  const name = at.repo.replace(/^library\//, '').replace(/\//g, '-') + (at.tag === 'latest' ? '' : '-' + at.tag)
  return (d.layers || [])
    .filter((l) => /image\.(?:model|projector)$/.test(l.mediaType))
    .map((l) => ({ path: (/projector$/.test(l.mediaType) ? 'mmproj-' : '') + name + '.gguf', size: l.size, sha256: l.digest.replace('sha256:', ''), url: `${base}/blobs/${l.digest}` }))
}
// Publishers that convert many models with care. Others are used when nobody of these has the model.
const TRUSTED = /^(?:unsloth|ggml-org|bartowski|lmstudio-community|qwen|google|mistralai|openai|nvidia|ibm-granite|microsoft|liquidai|ornith-ai|deepseek-ai|zai-org|allenai|huggingfacetb|meta-llama|moonshotai|tiiuae|coherelabs)\//i
const weight = (m) => (m.downloads || 0) * (TRUSTED.test(m.id) ? 20 : 1)
const converted = async (repo) =>
  ((await json(`${HF}/api/models?filter=gguf,base_model:quantized:${inPath(repo)}&sort=downloads&direction=-1&limit=30`, 'The model list')) || []).filter((m) => !m.gated).sort((a, b) => weight(b) - weight(a))
const words = (s) => s.toLowerCase().replace(/(\D)[ -](?=\d)/g, '$1').split(/[^a-z0-9.]+/).filter(Boolean)
const NEUTRAL = /^(?:gguf|it|instruct|chat|hf|i1|imatrix|q\d.*|\d{4,8})$/
const SIZEWORD = /^(?:\d+(?:\.\d+)?[bm]|e\d+b|a\d+(?:\.\d+)?b|mini|small|nano|tiny|medium|large)$/
const spelled = (id) => words(id.split('/')[1].replace(/_/g, '-'))
// Every asked word has to be in the name. What the name says beyond that must not be another kind of model.
function matches(rows, name) {
  const want = words(name).filter((w) => !/^(?:model|the|a|new|latest)$/.test(w))
  const joined = want.join('')
  return rows
    .map((m) => {
      const has = spelled(m.id), text = has.join('')
      if (!want.every((w) => has.includes(w) || (w.length > 2 && has.some((h) => h.startsWith(w) && !/\d$/.test(w))) || text.includes(joined))) return null
      const newer = 0.5 ** (Math.max(0, Date.now() - (Date.parse(m.createdAt) || 0)) / (180 * 864e5))
      const extra = has.filter((h) => !want.includes(h) && !joined.includes(h) && !want.some((w) => h.startsWith(w)) && !NEUTRAL.test(h) && !new RegExp(`^(?:${m.id.split('/')[0].toLowerCase()})$`).test(h))
      return { id: m.id, sizes: extra.filter((h) => SIZEWORD.test(h)), other: extra.filter((h) => !SIZEWORD.test(h) && !/^\d+(?:\.\d+)?$/.test(h)), version: extra.filter((h) => /^\d+(?:\.\d+)?$/.test(h)), weight: weight(m) * newer }
    })
    .filter(Boolean)
    .sort((a, b) => a.other.length - b.other.length || b.weight - a.weight)
}
async function search(name) {
  const tries = [...new Set([name, words(name).join(' '), name.replace(/[ _]+/g, '-')])], found = new Map()
  const lists = await Promise.all(tries.map((q) => json(`${HF}/api/models?search=${encodeURIComponent(q)}&filter=gguf&sort=downloads&direction=-1&limit=60`, 'The model list')))
  for (const m of lists.flatMap((l) => l || [])) if (!m.gated) found.set(m.id, m)
  return matches([...found.values()], name)
}
const plainName = (repo) =>
  repo.split('/').pop().replace(/[-_.]?(?:i1[-_])?gguf$/i, '').replace(/^([A-Za-z]+)_(?=\1)/i, '').replace(/[-_](?:it|instruct)$/i, '').replace(/[-_]+/g, ' ').trim()

// ---- Which file of it ----
const quantOf = (p) => /(?:^|[-_./])((?:UD-)?(?:I?Q\d(?:_[A-Z0-9]+)*|MXFP4|BF16|F16|F32|TQ\d(?:_\d)?))(?=[-_./]|$)/i.exec(p.replace(/\.gguf$/i, '').replace(/-\d{5}-of-\d{5}$/, '').split('/').pop())?.[1] || ''
const bitsOf = (q) => (/MXFP4/i.test(q) ? 4 : /F16/i.test(q) ? 16 : /F32/i.test(q) ? 32 : Number(/Q(\d)/i.exec(q)?.[1]) || 0)
function variants(files) {
  const own = files.filter((f) => /\.gguf$/i.test(f.path) && !/(?:^|[/._-])mmproj|imatrix|(?:^|[-_./])(?:mtp|draft|eagle3?|dflash)[-_.]/i.test(f.path))
  const sets = new Map()
  for (const f of own) {
    const key = f.path.replace(/-\d{5}-of-\d{5}(?=\.gguf$)/i, '')
    sets.set(key, [...(sets.get(key) || []), f])
  }
  const list = []
  for (const [key, set] of sets) {
    set.sort((a, b) => a.path.localeCompare(b.path))
    const all = Number(/-of-(\d{5})\.gguf$/i.exec(set[0].path)?.[1] || 1)
    if (set.length === all) list.push({ key, quant: quantOf(key), bits: bitsOf(quantOf(key)), files: set, size: set.reduce((n, f) => n + f.size, 0) })
  }
  return list.sort((a, b) => a.size - b.size)
}
const eyesOf = (files) => {
  const all = files.filter((f) => /(?:^|[/._-])mmproj[^/]*\.gguf$/i.test(f.path) && f.sha256)
  return all.find((f) => /(?<!b)f16/i.test(f.path)) || all.find((f) => /q8/i.test(f.path)) || all.sort((a, b) => a.size - b.size)[0]
}
// The first part of a file tells its type, its size in memory and how much context costs. Reading stops as soon as that is known.
async function head(file) {
  const most = 64 * MiB, stop = new AbortController()
  const r = await ask(file.url, { headers: { range: `bytes=0-${Math.min(most, file.size || most) - 1}` }, signal: AbortSignal.any([stop.signal, AbortSignal.timeout(90000)]) })
  try {
    if (r.status === 401 || r.status === 403) throw new Problem('locked')
    if (r.status !== 206 && r.status !== 200) throw new Problem(refused(new URL(file.url).hostname, r.status))
    const total = Number(/\/(\d+)$/.exec(r.headers.get('content-range') || '')?.[1] || (r.status === 200 ? r.headers.get('content-length') : 0))
    if (total) file.size ||= total
    const pieces = []
    let n = 0, next = MiB / 2, why
    const attempt = () => {
      const b = Buffer.concat(pieces)
      if (b.toString('ascii', 0, 4) !== 'GGUF') throw new Problem('This file is not a model in the GGUF format, which this app needs.')
      try {
        return { b, ...weights.parse(b, file.size) }
      } catch (e) {
        why = e
      }
    }
    for await (const c of r.body) {
      pieces.push(Buffer.from(c))
      n += c.length
      if (n < next) continue
      next = n + Math.max(MiB / 2, n / 4)
      const done = attempt()
      if (done) return done
      if (n >= most) break
    }
    const done = n ? attempt() : null
    if (done) return done
    throw new Problem('The start of the file could not be read. It is damaged, or made for a newer engine than the one in this app. Another version of the model may work.', { cause: why })
  } finally {
    stop.abort()
  }
}
async function look(variant) {
  const heads = await Promise.all(variant.files.slice(0, 40).map(head))
  variant.size = variant.files.reduce((n, f) => n + f.size, 0)
  const inside = { ...weights.measure(heads[0].info, heads.flatMap((h) => h.rows), variant.size / MiB), parts: variant.files.length }
  const tmp = path.join(os.tmpdir(), 'fc-head-' + crypto.randomUUID() + '.gguf')
  let caps = null
  try {
    fs.writeFileSync(tmp, heads[0].b)
    caps = require('./model-library.cjs').inspectGguf(tmp)
  } finally {
    fs.rmSync(tmp, { force: true })
  }
  return { inside, caps }
}
// Other sizes of the same model have the same shape, so one look is enough for all of them.
const scaled = (w, factor) => ({ ...w, ...Object.fromEntries(['total', 'disk', 'resident', 'experts', 'always'].map((k) => [k, w[k] * factor])) })
function weigh(v, seen, h, options = {}) {
  const inside = seen.v === v ? seen.inside : scaled(seen.inside, v.size / seen.v.size)
  const model = { id: 'candidate', name: 'candidate.gguf', size: v.size, sha256: '0'.repeat(64), inside, header: seen.caps }
  if (!weights.supported(inside.arch)) return { ok: false, engine: inside.arch }
  if (!h) return { ok: true, ctx: 0, place: 'processor' }
  const card = h.gpu && !h.gpu.shared && h.gpu.free >= 1800 ? h.totalGpuFree || h.gpu.free : 0
  try {
    const p = require('./engine.cjs').plan(h, { ...options, quant: 'candidate', backend: 'auto', margin: 0, ctx: 8192, autoContext: true, vision: false }, [model])
    const place = !card ? 'processor' : inside.resident + 900 + 512 < card ? 'card' : inside.moe ? 'both' : 'slow'
    // What the processor has to read for every word decides the speed there. Windows and other apps keep their share of memory.
    const each = inside.moe ? inside.always + inside.experts / 8 : inside.resident
    const easy = place === 'card' || (inside.resident < (card + h.freeRam) * 0.85 - 1000 && (place === 'both' || (place === 'processor' && each < 3400)))
    return { ok: true, ctx: p.ctx, place, easy }
  } catch (e) {
    return { ok: false, need: inside.resident, have: card + (h.freeRam || 0) }
  }
}
const FIRST = ['Q4_K_M', 'UD-Q4_K_M', 'UD-Q4_K_XL', 'Q4_K_XL', 'Q4_K_L', 'UD-Q4_K_S', 'Q4_K_S', 'Q4_0', 'IQ4_XS']
const rank = (v) => (FIRST.indexOf(v.quant.toUpperCase()) + 1 || 99)
// Four bits are the usual balance. More precision is taken when it is free, less only when nothing else fits.
function choose(list, seen, h, options) {
  const judged = list.filter((v) => v.bits < 16).map((v) => ({ v, ...weigh(v, seen, h, options) }))
  if (!judged.length) return null
  const good = judged.filter((j) => j.ok)
  if (!good.length) return judged.sort((a, b) => a.v.size - b.v.size)[0]
  const enough = Math.min(32768, seen.caps?.ctxTrain || 32768), much = Math.min(65536, seen.caps?.ctxTrain || 65536)
  const four = good.filter((j) => j.v.bits === 4 || !j.v.bits).sort((a, b) => rank(a.v) - rank(b.v) || b.v.size - a.v.size)[0]
  if (four && (four.place === 'card' || four.place === 'both')) {
    if (four.ctx >= enough || four.place === 'both') {
      const finer = good.filter((j) => j.v.bits > 4 && j.v.bits <= 6 && /K_M$|_K$|_K_XL$/i.test(j.v.quant) && j.place === 'card' && j.ctx >= much)
      return finer.sort((a, b) => b.v.size - a.v.size)[0] || four
    }
  }
  const lower = good.filter((j) => j.v.bits === 3 && j.place === 'card' && j.ctx >= Math.min(16384, enough)).sort((a, b) => b.v.size - a.v.size)[0]
  if (lower && four && !four.easy) return lower
  if (four) return four
  return good.filter((j) => j.v.bits >= 2).sort((a, b) => Math.abs(a.v.bits - 4) - Math.abs(b.v.bits - 4) || a.v.size - b.v.size)[0] || good[0]
}
// Below three bits a model loses much of what it knows. It is never suggested, only installed when asked for.
const smooth = (j) => j?.ok && j.easy && !(j.v.bits && j.v.bits < 3)
const sound = (j) => smooth(j) && !(j.v.bits && j.v.bits < 4)

// ---- The whole way ----
// What to suggest when no model is named, from the strongest to the lightest.
const PICKS = [
  { repo: 'unsloth/Qwen4-35B-A3B-GGUF', about: 'Strongest answers and tool use' },
  { repo: 'unsloth/Qwen3.8-27B-GGUF', about: 'Strong answers on a large graphics card' },
  { repo: 'unsloth/Qwen3.6-35B-A3B-GGUF', about: 'Strong answers and tool use on a normal graphics card' },
  { repo: 'unsloth/Qwen3.5-9B-GGUF', about: 'A good balance of quality and speed' },
  { repo: 'unsloth/Qwen3.5-4B-GGUF', about: 'Quick and light' },
  { repo: 'unsloth/Qwen3.5-2B-GGUF', about: 'For small PCs' },
  { repo: 'unsloth/Qwen3.5-0.8B-GGUF', about: 'For very small PCs, simple questions only' },
]
async function open(at, h, options, quant) {
  let files = await listing(at), repo = at.repo, note = ''
  if (!files) {
    if (at.site === 'huggingface') {
      const free = await converted(at.repo)
      if (free.length) return open({ site: 'huggingface', repo: free[0].id }, h, options, quant || at.quant)
      throw new Problem(`${at.repo} was not found, or its page asks you to sign in and accept its terms first.`)
    }
    throw new Problem(`${at.repo || 'This model'} was not found there. Please check the link.`)
  }
  let list = variants(files)
  if (!list.length && at.site === 'huggingface') {
    // The original model. Others have converted it to the format of this app.
    const other = (await converted(at.repo)).filter((m) => m.id !== at.repo)
    for (const m of other.slice(0, 4)) {
      const rows = (await listing({ site: 'huggingface', repo: m.id })) || []
      if (variants(rows).length) {
        files = rows
        list = variants(rows)
        repo = m.id
        note = `The page holds the original model. ${m.id} offers it in the format of this app.`
        break
      }
    }
  }
  if (!list.length) {
    const kind = [[/\.safetensors$/i, 'safetensors'], [/\.onnx$/i, 'ONNX'], [/(?:pytorch_model.*\.bin|\.pth?|\.ckpt)$/i, 'PyTorch']].find(([is]) => files.some((f) => is.test(f.path)))?.[1]
    throw new Problem(`${repo || at.file} ${kind ? `only holds files in the ${kind} format` : 'holds no model file'}. This app needs the GGUF format${at.site === 'huggingface' ? ', and I found no converted copy of this model' : ''}. Another model of the same size may suit you: say "install the best model for this PC".`)
  }
  if (at.folder) list = list.filter((v) => v.key.startsWith(at.folder + '/')).length ? list.filter((v) => v.key.startsWith(at.folder + '/')) : list
  let fixed = null
  if (at.file) {
    const key = at.file.replace(/-\d{5}-of-\d{5}(?=\.gguf$)/i, '')
    fixed = list.find((v) => v.key === key)
    if (!fixed) throw new Problem(/mmproj/i.test(at.file) ? 'This file only reads pictures for another model. Send the link of the model itself.' : 'This file was not found there. Please check the link.')
  }
  const wanted = String(quant || at.quant || '').toUpperCase()
  if (!fixed && wanted) {
    fixed = list.find((v) => v.quant.toUpperCase() === wanted) || list.find((v) => v.quant.toUpperCase().replace(/^UD-/, '') === wanted.replace(/^UD-/, '')) || list.find((v) => v.quant.toUpperCase().includes(wanted))
    if (!fixed) note = `There is no ${wanted} version, so the one that fits this PC best is taken.`
  }
  const sample = fixed || list.slice().sort((a, b) => rank(a) - rank(b))[0]
  let seen
  try {
    seen = { v: sample, ...(await look(sample)) }
  } catch (e) {
    if (e.message !== 'locked') throw e
    throw new Problem(`The page of ${repo} asks you to sign in and accept its terms first. A version without that can be found when you tell me the name of the model.`)
  }
  const judged = fixed ? { v: fixed, ...weigh(fixed, seen, h, options) } : choose(list, seen, h, options)
  const v = judged?.v || sample
  return { repo, site: at.site, from: at.site === 'direct' ? new URL(at.url).hostname : at.site === 'ollama' ? 'ollama.com' : at.site === 'modelscope' ? 'modelscope.cn' : 'huggingface.co', name: plainName(repo && at.site !== 'ollama' ? repo : v.files[0].path.replace(/\.gguf$/i, '')), quant: v.quant, files: v.files, size: v.size, eyes: eyesOf(files), arch: seen.inside.arch, moe: seen.inside.moe, judged, note, fixed: !!fixed }
}
// A name can stand for several sizes. The strongest one that runs well here is taken.
async function byName(name, h, options, quant) {
  const rows = await search(name)
  if (!rows.length) throw Object.assign(new Problem(`No model named "${name}" was found on Hugging Face. A link to its page works too.`), { unknown: true })
  const close = rows.filter((r) => r.other.length === rows[0].other.length)
  // A name that is only part of other names is a guess. The person picks then.
  if (rows[0].other.length > 1) return { choices: rows.slice(0, 4).map((r) => ({ repo: r.id, name: plainName(r.id) })) }
  const bySize = new Map()
  for (const r of close) {
    const key = [...r.version, ...r.sizes, ...r.other, r.id.split('/')[1].match(/^\D*[\d.]*/)[0].toLowerCase()].join(' ')
    if (!bySize.has(key) && bySize.size < 5) bySize.set(key, r)
  }
  const groups = [...bySize.values()]
  const looked = (await Promise.all(groups.map((g) => open({ site: 'huggingface', repo: g.id }, h, options, quant).catch(() => null)))).filter(Boolean)
  if (!looked.length) return open({ site: 'huggingface', repo: groups[0].id }, h, options, quant)
  looked.sort((a, b) => b.size - a.size)
  const best = looked.find((x) => sound(x.judged) && x.judged.ctx >= 12000) || looked.find((x) => smooth(x.judged)) || looked.findLast((x) => x.judged?.ok)
  if (best) return best
  // None of them runs here. A smaller relative with the same name often does.
  for (const r of rows.filter((r) => r.other.length > rows[0].other.length && r.sizes.length).slice(0, 5)) {
    const x = await open({ site: 'huggingface', repo: r.id }, h, options, quant).catch(() => null)
    if (smooth(x?.judged)) return { ...looked.at(-1), instead: x }
  }
  return looked.at(-1)
}
async function picks(h, options, most = 3) {
  const all = await Promise.all(PICKS.map((p) => open({ site: 'huggingface', repo: p.repo }, h, options).then((x) => ({ ...x, about: p.about }), (e) => ({ error: e }))))
  if (all.every((x) => x.error)) throw all[0].error
  return all.filter((x) => !x.error && sound(x.judged)).slice(0, most)
}
async function find(want, h, options = {}) {
  if (want.link) return open(want.link, h, options, want.quant)
  if (want.name) return byName(want.name, h, options, want.quant)
  const list = await picks(h, options, 6)
  if (!list.length) throw new Problem('No suggested model fits into the free memory of this PC. Close some apps and try again.')
  return want.small ? list[Math.min(1, list.length - 1)] : list[0]
}
module.exports = { prepare, refused, silent, wants, source, find, picks, open, search, matches, variants, choose, weigh, quantOf, bitsOf, eyesOf, QUANT, plainName, gb, net, follow, Problem, PICKS }
