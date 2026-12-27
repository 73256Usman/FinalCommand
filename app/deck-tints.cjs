'use strict'
// Two colors for one deck: "using deep forest green and warm gold colors", "navy and orange theme", "brand colors #0B3D2E and #C9A227".
// The first one that can carry white letters is the color of the deck, the other one is its accent. deck-wish.cjs knows one color at a time.
// Name: the look of fc_office.py or a color of its own (empty when it is too pale for titles), and how it looks as an accent.
const COLORS = {
  'forest green|emerald(?: green)?|green': ['dark green', '3F8F5B'], 'olive(?: green)?': ['#556B2F', '8A9A3B'], 'sage(?: green)?': ['', '9CAF88'], 'mint(?: green)?': ['', '7CC6A4'], 'lime(?: green)?': ['', '9BC53D'],
  'navy(?: blue)?|royal blue|midnight blue|cobalt(?: blue)?|blue': ['navy', '2F6FDE'], 'sky blue|light blue|baby blue|powder blue': ['', '5BA4E6'], 'indigo': ['#3730A3', '6366F1'], 'cyan|aqua': ['', '22B8CF'],
  'teal': ['teal', '2A9D8F'], 'turquoise': ['teal', '2CB1A6'], 'burgundy|maroon|wine(?: red)?': ['burgundy', '9B2C4E'], 'crimson': ['#9F1239', 'DC2650'], 'red': ['red', 'DC3545'], 'coral|salmon': ['', 'F0725C'], 'rust|terracotta': ['#9A3412', 'C8623A'],
  'purple|violet|plum': ['purple', '8E6BBF'], 'lavender|lilac': ['', 'B9A5DE'], 'magenta|fuchsia': ['#A21CAF', 'D946EF'], 'pink|rose': ['pink', 'E26D9A'], 'peach': ['', 'F6B38E'], 'orange|amber': ['orange', 'E07A1F'], 'brown|chocolate': ['brown', '8B5E3C'],
  'gold(?:en)?': ['', 'C9A227'], 'yellow|mustard': ['', 'E3B505'], 'bronze': ['', 'A9713A'], 'copper': ['', 'B87333'], 'silver': ['', 'A8B0B8'], 'cream|ivory': ['', 'E9D8A6'], 'beige|sand': ['', 'D8C3A5'], 'tan': ['', 'C8A27A'],
  'charcoal|slate|graphite|dark gr[ae]y': ['dark gray', '4B5563'], 'gr[ae]y': ['dark gray', '9CA3AF'], 'black': ['dark', '111827'], 'white': ['', ''],
}
const ONE = `(?:(?:deep|dark|darker|light|lighter|pale|bright|warm|cool|soft|muted|rich|bold|vibrant|pastel|metallic|dusty|subtle|elegant)[ -]){0,2}(?:${Object.keys(COLORS).join('|')})`
const JOIN = '(?:\\s*(?:,|\\/|&|\\+)\\s*(?:and\\s+)?|\\s+(?:and|with|plus|on)\\s+(?:an?\\s+|some\\s+|touches of\\s+|hints of\\s+)?)'
const NOUN = '(?:colou?rs?|colou?red|palette|scheme|theme|themed|accents?|tones?|highlights?|design|style|styling|look|branding|combination|combo)', DECK = '(?:slides?|deck|presentation|power ?point|pptx)'
// "gold and silver medals", "red and blue teams", "green and brown energy": a thing stands behind the colors and they are its own.
const PAIR = new RegExp(`(?<![\\w-])(${ONE})(?:\\s+${NOUN})?${JOIN}(${ONE})(?:${JOIN}(${ONE}))?(?![\\w-])`, 'gi')
const AFTER = new RegExp(`^\\s*(?:(?:as|for|in|on|throughout|across)\\s+(?:the\\s+|our\\s+|my\\s+)?(?:\\w+\\s+)?)?(?:${NOUN}|${DECK})\\b`, 'i'), END = /^\s*(?:$|[.,;!?)\n]|(?:for|on|in|throughout|across|and (?:make|add|include|keep|use|put)|please|with)\b)/i
const BEFORE = new RegExp(`(?:\\b(?:use|uses|using|in|with|colou?rs?(?: (?:are|is|should be))?:?|palette(?: of)?:?|theme(?: is)?:?|scheme(?: of)?:?|style:?|make (?:it|them|the \\w+)|brand(?:ing)?:?|be))\\s+(?:(?:the|our|a|an|my|colou?rs?|brand|nice)\\s+){0,3}$`, 'i'), NOT = /\b(?:no|not|without|avoid|instead of|rather than|n['’]?t (?:use|want|like)|from|other than|except)\s+(?:(?:the|a|any|our)\s+)*$/i
const HEX = /(?<![\w&])#([0-9a-f]{6}|[0-9a-f]{3})(?![0-9a-f\w])/gi
const full = (h) => (h.length === 3 ? [...h].map((c) => c + c).join('') : h).toUpperCase()
const light = (hex) => { const f = (i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(0) + 0.7152 * f(2) + 0.0722 * f(4) }
// Titles in this color stand on white, so it has to be dark enough to be read there.
const dark = (hex) => 1.05 / (light(hex) + 0.05) >= 4.5
const shaded = (hex) => { let h = hex; for (let i = 0; i < 40 && !dark(h); i++) h = [0, 2, 4].map((k) => Math.floor(parseInt(h.slice(k, k + 2), 16) * 0.93).toString(16).padStart(2, '0')).join('').toUpperCase(); return h }
const KNOWN = Object.entries(COLORS).map(([w, v]) => [new RegExp(`^(?:${w})$`, 'i'), v])
function named(words) {
  const s = words.toLowerCase().replace(/-/g, ' ').replace(/\s+/g, ' ').trim(), pale = /\b(?:light|lighter|pale|pastel)\b/.test(s)
  for (let part = s; part; part = part.includes(' ') ? part.slice(part.indexOf(' ') + 1) : '') { const hit = KNOWN.find(([re]) => re.test(part)); if (hit) return { word: part, main: pale && part !== 'light blue' ? '' : hit[1][0], tint: hit[1][1] } }
  return null
}
// { look, second } for the tool, or nothing when the request names no two colors for the deck.
function tints(ask) {
  const text = String(ask || '')
  const codes = [...text.matchAll(HEX)].filter((m) => !NOT.test(text.slice(0, m.index)) && !/\b(?:issue|ticket|pr|order|invoice|case|no\.?|number)\s*$|\b(?:slide \d+|charts?|bars?|lines?|cells?|rows?|columns?|words?|text)\b[^.\n]{0,25}$/i.test(text.slice(0, m.index)) && (/[a-f]/i.test(m[1]) || /colou?r|palette|theme|brand|accent/i.test(text))).map((m) => full(m[1]))
  if (codes.length) {
    const strong = codes.filter((c) => light(c) < 0.85), main = strong.find(dark) || (strong.length ? shaded(strong[0]) : '')
    if (!main) return null
    const second = codes.find((c) => c !== main && c !== 'FFFFFF' && c !== '000000' && shaded(c) !== main) || ''
    return { look: '#' + main, second }
  }
  for (const m of text.matchAll(PAIR)) {
    const before = text.slice(0, m.index), after = text.slice(m.index + m[0].length)
    if (NOT.test(before) || !(AFTER.test(after) || new RegExp(`\\s${NOUN}\\b`, 'i').test(m[0]) || (BEFORE.test(before) && END.test(after)))) continue
    const all = [m[1], m[2], m[3]].filter(Boolean).map(named).filter(Boolean)
    if (all.length < 2 || new Set(all.map((c) => c.word)).size < 2) continue
    // Gold carries no white letters and black makes a dark page: the darker one is the color of the deck. Sage and cream give a darker sage.
    const black = all.find((c) => c.word === 'black'), one = black || all.find((c) => c.main) || all.find((c) => c.tint), others = all.filter((c) => c !== one && c.tint && c.word !== 'black')
    if (!one || (black && !others.length)) continue
    return { look: one.main || '#' + shaded(one.tint), second: others[0]?.tint || '' }
  }
  return null
}
module.exports = { tints, shaded, dark }
