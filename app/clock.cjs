'use strict'
// The clock of this PC answers "what time is it", in the time of the person and never in UTC by itself.
// No tool is needed for that. A place is looked up in the time zones that come with the app.
const HERE = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
const START = String.raw`(?:(?:hey|hi|ok|okay|so|and|please|pls|well|actually|no|sorry)[,!.]?\s+)*(?:(?:can|could|would|will) (?:you|u) (?:please )?|(?:do|did) (?:you|u) (?:know|have) |i (?:want|need|would like) to know |i asked )?(?:(?:tell|give|show) me |check |say )?`
const PART = String.raw`(?:(?:the|my|today'?s|current|exact|right|correct|local|actual|full|system) )*(?:time zone|timezone|time|date|day(?: of the week)?|weekday|month|year|hour)`
const THING = String.raw`(?:${PART}(?:\s*(?:,\s*and|,|and|&|or|plus)\s*${PART}){0,3}|o'?clock)`
const AFTER = String.raw`(?:\s*,?\s*(?:is it|it is|it's|is|are we (?:in|on)|am i (?:in|on)|do (?:we|you|i) have|today|tonight|now|right now|currently|at the moment|here|exactly|please|pls|again|for me|on (?:my|this) (?:pc|computer|laptop)|where i (?:am|live)|my time))*`
const PLACE = String.raw`(?:\s+(?:in|at|for|over in)\s+(?:the\s+)?(?<place>[\p{L}][\p{L} .'-]{1,40}?))?`
const ASK = new RegExp(String.raw`^\W*${START}(?:(?:what(?:'?s| is| are)?|which|the|my|today'?s|todays|current(?:ly)?)\s+)*${THING}${AFTER}${PLACE}${AFTER}\W*$`, 'iu')
// The same question in some other languages.
const OTHER = /^\W*(?:wie ?viel uhr ist es|wie sp[äa]t ist es|welche[rsn]? (?:tag|datum) (?:ist|haben wir)(?: heute)?|qu[ée] hora(?:s)? (?:es|son)|qu[ée] (?:d[ií]a|fecha) es(?: hoy)?|(?:il est )?quelle heure(?: est[- ]il)?|quel jour (?:sommes[- ]nous|est[- ]on)|que horas s[ãa]o|che ore? (?:sono|[èe])|hva er klokk[ae]n?|hvor mye er klokk[ae]n?|vad [äa]r klockan|hoe laat is het|kt[óo]ra (?:jest )?godzina|saat ka[çc]|kitne baje (?:hain|hai|hue)|kya time (?:hai|hua)|time kya (?:hai|hua)|jam berapa)\b[^\d]{0,24}$/iu
const NAMES = { eastern: 'America/New_York', est: 'America/New_York', edt: 'America/New_York', et: 'America/New_York', central: 'America/Chicago', cst: 'America/Chicago', cdt: 'America/Chicago', ct: 'America/Chicago', mountain: 'America/Denver', mst: 'America/Denver', mdt: 'America/Denver', pacific: 'America/Los_Angeles', pst: 'America/Los_Angeles', pdt: 'America/Los_Angeles', pt: 'America/Los_Angeles', utc: 'UTC', gmt: 'UTC', zulu: 'UTC', cet: 'Europe/Paris', cest: 'Europe/Paris', jst: 'Asia/Tokyo', england: 'Europe/London', scotland: 'Europe/London', wales: 'Europe/London', britain: 'Europe/London', uk: 'Europe/London',  uae: 'AE', nyc: 'America/New_York', la: 'America/Los_Angeles' }
const plain = (s) => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim()
let table
function zones(place) {
  const key = plain(place).replace(/ (?:time|standard time|time zone)$/, '')
  // The four that nearly everybody means.
  if (/^(?:usa?|america|(?:united )?states|united states of america)$/.test(key)) return ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles']
  const short = NAMES[key]
  if (short?.length > 2) return [short]
  if (!table) {
    table = new Map()
    for (const z of Intl.supportedValuesOf('timeZone')) table.set(plain(z.split('/').at(-1).replaceAll('_', ' ')), [z])
    // Old names in this list that people no longer use.
    for (const [now, old] of [['kolkata', 'calcutta'], ['kyiv', 'kiev'], ['ho chi minh city', 'saigon'], ['yangon', 'rangoon'], ['kathmandu', 'katmandu']]) if (!table.has(now) && table.has(old)) table.set(now, table.get(old))
    // Two well-known places have this name, and the list knows one.
    for (const [name, zone] of [['san juan', 'America/Puerto_Rico'], ['cordoba', 'Europe/Madrid'], ['la rioja', 'Europe/Madrid'], ['merida', 'Europe/Madrid']]) if (table.has(name)) table.set(name, [zone, ...table.get(name)])
    table.set('georgia', ['America/New_York', 'Asia/Tbilisi'])
    // Nearly everybody means Saint Petersburg, and this one lies in Indiana.
    table.delete('petersburg')
    const names = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' })
    for (let a = 65; a < 91; a++) for (let b = 65; b < 91; b++) {
      const code = String.fromCharCode(a, b)
      let name
      try { name = names.of(code) } catch {}
      if (!name) continue
      const l = new Intl.Locale('und-' + code), list = l.getTimeZones?.() || l.timeZones
      if (list?.length && !table.has(plain(name))) { table.set(plain(name), list); table.set(code, list) }
    }
  }
  return table.get(short || key) || []
}
const offset = (at, zone) => (new Intl.DateTimeFormat('en', { timeZone: zone, timeZoneName: 'longOffset' }).formatToParts(at).find((p) => p.type === 'timeZoneName')?.value || 'GMT').replace('GMT', 'UTC')
function say(at, zone) {
  const half = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12
  const f = (o) => new Intl.DateTimeFormat('en-US', { timeZone: zone, ...o }).format(at)
  const time = half ? f({ hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s/g, ' ') : f({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const d = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).formatToParts(at).map((p) => [p.type, p.value]))
  return `${time} on ${d.weekday}, ${d.day} ${d.month} ${d.year}`
}
const named = (at, zone) => { const long = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'long' }).formatToParts(at).find((p) => p.type === 'timeZoneName')?.value; return /^GMT|^UTC/.test(long || 'UTC') ? offset(at, zone) : `${long}, ${offset(at, zone)}` }
// The note for such a question, or '' for every other request.
function answer(ask, at = new Date(), here = HERE()) {
  const s = String(ask || '').trim().replace(/[’‘]/g, "'")
  if (!s || s.length > 140) return ''
  const m = ASK.exec(s)
  if (!m && !OTHER.test(s)) return ''
  const own = `The clock of this PC shows ${say(at, here)} (${named(at, here)}).`
  const place = m?.groups?.place?.trim()
  const end = ' Answer in one short sentence with only the part that was asked for. No tool is needed.'
  if (!place || /^(?:here|my (?:area|city|town|place|zone|time ?zone)|this (?:area|city|place))$/i.test(place)) return own + ' That is the local time of the person. Say this time and not UTC.' + end
  const seen = new Map()
  for (const z of zones(place)) { const o = offset(at, z); if (!seen.has(o)) seen.set(o, z) }
  // "The date in the report" is no place. "What time is it in Islamabad" is one, also when no zone has its name.
  if (!seen.size) return /\btime\b.*\b(?:is it|now)\b/i.test(s) && !/\.\w{1,5}\b/.test(place) ? `${own} In UTC it is ${say(at, 'UTC')}. The app has no time zone stored under the name ${place}. If you know its difference to UTC, add it to the UTC time and say which difference you used. No tool is needed.` : ''
  if (seen.size === 1) { const z = [...seen.values()][0]; return `${own} In ${place} it is ${say(at, z)} (${offset(at, z)}). Say the time in ${place}.` + end }
  return `${own} ${place} has several time zones: ${[...seen.values()].slice(0, 8).map((z) => `${z.split('/').at(-1).replaceAll('_', ' ')} ${say(at, z)}`).join('; ')}. Name the main ones briefly. No tool is needed.`
}
// The day of the person, which is not the day in UTC for some hours.
const day = (at = new Date()) => `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`
module.exports = { answer, zones, day, say }
