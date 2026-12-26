'use strict'
// What a request says about its slides, for the tool that builds them: which colors, and how many slides.
// The colors: a look of fc_office.py, or "other" when they only have to change. The local model says that it takes
// another look and then builds the same deck again, so the app takes it from the words of the person.
const SHADES = {
  'dark gray': 'gr[ae]y|graphite|charcoal|black and white', dark: 'dark(?: \\w+)?(?= background)|dark|black|darker(?= (?:background|mode|theme|design|look))|(?<=make it (?:(?:a (?:bit|little|lot)|much|even) )?)darker',
  navy: 'navy|blue|(?<!\\band )(?:white|light(?:er)?)(?= (?:background|mode|theme))|(?<=background (?:\\w+ ){0,2})(?:white|light)|(?<=make it )(?:white|light)', teal: 'teal|turquoise', 'dark green': 'green',
  burgundy: 'burgundy|maroon|warm(?:er)?', red: 'red', purple: 'purple|violet', orange: 'orange|yellow|gold', pink: 'pink', brown: 'brown',
}
const ANY = `(?:${Object.values(SHADES).join('|')})`, COLOR = 'col+ou?rs?(?: (?:scheme|palette)s?)?', SCHEME = 'themed?|background|design|style|palette', LOOK = `(?:${SCHEME}|looks?(?! (?:at|for|into|up)\\b))`, NOUN = `(?:${COLOR}|${SCHEME}|mode|accents?|tones?)`
const SLIDES = '(?:slides|deck|presentation|power ?point)', DECK = `(?:it|everything|(?:the|my|our|this|these) (?:\\w+ ){0,2}?(?:${SLIDES}|${COLOR}|${LOOK}|thing))`, THE = '(?:(?:an?|the|my|our|its|this|that|these|those|any|all|so|much|current|same|old|new) )*'
const LAST = `(?=$| (?:and|to|so|that|instead|please|now|like|again|then|too|a (?:bit|little|lot)|(?:for|on|of) (?:it|them|all|(?:(?:the|my|our|this) (?:\\w+ ){0,2}?)?(?:${SLIDES}|titles?|headings?)))\\b)`
const GOOD = '(?:good|great|nice|fine|perfect|okay|ok|better|lovely|cool|clean)', BAD = '(?:ugly|boring|dull|bland|plain|drab|bad|awful|terrible|horrible|cheap|(?:out)?dated|unprof+es+ional|hard to \\w+|too (?!(?:long|short|big|small|large|full|empty|crowded|cluttered|busy|wordy|dense|many|few|detailed|technical|complicated|formal|informal|casual|academic)\\b)\\w+)'
const MORE = '(?:nicer|prettier|cleaner|calmer|softer|warmer|cooler|brighter|darker|lighter|bolder|fresher|fancier)', ADJ = '(?:visually )?(?:prof+es+ional|modern|polished|stylish|elegant|appealing|attractive|beautiful|corporate|col+ou?rful|playful)'
const DO = '(?:use|make|change|switch|give|try|pick|choose|turn|add|put|insert|remove|delete|move|write|update|improve|redo|fix|keep|leave|explain|shorten)'
const any = (...list) => new RegExp(`\\b(?:${list.join('|')})\\b`, 'i')
// What a slide is about is no wish: "why mars looks red", "different design patterns".
const TOPIC = new RegExp(`(?:\\b(?<!\\b(?:what|how|something|anything|everything) )about|(?<=\\w )(?:why|how(?! about))|\\bexplain\\w*|\\b(?:called|titled|named))\\b(?:(?!\\b(?:and|but|then) (?:\\w+ )?${DO}\\b| (?:with|in|using) (?:\\w+ ){0,3}?(?:${NOUN}|${ANY})\\b)[^.,;:!?\\n])*`, 'gi')
// One slide, one picture, the words: nothing that the whole deck gets another color for.
const PLACE = '(?:slide|page) (?:\\d+|one|two|three|number)|(?:an?|this|that|the|new|first|second|third|last|next|title|background) slide(?! ?(?:deck|show|presentation))|(?<!\\b(?:white|light|dark|black) )text(?! on)|bullets?|word(?:s|ing)?|sentences?|notes?|tone(?! (?:\\w+ )?down)|(?:picture|image|photo|chart|graph|diagram|bar|line|logo|table|cell|row|column|icon|map)s?'
const SPOT = any(PLACE, '(?:re)?(?:write|phras)\\w*', 'keep|leave|same|sounds?'), PRAISE = any('like|love', `(?:is|are|looks?) (?:\\w+ ){0,3}?(?:${GOOD}|${MORE}|(?:more|less) \\w+)`), WISH = any('make|should|could|can|want|use|try|change|would|need|give|please|pick|choose', '(?:i|we).?d like'), NOT = '(?:do|does|did|is|are|was|were|ca|wo|should|would|could)n.?t|not|never|cannot|without|no', NO = any(NOT)
// "Change the blue theme to green" is two thoughts: away with the blue, and green.
const SWAP = new RegExp(`\\b((?:change|replace|swap|switch|turn) (?:(?!\\b(?:${PLACE})\\b)[^.,;!?\\n])*?\\b(?:${NOUN}|${ANY}|${SLIDES}|it|everything)(?: back)?) (?:(?:from [^.,;!?\\n]*?)?(?:with|to|into|by)) `, 'gi')
const END = `(?=$| (?:${NOUN}|look|${SLIDES}|please|and|so|because|with|to|by|at all|anymore|here|is|are|looks)\\b)`
const AWAY = any(`(?:instead of|rather than|than|from|no|not|less|without|too|so|change|replace|swap|remove|drop|hate|avoid|get rid of|turn off|take (?:away|out)|except|besides) ${THE}${ANY}${END}`)
const REPLY = '(?:(?:what|how|about|try|maybe|in|an?|the|i|i.d|want|wanted|like|would|prefer|rather|make|it|go|switch|change|with|something|use|and|or|now|then|please|again|back|to|one|ok|okay|yes|just|instead|actually|let.?s|can|could|you|we|do|have) ){0,6}'
const NAMED = Object.entries(SHADES).map(([name, w]) => [name, any(`(?:${w}) (?:(?:and \\w+ |as (?:\\w+ ){0,2}?)?(?:${NOUN}|look)|(?:for (?:(?:the|my|our|all) )*(?:titles?|headings?|${SLIDES}))|${SLIDES})`, `(?:${DECK}|titles?|headings?) (?:\\w+ )?be (?:\\w+ )?(?:${w})${LAST}`, `(?:${w}) (?:would|might) (?:be|look) (?:\\w+ )?(?:${GOOD}|${MORE})`, `(?:make|turn|want|have|get) (?:${DECK}|the (?:titles?|headings?)) (?:\\w+ ){0,2}?(?:${w})${LAST}`, `${NOUN}(?: \\w+){0,5}? (?:${w})${LAST}`,
  `(?:${DECK}|this|that|them|titles?|headings?|${SLIDES})(?: \\w+){0,2}? in (?:\\w+ )?(?:${w})${LAST}`, `^${REPLY}(?:${w})(?: (?:one|please|then|again|instead|now|maybe))*$`)])
const OTHER = any(`(?:change|changing|switch|swap|replace|update|refresh|modernize|redo|improve|fix|adjust|hate) (?:\\w+ ){0,3}?(?:${COLOR}|${LOOK})${LAST}`, `(?:use|pick|choose|try|add|apply|give) (?:\\w+ ){0,2}?${COLOR}`, `(?:other|different|another|new|fresh|better|too much|less|more(?: \\w+(?: and \\w+)?)?|${MORE}(?: and more \\w+)?) (?:${COLOR}|${LOOK})${LAST}`,
  `(?:${COLOR}|${LOOK})\\b.{0,40}\\b(?:${BAD}|${MORE}|(?:more|less) \\w+|better|(?:look|be|feel) (?:\\w+ )?${ADJ})`, `(?:it|this|that|everything|${SLIDES}) (?:just )?(?:looks?|feels?) (?:\\w+ ){0,3}?(?:${BAD}|(?:more|less) ${ADJ})`, `make ${DECK} (?:(?:all|look|a|bit|lot|little|much|way) )*(?:(?:more )?${ADJ}|less (?:boring|plain|dull|ugly)|${MORE}|pretty|pop)`,
  `make (?:${DECK}|this|these|them) look (?:\\w+ ){0,2}?${GOOD}`, `^(?:\\w+ ){0,2}?(?:more|less|too) ${ADJ}(?: please)?$`, `tone (?:\\w+ )?down (?:\\w+ ){0,3}?${COLOR}`, `${COLOR} (?:is|are|looks?|feels?) (?:\\w+ )?(?:off|wrong)`, `(?:it.?s|(?:it|this) is) (?:\\w+ ){0,2}?(?:ugly|hideous|boring|dull|bland|plain|drab)`, `better (?:on|with|for) ${THE}(?:${COLOR}|${LOOK})`, `^(?:only|just) (?:the|my|its) (?:${COLOR}|${LOOK})$`, `(?:something|anything|everything) about (?:the|these|those) (?:${COLOR}|${LOOK})`, '(?:jazz|spice|liven) (?:(?:it|them|(?:the|my) \\w+) )?up|beautify|redesign|restyle|recolou?r')
const UNHAPPY = any(`(?:like|fit|match|suit|work|happy|want (?:this|that|these|such)) (?:.* )?(?:${COLOR}|${LOOK})`, `(?:${COLOR}|${LOOK}|${ANY}) .*(?:look|fit|match|suit|work|go)`, `look (?:\\w+ ){0,3}?(?:${ADJ}|${GOOD})`)
// The first deck is navy, so that is most probably what "back" means.
const BACK = any(`${DECK} back`, `back to the (?:\\w+ )?(?:${COLOR}|${LOOK})`, `(?:old|original|previous|former|default) (?:${COLOR}|${LOOK})`), BLACK = any(`(?:titles?|headings?|fonts?|text|letters)(?: \\w+){0,4} black(?=[.,;!?]|${LAST})`), COLORED = any(`${ANY}${END}`), SPOILED = any(`${ANY}(?: (?:${NOUN}|look|${SLIDES}))? (?:(?:is|are|looks?) (?:\\w+ ){0,2}?${BAD}|(?:has to|have to|needs to|must|should) go)`)
function look(ask) {
  let named = BLACK.test(ask) && !NO.test(ask) ? 'dark gray' : '', other = false
  for (let s of String(ask || '').replace(/[\w-]+\.pptx?\b/gi, 'the deck').replace(TOPIC, ' ').replace(/\b(any\w*(?: \w+)?|everything|(?:all|every) col+ou?rs?) but\b/gi, '$1 except').replace(SWAP, '$1, make it ').replace(/:/g, ' ').split(new RegExp(`[.,;!?\\n]+|\\bbut\\b|\\b(?:and|then) (?=(?:then |also |please )?${DO}\\b)`, 'i'))) {
    s = s.replace(/\s+/g, ' ').trim()
    if (SPOT.test(s) || /^(?:did|do you|what(?! about| if)|which|where|when|who|is the|are the)\b/i.test(s) || (PRAISE.test(s) && !WISH.test(s) && !NO.test(s))) continue
    if (AWAY.test(s) || SPOILED.test(s)) (other = true), (s = s.replace(AWAY, ' ').replace(/\s+/g, ' ').trim())
    if (SPOILED.test(s)) continue
    if (NO.test(s)) other ||= COLORED.test(s) || UNHAPPY.test(s)
    else named ||= NAMED.find(([, re]) => re.test(s))?.[0] || (BACK.test(s) ? 'navy' : ''), (other ||= OTHER.test(s))
  }
  return named || (other ? 'other' : '')
}
// How many slides the whole deck has to have. "The 12 slide deck", "add 2 slides", "10 slides max" and "8 to 10" are no such number.
const WORDS = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'], N = `\\d{1,2}|${WORDS.join('|')}`
const COUNT = new RegExp(`\\b(?:make|create|build|write|prepare|generate|design|draft|need|want|do|give|turn|change|in)\\b ((?:[\\w'’]+ ){0,6}?)(${N})[ -]slides?\\b(?! (?:each|per|max|maximum|tops|or|at most|gone|is|are|was|were|shorter|longer)\\b)`, 'i')
const LOOSE = new RegExp(`\\b(?:the|my|this|that|these|those|our|your|first|last|next|final|other|extra|more|to|most|max|maximum|under|about|around|roughly|approximately)(?: of)? $|\\b(?:${N}) ?(?:to|or|and)? $`, 'i'), LESS = any(NOT, 'why|did|do (?:we|i|you)|asked|instead|than|remove|delete|cut|drop|merge|up to')
function count(ask) {
  const s = String(ask || ''), part = s.split(/[,;!?\n]|\.\s/).find((p) => COUNT.test(p)) || '', [, before, n] = COUNT.exec(part) || []
  if (!n || LESS.test(part) || (s.match(new RegExp(`\\b(?:${N})[ -]slides?\\b`, 'gi')).length > 1) || (LOOSE.test(before) && !/^(?:in)?to $|\b(?:it|this|that) (?:in)?to $|\w (?:in)to $/i.test(before))) return 0
  return Number(n) || WORDS.indexOf(n.toLowerCase()) + 2
}
// Only an order such as "yes, replace it" or "overwrite mars.pptx" lets build_slides write over a deck from PowerPoint. A yes alone can answer something else.
const ORDER = '^\\s*(?:(?:yes|yep|yeah|sure|ok|okay|please|just|then|now|and|go ahead|can you|could you|you can)\\s+)*(?:replace|overwrite) '
const IT = new RegExp(ORDER + 'it(?: (?:please|now|with (?:it|that|this|the new \\w+)))*\\s*$', 'i')
const FILE = new RegExp(ORDER + '(?:(?:the|my|our) (?:(?:(?:old|existing|current|original) )?(?:original|file)|(?:\\w+ )?(?:deck|presentation))(?: [\\w-]+\\.pptx)?|[\\w-]+\\.pptx)(?=\\s*$| (?:with|by|please|now|and|then|completely)\\b)', 'i')
function over(ask) {
  const s = String(ask || '').replace(/^\W*no\b/i, ''), parts = s.split(/[,;!?\n]|\.(?!\w)/)
  return !NO.test(s) && (IT.test(parts.join(' ')) || parts.some((p) => FILE.test(p)))
}
module.exports = { look, count, over }
