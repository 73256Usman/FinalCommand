const fs = require('node:fs'), path = require('node:path')
const { atomic, read, cached, lookup } = require('./projects.cjs')
const memoryDb = require('./memory-db.cjs')
const filename = (home) => path.join(home, 'storages', 'project-notes.json')
const rules =
  /^remember (for this project|for this chat|across chats|that|my name is|my preferred name is)[,:]?\s+(.+)$/i
// Block actual secrets: key blocks, live tokens and a stated password or key value.
// Git SHAs, UUIDs, paths and technical notes that only mention such words are kept.
const sensitive =
  /-----BEGIN [^-\n]*PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{24,}|github_pat_[A-Za-z0-9_]{24,}|\b(?:sk-[A-Za-z0-9_-]{20,}|AKIA[A-Z0-9]{16})\b|\b(?:passwords?|passwd|passphrase|api[ _-]?key|access[ _-]?token|recovery code|pin (?:number|code))\s*(?:[:=]|is\b)\s*\S/i
// "Switch my report currency from USD to EUR from now on" changes the line that is saved. Only an order to the app itself counts, so it
// begins its sentence. "My client wants to switch ..." tells of somebody else.
const FILL = String.raw`^(?:(?:and|also|oh|ok(?:ay)?|please|just|pls|btw|by the way|one more thing|finally|actually|so|now|hey|hi|hello|well|then|i(?:'ve| have)? changed my mind|from now on|going forward|in (?:the )?future|for (?:all )?(?:future|new) \w+|permanently|(?:can|could|would|will) you|you should|i want you to|i(?:'d| would) like you to)[,:]?\s+)*`
const CHANGE = new RegExp(FILL + String.raw`(?:(?:update|change) (?:my|the|your) (?:saved |stored )?(?:preference|setting|note|memory|fact)s?\s*(?:[:,;–-]|and\b)\s*)?(?:switch|change|update|set)\s+(?!(?:my|the|this|that) (?:saved|stored)\b)(?:(my|our)\s+|the\s+)?([^.!?:\n]{2,90}?)\s+(?:from\s+((?:[^.!?\n]|[.!?](?=\S)){1,60}?)\s+)?to\s+((?:[^.!?\n]|[.!?](?=\S)){1,60}?)(?:,?\s+(?:please|instead|thanks))*(?=\s+(?:from now on|going forward|in (?:the )?future|for good|permanently|in (?:my|your) (?:preferences?|memory))\b|,\s*(?:and|but|so|because|since)\b|[.!?]?\s*$)`, 'i')
const LASTS = /\b(?:from now on|going forward|in (?:the )?future(?!\s+(?!please|pls|thanks)\w)|for good(?!\s+\w)|permanently|(?:saved|stored) (?:preference|setting|note|fact)|my preferences?|your memory)\b/i
// A change in a file, in a part of one or in "this" says nothing lasting. The value itself may be a file: "my default template".
function changes(s) {
  const [, mine, what, from, to] = CHANGE.exec(s) || [], about = require('./about-me.cjs')
  const rest = [from, to].reduce((x, v) => (v && !/\s/.test(v) ? x.replace(v, '') : x), s)
  return !!to && (from || mine) && (LASTS.test(s) || (mine && /\b(?:default|preferred|standard|usual)\b/i.test(what))) && !/\b(?:not|never)\b|n['’]t\b/i.test(s) && !about.NAMED.test(rest) && !about.PART.test(rest) && !/\b(?:this|these|that|those|here|it|them)\b/i.test(what + ' ' + to) && !about.PASSING.test(s) && !/\b(?:for now|temporar\w*|only|once|just (?:for|this|today)|until|till|next \w+)\b/i.test(s)
}
function changed(s, [, , what, from, to]) {
  const words = what.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)?.filter((w) => !/^(?:the|and|for|our|all|new)$/.test(w)) || []
  // How many other words stand before "is". Nothing that belongs to somebody else, and no line with two facts.
  const far = (l) => {
    const m = /^(?:my |our |the )?(.+?)\s*(?:\b(?:is|are)\b|[:=])\s*(.+)$/i.exec(l), has = m?.[1].toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []
    if (!words.length || !words.every((w) => has.includes(w)) || /['’]s\b/.test(m[1]) || /\band (?:my|our)\b/i.test(m[2])) return Infinity
    return from ? (m[2].toLowerCase().includes(from.toLowerCase()) ? has.length : Infinity) : words.length > 1 || has.length === 1 ? has.length : Infinity
  }
  for (const key of ['pinned', 'local', 'shared']) {
    const lines = s[key].split('\n'), fit = lines.map(far), least = Math.min(...fit), i = least < Infinity ? fit.indexOf(least) : -1
    if (i < 0) continue
    const at = from ? lines[i].toLowerCase().lastIndexOf(from.toLowerCase()) : -1, now = from ? lines[i].slice(0, at) + to + lines[i].slice(at + from.length) : lines[i].replace(/^(.*\b(?:is|are)\s+|.*[:=]\s*).+$/i, (_, head) => head + to)
    if (now === lines[i] || sensitive.test(now)) continue
    lines[i] = now
    s[key] = lines.join('\n')
    return now
  }
}
// Of these a person has one at a time, so a new one takes the place of the old one. "My sister is ..." may be said twice.
const ONE = /\b(?:default|preferred|favou?rite|standard|usual|main|current|primary)\b|\b(?:name|address|number|currency|language|city|job|employer|e-?mail|time ?zone|birthday|age|phone|title|role|format|fonts?|colou?rs?|theme|units?|tone)$/i
const subject = (l) => { const m = /^((?:my|our) .+?) (?:is|are) (?!also\b)/i.exec(l)?.[1].toLowerCase(); return m && ONE.test(m) && !/['’]s\b/.test(m) && !/\b(?:at|for|with|and|bei|für|en)\b/i.test(l.slice(m.length)) ? m : '' }
const pending = new Map()
// "Read batch_1.txt. Also remember that my default currency is CAD." One sentence of a longer message, and only one that is clearly
// about the person or names where to keep it. "Remember that it must run on Windows 7" and "that my poem is for kids" belong to the job.
const WITHIN = /^((?:(?:and|also|oh|ok(?:ay)?|please|pls|btw|by the way|one more thing|finally)[,:]?\s+)*)remember[,:]? (?:((?:for this project|for this chat|across chats|my (?:preferred )?name is)\b.+)|(?:that )?((?:my|our) (?:[\w'’-]+ ){1,8}(?:is|are) .+))$/i
// In a game, a scene or a prompt "my name" is that of somebody else.
const ROLE = /\b(?:you(?:['’]re| are) (?:an?|the|my)|play(?:ing|s)?|games?|roles?|characters?|scenes?|poems?|stor(?:y|ies)|voice of|lyrics|dialog(?:ue)?)\b/i
function inside(text) {
  const about = require('./about-me.cjs')
  for (const s of about.sentences(text)) {
    const [, more, named, fact] = WITHIN.exec(s) || []
    if (/^my (?:preferred )?name is\b/i.test(named || fact) && ROLE.test(text)) continue
    const lasting = fact && !about.PASSING.test(fact) && (text.startsWith(s) || /\b(?:oh|btw|by the way|one more thing)\b/i.test(more) || ONE.test(/^(.+?) (?:is|are) /i.exec(fact)[1]))
    const order = named ? 'remember ' + named : lasting ? 'remember that ' + fact : ''
    if (order && order.length <= 350 && rules.test(order)) return order
  }
}
// A text of somebody else: the head of a mail, a greeting to a person, a line that signs off, or a name alone at the end.
const LETTER = /^[ \t]*(?:(?:from|to|cc|subject|sent|date|von|an|betreff|gesendet|datum)[ \t]*:|(?:hi|hello|hey|dear|hallo|liebe[rs]?|moin)[ \t]+(?!(?:there|claude|assistant|ai|bot|computer|final ?command)\b)[\p{L}.'’-]+(?:[ \t]+[\p{L}.'’-]+){0,3}[ \t]*[,!]?[ \t]*$|(?:(?:best|kind|warm) (?:regards|wishes)|regards|sincerely|best(?=[ \t]*(?:,|$))|yours(?: \w+)?|mfg|lg|vg|(?:viele|liebe|beste|schöne) grüße|mit (?:freundlichen|besten|lieben) grüßen|gruß)[ \t]*,?(?:[ \t]+[\p{L}.'’-]+){0,3}[ \t]*$)/imu
const SIGNED = /\n[ \t]*(?!(?:Thanks?|Cheers|Danke|Merci|Please|O[Kk]|Go|Done)\b)\p{Lu}[\p{L}'’-]+(?:[ \t]+\p{Lu}[\p{L}.'’-]+){0,2}\s*$/u
// "Read a.csv and tell me the total.", and the order for the memory on a line of its own. After "Answer the mail below." that line is the mail.
const NEXT = /^(.*[.!])[ \t]*\n(?=[ \t]*(?:(?:and|also|oh|ok(?:ay)?|please|pls|btw|by the way|one more thing|finally|actually|now|then|from now on)[,:]?[ \t]+)*(?:remember|(?:switch|change|update|set) (?:my|our))\b)/gim
const TEXT = /\b(?:below|following|e-?mails?|mails?|letters?|messages?|texts?|comments?|reviews?|tickets?|prompts?|lines?|sentences?|words?|quotes?|captions?|posters?|wrote|writes?|sent|says?|said)\b/i
// "value" is what the person typed for this turn. Nothing of a letter, a quote or another text in it is kept.
function stage(sid, value) {
  if (typeof sid !== 'string' || typeof value !== 'string' || !sid) return
  const t = value.trim()
  pending.delete(sid)
  let order
  // "Remember that story about the dragon? Continue it" is a question about this chat.
  if (t.length <= 350 && !t.includes('?') && rules.test(t)) order = t
  else if (/\b(?:remember|switch|change|update|set)\b/i.test(t) && !LETTER.test(t) && !SIGNED.test(t)) {
    const said = t.replace(/["“„«]([^"”“»]*)["”“»]/g, (all, quoted) => (quoted.length < 12 ? all : ' ')).replace(NEXT, (all, line) => (TEXT.test(line) ? all : line + ' ')).trim().split('\n')[0]
    order = inside(said) || require('./about-me.cjs').own(said).split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).find(changes)
  }
  if (!order) return
  if (pending.size >= 32) pending.delete(pending.keys().next().value)
  pending.set(sid, { text: t, order })
}
function state(home, sid) {
  const proj = lookup(home, sid),
    db = cached(filename(home))
  return {
    sid,
    id: proj?.id,
    project: proj?.title,
    local: proj?.note || '',
    shared: db.shared?.text || '',
    pinned: db['chat-' + sid]?.text || '',
    enabled: db.enabled !== false,
    // Learning from what the person writes, and chats that stay private.
    learn: db.learn !== false,
    private: !!db['private-' + sid],
  }
}
function store(home, { sid, id, shared, local, enabled, pinned, learn, private: hidden, forget }) {
  const old = state(home, sid)
  if (id !== old.id) throw Error('The project changed. Open Memory again.')
  if (typeof shared !== 'string' || shared.length > 8000 || typeof local !== 'string' || local.length > 12000)
    throw Error('Shorten the notes (max 8,000 shared / 12,000 project characters) and try again.')
  const db = read(filename(home))
  function write(k, s) {
    if (s.trim()) db[k] = { text: s.trim(), time: new Date().toISOString() }
    else delete db[k]
  }
  if (pinned !== undefined) {
    if (typeof pinned !== 'string' || pinned.length > 8000)
      throw Error('Use up to 8,000 characters in this chat.')
    if (/^[a-zA-Z0-9_.-]{1,144}$/.test(sid || '')) write('chat-' + sid, pinned)
  }
  write('shared', shared)
  if (id && /^[0-9a-z-]{1,80}$/i.test(id)) write(id, local)
  db.enabled = !!enabled
  if (learn !== undefined) db.learn = !!learn
  if (hidden !== undefined && /^[a-zA-Z0-9_.-]{1,144}$/.test(sid || '')) {
    if (hidden) db['private-' + sid] = true
    else delete db['private-' + sid]
  }
  if (Array.isArray(forget) && forget.length) {
    // Only what the app knows about the person can go from here.
    const mine = new Set(require('./about-me.cjs').list().map((x) => x.id))
    for (const x of forget) if (mine.has(Number(x))) memoryDb.deleteMemory(Number(x))
  }
  atomic(filename(home), db)
}
function before(home, sid, messages) {
  let s = state(home, sid),
    hint = ''
  const draft = pending.get(sid)
  pending.delete(sid)
  if (draft) {
    const m = messages.findLast(
      (m) =>
        m.role === 'user' &&
        !/^<system-reminder>/i.test(typeof m.content === 'string' ? m.content : m.content?.[0]?.text || ''),
    )
    const input =
      typeof m?.content === 'string'
        ? m.content
        : m?.content
            ?.filter((p) => p.type === 'text')
            .map((p) => p.text)
            .join('\n')
    const match = draft.order.match(rules), change = !match && CHANGE.exec(draft.order)
    if (change && input?.trim() === draft.text && messages.at(-1)?.role === 'user') {
      const now = s.enabled && changed(s, change)
      if (now)
        try {
          store(home, s)
          hint = 'Changed in memory: ' + now.replace(/[.!?]?$/, '.')
        } catch (err) {
          hint = err?.message || 'Could not save. Check Settings → Memory.'
          s = state(home, sid)
        }
    }
    if (match && input?.trim() === draft.text && messages.at(-1)?.role === 'user') {
      const target =
        match[1].toLowerCase() === 'for this project'
          ? 'local'
          : match[1].toLowerCase() === 'for this chat'
            ? 'pinned'
            : 'shared'
      const fact =
        (/^my /i.test(match[1]) ? match[1] + ' ' : '') +
        match[2]
          .trim()
          .replace(
            /([.!?])\s+(?:please )?(?:reply|respond|answer) (?:with|only|just|in) [^.!?]{1,95}[.!?]?$/i,
            '$1',
          )
      if (!s.enabled) hint = 'Memory is turned off.'
      else if (sensitive.test(fact)) hint = 'Sensitive text, such as a password or key, was not saved to memory.'
      else if (target === 'local' && !s.id) hint = 'Open a project to save a project note.'
      else {
        let lines = s[target].split('\n').filter(Boolean)
        if (/^my (?:preferred )?name is /i.test(fact))
          lines = lines.filter((line) => !/^my (?:preferred )?name is /i.test(line))
        if (subject(fact)) lines = lines.filter((line) => subject(line) !== subject(fact))
        if (!lines.includes(fact)) lines.push(fact)
        s[target] = lines.join('\n')
        try {
          store(home, s)
          hint =
            target === 'local'
              ? 'Saved for this project.'
              : target === 'pinned'
                ? 'Pinned to this chat.'
                : 'Saved across chats.'
        } catch (err) {
          hint = err?.message || 'Could not save. Check Settings → Memory.'
          s = state(home, sid)
        }
      }
    }
  }
  // What was kept here is not learned a second time. The rest of the message may still say something about the person.
  const note = draft && rules.test(draft.order) ? draft.order.replace(/^remember (?:that )?/i, '') : ''
  return { shared: s.enabled ? s.shared : '', pinned: s.enabled ? s.pinned : '', enabled: s.enabled, private: s.private, learn: s.enabled && s.learn && !s.private && !(note && draft.order === draft.text), hint, note }
}
// A deleted chat takes along what was written down for it alone. Notes for all chats and for a project stay, and so
// does what the person told about themselves: that is theirs, and Settings shows and removes it.
function forget(home, ids) {
  const db = read(filename(home)), mine = ids.flatMap((id) => ['chat-' + id, 'private-' + id]).filter((k) => k in db)
  for (const k of mine) delete db[k]
  if (mine.length) atomic(filename(home), db)
  for (const id of ids) pending.delete(id)
  // The memory lies beside the folder of the chats. Only tests keep it somewhere else.
  const beside = path.join(path.dirname(home), 'memory.db')
  memoryDb.forgetChats(ids, fs.existsSync(beside) ? beside : undefined)
}
module.exports = { before, stage, store, state, forget }
