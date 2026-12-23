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
for (const m of motion.matchAll(/@keyframes \w+ \{([\s\S]*?)\n\}/g)) for (const [, what] of m[1].matchAll(/^\s+([a-z-]+):/gm)) assert.ok(['opacity', 'scale', 'translate'].includes(what), what + ' has to be laid out again')
assert.match(motion, /prefers-reduced-motion: no-preference/)
pass('only cheap things move, and nothing moves where Windows says so')
