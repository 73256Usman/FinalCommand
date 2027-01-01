'use strict'
// Connects installing a model with the chat, the windows and the engine. Also remembers which model was chosen on which PC.
const fs = require('node:fs'),
  path = require('node:path')
const finder = require('./model-find.cjs')
const { Store, question, begun, progress, ended } = require('./model-store.cjs')
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

// Same drive, other PC: each one keeps the model that was chosen there.
class Choices {
  constructor(file) {
    this.file = file
    try { this.all = JSON.parse(fs.readFileSync(file, 'utf8')) } catch {}
    if (!this.all || typeof this.all !== 'object' || Array.isArray(this.all)) this.all = {}
  }
  key(h) {
    return [h?.cpu || 'cpu', h?.gpu?.name || 'no gpu'].join(' | ')
  }
  get(h) {
    const id = this.all[this.key(h)]
    return typeof id === 'string' ? id : ''
  }
  set(h, id) {
    if (!h) return
    if (id && id !== 'auto') this.all[this.key(h)] = id
    else delete this.all[this.key(h)]
    this.save()
  }
  forget(id) {
    for (const [k, v] of Object.entries(this.all)) if (v === id) delete this.all[k]
    this.save()
  }
  save() {
    try { fs.writeFileSync(this.file, JSON.stringify(this.all)) } catch {} // A full drive must never stop an answer.
  }
}
// The engine writes for programmers. Its usual reasons in plain words, with what helps.
function reason(text) {
  const s = String(text || '')
  if (/unable to allocate|out of memory|failed to allocate|low free memory|OutOfDeviceMemory|bad_alloc/i.test(s)) return 'There is too little free memory for it. Close other apps, or install a smaller version.'
  if (/unknown model architecture|unknown (?:pre-)?tokenizer|unsupported|does not know yet/i.test(s)) return 'It is of a newer kind than the engine in this app knows. Another model works now, and a newer version of the app may bring this one.'
  if (/corrupt|incomplete|not within|invalid magic|wrong number of tensors|missing tensor|tensor .*not found/i.test(s)) return 'Its file is incomplete or damaged. Delete it in Manage models and install it again.'
  if (/no readable answer/i.test(s)) return 'It started, but wrote no readable answer in the short test. Another version of it may work.'
  if (/timed? ?out|aborted due to timeout/i.test(s)) return 'It took too long to start or to answer. A smaller version is quicker on this PC.'
  return /^[A-Z][^\n]{3,200}$/.test(s) && !/^Engine request/.test(s) ? s : 'The engine stopped while loading it. Another version of it may work.'
}
// A short real answer, and whether the model reaches for a tool when it needs one.
async function trial(engine, signal) {
  const stop = AbortSignal.any([signal, AbortSignal.timeout(120000)])
  const say = (body) => engine.json('/v1/chat/completions', { model: 'local', stream: false, temperature: 0, chat_template_kwargs: { enable_thinking: false }, reasoning_budget_tokens: 0, ...body }, stop)
  const first = await say({ max_tokens: 80, messages: [{ role: 'user', content: 'Name three colours of the rainbow in one short sentence.' }] })
  const m = first?.choices?.[0]?.message
  const text = String(m?.content || m?.reasoning_content || '').trim()
  if (!/[a-z]{3}/i.test(text)) throw Error('It gave no readable answer in the test.')
  let tools
  try {
    const r = await say({
      max_tokens: 400,
      messages: [{ role: 'user', content: 'What is the weather in Oslo right now? Use the tool.' }],
      tools: [{ type: 'function', function: { name: 'weather', description: 'Tells the current weather in a city.', parameters: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] } } }],
    })
    tools = !!r?.choices?.[0]?.message?.tool_calls?.some((c) => c.function?.name === 'weather')
  } catch {
    signal.throwIfAborted()
    tools = false
  }
  const speed = first?.timings?.predicted_per_second
  return { tools, ...(speed > 0 && { speed2: Math.max(1, Math.round(speed * 0.75)) }) }
}
// The engine needs a moment to let go of a file. All parts are set aside, or none.
async function release(files, tries = 40) {
  for (;;) {
    const moved = []
    try {
      for (const f of files) if (fs.existsSync(f)) (fs.renameSync(f, f + '.gone'), moved.push(f))
      return
    } catch {
      for (const f of moved) fs.renameSync(f + '.gone', f)
      if (!--tries) throw Error('Another program is using this file. Close it and try again.')
      await wait(250)
    }
  }
}
// A file can be set aside while the engine still reads it, but only goes once it stopped.
async function sweep(dir, tries = 60) {
  while (tries--) {
    try {
      for (const n of fs.readdirSync(dir)) if (/\.gguf\.gone$/i.test(n)) fs.rmSync(path.join(dir, n), { force: true })
      return true
    } catch {
      await wait(250)
    }
  }
  return false // Tried again at the next start.
}
function create({ engine, library, options, data, hardware, busy, change, refresh, confirm, note, changed, closed }) {
  const choices = new Choices(path.join(data, 'models-chosen.json'))
  const offers = new Map()
  const store = new Store({
    library,
    notes: path.join(data, 'model-download.json'),
    near: () => require('./model-store.cjs').installed(path.dirname(library.dir)),
    hardware,
    options: () => ({ eco: options.eco }),
    changed,
    use: async (id, signal, say) => {
      refresh()
      const before = library.models.some((m) => m.id === engine.state.quant) ? engine.state.quant : ''
      // An answer that is being written is never cut off.
      for (let told = false; busy() && !signal.aborted; told = true) {
        if (!told) say('wait')
        await wait(400)
      }
      signal.throwIfAborted()
      say('load')
      try {
        await change({ quant: id, reload: true })
        if (engine.state.quant !== id || !engine.state.loaded) throw Error('It did not start.')
        say('test')
        return await trial(engine, signal)
      } catch (e) {
        signal.throwIfAborted()
        const why = reason(e.message)
        if (!before || before === id) throw new finder.Problem('It is on this drive but did not start. ' + why)
        await change({ quant: before, reload: true })
        return { kept: why }
      }
    },
  })
  const keep = (o) => {
    if (offers.size > 20) offers.delete(offers.keys().next().value)
    offers.set(o.id, o)
    return o
  }
  const follow = (end, name) =>
    void end.then((r) => {
      if (closed()) return
      refresh()
      note(ended({ name, id: store.state?.id, ...r, phase: r.ok ? 'done' : r.stopped ? 'stopped' : 'failed' }))
    })
  function begin(o) {
    offers.delete(o.id)
    follow(store.start(o), o.name)
    return begun(o)
  }
  // A download from before the app was closed goes on by itself.
  function resume() {
    void sweep(library.dir)
    const end = store.resume()
    if (end) follow(end, store.state.name)
  }
  const here = (name) => {
    const words = name.toLowerCase().split(/[^a-z0-9.]+/).filter(Boolean)
    return library.list().some((r) => r.installed && words.every((w) => (r.label + ' ' + r.base).toLowerCase().replace(/[-_]/g, ' ').includes(w)))
  }
  // A message in the chat. Returns what to say, or nothing when the message is for the model.
  async function message({ text, full, signal }) {
    const want = finder.wants(text)
    if (!want || (want.missing && library.list().some((r) => require('./model-library.cjs').requested(text, [r])))) return empty()
    if (want.missing && here(want.name)) return empty()
    if (want.op === 'cancel') return store.working ? ((await store.cancel()), { said: ended(store.state) }) : null
    if (want.op === 'progress') return { said: progress(store.state, store.last) }
    if (store.working) return { said: progress(store.state) + ' Only one model can be installed at a time. Say "stop the model download" to stop it.' }
    let o
    try {
      o = await store.offer(want)
    } catch (e) {
      if (signal?.aborted) throw e
      // No model has this name and there is more in the message, so it was about something else.
      if (e.unknown && want.wider) return empty()
      return { said: e instanceof finder.Problem ? e.message : 'The model could not be looked up. Please check the internet connection and try again.' }
    }
    if (o.choices) return { said: 'I found no model with exactly this name. These come close:\n\n' + o.choices.map((c) => `* ${c.name} ([${c.repo}](https://huggingface.co/${c.repo}))`).join('\n') + '\n\nWhich one shall I install?' }
    if (o.full) return { said: o.full }
    // Only a bare link or another model than the one named is a question with full access. The rest was an order.
    if (!full || want.bare || o.other) {
      const q = question(o)
      if (!(await confirm(q.title, q.body, q.action, signal))) return { said: 'Nothing was downloaded.' + (o.here && o.eyes ? ` ${o.name} is already on this drive, and you can choose it beside the message box.` : '') }
      if (signal?.aborted || store.working) return { said: 'The request ended before it started. Nothing was downloaded.' }
    }
    return { said: begin(o), more: want.more && library.list().some((r) => r.installed), name: o.name }
  }
  function empty() {
    if (library.list().some((r) => r.installed)) return null
    if (store.working) return { said: progress(store.state) + ' I can answer as soon as it is ready.' }
    return { said: 'There is no AI model on this PC yet. Say "install the best model for my PC", name one, or paste a link to it. I choose the version that fits, download it and set it up.' }
  }
  const view = (o) => ({ id: o.id, name: o.name, about: o.about, size: finder.gb(o.total), from: o.from + (o.repo ? ', ' + o.repo.split('/')[0] : ''), page: o.page, file: o.files[0].as + (o.files.length > 1 ? ` and ${o.files.length - 1} more` : ''), fit: o.fit, note: o.note, checked: o.checked, eyes: !!o.eyes, here: !!o.here && !o.eyes, full: o.full || '', quick: o.place === 'card' })
  // What the windows call. They only ever get an id back, never an address to load from.
  const calls = {
    suggestModels: async () => {
      const h = await hardware()
      const list = await finder.picks(h, options, 3)
      const rows = await Promise.all(list.map((x) => store.dress(x)))
      return { rows: rows.map((o) => view(keep(o))) }
    },
    findModel: async (text) => {
      if (typeof text !== 'string' || !text.trim() || text.length > 600) throw Error('Paste a link or write the name of a model.')
      const s = text.trim()
      const link = finder.source(s) || (/^[\w.-]+\/[\w.-]+$/.test(s) ? { site: 'huggingface', repo: s } : null)
      if (!link && /^https?:/i.test(s)) throw Error('This link does not lead to a model. Links to a model page or straight to a GGUF file work.')
      const want = link ? { op: 'install', link } : finder.wants(s) || finder.wants('install ' + s) || { op: 'install', name: s.replace(finder.QUANT, '').trim(), quant: finder.QUANT.exec(s)?.[0] }
      if (want.op !== 'install') throw Error('Paste a link or write the name of a model.')
      const o = await store.offer(want)
      return o.choices ? { choices: o.choices } : { offer: view(keep(o)) }
    },
    installModel: (id) => {
      const o = offers.get(id)
      if (!o) throw Error('Please look it up again first.')
      return begin(o)
    },
    stopInstall: () => store.cancel(),
    bringModel: async (file) => begin(await store.local(file)),
    removeModel: async (id) => {
      const row = library.list().find((r) => r.id === id)
      if (!row) throw Error('This model is not in the list.')
      if (busy() || store.working) throw Error('Wait for the current task to finish.')
      if (!(await confirm(`Delete ${row.label}?`, `Its file is removed from this drive for good and frees ${finder.gb(row.size)}. You can download it again later.`, 'Delete'))) return false
      if (busy() || store.working || engine.loading) throw Error('Wait for the current task to finish.')
      if (engine.state.quant === id) engine.stop()
      await release(library.filesFor(id))
      if (options.quant === id) options.quant = 'auto'
      choices.forget(id)
      const vision = require('./vision.cjs'), { profile } = require('./model-library.cjs'), eyes = vision.pairs(library.dir)[id], shared = profile(library.models.find((m) => m.id === id))
      library.remove(id)
      await sweep(library.dir)
      if (eyes) {
        vision.pair(id, null, library.dir)
        if (!Object.values(vision.pairs(library.dir)).some((p) => p.name === eyes.name)) fs.rmSync(path.join(library.dir, path.basename(eyes.name)), { force: true })
      }
      // The two verified models share a part for pictures of 0.9 GB. It goes with the last of them.
      if (shared && !library.models.some(profile)) fs.rmSync(path.join(library.dir, vision.projector.name), { force: true })
      refresh()
      return true
    },
  }
  const status = () => {
    const s = store.state
    if (!s) return null
    return { name: s.name, phase: s.phase, done: s.done, total: s.total, text: s.phase === 'failed' ? ended(s) : progress(s, store.last), waiting: !!s.waiting }
  }
  return { store, message, calls, status, choices, resume }
}
module.exports = { reason, create, trial, Choices, release }
