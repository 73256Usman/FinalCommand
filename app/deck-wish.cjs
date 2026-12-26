'use strict'
// What a request says about its slides, for the tool that builds them: which colors, and how many slides.
// The colors: a look of fc_office.py, or "other" when they only have to change.
// The local model says that it takes another look and then builds the same deck again, so the app takes it from the words of the person.
const SHADES = {
  'dark gray': 'gr[ae]y|graphite|charcoal|black and white', dark: 'dark(?: \\w+)?(?= background)|dark|black',
  navy: 'navy|blue|(?:white|light)(?= (?:background|mode|theme))|(?<=background (?:\\w+ ){0,2})(?:white|light)', teal: 'teal|turquoise', 'dark green': 'green', burgundy: 'burgundy|maroon',
  red: 'red', purple: 'purple|violet', orange: 'orange|yellow|gold', pink: 'pink', brown: 'brown',
}
const COLOR = 'colou?rs?', LOOK = '(?:themed?|background|design|style|looks?(?! (?:at|for|into|up)\\b))', STYLE = `(?:${COLOR}|palette|${LOOK}|mode|accents?|tones?)`
const SLIDES = '(?:slides|deck|presentation|power ?point)', DECK = `(?:it|everything|(?:the|my|this|these) (?:whole )?(?:${SLIDES}|${COLOR}|${LOOK}|thing))`
const THE = '(?:(?:the|my|its|this|that|these|those|any|all|so|much|current|same|old) )*', DRAWN = '(?:chart|graph|diagram|bar|line|picture|image|photo|logo|map|table|cell|row|column)s?'
const LAST = `(?=\\s*(?:$|[.,;:!?)]|(?:and|but|to|so|that|instead|please|now|like|again|then|too|a (?:bit|little|lot)|(?:for|on|of) (?:it|them|all|(?:(?:the|my|this) )?${SLIDES}))\\b))`
const BETTER = '(?:more|less|better|nicer|prettier|cleaner|calmer|softer|warmer|cooler|brighter|darker|lighter|bolder|fresher)', ADJ = '(?:visually )?(?:professional|modern|polished|stylish|elegant|appealing|attractive|beautiful|corporate|colou?rful|playful)'
const any = (...list) => new RegExp(`\\b(?:${list.join('|')})\\b`, 'gi')
// What has to stay as it is, the colors of a chart or a picture, and the style of a text.
const STAYS = any(`(?:(?:don.?t|do not|without|never|not) (?:chang|touch|alter)\\w*|keep|leave|same) ${THE}${STYLE}`, `${STYLE} (?:(?:of|for|in|on) (?:\\w+ ){0,2}?)?${DRAWN}`, `${DRAWN}(?:.s)? ${STYLE}`, `(?:re)?(?:write|word|phrase)\\w* (?:\\w+ ){0,6}?(?:style|tones?|look)`)
// "I don't like the blue", "less red": a color that has to go.
const AWAY = any(`(?:change|replace|swap|remove|drop|hate|than|instead of|(?:don.?t|do not) (?:really )?like|less|not|without|too) ${THE}(?:${Object.values(SHADES).join('|')})(?=\\s*(?:$|[.,;:!?)])| (?:${STYLE}|${SLIDES}|please|and|but|so|because|with|to|by)\\b)`)
const NAMED = Object.entries(SHADES).map(([name, w]) => [name, any(`(?:${w}) (?:(?:as (?:\\w+ ){0,2}?)?${STYLE}|${SLIDES})`, `(?:make|turn|change|switch|want|have|get) (?:${DECK}|the (?:titles?|headings?)) (?:\\w+ ){0,2}?(?:${w})${LAST}`,
  `${STYLE}:?(?: \\w+){0,5}? (?:${w})${LAST}`, `^(?:\\w+ ){0,3}?(?:${w})(?: (?:one|please|then|again))*(?=\\W*$)`)])
const OTHER = any(`(?:chang(?:e|ing)|switch|swap|replace|update|redo|improve|fix|adjust|(?:don.?t|do not) (?:really )?like|hate)\\b[^.!?\\n]{0,30}\\b${COLOR}`, `(?:use|pick|choose|try|add|apply|give) (?:(?!about )\\w+ ){0,2}?${COLOR}`,
  `(?:other|different|another|new|fresh|too much|${BETTER}(?: (?!about )\\w+(?: and \\w+)?)?) colou?r(?:s|ful)?`, `${COLOR}\\b[^.!?\\n]{0,30}\\b(?:ugly|boring|dull|bland|too \\w+|professional|modern|${BETTER}|(?:don.?t|do not) (?:look|match|fit|work|go))`,
  `(?:other|different|another|new|better|nicer|cleaner|fresher|(?:more|less) \\w+(?: and \\w+)?) ${LOOK}${LAST}`, `(?:change|switch|swap|update|redo|improve|refresh|modernize) (?:the|its|my) ${LOOK}${LAST}`,
  `${LOOK}(?: \\w+){0,3}? (?:ugly|boring|dull|bland|plain|drab|(?:out)?dated|unprofessional|too \\w+|(?:more|less) ${ADJ})`, `(?:it|this|that|${SLIDES}) looks? (?:\\w+ ){0,2}?(?:bad|awful|terrible|horrible|cheap)`, `(?:don.?t|doesn.?t|do not|does not) look (?:\\w+ ){0,2}?${ADJ}`, `^(?:\\w+ ){0,2}?more ${ADJ}(?: please)?(?=\\W*$)`,
  `make ${DECK} (?:(?:all|look|a|bit|lot|little|much|way) )*(?:(?:more )?${ADJ}|less (?:boring|plain|dull|ugly)|nicer|prettier|pretty|fancier|pop)`,
  `make (?:${DECK}|this|these|them) look (?:\\w+ ){0,2}?(?:better|good|great|nice|cool|clean)`, '(?:jazz|spice|liven) (?:(?:it|them|(?:the|my) \\w+) )?up|beautify|redesign|restyle|recolou?r')
function look(ask) {
  const all = String(ask || '').replace(STAYS, ' '), s = all.replace(AWAY, ' ')
  return NAMED.find(([, re]) => s.trim().match(re))?.[0] || (s !== all || s.trim().match(OTHER) ? 'other' : '')
}
// How many slides the whole deck has to have. "Add 2 slides", "up to 10" and "8 to 10" are no such number.
const WORDS = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'], LOOSE = /(?:\b(?:add|adding|extra|other|up to|max|maximum|most|under|than|about|around|roughly|approximately)|(?:\d|two|three|four|five|six|seven|eight|nine|ten) ?(?:-|to|or)) ?(?:an? |of )?$/i
function count(ask) {
  const s = String(ask || ''), all = [...s.matchAll(new RegExp(`(?<![\\d.-])\\b(\\d{1,2}|${WORDS.join('|')})[ -]slides?\\b(?! (?:each|per)\\b)`, 'gi'))]
  return all.length !== 1 || LOOSE.test(s.slice(0, all[0].index)) ? 0 : Number(all[0][1]) || WORDS.indexOf(all[0][1].toLowerCase()) + 2
}
module.exports = { look, count }
