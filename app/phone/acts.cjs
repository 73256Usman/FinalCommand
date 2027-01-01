'use strict'
// Everything a phone may ask for. What is not in this list does not exist for it: no terminal, no safety settings, no Full
// access, no sign-ins and no payments. Those stay at the PC. A step that a job asks for may get its yes from here, one step at a
// time and with Face ID. Which steps that are is decided in may.cjs.
const path = require('node:path'), { createHash } = require('node:crypto')
const { Story, mode, photos, MODES } = require('./story.cjs')
const ID = /^[a-zA-Z0-9_.-]{1,144}$/, LEVELS = ['Ping', 'Triage', 'Analysis', 'Forensics'], LONGEST = 40000
// As many photos as the model looks at together, and room for them in one message.
const PHOTOS = 8, ROOM = 24 * 1024 * 1024
// The page draws every photo anew as a JPEG. Nothing else is taken from a phone.
const jpeg = (p) => typeof p === 'string' && p.startsWith('/9j/') && Buffer.from(p, 'base64').toString('base64') === p
const wrong = (text, more) => Object.assign(Error(text), { said: true, ...more })
const lost = () => wrong('This chat is not there any more.', { lost: true })
// host: link, asks, areas, home folder of new chats (work), models(), state(), change(id), level(n), removed(), small(photo, type)
module.exports = (host) => {
  const { link, asks, areas, small } = host
  // The engine may still know a chat that was deleted here. For the phone it is gone at once.
  const chatId = (id) => { if (typeof id !== 'string' || !ID.test(id) || host.removed().includes(id)) throw lost(); return id }
  const PRESET = Object.fromEntries(Object.entries(MODES).map(([preset, m]) => [m, preset]))
  // Ask and Auto, and nothing above them.
  const allowed = (m) => { if (m !== 'ask' && m !== 'auto') throw wrong('Full access can only be switched on at the PC.'); return m }
  const status = () => {
    const s = host.state()
    const models = host.models().map(({ id, label, hint }) => ({ id, label, hint }))
    // With Auto the PC picks one of them. The phone shows which one that is.
    return { model: s.model, actual: models.some((m) => m.id === s.actual) ? s.actual : '', models, level: s.level, levels: LEVELS, photos: !!s.photos, busy: !!s.busy, loaded: !!s.loaded, phase: String(s.phase || '').slice(0, 80) }
  }
  const rows = async () => (await link.call('session/list', { _request: {} })).items.filter((r) => !r.parentSessionId && !r.projections?.values?.subagent && !r.projections?.values?.sessionListMetadata?.blank)
  const places = async () => (await link.first('workspace/follow', {})).value
  // A chat that nobody has opened since the start of the PC sleeps. It has to be woken before its setting can change.
  async function preset(sid, m) {
    const request = { sessionId: sid, preset: PRESET[allowed(m)] }, set = () => link.call('permissionPresets/set', { request })
    let end
    try {
      for (let go = 0; ; go++) {
        try { return await set() } catch (e) { if (e.gone || go > 30) throw e }
        end ??= await link.follow('session/follow', { request: { address: { kind: 'session', sessionId: sid }, maxMessages: 1, activate: true } }, () => {})
        await new Promise((r) => setTimeout(r, 100))
      }
    } finally {
      end?.()
    }
  }
  // A phone in a train sends twice when the first answer got lost. The message still arrives once.
  const sent = new Map()
  return {
    /** The person touched the page. Nothing else happens, and the five minutes begin again. */
    touch: { use: true, run: () => ({}) },
    /** The list of the chats. A phone that has it already gets only what the PC is doing right now. */
    chats: {
      async run({ have }, { phone }) {
        const [list, { items = [], archivedSessionIds = [], pinnedSessionIds = [] }] = await Promise.all([rows(), places()])
        const hidden = new Set([...archivedSessionIds, ...host.removed()]), pinned = new Set(pinnedSessionIds), home = new Map()
        for (const w of items) for (const id of w.sessionIds || []) home.set(id, w.workspaceId)
        const chats = list.filter((r) => !hidden.has(r.sessionId)).map((r) => {
          const v = r.projections?.values || {}
          return { id: r.sessionId, title: String(v.title || 'New chat').slice(0, 200), at: v.sessionListMetadata?.lastPromptAt || r.updatedAt, run: !!r.running, ...(asks.has(r.sessionId) && { ask: true }), mode: mode(v.permissions?.currentValue), area: areas.of(r.sessionId), ...(home.has(r.sessionId) && { project: home.get(r.sessionId) }), ...(pinned.has(r.sessionId) && { pin: true }) }
        })
        chats.sort((a, b) => !!b.pin - !!a.pin || b.at - a.at)
        // The place where new chats begin comes first.
        const sorted = [...items].sort((a, b) => (b.path === host.work) - (a.path === host.work))
        const all = { chats: chats.slice(0, 400), projects: sorted.map((w) => ({ id: w.workspaceId, title: String(w.title || path.basename(w.path || '') || 'Project').slice(0, 120) })) }
        const now = createHash('sha256').update(JSON.stringify(all)).digest('base64url').slice(0, 16)
        return { ...(now !== have && all), have: now, area: areas.area, home: !!phone.home, ...status() }
      },
    },
    /**
     * One chat, from its last messages on, for as long as the page shows it. This does not count as use, because the
     * page asks for it by itself whenever the way to the PC was gone for a moment.
     */
    chat: {
      live: true,
      async run({ chat }, { send, over }) {
        const story = new Story(), sessionId = chatId(chat)
        let waiting = [], stop
        // What the PC asks right now. The first message brings it along, and after that every change.
        const quiet = asks.on(sessionId, () => { if (!waiting) send({ t: 'asks', items: asks.of(sessionId) }) })
        // Who said yes or no is only news when it was not a phone.
        const tell = (m) => (m.t === 'told' && asks.own.has(sessionId + ' ' + m.step)) || send(m)
        const leave = () => { quiet(); stop?.() }
        // Only the engine itself knows that a chat is gone. Everything else is a gap, and the page asks again.
        const end = (e) => { over(e?.code === 'session/not-found' && lost()); leave() }
        stop = await link.follow('session/follow', { request: { address: { kind: 'session', sessionId }, maxMessages: 40, activate: true, assistantStream: true } }, (value) => {
          if (value?.type !== 'snapshot') return waiting ? waiting.push(value) : story.take(value).forEach(tell)
          link.call('session/state', { request: { sessionId } }).then(({ running }) => {
            const open = asks.of(sessionId)
            send({ ...story.open(value, running), ...(open.length && { asks: open }) })
            const late = waiting
            waiting = null
            for (const v of late) story.take(v).forEach(tell)
          }).catch(() => end())
        }, end).catch((e) => { quiet(); throw e })
        return leave
      },
    },
    older: {
      use: true,
      async run({ chat, before }) {
        if (!Number.isSafeInteger(before) || before < 0) throw wrong('Older messages could not be loaded.')
        return Story.older(await link.call('session/events', { request: { address: { kind: 'session', sessionId: chatId(chat) }, beforeSeq: before, maxMessages: 40 } }))
      },
    },
    /**
     * A photo of a message, as small as the screen of a phone. The PC looks it up in this chat by itself: a phone says where
     * it stands and never which picture it is, so it gets nothing that belongs to another chat.
     */
    photo: {
      async run({ chat, at, n }) {
        const sessionId = chatId(chat), none = () => wrong('This photo is not there any more.')
        if (![at, n].every((x) => Number.isSafeInteger(x) && x >= 0)) throw none()
        const { records = [] } = await link.call('session/events', { request: { address: { kind: 'session', sessionId }, beforeSeq: at + 1, maxMessages: 1 } })
        const { type, seq, data } = records.at(-1)?.event || {}, mine = type === 'user/message' && seq === at && data.source?.kind === 'user'
        const attachment = mine && photos(data.content)[n]
        if (!attachment) throw none()
        const whole = await link.call('session/attachment', { request: { sessionId, attachment } })
        return small(Buffer.from(whole.data, 'base64'), attachment.mediaType)
      },
    },
    /** A message into a chat, or into a new one when no chat is named. */
    send: {
      use: true, note: 'message', size: ROOM,
      async run({ chat, text, photos: shots = [], req, project, area, mode: m }, { phone }) {
        const words = typeof text === 'string' ? text.trim() : ''
        if (!Array.isArray(shots) || !shots.every(jpeg)) throw wrong('This photo could not be sent.')
        if (shots.length > PHOTOS) throw wrong('Only eight photos fit in one message.')
        if (!words && !shots.length) throw wrong('Write a message first.')
        if (words.length > LONGEST) throw wrong('This message is too long. Send it in two parts.')
        if (shots.length && !host.state().photos) throw wrong('Your PC cannot look at photos. The part that does this is not installed there.')
        if (typeof req !== 'string' || !/^[0-9a-f-]{36}$/.test(req)) throw wrong('This message could not be sent.')
        const key = phone.id + ' ' + req
        if (sent.has(key)) return sent.get(key)
        const going = (async () => {
          let sid = chat
          if (sid) {
            const row = (await rows()).find((r) => r.sessionId === chatId(sid))
            if (!row) throw lost()
            const now = mode(row.projections?.values?.permissions?.currentValue)
            if (now !== 'ask' && now !== 'auto') throw wrong('This chat has Full access. From your phone you can write to it in Ask or Auto.', { full: true })
          } else {
            allowed(m)
            const { items = [] } = await places(), at = items.find((w) => w.workspaceId === project) || items.find((w) => w.path === host.work) || items[0]
            if (project && at?.workspaceId !== project) throw wrong('This project is not there any more.')
            sid = (await link.call('session/create', { request: at ? { workspaceId: at.workspaceId } : { cwd: host.work } })).sessionId
            areas.set(sid, area === 'chat' ? 'chat' : 'work')
            await preset(sid, m)
          }
          const content = [...shots.map((data) => ({ type: 'image', mediaType: 'image/jpeg', data })), ...(words ? [{ type: 'text', text: words }] : [])]
          await link.call('session/prompt', { request: { requestId: req, sessionId: sid, mode: 'queue', content } }, shots.length ? 60000 : undefined).catch((e) => { throw e.code === 'session/attachment-invalid' ? wrong('Your PC could not take this photo. Start FinalCommand there again, then send it once more.') : e })
          return { chat: sid }
        })()
        sent.set(key, going)
        if (sent.size > 200) sent.delete(sent.keys().next().value)
        // What did not arrive may be sent again.
        going.catch(() => sent.delete(key))
        return going
      },
    },
    /** A message that still waits comes back to the person. The page puts its words into the message box again. */
    back: {
      use: true, note: 'back',
      async run({ chat, id }) {
        if (typeof id !== 'string' || !ID.test(id)) throw wrong('This message could not be taken back.')
        await link.call('session/updateQueue', { request: { sessionId: chatId(chat), itemId: id, action: { kind: 'remove' } } }).catch((e) => { throw e.gone ? e : wrong('Your PC has begun with this message already.') })
        return {}
      },
    },
    /** Yes to one step, once. The door asks for Face ID first, and that yes counts for this question and no other. */
    allow: {
      use: true, note: 'allow',
      async face({ chat, id, mark }) {
        const a = asks.find(chatId(chat), id, 'step')
        await asks.sure(a, mark)
        return { a, mark }
      },
      async run(_body, { about: { a, mark }, here }) {
        asks.find(chatId(a.chat), a.id, 'step')
        await asks.sure(a, mark)
        // Whoever was signed out at the PC in this moment gives no yes any more.
        if (!here()) throw wrong('Open the page with Face ID again.')
        await asks.settle(a, 'allowed-once')
        return {}
      },
    },
    /** No to one step. That is always possible, and the job ends. */
    deny: { use: true, note: 'deny', run: async ({ chat, id }) => { await asks.settle(asks.find(chatId(chat), id, 'step'), 'rejected'); return {} } },
    /** What the model wanted to know. */
    answer: {
      use: true, note: 'answer',
      async run({ chat, id, mark, answers }) {
        const a = asks.find(chatId(chat), id, 'choice')
        await asks.sure(a, mark)
        await asks.settle(a, asks.answers(a, answers))
        return {}
      },
    },
    stop: { use: true, note: 'stop', run: async ({ chat }) => { await link.call('session/cancel', { request: { sessionId: chatId(chat) } }); return {} } },
    mode: { use: true, note: 'mode', run: async ({ chat, mode: m }) => { await preset(chatId(chat), m); return { mode: m } } },
    model: {
      use: true, note: 'model',
      async run({ model }) {
        if (model !== 'auto' && !host.models().some((r) => r.id === model)) throw wrong('This model is not on your PC any more.')
        await host.change(model)
        return status()
      },
    },
    level: { use: true, note: 'level', run: ({ level }) => { if (!Number.isInteger(level) || !LEVELS[level]) throw wrong('Choose one of the four levels.'); host.level(level); return status() } },
  }
}
Object.assign(module.exports, { wrong, ID, LEVELS })
