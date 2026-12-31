'use strict'
// The clock of this PC answers "what time is it", in the time of the person and never in UTC by itself.
// No tool is needed for that. A place is looked up in the time zones that come with the app.
const HERE = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
const START = String.raw`(?:(?:hey|hi|ok|okay|so|and|please|pls|well|actually|no|sorry)[,!.]?\s+)*(?:(?:can|could|would|will) (?:you|u) (?:please )?|(?:do|did) (?:you|u) (?:know|have) |i (?:want|need|would like) to know |i asked )?(?:(?:tell|give|show) me |check |say )?`
const PART = String.raw`(?:(?:the|my|today'?s|current|exact|right|correct|local|actual|full|system) )*(?:time zone|timezone|time|date|day(?: of the week)?|weekday|month|year|hour)`
const THING = String.raw`(?:${PART}(?:\s*(?:,\s*and|,|and|&|or|plus)\s*${PART}){0,3}|o'?clock)`
// A space or a comma stands in front of each, or "Paris" would be the place "Par" and the word "is".
const AFTER = String.raw`(?:(?:\s+|\s*,\s*)(?:is it|it is|it's|is|are we (?:in|on)|am i (?:in|on)|do (?:we|you|i) have|today|tonight|now|right now|currently|at the moment|here|exactly|please|pls|again|for me|on (?:my|this) (?:pc|computer|laptop)|where i (?:am|live)|my time))*`
const PLACE = String.raw`(?:\s+(?:in|at|for|over in)\s+(?:the\s+)?(?<place>[\p{L}][\p{L} .,'-]{1,40}?))?`
const ASK = new RegExp(String.raw`^\W*${START}(?:(?:what(?:'?s| is| are)?|which|the|my|today'?s|todays|current(?:ly)?)\s+)*${THING}${AFTER}${PLACE}${AFTER}\W*$`, 'iu')
// The same question in some other languages.
const OTHER = /^\W*(?:wie ?viel uhr ist es|wie sp[äa]t ist es|welche[rsn]? (?:tag|datum) (?:ist|haben wir)(?: heute)?|qu[ée] hora(?:s)? (?:es|son)|qu[ée] (?:d[ií]a|fecha) es(?: hoy)?|(?:il est )?quelle heure(?: est[- ]il)?|quel jour (?:sommes[- ]nous|est[- ]on)|que horas s[ãa]o|che ore? (?:sono|[èe])|hva er klokk[ae]n?|hvor mye er klokk[ae]n?|vad [äa]r klockan|hoe laat is het|kt[óo]ra (?:jest )?godzina|saat ka[çc]|kitne baje (?:hain|hai|hue)|kya time (?:hai|hua)|time kya (?:hai|hua)|jam berapa)\b[^\d]{0,24}$/iu
const NAMES = { eastern: 'America/New_York', est: 'America/New_York', edt: 'America/New_York', et: 'America/New_York', central: 'America/Chicago', cst: 'America/Chicago', cdt: 'America/Chicago', ct: 'America/Chicago', mountain: 'America/Denver', mst: 'America/Denver', mdt: 'America/Denver', pacific: 'America/Los_Angeles', pst: 'America/Los_Angeles', pdt: 'America/Los_Angeles', pt: 'America/Los_Angeles', utc: 'UTC', gmt: 'UTC', zulu: 'UTC', cet: 'Europe/Paris', cest: 'Europe/Paris', jst: 'Asia/Tokyo', england: 'Europe/London', scotland: 'Europe/London', wales: 'Europe/London', britain: 'Europe/London', uk: 'Europe/London',  uae: 'AE', nyc: 'America/New_York', la: 'America/Los_Angeles' }
// The list of countries has "Türkiye", "Czechia" and "Myanmar (Burma)". People also write these.
const ALSO = { turkey: 'TR', turkiye: 'TR', 'czech republic': 'CZ', czechia: 'CZ', korea: 'KR', holland: 'NL', myanmar: 'MM', burma: 'MM', 'ivory coast': 'CI', 'cote d ivoire': 'CI', swaziland: 'SZ', eswatini: 'SZ', macedonia: 'MK', 'east timor': 'TL', 'timor leste': 'TL', vatican: 'VA', palestine: 'PS', bosnia: 'BA', 'bosnia and herzegovina': 'BA', trinidad: 'TT', 'trinidad and tobago': 'TT', 'great britain': 'GB', emirates: 'AE', 'cape verde': 'CV', 'cabo verde': 'CV', 'dr congo': 'CD' }
// Big cities and states that have no zone of their own name: each lies in the zone of a neighbour. The states stand behind the semicolon.
const WITHIN = {
  'America/New_York': 'washington dc, washington d c, boston, miami, atlanta, philadelphia, orlando, charlotte, pittsburgh, baltimore, cleveland, tampa, new york city, manhattan, brooklyn; new jersey, massachusetts, pennsylvania, virginia, north carolina, ohio, connecticut, maryland',
  'America/Chicago': 'houston, dallas, austin, san antonio, minneapolis, new orleans, nashville, st louis, kansas city, milwaukee, memphis; illinois, minnesota, wisconsin, louisiana, alabama, missouri, oklahoma',
  'America/Denver': 'salt lake city, albuquerque; colorado, utah, new mexico, wyoming, montana',
  'America/Phoenix': 'tucson; arizona',
  'America/Los_Angeles': 'san francisco, seattle, san diego, las vegas, sacramento, silicon valley; california, nevada',
  'America/Anchorage': '; alaska',
  'Pacific/Honolulu': '; hawaii',
  'America/Toronto': 'montreal, ottawa',
  'America/Edmonton': 'calgary; alberta',
  'America/Mexico_City': 'guadalajara',
  'America/Sao_Paulo': 'rio de janeiro, rio, brasilia',
  'Europe/London': 'manchester, liverpool, edinburgh, glasgow, cardiff, belfast, leeds',
  'Europe/Berlin': 'munich, frankfurt, hamburg, cologne, stuttgart, dusseldorf',
  'Europe/Paris': 'marseille, lyon',
  'Europe/Madrid': 'barcelona, seville',
  'Europe/Rome': 'milan, venice, florence, turin',
  'Europe/Amsterdam': 'rotterdam, hague',
  'Europe/Zurich': 'geneva, bern, basel',
  'Europe/Moscow': 'st petersburg',
  'Europe/Istanbul': 'ankara, izmir',
  'Asia/Kolkata': 'mumbai, bombay, delhi, new delhi, bangalore, bengaluru, hyderabad, chennai, madras, pune, ahmedabad',
  'Asia/Shanghai': 'beijing, peking, shenzhen, guangzhou, chengdu, wuhan, hangzhou',
  'Asia/Tokyo': 'osaka, kyoto, yokohama',
  'Asia/Seoul': 'busan',
  'Asia/Karachi': 'islamabad, lahore',
  'Asia/Ho_Chi_Minh': 'hanoi',
  'Asia/Dubai': 'abu dhabi',
  'Asia/Riyadh': 'mecca, jeddah',
  'Asia/Jerusalem': 'tel aviv',
  'Asia/Makassar': 'bali',
  'Australia/Sydney': 'canberra',
  'Pacific/Auckland': 'wellington, christchurch',
  'Africa/Johannesburg': 'cape town, pretoria, durban',
  'Africa/Lagos': 'abuja',
}
const plain = (s) => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim()
let table
// Countries and states. Singapore is a city as well and is not one of them.
const lands = new Set(['texas', 'florida', 'uk', 'england', 'scotland', 'wales', 'britain'])
const AMERICA = /^(?:usa?|america|(?:united )?states|united states of america)$/
const land = (place) => { const key = plain(place); return lands.has(key) || lands.has(NAMES[key]) || AMERICA.test(key) }
function zones(place) {
  const key = plain(place).replace(/ (?:time|standard time|time zone)$/, '')
  // The four that nearly everybody means.
  if (AMERICA.test(key)) return ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles']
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
    // The capital and the state, and two states that lie in two zones.
    for (const [name, list] of [['washington', ['America/New_York', 'America/Los_Angeles']], ['texas', ['America/Chicago', 'America/Denver']], ['florida', ['America/New_York', 'America/Chicago']]]) if (!table.has(name)) table.set(name, list)
    // Nearly everybody means Saint Petersburg, and this one lies in Indiana.
    table.delete('petersburg')
    const names = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' })
    const inside = (code) => { try { const l = new Intl.Locale('und-' + code); return l.getTimeZones?.() || l.timeZones || [] } catch { return [] } }
    for (let a = 65; a < 91; a++) for (let b = 65; b < 91; b++) {
      const code = String.fromCharCode(a, b)
      let name
      try { name = names.of(code) } catch {}
      if (!name) continue
      const list = inside(code)
      if (list.length && !table.has(plain(name))) { table.set(plain(name), list); table.set(code, list); lands.add(plain(name)).add(code) }
    }
    for (const [name, code] of Object.entries(ALSO)) { const list = inside(code); if (list.length && !table.has(name)) { table.set(name, list); lands.add(name) } }
    // A zone that this PC does not know is left out, and a real zone of that name comes first.
    const known = (zone) => { try { return !!new Intl.DateTimeFormat('en', { timeZone: zone }) } catch { return false } }
    for (const [zone, places] of Object.entries(WITHIN)) if (known(zone)) places.split('; ').forEach((part, i) => { for (const name of part.split(', ')) if (name && !table.has(name)) { table.set(name, [zone]); if (i) lands.add(name) } })
  }
  // "Saint Louis" and "St. Louis" are one place.
  return table.get(short || key) || table.get(key.replace(/^saint /, 'st ')) || []
}
// "What day is it tomorrow?" Asked aloud on a real PC, the model searched the web for it twice and named the wrong day both times. So the app counts the days.
const NUMBERS = ['', ...'one two three four five six seven eight nine ten'.split(' ')], N = String.raw`(?:\d{1,3}|an?|${NUMBERS.slice(1).join('|')})`
const AWAY = new RegExp(String.raw`\b(?:(?:the )?day (?:after tomorrow|before yesterday)|tomorrow|yesterday|in ${N} (?:day|week)s?(?: time)?|${N} (?:day|week)s? (?:ago|from (?:now|today)))(?:'s)?(?![\p{L}\p{N}])`, 'iu')
// Beside that, only the day is asked for. "What is due tomorrow?" is another question.
const DAY = new RegExp(String.raw`^\W*${START}(?=.*(?:date|day)\b)(?:(?:what(?:'?s)?|which|is|was|will|it|be|going to|do we have|are we|a|the|of|on|and|or|today|date|day|week|weekday|exact|please|then|again|(?:mon|tues|wednes|thurs|fri|satur|sun)day)(?:'s)?(?:[\s,?.!]+|$))+$`, 'i')
function away(s, at, here) {
  const said = AWAY.exec(s)?.[0]
  if (!said || !DAY.test(s.replace(said, ' '))) return ''
  const words = said.toLowerCase().replace(/'s$/, ''), n = new RegExp(String.raw`\b${N}\b`).exec(words)?.[0]
  const days = /after/.test(words) ? 2 : /before/.test(words) ? -2 : words === 'tomorrow' ? 1 : words === 'yesterday' ? -1 : (+n || Math.max(1, NUMBERS.indexOf(n))) * (/week/.test(words) ? 7 : 1) * (/ago$/.test(words) ? -1 : 1)
  const now = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: here, day: 'numeric', month: 'numeric', year: 'numeric' }).formatToParts(at).map((p) => [p.type, +p.value]))
  return ` ${words[0].toUpperCase()}${words.slice(1)} ${days < 0 ? 'was' : 'is'} ${say(new Date(Date.UTC(now.year, now.month - 1, now.day + days)), 'UTC').replace(/^.* on /, '')}.`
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
// "Sydney, Australia" is the city, since it lies in that country. "Paris, Texas" is not the Paris that has a zone, so Texas answers.
// Where the second half is unknown, the first one alone could be another town of that name, as in "London, Ontario".
function where(place, at) {
  const whole = zones(place), cut = place.lastIndexOf(',')
  if (whole.length || cut < 0 || /,|\band\b/i.test(place.slice(0, cut))) return whole
  const behind = zones(place.slice(cut + 1)), there = new Set(behind.map((z) => offset(at, z))), town = zones(place.slice(0, cut)).filter((z) => there.has(offset(at, z)))
  // Which of the zones of Russia or Texas an unknown town lies in is not known here.
  return town.length ? town : there.size === 1 ? behind : []
}
// "London and Tokyo" and "New York, London, Tokyo" are asked for one by one. "Paris, Texas" is one place.
function each(place, at) {
  const list = place.split(/\s*,\s*(?:and\s+)?|\s+and\s+/i).filter(Boolean)
  if (list.length < 2 || zones(place).length || (list.length === 2 && place.includes(',') && land(list[1]))) return []
  const all = list.map((p) => [p, zones(p)])
  return all.every(([, z]) => new Set(z.map((x) => offset(at, x))).size === 1) ? all.map(([p, z]) => [p, z[0]]) : []
}
// The time for every difference to UTC that is in use. A small model knows that Ontario is five hours behind, and then takes seven away.
const ready = (at) => [...new Map(Intl.supportedValuesOf('timeZone').map((z) => [offset(at, z), z]))].map(([o, z]) => [/[+-]/.test(o) ? parseInt(o.slice(3).replace(':', ''), 10) : 0, `${o} ${say(at, z).replace(/,.*/, '')}`]).sort(([a], [b]) => a - b).map(([, t]) => t).join('; ')
// The note for such a question, or '' for every other request.
function answer(ask, at = new Date(), here = HERE()) {
  // What is said aloud can be written down as "to morrow".
  const s = String(ask || '').trim().replace(/[’‘]/g, "'").replace(/\bto[- ](?=(?:day|morrow)\b)/gi, 'to')
  if (!s || s.length > 140) return ''
  // "In two weeks" is no place.
  const other = away(s, at, here), m = !other && ASK.exec(s)
  if (!m && !other && !OTHER.test(s)) return ''
  const own = `The clock of this PC shows ${say(at, here)} (${named(at, here)}).${other}`
  const end = ' Answer in one short sentence with only the part that was asked for. No tool is needed.'
  if (other) return own + end
  const place = m?.groups?.place?.trim()
  if (!place || /^(?:here|my (?:area|city|town|place|zone|time ?zone)|this (?:area|city|place))$/i.test(place)) return own + ' That is the local time of the person. Say this time and not UTC.' + end
  const several = each(place, at)
  if (several.length) return `${own} ${several.map(([p, z]) => `In ${p} it is ${say(at, z)} (${offset(at, z)}).`).join(' ')} Say each of these times.` + end
  const seen = new Map()
  for (const z of where(place, at)) { const o = offset(at, z); if (!seen.has(o)) seen.set(o, z) }
  // "The date in the report" is no place. "What time is it in Islamabad" is one, also when no zone has its name.
  if (!seen.size) return /\btime\b.*\b(?:is it|now)\b|\b(?:what(?:'s| is)|current|local) (?:the )?(?:current |local )?time in\b/i.test(s) && !/\bin (?:the|my|our|your|an?|this|that) \p{Ll}/u.test(s) && !/\.\w{1,5}\b|\d|\b(?:minutes|seconds|hours|format|when)\b/i.test(place) ? `${own} The app has no time zone stored under the name ${place}. If you know its difference to UTC on this day, read its time off this list and do not calculate: ${ready(at)}. Say which difference you used. No tool is needed.` : ''
  if (seen.size === 1) { const z = [...seen.values()][0]; return `${own} In ${place} it is ${say(at, z)} (${offset(at, z)}). Say the time in ${place}.` + end }
  return `${own} ${place} has several time zones: ${[...seen.values()].slice(0, 8).map((z) => `${z.split('/').at(-1).replaceAll('_', ' ')} ${say(at, z)}`).join('; ')}. Name the main ones briefly. No tool is needed.`
}
// The day of the person, which is not the day in UTC for some hours.
const day = (at = new Date()) => `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`
// The country of this PC by its clock, such as US. A page of another country names another number for help.
const country = (zone = HERE()) => 'US CA GB IE AU NZ IN ZA DE AT CH FR NL ES IT'.split(' ').find((c) => { try { const l = new Intl.Locale('und-' + c); return (l.getTimeZones?.() || l.timeZones || []).includes(zone) } catch { return false } }) || ''
module.exports = { answer, zones, day, say, country }
