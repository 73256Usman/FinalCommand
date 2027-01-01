'use strict'
// Finding, downloading and registering a model, against small made up pages on this PC. Nothing goes to the internet.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  http = require('node:http'),
  crypto = require('node:crypto')
const finder = require('../app/model-find.cjs'),
  { Store, question, begun, progress, ended } = require('../app/model-store.cjs'),
  { library } = require('../app/model-library.cjs')
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex')
// A tiny but correct model file: a header, two tensors and some numbers.
function model({ arch = 'qwen3', bytes = 1500000, seed = 1, ctx = 40960 } = {}) {
  const parts = [], u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); parts.push(b) }, u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); parts.push(b) }
  const str = (s) => (u64(Buffer.byteLength(s)), parts.push(Buffer.from(s)))
  const text = (k, v) => (str(k), u32(8), str(v)), num = (k, v) => (str(k), u32(4), u32(v))
  parts.push(Buffer.from('GGUF')); u32(3); u64(2); u64(7)
  text('general.architecture', arch); num(arch + '.context_length', ctx); num(arch + '.block_count', 1); num(arch + '.embedding_length', 64); num(arch + '.attention.head_count', 4); num(arch + '.attention.head_count_kv', 4)
  text('tokenizer.chat_template', '{{ messages }}')
  for (const [name, at] of [['token_embd.weight', 0], ['blk.0.attn_q.weight', Math.floor(bytes / 64) * 32]]) { str(name); u32(1); u64(1000); u32(0); u64(at) }
  let head = Buffer.concat(parts)
  head = Buffer.concat([head, Buffer.alloc((32 - (head.length % 32)) % 32)])
  const body = Buffer.alloc(bytes)
  for (let i = 0; i < bytes; i += 4) body.writeUInt32LE((i * 2654435761 + seed) >>> 0, i)
  return Buffer.concat([head, body])
}
const pages = new Map(), blobs = new Map(), seen = []
const repo = (id, files, more = {}) => {
  pages.set(id, { id, downloads: 1000, createdAt: '2026-06-01', ...more, files })
  for (const [name, b] of Object.entries(files)) if (Buffer.isBuffer(b)) blobs.set(`/${id}/resolve/main/${name}`, b)
}
let trouble = null
const server = http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x'), host = q.headers['x-was'], p = decodeURIComponent(u.pathname)
  seen.push(host + p + u.search)
  const json = (v, code = 200) => (r.writeHead(code, { 'content-type': 'application/json' }), r.end(JSON.stringify(v)))
  let m
  if (host === 'huggingface.co') {
    if (p === '/api/models') {
      const words = (u.searchParams.get('search') || '').toLowerCase().split(/[^a-z0-9.]+/).filter(Boolean)
      const base = u.searchParams.getAll('filter').join(',').match(/base_model:quantized:([^,]+)/)?.[1]
      return json([...pages.values()].filter((x) => Object.keys(x.files).some((f) => /gguf$/.test(f)) && (base ? x.base === base : words.every((w) => x.id.toLowerCase().includes(w)))).map(({ files, ...x }) => x))
    }
    if ((m = /^\/api\/models\/([^/]+\/[^/]+)\/tree\//.exec(p))) {
      const x = pages.get(m[1])
      if (!x) return json({ error: 'not found' }, 401)
      return json(Object.entries(x.files).map(([f, b]) => ({ type: 'file', path: f, size: b.length, ...(Buffer.isBuffer(b) && { lfs: { oid: sha(b), size: b.length } }) })))
    }
    if (blobs.has(p)) return (r.writeHead(302, { location: 'https://files.example.org' + p }), r.end())
  }
  if (host === 'registry.ollama.ai') {
    const b = blobs.get('ollama')
    if (/manifests\/1b$/.test(p)) return json({ layers: [{ mediaType: 'application/vnd.ollama.image.model', digest: 'sha256:' + sha(b), size: b.length }, { mediaType: 'application/vnd.ollama.image.template', digest: 'sha256:0', size: 3 }] })
    if (p.includes('/blobs/')) return send(q, r, b)
    return json({}, 404)
  }
  if (host === 'modelscope.cn') {
    const b = blobs.get('scope')
    if (p.includes('/repo/files')) return json({ Data: { Files: [{ Type: 'blob', Path: 'Tiny-Q4_K_M.gguf', Size: b.length, Sha256: sha(b) }, { Type: 'tree', Path: 'x' }] } })
    return send(q, r, b)
  }
  if (host === 'inside.example.org') return (r.writeHead(302, { location: 'https://home.example.org/secret.gguf' }), r.end())
  const b = blobs.get(p)
  if (b) return send(q, r, b)
  json({}, 404)
})
function send(q, r, b) {
  const range = /bytes=(\d+)-(\d*)/.exec(q.headers.range || ''), from = range ? Number(range[1]) : 0, to = range?.[2] ? Math.min(Number(range[2]) + 1, b.length) : b.length
  const part = b.subarray(from, to), plan = !range?.[2] && trouble?.shift?.()
  r.writeHead(range ? 206 : 200, { 'content-length': part.length, ...(range && { 'content-range': `bytes ${from}-${to - 1}/${b.length}` }) })
  if (plan === 'cut') return r.write(part.subarray(0, Math.floor(part.length / 2)), () => setTimeout(() => r.destroy(), 30))
  if (plan === 'silent') return void r.write(part.subarray(0, 1000))
  if (plan === 'wrong') { const bad = Buffer.from(part); bad[bad.length - 5] ^= 255; return r.end(bad) }
  if (plan === 'slow') { let at = 0; const t = setInterval(() => { if (r.destroyed || at >= part.length) return clearInterval(t), r.end(); r.write(part.subarray(at, (at += 60000))) }, 15); return }
  r.end(part)
}
let done = 0
const pass = () => done++
const G = (free) => ({ vendor: 'nvidia', name: 'card', index: 0, backend: 'cuda', type: 'cuda', free, total: free + 1000 })
const pc = (card, ram) => ({ gpu: card ? G(card) : null, gpus: card ? [G(card)] : [], totalGpuFree: card, freeRam: ram, totalRam: ram + 6000, logical: 16, battery: false })
;(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const port = server.address().port
  finder.net.fetch = (url, o = {}) => { const u = new URL(url); return fetch(`http://127.0.0.1:${port}${u.pathname}${u.search}`, { ...o, headers: { ...o.headers, 'x-was': u.hostname } }) }
  finder.net.lookup = async (host) => (host === 'home.example.org' ? [{ address: '192.168.1.5' }] : /example\.(?:org|com)$/.test(host) ? [{ address: '93.184.216.34' }] : [])

  // ---- What counts as asking for a model ----
  const yes = {
    'install this model https://huggingface.co/a/B-GGUF': (w) => w.link.repo === 'a/B-GGUF' && !w.bare,
    'https://huggingface.co/a/B-GGUF': (w) => w.bare,
    'hey, this one please https://huggingface.co/a/B-GGUF/blob/main/x/B-Q4_K_M.gguf': (w) => w.bare && w.link.file === 'x/B-Q4_K_M.gguf',
    'pull hf.co/a/B-GGUF:Q5_K_M': (w) => w.link.quant === 'Q5_K_M',
    'ollama run llama3.2:1b': (w) => w.link.site === 'ollama' && w.link.tag === '1b',
    'llama-server -hf a/B-GGUF:Q4_K_M': (w) => w.link.quant === 'Q4_K_M',
    'please download gemma 4 12b for me': (w) => w.name === 'gemma 4 12b',
    'can u install that new model called ornith 1.5': (w) => w.name === 'ornith 1.5',
    'install qwen 3.5 4b q5_k_m': (w) => w.name === 'qwen 3.5 4b' && w.quant === 'q5_k_m',
    'get me the best model for my pc': (w) => w.best,
    'find a good local llm for my laptop and install it': (w) => w.best,
    'plug in a small fast local model': (w) => w.best && w.small,
    'set up gpt-oss 20b and then write a poem': (w) => w.name === 'gpt-oss 20b' && w.more,
    'install unsloth/Qwen3.5-9B-GGUF please': (w) => w.link.repo === 'unsloth/Qwen3.5-9B-GGUF',
    'install gemma 3': (w) => w.name === 'gemma 3',
    'get granite 4 8b and then sum up my notes': (w) => w.name === 'granite 4 8b' && w.more,
    'please add the phi 4 model': (w) => w.name === 'phi 4',
    'install the best model for writing stories': (w) => w.best,
    'download a new ai model': (w) => w.best,
    'cancel the qwen download please': (w) => w.op === 'cancel',
    'cancel the download because it is too big': (w) => w.op === 'cancel',
    'stop it, dont download the model': (w) => w.op === 'cancel',
    'stop the download for now': (w) => w.op === 'cancel',
    'stop downloading': (w) => w.op === 'cancel',
    'install gemma 3 Q4_K_M': (w) => w.name === 'gemma 3' && w.quant && !w.wider,
    'install mistral small 3.2 in Q4': (w) => w.name === 'mistral small 3.2' && w.quant,
    'download llama 3.2 for coding': (w) => w.name === 'llama 3.2',
    'please install gemma 3 from hugging face': (w) => w.name === 'gemma 3',
    'download falcon 3, the small one': (w) => w.name === 'falcon 3',
    'download the strongest model my pc can handle': (w) => w.best,
    'download the best llm this laptop can run': (w) => w.best,
    'install best model asap': (w) => w.best,
    'download a new model thats faster': (w) => w.best && w.small,
    'install new model (small)': (w) => w.best && w.small,
    'download the best model - fast': (w) => w.best && w.small,
    'install the fastest model around': (w) => w.best,
    'switch to qwen 3.5 9b': (w) => w.missing,
    'stop the model download': (w) => w.op === 'cancel',
    'how far is the model download?': (w) => w.op === 'progress',
  }
  for (const [s, ok] of Object.entries(yes)) { const w = finder.wants(s); assert.ok(w && ok(w), `${s} -> ${JSON.stringify(w)}`); pass() }
  for (const s of ['install the mistral api package', 'how do I install qwen on my server?', 'write a script that downloads the llama model from huggingface', 'summarize https://huggingface.co/Qwen/Qwen3-8B', 'read https://huggingface.co/Qwen/Qwen3-8B and tell me the license', 'add a User model to my django app', 'download the 3d model of a chair', 'build me a financial model', 'connect my huggingface account', 'what is the best local model for coding?', 'install vs code', 'download the quarterly report and use the small model', 'add a new language model section to the report', 'https://huggingface.co/datasets/a/b', 'download the phi values from the table', 'install the ollama app', 'use a small model for this summary', 'get the best ai tool for accounting', 'use the qwen model for the report table', 'install app/qwen.cjs', 'Get the Solar 2024 invoices from my folder and add them up', 'add granite 30mm worktop to the quote', 'add Falcon 9 to the timeline', 'get falcon 9 launch dates for this year', 'get me phi 4 times on the poster', 'add gemma 2 times to the guest list', 'add mistral 2 days to the travel plan', 'install ernie 2 sticker on wall', 'set up Falcon 900 router', 'install the new model kitchen, what tools do i need', 'install the new model railway software', 'download the best AI pictures', 'download the latest AI news', 'get the solar 2024 Q4 invoices', 'dont download the best model', 'please do not install gemma 3', 'download Falcon 9 pictures', 'download the model file from the shared folder', 'add the llama picture', 'use llama for the farm logo', 'https://example.com/report.pdf', 'install python', ''])
    { assert.equal(finder.wants(s), null, s); pass() }

  // Orders in other words, and sentences that only sound like one.
  for (const s of ['install qwen3 8b on this pc please', 'install llama 3.1 8b from unsloth', 'download gemma 3 12b for coding', 'install the model qwen 3 8b for my homework', 'download and install mistral 7b', 'set up gpt-oss 20b locally', 'grab phi 4 from hugging face', 'install llama 3.1 8b, the q6_k version', 'install qwen 3 8b and use it', 'get the qwen 3 8b model', 'install deepseek v3.2 speciale', 'download deepseek r1 distill llama 8b', 'download hermes 3 llama 3.2 3b', 'get llama 3.1 8b abliterated', 'download phi 4 reasoning plus', 'download qwen3 8b from huggingface.co', 'download qwen3 8b to my pc so i can use it offline', 'download mistral 7b for my homework', 'download qwen3 8b, 4bit', 'download qwen2.5 vl 7b with vision', 'get qwen3 8b working', 'add gemma 3 4b as a second model', 'get qwen3 8b and install it'])
    { assert.equal(finder.wants(s)?.op, 'install', s); assert.ok(finder.wants(s).name, s); pass() }
  for (const s of ['Add Hermes 3 bags to the inventory list', 'Get solar 2023 vs 2024 numbers from my file', 'Fetch falcon 9 launch dates from the web', 'Grab the mistral 7 day forecast', 'Get phi 3.5 percent of 200', 'Add granite 30 mm to the price list', 'Add Llama 3.1 to the comparison table', 'Get the GLM 4.6 prices from the web', 'Fetch Gemma 3 release notes', 'Download Mistral 7B benchmark results', 'Add the Llama 3.1 model to the comparison table', 'Get solar 2023 for my report', 'Add Hermes 3 for 20 euros to the list', 'Add Phi 3 to it'])
    { assert.equal(finder.wants(s), null, s); pass() }
  for (const s of ['please stop installing the model', 'cancel downloading the model', 'stop the download of Qwen 3 8B', 'abort the installation now', 'stop installing qwen3', 'cancel the model installation please', 'Stop! Cancel the download!', 'can you stop downloading it for now?', 'cancel the download, I changed my mind', 'stop the download because my drive is full', 'stop downloading that model, it is too big', 'stop the model', 'stop loading the model', 'stop installing qwen3 8b q4_k_m', 'stop all downloads'])
    { assert.equal(finder.wants(s)?.op, 'cancel', s); pass() }
  for (const s of ['Stop using the old model number in the letter', 'Cancel the installation of the heating in the letter to the plumber', 'stop, the car model is wrong, it is a Golf', 'Cancel my gym membership and download the form', 'Stop installing qwen3 in the letter', 'cancel the download button in the html page', 'stop the download of the financial report', 'Stop.'])
    { assert.equal(finder.wants(s), null, s); pass() }
  // A long list of names must not keep the app busy for minutes. The window stands still during that time.
  { const from = Date.now(); for (const s of ['stop download ' + 'qwen3-8b.a.b:c '.repeat(18) + 'in the letter', 'download qwen 3 ' + 'the model '.repeat(23) + 'x']) assert.equal(finder.wants(s), null); assert.ok(Date.now() - from < 500, Date.now() - from + ' ms'); pass() }
  assert.deepEqual(finder.wants('ollama run hf.co/a/B-GGUF:Q8_0').link, { ...finder.source('hf.co/a/B-GGUF:Q8_0') }); pass()
  assert.equal(finder.source('https://huggingface.co/a/B-GGUF?show_file_info=B-Q8_0.gguf').file, 'B-Q8_0.gguf'); pass()
  for (const s of ['Please read https://example.com/angebot-50%-rabatt and tell me the price', 'https://example.com/M%FCnchen']) { assert.equal(finder.wants(s), null, s); pass() }

  // ---- Which kind ----
  // The real list of types in the engine that comes with the app. Short names are stored as the end of longer ones.
  const { supported, unfit } = require('../app/model-weights.cjs')
  for (const a of ['qwen2', 'qwen3', 'llama', 'gemma3', 'rwkv7', 'gpt-oss', 'pangu-embedded']) { assert.ok(supported(a), a); assert.equal(unfit(a), ''); pass() }
  for (const a of ['clip', 'whisper', 'gptoss', 'arch-of-2031', 'wen2']) { assert.equal(supported(a), a === 'wen2', a); pass() }
  for (const a of ['bert', 'nomic-bert', 'jina-bert-v2', 't5encoder', 'wavtokenizer-dec', 'gemma-embedding']) { assert.match(unfit(a), /writes no text/, a); pass() }
  // The marks of thinking in the templates of Qwen, DeepSeek R1, Magistral and gpt-oss.
  const { inspectGguf } = require('../app/model-library.cjs'), thinks = path.join(os.tmpdir(), 'fc-think-' + process.pid + '.gguf')
  for (const [text, yes] of [['{% if enable_thinking %}', true], ["content.split('</think>')[-1]", true], ['[THINK]{{ x }}[/THINK]', true], ["'<|channel|>analysis<|message|>'", true], ['{{ messages }}', false]]) {
    const words = (s) => Buffer.concat([Buffer.from(BigUint64Array.of(BigInt(Buffer.byteLength(s))).buffer), Buffer.from(s)])
    fs.writeFileSync(thinks, Buffer.concat([Buffer.from('GGUF'), Buffer.from(Uint32Array.of(3, 0, 0, 1, 0).buffer), words('tokenizer.chat_template'), Buffer.from(Uint32Array.of(8).buffer), words(text + ' '.repeat(80))]))
    assert.equal(inspectGguf(thinks).hasThink, yes, text); fs.rmSync(thinks); pass()
  }

  // ---- Which file ----
  const small = model({ seed: 2 }), five = model({ seed: 3, bytes: 1900000 }), eight = model({ seed: 4, bytes: 2600000 }), full = model({ seed: 5, bytes: 4600000 }), look = model({ seed: 6, arch: 'clip', bytes: 1100000 })
  repo('unsloth/Tiny-7-3B-GGUF', { 'README.md': 'x', 'Tiny-7-3B-Q4_K_M.gguf': small, 'Tiny-7-3B-Q5_K_M.gguf': five, 'Tiny-7-3B-Q8_0.gguf': eight, 'Tiny-7-3B-F16.gguf': full, 'mmproj-F16.gguf': look, 'imatrix.gguf': small }, { base: 'maker/Tiny-7-3B' })
  repo('maker/Tiny-7-3B', { 'model.safetensors': 'weights' })
  repo('other/Tiny-7-3B-uncensored-GGUF', { 'x-Q4_K_M.gguf': small }, { downloads: 900000 })
  const far = model({ arch: 'whisper', seed: 9 })
  repo('sound/Voice-GGUF', { 'Voice-Q4_K_M.gguf': far })
  const find = (s, h = pc(8000, 20000)) => finder.find(finder.wants(s), h)
  let x = await find('install https://huggingface.co/unsloth/Tiny-7-3B-GGUF')
  assert.equal(x.eyes.path, 'mmproj-F16.gguf'); assert.ok(x.judged.ok && x.judged.place === 'card' && !/F16|Q8/.test(x.quant)); pass()
  x = await find('install https://huggingface.co/maker/Tiny-7-3B'); assert.equal(x.repo, 'unsloth/Tiny-7-3B-GGUF'); assert.match(x.note, /original model/); pass()
  x = await find('install the model qwen tiny 7 q8_0').catch((e) => e); assert.match(x.message, /No model named/); pass()
  x = await finder.find({ op: 'install', name: 'tiny 7' }, pc(8000, 20000)); assert.equal(x.repo, 'unsloth/Tiny-7-3B-GGUF', 'a popular changed copy must not win over the real one'); pass()
  x = await finder.find({ op: 'install', name: 'tiny 7', quant: 'q8_0' }, pc(8000, 20000)); assert.equal(x.quant, 'Q8_0'); pass()
  x = await finder.find({ op: 'install', name: 'tiny 7', quant: 'q6_k' }, pc(8000, 20000)); assert.match(x.note, /no Q6_K version/i); pass()
  await assert.rejects(find('install https://huggingface.co/nobody/Nothing-GGUF'), /not found|sign in/); pass()
  await assert.rejects(find('install https://inside.example.org/a.gguf'), /private network/); pass()
  await assert.rejects(find('install http://files.example.org/a.gguf'), /https/); pass()
  // Some publishers put the name of the model before "mmproj".
  const named = ['g-12b.Q4_K_M.gguf', 'g-12b.Q8_0.gguf', 'g-12b.mmproj-Q8_0.gguf', 'g-12b.mmproj-f16.gguf'].map((n, i) => ({ path: n, size: i > 1 ? 1e9 : 7e9, sha256: 'x' }))
  assert.deepEqual(finder.variants(named).map((v) => v.key), ['g-12b.Q4_K_M.gguf', 'g-12b.Q8_0.gguf']); assert.equal(finder.eyesOf(named).path, 'g-12b.mmproj-f16.gguf'); pass()
  // Every place gets the same judgement: a weak PC a small version, never one squeezed below three bits.
  const list = [1, 2, 3, 4, 5, 6, 8].map((b) => ({ quant: b === 8 ? 'Q8_0' : `Q${b}_K_M`, bits: b, size: b * 1.2e9, files: [] }))
  const one = { v: list[3], inside: { arch: 'qwen3', total: 4600, resident: 4600, disk: 0, experts: 0, always: 4600, moe: false, tokenBytes: 70000 }, caps: { arch: 'qwen3', ctxTrain: 131072 } }
  assert.equal(finder.choose(list, one, pc(8900, 20000)).v.bits, 4); pass()
  assert.ok(finder.choose(list, one, pc(23000, 50000)).v.bits >= 5); pass()
  assert.ok(finder.choose(list, one, pc(0, 9000)).v.bits >= 3); pass()

  // ---- Bringing it here ----
  const folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-store-')))
process.on('exit', () => fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
  const fresh = (more = {}) => {
    const root = fs.mkdtempSync(path.join(folder, 'pc-')), lib = library(root), told = []
    const store = new Store({ library: lib, notes: path.join(root, 'job.json'), hardware: async () => pc(8000, 20000), changed: (s) => s && told.push({ ...s }), free: async () => 50e9, ...more })
    store.pause = 5
    return { root, lib, told, store, dir: path.join(root, 'models') }
  }
  const get = (p, s) => p.store.offer(finder.wants(s))
  let p = fresh({ use: async (id, signal, say) => (say('test'), { speed2: 30, tools: true }) })
  assert.equal(fs.existsSync(p.dir), false, 'a fresh install has no models folder'); pass()
  let o = await get(p, 'install https://huggingface.co/unsloth/Tiny-7-3B-GGUF:Q4_K_M')
  const ask = question(o)
  assert.match(ask.body, /File: Tiny-7-3B-Q4_K_M\.gguf/); assert.match(ask.body, /From: huggingface\.co/); assert.match(ask.body, /Size: /); pass()
  let r = await p.store.start(o)
  assert.ok(r.ok, r.error); assert.equal(p.lib.models.length, 1); assert.equal(p.lib.models[0].sha256, sha(small)); assert.ok(p.lib.present(p.lib.models[0])); pass()
  assert.deepEqual(library(p.root).models, p.lib.models, 'the list is still there after a restart'); pass()
  const eyes = JSON.parse(fs.readFileSync(path.join(p.dir, 'pictures.json'), 'utf8'))[p.lib.models[0].id]
  assert.equal(sha(fs.readFileSync(path.join(p.dir, eyes.name))), sha(look)); pass()
  assert.deepEqual([...new Set(p.told.map((s) => s.phase))], ['download', 'check', 'load', 'test', 'done']); pass()
  assert.equal(fs.readdirSync(p.dir).some((f) => /\.part$/.test(f)), false); assert.equal(fs.existsSync(path.join(p.root, 'job.json')), false); pass()
  o = await get(p, 'install https://huggingface.co/unsloth/Tiny-7-3B-GGUF:Q4_K_M')
  assert.equal(o.here, p.lib.models[0].id, 'a model that is here is not loaded again'); assert.match(begun(o), /already on this drive/); pass()

  // Broken lines, silence and damaged data.
  for (const [plan, least] of [[['cut'], 2], [['cut', 'cut', 'cut'], 4], [['wrong'], 2]]) {
    p = fresh(); trouble = [...plan]
    o = await get(p, 'install https://huggingface.co/unsloth/Tiny-7-3B-GGUF:Q8_0'); o.eyes = null
    const from = seen.length
    r = await p.store.start(o)
    assert.ok(r.ok, plan + ' ' + r.error); assert.equal(sha(fs.readFileSync(path.join(p.dir, 'Tiny-7-3B-Q8_0.gguf'))), sha(eight)); assert.ok(seen.slice(from).filter((s) => s.startsWith('files.')).length >= least); pass()
  }
  p = fresh(); trouble = ['silent']; p.store.silence = 150
  o = await get(p, 'install https://huggingface.co/unsloth/Tiny-7-3B-GGUF:Q4_K_M'); o.eyes = null
  assert.ok((await p.store.start(o)).ok, 'a silent line is given up and tried again'); pass()
  p = fresh(); trouble = ['wrong', 'wrong']
  o = await get(p, 'install https://huggingface.co/unsloth/Tiny-7-3B-GGUF:Q4_K_M')
  r = await p.store.start(o); assert.equal(r.ok, false); assert.match(r.error, /damaged/); assert.equal(p.lib.models.length, 0); assert.equal(fs.readdirSync(p.dir).length, 0); trouble = null; pass()

  // Closing the app in the middle, then going on.
  p = fresh(); trouble = ['slow']
  o = await get(p, 'install https://huggingface.co/unsloth/Tiny-7-3B-GGUF:Q8_0'); o.eyes = null
  let running = p.store.start(o)
  assert.throws(() => p.store.start(o), /still being installed/); pass()
  while ((p.store.state.done || 0) < 300000) await new Promise((r) => setTimeout(r, 5))
  assert.match(progress(p.store.state), /are here/); pass()
  p.store.close(); await running
  const half = fs.statSync(path.join(p.dir, 'Tiny-7-3B-Q8_0.gguf.part')).size
  assert.ok(half > 200000 && half < eight.length); pass()
  trouble = null
  const shown = []
  const again = new Store({ library: library(p.root), notes: path.join(p.root, 'job.json'), hardware: async () => pc(8000, 20000), free: async () => 50e9, changed: (x) => shown.push(x.done) })
  const mark = seen.length
  // The cleaning of the drive asks which half downloads still go on.
  assert.ok(again.wanted().length && again.wanted().every((n) => fs.existsSync(path.join(p.dir, n))), 'the half of a download that goes on later is known'); pass()
  r = await again.resume(); assert.ok(r.ok, r.error); assert.equal(sha(fs.readFileSync(path.join(p.dir, 'Tiny-7-3B-Q8_0.gguf'))), sha(eight)); pass()
  assert.equal(seen.slice(mark).filter((s) => s.startsWith('files.')).length, 1); assert.equal(again.resume(), null); pass()
  // The part that is already here counts from the start, not from zero.
  assert.equal(shown.find((n) => n > 0), half); pass()

  // Another copy on this PC takes the model from the installed app. Nothing is downloaded, and the original stays.
  const files = () => seen.slice(from).filter((s) => s.startsWith('files.')).length, theirs = path.join(folder, 'installed', 'models')
  let from = seen.length
  fs.mkdirSync(theirs, { recursive: true }); fs.writeFileSync(path.join(theirs, 'their name.gguf'), small); fs.writeFileSync(path.join(theirs, 'mmproj-x.gguf'), look); fs.writeFileSync(path.join(theirs, 'pictures.json'), '{}')
  p = fresh({ near: async () => theirs }); o = await get(p, 'install https://huggingface.co/unsloth/Tiny-7-3B-GGUF:Q4_K_M')
  assert.equal(o.near, true); assert.match(question(o).title, /^Copy /); assert.match(question(o).body, /Nothing is downloaded/); assert.match(begun(o), /is being copied/); from = seen.length
  r = await p.store.start(o); assert.ok(r.ok, r.error); assert.equal(files(), 0); assert.ok(p.lib.present(p.lib.models[0])); assert.equal(sha(fs.readFileSync(path.join(p.dir, 'Tiny-7-3B-Q4_K_M.gguf'))), sha(small)); assert.equal(fs.readdirSync(theirs).length, 3); pass()
  // A file that only has the same size, or one that went away in the meantime, is noticed, and the model is downloaded.
  for (const spoil of [() => fs.writeFileSync(path.join(theirs, 'their name.gguf'), Buffer.alloc(small.length, 7)), () => fs.rmSync(path.join(theirs, 'their name.gguf'))]) {
    spoil(); p = fresh({ near: async () => theirs }); o = await get(p, 'install https://huggingface.co/unsloth/Tiny-7-3B-GGUF:Q4_K_M'); from = seen.length
    r = await p.store.start(o); assert.ok(r.ok, r.error); assert.equal(files(), 1); assert.equal(sha(fs.readFileSync(path.join(p.dir, 'Tiny-7-3B-Q4_K_M.gguf'))), sha(small))
  }
  p = fresh({ near: async () => { throw Error('no registry') } }); o = await get(p, 'install https://huggingface.co/unsloth/Tiny-7-3B-GGUF:Q4_K_M'); assert.equal(o.near, false); assert.match(question(o).title, /^Download /); pass()

  // Stopped by the person: nothing stays behind.
  p = fresh(); trouble = ['slow']
  o = await get(p, 'install https://huggingface.co/unsloth/Tiny-7-3B-GGUF:Q8_0')
  running = p.store.start(o)
  while ((p.store.state.done || 0) < 100000) await new Promise((r) => setTimeout(r, 5))
  assert.equal(await p.store.cancel(), true); r = await running
  assert.ok(r.stopped); assert.equal(fs.readdirSync(p.dir).length, 0); assert.equal(fs.existsSync(path.join(p.root, 'job.json')), false); assert.match(progress(p.store.state, p.store.last), /was stopped/); trouble = null; pass()

  // Also when the main file was complete and the part for pictures was still coming. A file of the person stays.
  p = fresh(); trouble = [null, 'slow']
  o = await get(p, 'install https://huggingface.co/unsloth/Tiny-7-3B-GGUF:Q8_0')
  running = p.store.start(o)
  while ((p.store.state.done || 0) < eight.length + 100000) await new Promise((r) => setTimeout(r, 5))
  assert.ok(fs.existsSync(path.join(p.dir, 'Tiny-7-3B-Q8_0.gguf')))
  fs.writeFileSync(path.join(p.dir, 'mine.gguf'), 'x'); fs.writeFileSync(path.join(p.dir, 'mine.part'), 'x')
  await p.store.cancel(); assert.deepEqual(fs.readdirSync(p.dir), ['mine.gguf', 'mine.part']); pass()
  // Given up for another model: its beginning goes once that one is here, also after a restart.
  trouble = ['slow']
  o = await get(p, 'install https://huggingface.co/unsloth/Tiny-7-3B-GGUF:Q8_0')
  running = p.store.start(o)
  while ((p.store.state.done || 0) < 100000) await new Promise((r) => setTimeout(r, 5))
  p.store.close(); await running; trouble = null
  assert.ok(fs.existsSync(path.join(p.dir, 'Tiny-7-3B-Q8_0.gguf.part')))
  let next = new Store({ library: library(p.root), notes: path.join(p.root, 'job.json'), hardware: async () => pc(8000, 20000), free: async () => 50e9 })
  next.tries = 1; next.pause = 1
  { const net = finder.net.fetch; finder.net.fetch = async () => { throw Error('fetch failed') }; r = await next.resume(); finder.net.fetch = net }
  assert.equal(r.ok, false); assert.ok(fs.existsSync(path.join(p.dir, 'Tiny-7-3B-Q8_0.gguf.part')), 'a lost line keeps it'); pass()
  r = await next.start(await next.offer(finder.wants('install https://huggingface.co/unsloth/Tiny-7-3B-GGUF:Q4_K_M'))); assert.ok(r.ok, r.error)
  assert.deepEqual(fs.readdirSync(p.dir).filter((f) => /part$/.test(f)), ['mine.part']); pass()

  // The part for pictures did not arrive, or the model was added without it: it can still be had, without the model.
  p = fresh()
  o = await get(p, 'install https://huggingface.co/unsloth/Tiny-7-3B-GGUF:Q4_K_M')
  { const fetchOne = p.store.fetch; p.store.fetch = function (f, ...a) { return /^eyes-/.test(f.as) ? Promise.reject(Error('gone')) : fetchOne.call(this, f, ...a) }; r = await p.store.start(o); p.store.fetch = fetchOne }
  assert.ok(r.ok, r.error); assert.match(ended({ name: 'A', phase: 'done', ...r }), /reads pictures did not arrive.*Ask for the model again/); pass()
  o = await get(p, 'install https://huggingface.co/unsloth/Tiny-7-3B-GGUF:Q4_K_M')
  assert.ok(o.here && o.eyes); assert.equal(o.total, look.length); assert.match(question(o).body, /already on this drive/); assert.equal(question(o).action, 'Download'); assert.doesNotMatch(begun(o), /switching/); pass()
  const loads = seen.length
  r = await p.store.start(o); assert.ok(r.ok && r.id === o.here, r.error)
  assert.ok(!seen.slice(loads).some((s) => /files\..*Q4_K_M/.test(s)), 'the model itself is not loaded again')
  assert.equal(sha(fs.readFileSync(path.join(p.dir, JSON.parse(fs.readFileSync(path.join(p.dir, 'pictures.json'), 'utf8'))[o.here].name))), sha(look)); pass()
  assert.equal((await get(p, 'install https://huggingface.co/unsloth/Tiny-7-3B-GGUF:Q4_K_M')).eyes, null); pass()
  // A model deleted by hand comes back.
  fs.rmSync(path.join(p.dir, 'Tiny-7-3B-Q4_K_M.gguf'))
  r = await p.store.start(await get(p, 'install https://huggingface.co/unsloth/Tiny-7-3B-GGUF:Q4_K_M'))
  assert.ok(r.ok, r.error); assert.equal(p.lib.models.length, 1); assert.ok(p.lib.present(p.lib.models[0])); pass()
  // What would be refused at the end is refused before the download.
  p = fresh(); fs.mkdirSync(p.dir); fs.writeFileSync(path.join(p.dir, 'manifest.json'), '[{"id":"x"}]')
  p.lib = library(p.root); p.store = new Store({ library: p.lib, notes: path.join(p.root, 'job.json'), hardware: async () => pc(8000, 20000), free: async () => 50e9 })
  o = await get(p, 'install https://huggingface.co/unsloth/Tiny-7-3B-GGUF:Q4_K_M'); assert.match(o.full, /manifest\.json is damaged/); assert.throws(() => p.store.start(o), /damaged/); pass()

  // Too little room, a kind of model that cannot run, other places, several files.
  p = fresh({ free: async () => 1e9 })
  o = await get(p, 'install https://huggingface.co/unsloth/Tiny-7-3B-GGUF'); assert.match(o.full, /takes [\d.]+ GB, and this drive has 1\.0 GB free\. Please free up about 1\.0 GB/); assert.throws(() => p.store.start(o), /free up/); pass()

  // Every failure says why and what helps, in a sentence or two.
  const why = async (text, is, more) => { const e = await get(fresh(more), text).then((o) => ({ message: o.note || o.full || 'no reason' }), (e) => e); assert.match(e.message, is); assert.ok(e.message.length < 330, e.message); pass() }
  await why('install https://huggingface.co/unsloth/Tiny-7-3B-GGUF:Q8_0', /needs about [\d.]+ GB of memory, and this PC has about [\d.]+ GB free for it/, { hardware: async () => pc(0, 700) })
  repo('maker/Original-3B', { 'model.safetensors': Buffer.from('x'), 'config.json': '{}' })
  await why('install https://huggingface.co/maker/Original-3B', /only holds files in the safetensors format\. This app needs the GGUF format, and I found no converted copy/)
  const real = finder.net.fetch, name = finder.net.lookup
  for (const [code, is] of [[403, /signed in or accepted its terms/], [404, /no longer at this address/], [418, /refused the request \(answer 418\)/]]) {
    finder.net.fetch = (url, o) => (/plain\/model/.test(url) ? Promise.resolve(new Response('', { status: code })) : real(url, o))
    await why('install https://files.example.org/plain/model.gguf', code === 403 ? /sign(?:ed)? in|accept/ : is)
    assert.match(finder.refused('a.org', code), is); pass()
  }
  finder.net.fetch = () => Promise.reject(Error('fetch failed'))
  await why('install https://huggingface.co/unsloth/Tiny-7-3B-GGUF', /no internet connection/)
  finder.net.lookup = async () => [{ address: '93.184.216.34' }]
  await why('install https://huggingface.co/unsloth/Tiny-7-3B-GGUF', /does not answer, although the internet works/)
  finder.net.fetch = real
  finder.net.lookup = name
  // The line is gone for long: what is here stays, and the next start of the app goes on by itself.
  p = fresh(); p.store.tries = 3; trouble = ['cut']
  o = await get(p, 'install https://huggingface.co/unsloth/Tiny-7-3B-GGUF:Q8_0'); o.eyes = null
  let lost = false
  finder.net.fetch = async (url, o) => { if (lost && /files\./.test(url)) throw Error('fetch failed'); const r = await real(url, o); if (/files\./.test(url)) lost = true; return r }
  r = await p.store.start(o); assert.equal(r.ok, false); assert.match(r.error, /are kept, and the download goes on where it stopped/); assert.ok(fs.existsSync(path.join(p.root, 'job.json'))); pass()
  finder.net.fetch = real
  const later = new Store({ library: library(p.root), notes: path.join(p.root, 'job.json'), hardware: async () => pc(8000, 20000), free: async () => 50e9 })
  r = await later.resume(); assert.ok(r.ok, r.error); assert.equal(sha(fs.readFileSync(path.join(p.dir, 'Tiny-7-3B-Q8_0.gguf'))), sha(eight)); pass()
  // An address that cannot be looked up for a moment is a lost line too, not a wrong link.
  blobs.set('/plain/model.gguf', model({ seed: 13 })); p = fresh(); o = await get(p, 'install https://files.example.org/plain/model.gguf')
  let blind = 2
  finder.net.lookup = async (h) => (blind-- > 0 ? [] : name(h))
  r = await p.store.start(o); assert.ok(r.ok, r.error); finder.net.lookup = name; pass()
  // A stick with FAT32 is noticed before the download.
  p = fresh(); o = await get(p, 'install https://files.example.org/plain/model.gguf'); o.files[0].size = 5e9
  p.store.stretch = () => { throw Object.assign(Error('no space'), { code: 'ENOSPC' }) }
  r = await p.store.start(o); assert.match(r.error, /cannot hold files over 4 GB/); assert.equal(fs.readdirSync(p.dir).length, 0); pass()
  p = fresh(); fs.mkdirSync(p.dir); p.store.large(); assert.equal(fs.readdirSync(p.dir).length, 0); pass()
  // The drive fills up in the middle, or Windows does not allow writing.
  for (const [code, is] of [['ENOSPC', /became full during the download\. [\d.]+ GB are still missing, so please free up/], ['EACCES', /does not allow writing to the models folder/]]) {
    p = fresh(); o = await get(p, 'install https://files.example.org/plain/model.gguf')
    p.store.stream = async () => { throw Object.assign(Error('x'), { code }) }
    r = await p.store.start(o); assert.match(r.error, is); pass()
  }
  const { reason } = require('../app/model-setup.cjs')
  for (const [text, is] of [['ggml_vulkan: Device memory allocation failed: ErrorOutOfDeviceMemory', /too little free memory/], ["error loading model: unknown model architecture: 'abc'", /newer kind/], ['tensor data is not within the file bounds, model is corrupted or incomplete', /incomplete or damaged/], ['It gave no readable answer in the test.', /no readable answer/], ['Model startup timed out. ', /too long/], ['srv x: 0xC0000005', /The engine stopped/]]) { assert.match(reason(text), is); assert.ok(reason(text).length < 200); pass() }
  p = fresh()
  await assert.rejects(get(p, 'install https://huggingface.co/sound/Voice-GGUF'), /cannot run/); pass()
  blobs.set('ollama', model({ seed: 11 })); blobs.set('scope', model({ seed: 12 })); blobs.set('/plain/model.gguf', model({ seed: 13 }))
  o = await get(p, 'ollama run small:1b'); o.eyes = null; r = await p.store.start(o); assert.ok(r.ok, r.error); assert.equal(p.lib.models.at(-1).name, 'small-1b.gguf'); pass()
  o = await get(p, 'install https://modelscope.cn/models/a/Tiny-GGUF'); r = await p.store.start(o); assert.ok(r.ok, r.error); pass()
  o = await get(p, 'install https://files.example.org/plain/model.gguf'); assert.equal(o.checked, false); assert.match(question(o).body, /no checksum/); r = await p.store.start(o); assert.ok(r.ok, r.error); assert.equal(p.lib.models.at(-1).sha256, sha(blobs.get('/plain/model.gguf'))); pass()
  blobs.set('/plain/fake.gguf', Buffer.alloc(2e6, 'MZ'))
  await assert.rejects(get(p, 'install https://files.example.org/plain/fake.gguf'), /not a model in the GGUF format/); pass()
  const second = model({ seed: 15 })
  repo('unsloth/Wide-9B-GGUF', { 'UD-Q4_K_M/Wide-9B-UD-Q4_K_M-00001-of-00002.gguf': model({ seed: 14 }), 'UD-Q4_K_M/Wide-9B-UD-Q4_K_M-00002-of-00002.gguf': second })
  o = await get(p, 'install https://huggingface.co/unsloth/Wide-9B-GGUF/tree/main/UD-Q4_K_M'); assert.equal(o.files.length, 2); r = await p.store.start(o); assert.ok(r.ok, r.error); assert.equal(p.lib.models.at(-1).parts[1].sha256, sha(second)); pass()
  assert.equal((await get(p, 'install https://huggingface.co/unsloth/Wide-9B-GGUF')).here, p.lib.models.at(-1).id); pass()

  // A file from another folder is copied, the original stays.
  const outside = path.join(folder, 'My Model-Q4_K_M.gguf')
  fs.writeFileSync(outside, model({ seed: 21 }))
  o = await p.store.local(outside); r = await p.store.start(o); assert.ok(r.ok, r.error); assert.ok(fs.existsSync(outside)); assert.equal(p.lib.models.at(-1).sha256, sha(fs.readFileSync(outside))); pass()
  // A copy that broke off is never continued with another file of the same name.
  const twin = path.join(folder, 'twin'); fs.mkdirSync(twin)
  fs.writeFileSync(path.join(twin, 'Same-3B.gguf'), model({ seed: 31 }))
  fs.writeFileSync(path.join(p.dir, 'Same-3B.gguf.part'), model({ seed: 32 }).subarray(0, 700000))
  r = await p.store.start(await p.store.local(path.join(twin, 'Same-3B.gguf'))); assert.ok(r.ok, r.error); assert.equal(p.lib.models.at(-1).sha256, sha(model({ seed: 31 }))); pass()
  // The copy of a model that is already here under another name does not stay behind unseen.
  fs.writeFileSync(path.join(twin, 'Again-3B.gguf'), model({ seed: 31 }))
  r = await p.store.start(await p.store.local(path.join(twin, 'Again-3B.gguf'))); assert.match(r.error, /already registered/); assert.ok(!fs.readdirSync(p.dir).some((f) => /^Again/.test(f))); assert.ok(fs.existsSync(path.join(twin, 'Again-3B.gguf'))); pass()
  // The part for pictures says what it is, whatever its file is called.
  fs.writeFileSync(path.join(twin, 'g-12b.mmproj-f16.gguf'), model({ seed: 36, arch: 'clip' })); await assert.rejects(p.store.local(path.join(twin, 'g-12b.mmproj-f16.gguf')), /only reads pictures/); pass()
  // The same for a link without a checksum.
  blobs.set('/plain/Linked-3B.gguf', model({ seed: 33 }))
  o = await get(p, 'install https://files.example.org/plain/Linked-3B.gguf')
  fs.writeFileSync(path.join(p.dir, 'Linked-3B.gguf.part'), model({ seed: 34 }).subarray(0, 700000))
  r = await p.store.start(o); assert.ok(r.ok, r.error); assert.equal(p.lib.models.at(-1).sha256, sha(model({ seed: 33 }))); pass()
  // It goes on where it stopped when the same link is asked for again, and after a restart.
  blobs.set('/plain/Later-3B.gguf', model({ seed: 37 }))
  const starts = []; { const get = p.store.stream; p.store.stream = function (f, part, at, ...a) { starts.push(at); return get.call(this, f, part, at, ...a) } }
  { const { net } = finder, was = net.fetch, begin = () => { fs.writeFileSync(path.join(p.dir, 'Later-3B.gguf.part'), model({ seed: 37 }).subarray(0, 700000)) }
    const link = 'install https://files.example.org/plain/Later-3B.gguf'
    o = await get(p, link); net.fetch = async () => { throw Error('fetch failed') }; p.store.tries = 1; p.store.pause = 1; r = await p.store.start(o); net.fetch = was
    assert.equal(r.ok, false); begin(); starts.length = 0
    r = await p.store.start(await get(p, link)); assert.ok(r.ok, r.error); assert.equal(starts[0], 700000); pass()
    p.lib.remove(r.id); begin(); starts.length = 0; p.store.offered = null
    fs.writeFileSync(path.join(p.root, 'job.json'), JSON.stringify({ ...o, again: false })); r = await p.store.resume(); assert.ok(r.ok, r.error); assert.equal(starts[0], 700000); pass() }
  // A download that ended early.
  for (const share of [0.3, 0.45]) { fs.writeFileSync(path.join(twin, 'Cut-3B.gguf'), model({ seed: 35 }).subarray(0, share * 1500000)); await assert.rejects(p.store.local(path.join(twin, 'Cut-3B.gguf')), /ended early/); pass() }
  const inside = path.join(p.dir, 'Dropped-3B.gguf')
  fs.writeFileSync(inside, model({ seed: 22 }))
  r = await p.store.start(await p.store.local(inside)); assert.ok(r.ok, r.error); assert.equal(p.lib.models.at(-1).name, 'Dropped-3B.gguf'); pass()
  await assert.rejects(p.store.local(path.join(folder, 'nothing.txt')), /GGUF/); pass()
  const gone = p.lib.models.at(-1).id, count = p.lib.models.length
  p.lib.remove(gone); assert.equal(fs.existsSync(inside), false); assert.equal(library(p.root).models.length, count - 1); pass()

  // A damaged list is set aside, and the models that are still there are added again without a copy.
  { const q = fresh(), file = path.join(q.dir, 'Here-3B.gguf'), list = path.join(q.dir, 'manifest.json'); fs.mkdirSync(q.dir, { recursive: true }); fs.writeFileSync(file, model({ seed: 31 })); fs.writeFileSync(list, '[{"id":')
    const lib = library(q.root), store = new Store({ library: lib, hardware: async () => pc(8000, 20000), free: async () => 50e9 }); assert.equal(lib.error, ''); assert.match(lib.lost(), /still in the models folder/); assert.equal(fs.readFileSync(list + '.damaged', 'utf8'), '[{"id":')
    r = await store.start(await store.local(file)); assert.ok(r.ok, r.error); assert.equal(library(q.root).models[0].name, 'Here-3B.gguf'); assert.equal(lib.lost(), ''); pass()
    // A list that cannot be used for another reason stays, and that is said before anything is copied.
    fs.writeFileSync(list, '[{"id":"x"}]'); const bad = new Store({ library: library(q.root), notes: path.join(q.root, 'job.json'), hardware: async () => pc(8000, 20000), free: async () => 50e9 }), offer = await bad.local(outside)
    fs.writeFileSync(path.join(q.root, 'job.json'), '{"files":[]}'); await assert.rejects(async () => bad.start(offer), /manifest\.json is damaged, so no model can be added/); assert.ok(!fs.readdirSync(q.dir).some((n) => /^My/.test(n)) && fs.readFileSync(list, 'utf8') === '[{"id":"x"}]'); assert.equal(bad.resume(), null); assert.ok(fs.existsSync(path.join(q.root, 'job.json')), 'a waiting download is not forgotten'); pass()
    // Changing to a model that is there needs neither list.
    fs.rmSync(list); await library(q.root).register(file); fs.mkdirSync(path.join(q.root, 'data'), { recursive: true }); fs.writeFileSync(path.join(q.root, 'data', 'model-names.json'), 'bad'); const named = library(q.root); assert.ok(named.aliasError)
    r = await new Store({ library: named, hardware: async () => pc(8000, 20000), free: async () => 50e9 }).start({ ...offer, here: named.models[0].id }); assert.equal(r.id, named.models[0].id); pass() }

  // The chat: what a message leads to, with an engine that only pretends.
  const setting = (more = {}) => {
    const q = fresh(), asked = [], notes = [], used = []
    if (more.before) { fs.mkdirSync(q.dir, { recursive: true }); more.before(q); q.lib = library(q.root) }
    const engine = { state: { loaded: false }, stop() {}, json: async (_, b) => ({ choices: [{ message: b.tools ? { tool_calls: [{ function: { name: 'weather' } }] } : { content: 'Red, green and blue.' } }], timings: { predicted_per_second: 40 } }), ...more.engine }
    const s = require('../app/model-setup.cjs').create({
      engine, library: q.lib, options: { quant: 'auto' }, data: q.root, hardware: async () => pc(8000, 20000), busy: more.busy || (() => false), refresh() {}, changed() {}, closed: () => false,
      change: async (x) => { used.push(x.quant); if (more.broken?.(used.length)) throw Error('The memory was too small.'); Object.assign(engine.state, { quant: x.quant, loaded: true }) },
      confirm: async (...a) => (asked.push(a), more.answer ?? true), note: (t) => notes.push(t),
    })
    s.store.free = async () => 50e9; s.store.pause = 5
    const settle = async () => { for (let i = 0; i < 400 && (s.store.working || !notes.length); i++) await new Promise((r) => setTimeout(r, 5)) }
    return { ...q, s, engine, asked, notes, used, settle, say: (text, full = true) => s.message({ text, full }) }
  }
  let c = setting()
  assert.match((await c.say('hello')).said, /no AI model on this PC yet/); pass()
  let a = await c.say('install https://huggingface.co/unsloth/Tiny-7-3B-GGUF')
  assert.match(a.said, /downloading \*\*Tiny 7 3B\*\*/); assert.equal(c.asked.length, 0, 'an order with full access is not asked again'); pass()
  await c.settle()
  assert.match(c.notes[0], /is ready\. It writes about 30 words a second/); assert.equal(c.lib.models.length, 1); assert.equal(await c.say('hello'), null); pass()
  assert.equal(await c.say('switch to tiny 7 3b'), null, 'a model that is here goes the normal way'); pass()
  assert.equal(await c.say('get kimi 99 tickets for the show'), null, 'a name that no model has was about something else'); pass()
  assert.match((await c.say('install kimi 99')).said, /No model named/); pass()
  a = await c.say('install unsloth/Wide-9B-GGUF and then write a poem'); assert.ok(a.more); await c.settle(); pass()
  c = setting({ answer: false })
  a = await c.say('install https://huggingface.co/unsloth/Tiny-7-3B-GGUF', false)
  assert.equal(c.asked.length, 1); assert.match(c.asked[0][1], /Size: /); assert.match(a.said, /Nothing was downloaded/); assert.equal(c.lib.models.length, 0); pass()
  await c.say('https://huggingface.co/unsloth/Tiny-7-3B-GGUF', true); assert.equal(c.asked.length, 2, 'a bare link is a question'); pass()
  // The model is here and only its part for pictures is missing: a no to that download says where the model is.
  c = setting({ answer: false })
  { const f = path.join(folder, 'Tiny-7-3B-Q4_K_M.gguf'); fs.writeFileSync(f, small); await c.s.calls.bringModel(f); await c.settle() }
  a = await c.say('install https://huggingface.co/unsloth/Tiny-7-3B-GGUF:Q4_K_M', false); assert.match(a.said, /Nothing was downloaded\. .*already on this drive.*choose it/); pass()
  // A new model that does not start: the earlier one comes back.
  c = setting({ broken: (n) => n === 2 })
  await c.say('install https://huggingface.co/unsloth/Tiny-7-3B-GGUF'); await c.settle(); c.notes.length = 0
  await c.say('install unsloth/Wide-9B-GGUF'); await c.settle()
  assert.match(c.notes[0], /did not start here\. The memory was too small\. The earlier model is back/); assert.equal(c.used.at(-1), c.used[0]); pass()
  // Nothing is loaded while an answer is being written.
  let writing = true
  c = setting({ busy: () => writing })
  await c.say('install https://huggingface.co/unsloth/Tiny-7-3B-GGUF')
  for (let i = 0; i < 300 && c.s.store.state.phase !== 'wait'; i++) await new Promise((r) => setTimeout(r, 5))
  assert.equal(c.s.store.state.phase, 'wait'); assert.equal(c.used.length, 0); writing = false; await c.settle(); assert.equal(c.used.length, 1); pass()
  // The windows get an id and never choose the address themselves.
  await assert.rejects(async () => c.s.calls.installModel('https://files.example.org/x.gguf'), /look it up/); pass()
  const found = await c.s.calls.findModel('unsloth/Wide-9B-GGUF'); assert.ok(found.offer.id && !JSON.stringify(found).includes('/resolve/')); pass()
  await assert.rejects(c.s.calls.findModel('https://example.com/page'), /does not lead to a model/); pass()
  const { Choices } = require('../app/model-setup.cjs'), kept = new Choices(path.join(folder, 'c.json')), A = { cpu: 'a', gpu: { name: 'g' } }
  kept.set(A, 'm1'); assert.equal(new Choices(path.join(folder, 'c.json')).get(A), 'm1'); assert.equal(kept.get({ cpu: 'b' }), ''); kept.set(A, 'auto'); assert.equal(kept.get(A), ''); pass()

  // Deleting waits until the file is free, and keeps everything when it never is.
  const { release } = require('../app/model-setup.cjs'), held = path.join(folder, 'held.gguf'), other = path.join(folder, 'other.gguf')
  fs.writeFileSync(held, 'x'); fs.writeFileSync(other, 'x')
  const rename = fs.renameSync; let refuse = 2
  fs.renameSync = (a, b) => { if (a === held && refuse-- > 0) throw Object.assign(Error('EPERM'), { code: 'EPERM' }); return rename(a, b) }
  await release([other, held], 5); assert.ok(!fs.existsSync(held) && !fs.existsSync(other)); pass()
  rename(held + '.gone', held); rename(other + '.gone', other); refuse = 99
  await assert.rejects(release([other, held], 2), /Another program/); assert.ok(fs.existsSync(held) && fs.existsSync(other)); fs.renameSync = rename; pass()
  c = setting()
  await c.say('install https://huggingface.co/unsloth/Tiny-7-3B-GGUF'); await c.settle()
  assert.equal(await c.s.calls.removeModel(c.lib.models[0].id), true); assert.equal(c.lib.models.length, 0); assert.ok(!fs.readdirSync(c.dir).some((x) => /gguf/.test(x))); assert.match(c.asked.at(-1)[0], /^Delete /); pass()
  // The two verified models see with the same file of 0.9 GB. It stays for the other one and goes with the last.
  { const rows = [['Q4_K_M', 'Vector.gguf', 5977979776, 'a289c02933eed000fbb233abefb22345c89a6b9d4888f054b16997553c33de4c'], ['Q6_K', 'Sentinel.gguf', 7930641280, '33f60b03529e2f58238bb90b288b5ff74432d9e87bee17035bdc9cbc7c68faf2']].map(([id, name, size, sha256]) => ({ id, name, size, sha256 }))
    c = setting({ before: (q) => { for (const n of [...rows.map((r) => r.name), require('../app/vision.cjs').projector.name]) fs.writeFileSync(path.join(q.dir, n), 'x'); fs.writeFileSync(path.join(q.dir, 'manifest.json'), JSON.stringify(rows)) } })
    const eyes = path.join(c.dir, require('../app/vision.cjs').projector.name); assert.equal(c.lib.models.length, 2)
    await c.s.calls.removeModel('Q4_K_M'); assert.ok(fs.existsSync(eyes) && c.lib.models.length === 1); await c.s.calls.removeModel('Q6_K'); assert.ok(!fs.existsSync(eyes) && !c.lib.models.length); pass() }

  // Words for people: no long dashes, no paths of this PC, no loose ends.
  const texts = [begun(o), question(o).body, progress({ phase: 'download', name: 'A', done: 1e9, total: 5e9, speed: 2e7 }), progress({ phase: 'wait', name: 'A' }), progress(null, null), ended({ phase: 'done', name: 'A', speed2: 40, tools: false }), ended({ phase: 'done', name: 'A', kept: 'The memory was too small.' }), ended({ phase: 'failed', name: 'A', error: 'No room.' })]
  for (const t of texts) { assert.doesNotMatch(t, /[—–]|[A-Z]:\\|undefined|null|NaN/, t); assert.match(t, /[.)A-Za-z]$/); pass() }
  server.closeAllConnections(); server.close()
  console.log(`Model store: ${done} checks passed`)
})().catch((e) => { console.error(e); process.exit(1) })
