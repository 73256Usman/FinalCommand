// Everything in the app moves in the same way: four times, one curve in, one curve out.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path')
const app = path.resolve(process.env.FC_CHECK_APP || path.join(__dirname, '../app')), read = (f) => fs.readFileSync(path.join(app, f), 'utf8')
const pass = (text) => console.log(`PASS ${text}`)
const motion = read('motion.css'), names = [...motion.matchAll(/--(fc-[\w-]+):/g)].map((m) => m[1])
assert.deepEqual(names, ['fc-instant', 'fc-quick', 'fc-smooth', 'fc-slow', 'fc-in', 'fc-out'])
const odd = []
for (const f of ['style', 'bar', 'changes', 'side', 'stats', 'workspace', 'steps', 'motion']) {
  // Endless movements and the opening have their own length.
  for (const [, kind, value] of read(f + '.css').matchAll(/\b(transition|animation)(?:-duration)?:([^;]*);/g)) {
    if (/infinite|none|fcArrive|fcFrom|fcWord/.test(value)) continue
    const own = [...value.matchAll(/(?<![\w.-])(\d*\.?\d+)(m?s)\b/g)].map((m) => m[1] * (m[2] === 's' ? 1000 : 1))
    if (own.some((ms) => ms > 0 && ms < 1000)) odd.push(`${f}.css ${kind}:${value.trim()}`)
    for (const [, used] of value.matchAll(/var\(--(fc-[\w-]+)/g)) if (!names.includes(used)) odd.push(`${f}.css uses an unknown ${used}`)
  }
}
assert.deepEqual(odd, [])
pass('every movement uses one of the four shared times')
assert.match(read('bar.html'), /motion\.css[\s\S]*style\.css/)
assert.match(read('host.cjs'), /'motion\.css', 'workspace\.css'/)
pass('the main window and the chat page share the same style')
// The question before a command is read in both themes, on a dark card and on a white one.
const page = read('workspace.css'), colour = (rule) => new RegExp('(?:^|\\})\\s*(?:/\\*[^*]*\\*/\\s*)?' + rule.replace(/[.()[\]]/g, '\\$&') + ' \\{[^}]*?\\bcolor: (#\\w{6})').exec(page)?.[1]
const light = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0)
const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05) }
for (const part of ['.mna1RW_headline', '.mna1RW_headline::first-line']) for (const [theme, card] of [['', '#222224'], ['body:not([data-ds-dark-theme]) ', '#ffffff']]) assert.ok(contrast(colour(theme + part) || '#ffffff', card) > 7, theme + part + ' cannot be read')
pass('a permission question is readable in the light and in the dark theme')
assert.match(page, /\.hWmORq_body :is\([^)]*\bp\b[^)]*\bli\b[^)]*\) \{\s*unicode-bidi: plaintext/)
assert.match(page, /\.hWmORq_body li \{\s*text-align: left/)
assert.match(read('bar.html'), /<dialog id="dialog"[^>]* aria-labelledby="heading"/)
pass('right to left text starts on the right, and a dialog says its name')
for (const m of motion.matchAll(/@keyframes \w+ \{([\s\S]*?)\n\}/g)) for (const [, what] of m[1].matchAll(/^\s+([a-z-]+):/gm)) assert.ok(['opacity', 'scale', 'translate'].includes(what), what + ' has to be laid out again')
assert.match(motion, /prefers-reduced-motion: no-preference/)
pass('only cheap things move, and nothing moves where Windows says so')
