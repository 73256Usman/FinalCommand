'use strict'
// The questions that the jobs of this PC wait with: may this step run, and what the model wants to know. The engine hands them
// to everybody who signed in to answer, the window on the PC and this class. The first answer counts, and the other one hears
// that the question is over. While no phone is signed in, nothing here listens.
const path = require('node:path'), { createHash } = require('node:crypto')
const { Link, gone } = require('./link.cjs')
const { mode, place } = require('./story.cjs'), { wrong } = require('./acts.cjs')
const KINDS = { 'approval/request': 'step', 'user-questions/request': 'choice' }, NOTES = 40000
const LATE = 'This was answered already.', OTHER = 'Your phone cannot show this kind of question.', AT_PC = { step: ' Only you at your PC can allow it.', choice: ' Answer it at your PC.' }
// The mark that the model puts behind the answer it would choose. The window takes it off the answer as well.
const BEST = /\s*(?:\((?:recommended|推荐)\)|（(?:recommended|推荐)）)\s*$/i
// What the engine gets for a chosen answer: its name without the mark, unless another one has exactly that name.
function chosen(options, i) {
  const label = String(options[i].label), bare = label.replace(BEST, '')
  return bare && !options.some((o, k) => k !== i && String(o.label) === bare) ? bare : label
}
// home: where the app keeps its data. pc: the questions of the window itself, see asking.cjs. step: what a step looks like, see
// may.cjs. pause: how long to wait before a new try. patience: how long a look at the step may take. own: the steps that a phone
// has answered.
class Asks {
  constructor({ home = '', pc = require('../asking.cjs'), step = (x) => require('./may.cjs').step(x), problem = () => {}, pause = 1000, patience = 6000, link = new Link({ interactions: 'answer' }) }) {
    Object.assign(this, { home, pc, step, problem, pause, patience, link, wanted: false, turn: null, client: '', open: new Map(), watchers: new Map(), own: new Set() })
    this.quiet = pc.watch((chat) => this.tell(chat))
  }
  /** The engine has a new address after every start, and none while it is closed. */
  at(url) {
    this.link.at(url)
    this.listen()
  }
  /** on: a phone is signed in. */
  watch(on) {
    if (on === this.wanted) return
    this.wanted = on
    if (on) return this.listen()
    this.turn = null
    clearTimeout(this.timer)
    this.link.close()
    this.clear()
  }
  close() {
    this.watch(false)
    this.quiet()
  }
  listen() {
    clearTimeout(this.timer)
    if (!this.wanted || !this.link.url || this.turn) return
    const mine = (this.turn = {})
    // All open questions come again after every sign-in.
    const over = () => {
      if (this.turn !== mine) return
      this.turn = null
      this.client = ''
      this.clear()
      this.timer = setTimeout(() => this.listen(), this.pause)
      this.timer.unref()
    }
    this.link.follow('$events', {}, (m) => { if (this.turn === mine) this.hear(m) }, over).catch(over)
  }
  hear(m) {
    if (m?.type === 'ready') this.client = String(m.clientId)
    // Somebody else has answered it, or the job ended.
    else if (m?.type === 'cancel') this.drop(m.eventId, true)
    else if (m?.type === 'waterfall' && Object.hasOwn(KINDS, m.event) && typeof m.eventId === 'string' && typeof m.agentId === 'string') {
      // Where the engine asks for itself, it has the words for people in a field of their own.
      const { displayReason, ...request } = m.request || {}
      if (typeof displayReason?.en === 'string') request.reason = displayReason.en
      const a = { id: m.eventId, chat: m.agentId, kind: KINDS[m.event], request, card: null }
      this.open.set(a.id, a)
      this.card(a).then((card) => { if (this.open.get(a.id) === a) { a.card = card; this.tell(a.chat) } }, this.problem)
    }
  }
  drop(id, late = false) {
    const a = this.open.get(id)
    if (!a) return
    a.late = late
    this.open.delete(id)
    this.tell(a.chat)
  }
  clear() {
    for (const id of [...this.open.keys()]) this.drop(id)
  }
  tell(chat) {
    for (const fn of [...(this.watchers.get(chat) || [])]) fn()
  }
  /** Hears whenever the questions of this chat change. Gives back what ends it. */
  on(chat, fn) {
    const list = this.watchers.get(chat) || new Set()
    this.watchers.set(chat, list.add(fn))
    return () => { list.delete(fn); if (!list.size && this.watchers.get(chat) === list) this.watchers.delete(chat) }
  }
  /** Does somebody have to answer in this chat? */
  has(chat) {
    return [...this.open.values()].some((a) => a.chat === chat && !a.sent) || [...this.pc.waiting.values()].some((q) => q.chat === chat)
  }
  /** What the phone shows of the questions in this chat. */
  of(chat) {
    const own = [...this.pc.waiting.values()].filter((q) => q.chat === chat).map(({ id, title, text }) => ({ id, k: 'pc', title: String(title).slice(0, 300), ...(text && { text: String(text).slice(0, 4000) }) }))
    return [...[...this.open.values()].filter((a) => a.chat === chat && a.card && !a.sent).map((a) => a.card), ...own]
  }
  // What exactly it is about is looked up on this PC. When that takes too long or fails, only the PC may say yes.
  async card(a) {
    const late = new Promise((r) => (a.timer = setTimeout(r, this.patience)))
    const about = this.about(a).catch((e) => { this.problem(e); return null })
    const card = await Promise.race([about, late])
    clearTimeout(a.timer)
    const { WHY } = require('./may.cjs')
    const lines = String(a.request.reason || 'May this step run?').split('\n')
    const seen = card || { id: a.id, k: a.kind, ...(a.kind === 'step' ? { title: lines[0].slice(0, 300), text: lines.slice(1).join('\n').slice(0, 4000), why: WHY.unsure } : { questions: [], why: OTHER }) }
    const shown = { ...seen, ...(seen.why && { why: seen.why + AT_PC[a.kind] }) }
    // A yes names what the phone has shown. Even with bad reception it never counts for something else.
    return { ...shown, mark: createHash('sha256').update(JSON.stringify(shown)).digest('base64url').slice(0, 22) }
  }
  async about({ id, chat, kind, request }) {
    const row = (await this.link.call('session/list', { _request: {} })).items.find((r) => r.sessionId === chat), now = mode(row?.projections?.values?.permissions?.currentValue)
    // Someone who has only the phone changes nothing in a chat that may do everything on the PC.
    const shut = now === 'ask' || now === 'auto' ? null : { why: now === 'full' ? 'This chat has Full access.' : 'This chat has permission settings of its own.' }
    if (kind === 'choice') {
      const list = Array.isArray(request.questions) ? request.questions : [], text = (s, most) => String(s ?? '').slice(0, most)
      const questions = list.map((q) => ({
        text: text(q?.question, 4000), ...(q?.detail && { detail: text(q.detail, 4000) }), ...(q?.multiSelect === true && { many: true }),
        options: (Array.isArray(q?.options) ? q.options : []).map((o) => ({ label: text(o?.label, 600).replace(BEST, ''), ...(BEST.test(o?.label) && { best: true }), ...(o?.description && { hint: text(o.description, 2000) }) })),
      }))
      // With such a question the window asks for something else, such as a yes to the use of the screen.
      const other = !list.length || list.some((q) => q?.intent || typeof q?.id !== 'string')
      return { id, k: 'choice', questions, ...(other ? { why: OTHER } : shut) }
    }
    const { callId, toolName, reason } = request, call = await this.call(chat, callId)
    const folder = row?.cwd ? require('../portable.cjs').rebase(row.cwd) : ''
    return { id, k: 'step', ...(call && { step: call.id }), ...(await this.step({ name: toolName, args: call?.name === toolName ? call.args : null, reason, folder: path.isAbsolute(folder) ? folder : '', home: this.home })), ...shut }
  }
  // The call as the engine wrote it down before it asked. That is what runs after a yes. id: the name of this step in the chat.
  async call(chat, callId) {
    if (!callId) return null
    const { records = [] } = await this.link.call('session/events', { request: { address: { kind: 'session', sessionId: chat }, beforeSeq: Number.MAX_SAFE_INTEGER, maxMessages: 3 } })
    const e = records.map((r) => r.event).findLast((e) => e?.type === 'tool/call' && e.data?.callId === callId)
    if (!e) return null
    const call = { id: place(e.data, callId), name: e.data.name, args: null }
    try { call.args = JSON.parse(e.data.arguments || '{}') } catch {}
    return call
  }
  /** An open question of this chat, or the word that somebody was faster. */
  find(chat, id, kind) {
    const a = typeof id === 'string' && this.open.get(id)
    if (!a || a.sent || a.chat !== chat || a.kind !== kind) throw wrong(LATE)
    return a
  }
  /** Looks once more, right before the answer: is it still what the phone shows, and may the phone answer it? */
  async sure(a, mark) {
    const now = await this.card(a), before = a.card?.mark
    if (a.sent || this.open.get(a.id) !== a) throw wrong(LATE)
    a.card = now
    if (now.mark !== before) this.tell(a.chat)
    if (now.why) throw wrong(now.why)
    if (now.mark !== mark) throw wrong('This changed just now. Look at it again.')
  }
  /** Hands the answer to the engine. From this moment on no phone can give another one. */
  async settle(a, value) {
    if (!this.client) throw gone()
    const step = a.chat + ' ' + a.card?.step
    a.sent = true
    this.own.add(step)
    this.tell(a.chat)
    try {
      await this.link.call('$events/result', { clientId: this.client, eventId: a.id, outcome: { kind: 'result', value } })
    } catch (e) {
      // It did not arrive, so the question is still open.
      a.sent = false
      this.own.delete(step)
      this.tell(a.chat)
      throw e
    }
    // An answer that comes too late is taken without a word. But the engine tells only the others that a question is over. When
    // it told this class, somebody at the PC was faster.
    if (a.late) { this.own.delete(step); throw wrong(LATE) }
    this.open.delete(a.id)
  }
  /** What the person chose or wrote, for each question: { pick: [numbers], own: 'words' }. Neither of them means skipped. */
  answers(a, given) {
    const list = a.request.questions, bad = () => wrong('This answer does not fit to the question. Try again.')
    if (!Array.isArray(given) || given.length !== list.length) throw bad()
    return { answers: list.map((q, i) => {
      const { pick = [], own = '' } = given[i] || {}, options = Array.isArray(q.options) ? q.options : [], many = q.multiSelect === true
      if (!Array.isArray(pick) || new Set(pick).size !== pick.length || pick.some((n) => !Number.isInteger(n) || !options[n]) || (!many && pick.length > 1) || typeof own !== 'string' || own.length > NOTES) throw bad()
      const custom = own.trim(), labels = pick.map((n) => chosen(options, n))
      return { id: q.id, selected: !custom || many ? labels : [], ...(custom && { custom }) }
    }) }
  }
}
module.exports = { Asks, chosen, BEST }
