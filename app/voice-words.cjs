'use strict'
// What was said, and what is said back. Short requests that need no model are understood here, so that
// they are answered at once. Everything else goes to the chat like a typed message.
const ONES = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 }
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 }
// "twenty five", "25" and "two and a half" become a number, and anything else NaN.
function number(words) {
  let s = String(words).toLowerCase().trim().replace(/-/g, ' ')
  if (/^\d+(?:[.,]\d+)?$/.test(s)) return Number(s.replace(',', '.'))
  let plus = 0
  s = s.replace(/\s*\band a (half|quarter)$/, (_, x) => ((plus = x === 'half' ? 0.5 : 0.25), ''))
  if (/^\d+$/.test(s)) return Number(s) + plus
  let n = 0
  for (const w of s.split(/\s+/)) {
    if (w in ONES) n += ONES[w]
    else if (w in TENS) n += TENS[w]
    else if (w === 'hundred' && n) n *= 100
    else return NaN
  }
  return n + plus
}
const COUNT = '(?:\\d+(?:[.,]\\d+)?|(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty(?:[ -](?:one|two|three|four|five|six|seven|eight|nine))?|(?:a|one|two|three) hundred))(?: and a (?:half|quarter))?'
const UNIT = '(?:seconds?|secs?|minutes?|mins?|hours?|hrs?)'
const SPAN = `(?:half an hour|half a minute|a quarter of an hour|${COUNT}[ -]${UNIT}(?: and a (?:half|quarter))?(?:(?:,| and|, and)? ${COUNT} ${UNIT})*)`
const seconds = (unit) => (/^h/.test(unit) ? 3600 : /^m/.test(unit) ? 60 : 1)
// How long a time is, in seconds. "an hour and a half" is 5400.
function span(text) {
  const s = String(text).toLowerCase()
  if (/half an hour/.test(s)) return 1800
  if (/quarter of an hour/.test(s)) return 900
  if (/half a minute/.test(s)) return 30
  let all = 0
  for (const m of s.matchAll(new RegExp(`(${COUNT})[ -](${UNIT})( and a half| and a quarter)?`, 'g')))
    all += (number(m[1]) + (/half/.test(m[3] || '') ? 0.5 : m[3] ? 0.25 : 0)) * seconds(m[2])
  return Math.round(all)
}
const some = (n, word) => n + ' ' + word + (n === 1 ? '' : 's')
function lasts(all) {
  const h = Math.floor(all / 3600), m = Math.floor((all % 3600) / 60), s = Math.round(all % 60)
  const parts = [h && some(h, 'hour'), m && some(m, 'minute'), s && !h && some(s, 'second')].filter(Boolean)
  return parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts.at(-1) : parts[0] || 'less than a second'
}
const POLITE = "(?:please|thanks|thank you|jarvis|right now|now|for me)"
// The whole sentence has to match. "What time is it in Tokyo" is a question for the model.
const whole = (source) => new RegExp(`^(?:(?:hey|ok|okay|and|so|well|now|please|jarvis|can you|could you|would you|will you|tell me|do you know|i want you to|i'd like you to)[\\s,]+)*(?:${source})(?:[\\s,]+${POLITE})*$`, 'i')
const RULES = [
  ['stop', whole("stop|stop (?:it|that|this|talking|speaking|reading)|be quiet|quiet|shut up|enough|that's enough|that is enough|cancel|cancel that|never ?mind|forget it|silence")],
  ['time', whole("what(?:'s| is| time is it|'s the time| is the time| is the current time)?(?: the)?(?: current)?(?: time)?(?: is it| it is)?|the time|time")],
  ['date', whole("what(?:'s| is) (?:the date|today's date|the date today|today)|what (?:day|date) is it(?: today)?|what day of the week is it(?: today)?|what(?:'s| is) the day(?: today)?|which day is it(?: today)?")],
  ['timers', whole("(?:how (?:much time|much longer|long|much) (?:is |do i have )?(?:left|remaining)?(?: (?:on|for|in) (?:the|my) (?:[a-z]+ )?timers?)?|how (?:much time|long) (?:is|does) (?:left on )?(?:the|my) timer(?: have(?: left)?)?|(?:what|which|how many) timers (?:are|do i have)(?: running| set| on)*|check (?:the|my) timers?)")],
  ['noTimer', whole("(?:cancel|stop|end|turn off|delete|remove|clear)(?: the| my| all| that| both)*(?: ([a-z]+(?: [a-z]+)?))? timers?")],
  ['timer', whole(`(?:(?:set|start|make|create|begin|give me|add)(?: me)?(?: up)? )?(?:(?:a|an|another|the|my) )?(?:([a-z]+(?: [a-z]+)?) )?timer(?: (?:for|of|to))? (${SPAN})(?: for (?:the |my )?([a-z]+(?: [a-z]+)?))?`)],
  ['timerFirst', whole(`(?:(?:set|start|make|create|begin|give me|add)(?: me)?(?: up)? )?(?:(?:a|another|the|my) )?(${SPAN})(?: ([a-z]+(?: [a-z]+)?))? timer(?: for (?:the |my )?([a-z]+(?: [a-z]+)?))?`)],
  ['again', whole("(?:say|repeat) (?:that|it)(?: again)?|(?:repeat|again|what did you say|come again|pardon|what was that)")],
  ['louder', whole("(?:speak |talk |be )?(?:a (?:bit|little) )?louder|(?:speak|talk) up|turn (?:it|yourself|your voice|the volume) up(?: a (?:bit|little))?|turn up (?:the|your) volume|volume up|increase (?:the|your) volume")],
  ['quieter', whole("(?:speak |talk |be )?(?:a (?:bit|little) )?(?:quieter|softer|more quietly)|turn (?:it|yourself|your voice|the volume) down(?: a (?:bit|little))?|turn down (?:the|your) volume|volume down|(?:lower|decrease) (?:the|your) volume")],
  ['volume', whole("(?:(?:set|turn|change|put) )?(?:the |your )?volume (?:to |at )?([a-z0-9 -]+?) ?(?:percent|%)?")],
  ['slower', whole("(?:speak |talk |read )?(?:a (?:bit|little) )?(?:slower|more slowly)|slow down(?: a (?:bit|little))?")],
  ['faster', whole("(?:speak |talk |read )?(?:a (?:bit|little) )?faster|speed up(?: a (?:bit|little))?")],
  ['fresh', whole("(?:start |open |begin )?(?:a )?(?:new|fresh) (?:chat|conversation)|start over|let's start over")],
  ['sleep', whole("(?:stop listening|go to sleep|turn (?:yourself|the voice|voice|the microphone|the mic) off|turn off (?:the voice|voice|the microphone|the mic)|mute (?:the )?(?:microphone|mic|yourself))")],
  ['thanks', whole("(?:thank you|thanks)(?: (?:so much|very much|a lot|a bunch))?|good job|well done|great job")],
  ['here', whole("(?:hello|hi|good (?:morning|afternoon|evening))|are you (?:there|awake|listening)|can you hear me|you there")],
]
const tidy = (text) => String(text).toLowerCase().replace(/[’‘]/g, "'").replace(/[.!?]+(?=\s|$)/g, '').replace(/\s*,\s*/g, ', ').replace(/\s+/g, ' ').replace(/,$/, '').trim()
const name = (word) => {
  const w = String(word || '').replace(/^(?:a|an|the|my|new|another|second|quick)\b ?/, '').trim()
  return /^(?:all|both|for|of|to|up|me|it|)$/.test(w) ? '' : w
}
// { do, ... } for a short request, or null when the model has to answer.
function quick(text) {
  const s = tidy(text)
  if (!s || s.length > 140) return null
  for (const [what, rule] of RULES) {
    const m = rule.exec(s)
    if (!m) continue
    if (what === 'time') return /\btime\b/.test(s) ? { do: 'time' } : null
    if (what === 'timer') return span(m[2]) ? { do: 'timer', seconds: span(m[2]), name: name(m[1]) || name(m[3]) } : null
    if (what === 'timerFirst') return span(m[1]) ? { do: 'timer', seconds: span(m[1]), name: name(m[2]) || name(m[3]) } : null
    if (what === 'noTimer') return { do: 'noTimer', name: name(m[1]), all: /\b(?:all|both|timers)\b/.test(s) }
    if (what === 'volume') {
      const n = /^(?:max|maximum|full|the max)$/.test(m[1]) ? 100 : /^(?:half)$/.test(m[1]) ? 50 : number(m[1])
      // "Volume seven" means seven of ten.
      return Number.isFinite(n) && n >= 0 && n <= 100 ? { do: 'volume', to: Math.round(n > 0 && n <= 10 && !/percent|%/.test(s) ? n * 10 : n) } : null
    }
    return { do: what }
  }
  return null
}
// Work that needs a moment, such as making a file. Everything else should be answered at once.
const heavy = (text) => text.split(/\s+/).length > 30 || /\b(?:make|create|write|build|draft|design|prepare|generate|fix|debug|edit|change|convert|analy[sz]e|compare|summari[sz]e|research|plan|review|organi[sz]e|calculate|budget|spreadsheet|presentation|slides|report|code|script|program|file|files|folder|pdf|email)\b/i.test(text)
const clockWords = (d) => {
  const h = d.getHours() % 12 || 12, m = d.getMinutes(), half = d.getHours() < 12 ? 'AM' : 'PM'
  return `${h}${m ? ':' + String(m).padStart(2, '0') : ''} ${half}`
}
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const nth = (n) => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th')
const dayWords = (d) => `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${nth(d.getDate())}`

// Numbers in words. The voice reads digits as well, but gets long ones, times and signs wrong now and then.
const SMALL = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TEN = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
function spell(n) {
  if (n < 20) return SMALL[n]
  if (n < 100) return TEN[Math.floor(n / 10)] + (n % 10 ? ' ' + SMALL[n % 10] : '')
  if (n < 1000) return SMALL[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' ' + spell(n % 100) : '')
  for (const [size, word] of [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']])
    if (n >= size) return spell(Math.floor(n / size)) + ' ' + word + (n % size ? ' ' + spell(n % size) : '')
  return String(n)
}
const digits = (s) => [...s].map((c) => (c === '0' ? 'zero' : SMALL[c])).join(' ')
function amount(s) {
  const [a, b] = s.replace(/,/g, '').split('.')
  if (a.length > 15) return digits(a)
  return spell(Number(a)) + (b ? ' point ' + digits(b) : '')
}
const ORD = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' }
const ordinal = (n) => spell(n).replace(/[a-z]+$/, (w) => ORD[w] || (w.endsWith('y') ? w.slice(0, -1) + 'ieth' : w + 'th'))
function year(n) {
  if (n >= 2000 && n < 2010) return spell(n)
  const a = Math.floor(n / 100), b = n % 100
  return spell(a) + ' ' + (b === 0 ? 'hundred' : b < 10 ? 'oh ' + spell(b) : spell(b))
}
const MONEY = { $: ['dollar', 'cent'], '€': ['euro', 'cent'], '£': ['pound', 'penny'] }
const UNITS = { km: 'kilometer', m: 'meter', cm: 'centimeter', mm: 'millimeter', kg: 'kilogram', g: 'gram', mg: 'milligram', lb: 'pound', lbs: 'pound', oz: 'ounce', ml: 'milliliter', l: 'liter', kb: 'kilobyte', mb: 'megabyte', gb: 'gigabyte', tb: 'terabyte', mph: 'mile per hour', ghz: 'gigahertz', mhz: 'megahertz', kwh: 'kilowatt hour', w: 'watt', kw: 'kilowatt', min: 'minute', hr: 'hour', hrs: 'hour', sec: 'second', ms: 'millisecond', ft: 'foot' }
const more = (n, w) => (n === '1' ? w : w === 'foot' ? 'feet' : w === 'mile per hour' ? 'miles per hour' : w === 'penny' ? 'pence' : /hertz$/.test(w) ? w : w + 's')
const NUM = '\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?'
const MONTH = MONTHS.map((m) => m.slice(0, 3) + '(?:' + m.slice(3) + ')?').join('|')
function numbers(text) {
  return text
    .replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (s, y, m, d) => (+m >= 1 && +m <= 12 && +d >= 1 && +d <= 31 ? `${MONTHS[m - 1]} ${ordinal(+d)}, ${year(+y)}` : s))
    .replace(/\b(\d{1,2}):(\d{2})(?::\d{2})?(?:\s*([ap])\.?m\b\.?)?/gi, (s, h, m, half) => (+h < 24 && +m < 60 ? spell(half ? +h : +h % 12 || 12) + (+m ? ' ' + (+m < 10 ? 'oh ' : '') + spell(+m) : half ? '' : " o'clock") + (half ? ' ' + half.toLowerCase() + ' m' : '') : s))
    .replace(/\b(\d{1,2})\s*([ap])\.?m\b\.?/gi, (_, h, half) => spell(+h) + ' ' + half.toLowerCase() + ' m')
    .replace(new RegExp(`([$€£])\\s?(${NUM})(?:\\s?(k|m|bn?|million|billion|thousand|trillion)\\b)?`, 'gi'), (_, sign, n, size) => {
      const [one, part] = MONEY[sign], big = { k: 'thousand', m: 'million', b: 'billion', bn: 'billion' }[size?.toLowerCase()] || size
      const [a, b] = n.replace(/,/g, '').split('.')
      if (big) return amount(n) + ' ' + big + ' ' + one + 's'
      return spell(Number(a)) + ' ' + more(a, one) + (b && +b ? ' and ' + spell(+b.padEnd(2, '0').slice(0, 2)) + ' ' + more(String(+b), part) : '')
    })
    // A phone number is read digit by digit.
    .replace(/(?<![\w.-])(?:\+?\d{1,3}[ -])?(?:\(?\d{3}\)?[ -])?\d{3}-\d{4}(?![\w-])/g, (s) => s.split(/\D+/).filter(Boolean).map(digits).join(', '))
    .replace(/(?<![\w.-])(\d{1,3})\s?[-–]\s?(\d{1,3})(?![\w.-]*\d|-)/g, (s, a, b) => (+a < +b ? a + ' to ' + b : s))
    .replace(new RegExp(`(?<![\\w.])-(?=(?:${NUM})\\b)`, 'g'), 'minus ')
    .replace(new RegExp(`\\b(${NUM})\\s?°\\s?([CF])?\\b`, 'g'), (_, n, c) => amount(n) + ' ' + more(n, 'degree') + (c === 'C' ? ' Celsius' : c === 'F' ? ' Fahrenheit' : ''))
    .replace(new RegExp(`\\b(${NUM})°`, 'g'), (_, n) => amount(n) + ' ' + more(n, 'degree'))
    .replace(new RegExp(`\\b(${NUM})\\s?%`, 'g'), (_, n) => amount(n) + ' percent')
    .replace(new RegExp(`\\b(${MONTH})\\.? (\\d{1,2})(?:st|nd|rd|th)?\\b(?:, (\\d{4})\\b)?`, 'g'), (s, m, d, y) => (+d >= 1 && +d <= 31 ? `${MONTHS.find((x) => x.startsWith(m.slice(0, 3)))} ${ordinal(+d)}${y ? ', ' + year(+y) : ''}` : s))
    .replace(/\b(\d{1,3})(?:st|nd|rd|th)\b/g, (_, n) => ordinal(+n))
    .replace(new RegExp(`\\b(${NUM})\\s?(${Object.keys(UNITS).join('|')})\\b`, 'gi'), (s, n, u) => (/^[A-Z]$/.test(u) && u !== 'W' && u !== 'L' ? s : amount(n) + ' ' + more(n, UNITS[u.toLowerCase()])))
    .replace(/\b(in|since|of|from|until|by|year|before|after) (1[5-9]\d\d)\b/gi, (_, w, y) => w + ' ' + year(+y))
    .replace(/(?<![\w.,-])(?:19|20)\d\d(?![\w-]|[.,]\d)/g, (y) => year(+y))
    .replace(new RegExp(`\\b(${NUM})\\s?[x×]\\s?(?=(?:${NUM})\\b)`, 'g'), (_, n) => n + ' times ')
    .replace(new RegExp(`(?<![\\w.])(?:${NUM})(?![\\w])`, 'g'), (n) => amount(n))
    // What is left stands inside a name, as in "RTX 4070Ti" or "v2.1".
    .replace(/(\d)\.(?=\d)/g, '$1 point ')
    .replace(/\d+/g, (n) => ' ' + (n.length > 4 || (n.length > 1 && n[0] === '0') ? digits(n) : spell(+n)) + ' ')
}
// One line of an answer the way a person would read it out.
function aloud(line) {
  let s = String(line)
    .replace(/<[^>\n]{1,200}>/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\((?:[^()]|\([^()]*\))*\)/g, '$1')
    .replace(/\[(?:\d+(?:[,–-] ?\d+)*|\^[^\]]*)\]/g, '')
    .replace(/\bhttps?:\/\/(?:www\.)?([^\s/)]+)[^\s)]*/gi, (_, host) => host.replace(/\./g, ' dot '))
    .replace(/^\s*(?:#{1,6}\s+|>\s?|[-*+•]\s+(?:\[[ xX]\]\s+)?|\d{1,2}[.)]\s+)+/, '')
    .replace(/(\*\*|__|~~)(.+?)\1/g, '$2')
    .replace(/(?<![\w*])\*([^*\n]+)\*(?![\w*])/g, '$1')
    .replace(/`+([^`]*)`+/g, '$1')
    // A path is read as the name of the file.
    .replace(/(?:[A-Za-z]:)?(?:[\\/][\w .()-]+){2,}[\\/]?/g, (p) => ' ' + (p.split(/[\\/]/).filter(Boolean).at(-1) || '').trim() + ' ')
    .replace(/\b([\w-]+)\.(pdf|docx?|xlsx?|csv|txt|pptx?|png|jpe?g|html?|py|js|json|md)\b/gi, (_, a, b) => a.replace(/[_-]+/g, ' ') + ' dot ' + b.toLowerCase())
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '')
    .replace(/\be\.g\.,?/gi, 'for example')
    .replace(/\bi\.e\.,?/gi, 'that is')
    .replace(/\betc\./gi, 'and so on')
    .replace(/\bvs\.?(?=\s)/gi, 'versus')
    .replace(/\b(Dr|Mr|Mrs|Prof|approx)\.(?=\s)/g, (_, w) => ({ Dr: 'Doctor', Mr: 'Mister', Mrs: 'Missus', Prof: 'Professor', approx: 'approximately' })[w])
    .replace(/\bNo\. (?=\d)/g, 'number ')
    .replace(/\s&\s/g, ' and ')
    .replace(/\s*(?:→|=>|->)\s*/g, ' to ')
    .replace(/\s=\s/g, ' is ')
    .replace(/\s[+]\s/g, ' plus ')
    .replace(/\s[—–]\s|—/g, ', ')
  s = numbers(s)
  return s.replace(/[*_#|\\^~<>{}[\]]+/g, ' ').replace(/\s*\/\s*/g, ' or ').replace(/\s+([,.!?;:])/g, '$1').replace(/([,;:])(?=[,.;:!?])/g, '').replace(/\s+/g, ' ').trim()
}
// Cuts an answer that is still being written into sentences. Code and tables stay on the screen.
const SHORT = /(?:\b(?:Mr|Mrs|Ms|Dr|Prof|St|No|vs|approx|e\.g|i\.e|Inc|Ltd|Co)|(?:^|[\s.])[A-Z]|(?:^|\s)\d{1,2})\.$/
class Reader {
  constructor({ most = 900 } = {}) {
    Object.assign(this, { most, rest: '', code: false, table: false, length: 0, full: false, count: 0 })
  }
  // The sentences that are complete now.
  feed(text) {
    this.rest += text
    const out = []
    for (;;) {
      const nl = this.rest.indexOf('\n')
      const line = nl < 0 ? this.rest : this.rest.slice(0, nl)
      if (nl < 0) {
        // Within a line only whole sentences go. A line that may become code or a table waits for its end.
        if (this.code || /^\s*(?:`{1,3}|~{3}|\|)/.test(line) || /^\s*[#>*+-]*\s*$/.test(line)) break
        let from = 0
        for (const m of line.matchAll(/[.!?…]["')\]*_]*(?=\s)/g)) {
          const end = m.index + m[0].length, one = line.slice(from, end)
          if (SHORT.test(one) || (one.match(/\*\*/g) || []).length % 2) continue
          this.put(one, out)
          from = end
        }
        this.rest = line.slice(from)
        break
      }
      this.rest = this.rest.slice(nl + 1)
      this.line(line, out)
    }
    return out
  }
  line(line, out) {
    if (/^\s*(?:```|~~~)/.test(line)) {
      this.code = !this.code
      if (this.code) this.put('The code is on the screen.', out)
      return
    }
    if (this.code) return
    if (/^\s*\|/.test(line)) {
      if (!this.table) this.put('There is a table on the screen.', out)
      this.table = true
      return
    }
    this.table = false
    if (/^\s*(?:[-*_]\s*){3,}$/.test(line)) return
    let from = 0
    for (const m of line.matchAll(/[.!?…]["')\]*_]*(?=\s)/g)) {
      const end = m.index + m[0].length, one = line.slice(from, end)
      if (SHORT.test(one) || (one.match(/\*\*/g) || []).length % 2) continue
      this.put(one, out)
      from = end
    }
    this.put(line.slice(from), out)
  }
  put(text, out) {
    if (this.full) return
    let s = aloud(text)
    if (!/[\p{L}]/u.test(s)) return
    if (!/[.!?…:]["')\]]*$/.test(s)) s += '.'
    s = s.replace(/:$/, '.')
    if (this.length && this.length + s.length > this.most) {
      this.full = true
      return void out.push('The rest is on the screen.')
    }
    this.length += s.length
    this.count++
    out.push(s)
  }
  end() {
    const out = []
    if (this.rest.trim()) this.line(this.rest, out)
    this.rest = ''
    return out
  }
}
module.exports = { quick, heavy, number, span, lasts, clockWords, dayWords, aloud, numbers, Reader }
