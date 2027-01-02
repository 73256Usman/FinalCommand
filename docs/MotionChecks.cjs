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
assert.match(read('bar.html'), /colors\.css[\s\S]*motion\.css[\s\S]*style\.css/)
assert.match(read('host.cjs'), /'colors\.css', 'motion\.css', 'workspace\.css'/)
pass('the main window and the chat page share the same style')
// The chat gives way by the clock of the app, the panel comes by the clock of the page. Both must say the same.
const beside = read('side-panel.cjs'), sideCss = read('side.css'), num = (name) => /cubic/.test(name = new RegExp('--' + name + ': ([^;]+);').exec(motion)[1]) ? name.match(/[\d.]+/g).join(', ') : +/(\d+)ms/.exec(name)[1]
const [, comes] = /#side\.open \{[^}]*transform var\(--(fc-\w+)\) var\(--fc-in\)/.exec(sideCss), [, goes] = /#side \{[^}]*transform var\(--(fc-\w+)\) var\(--fc-out\)/.exec(sideCss)
assert.deepEqual([+/\bIN = (\d+)/.exec(beside)[1], +/\bOUT = (\d+)/.exec(beside)[1]], [num(comes), num(goes)])
assert.ok(beside.includes(`COMES = curve(${num('fc-in')}), GOES = curve(${num('fc-out')})`))
assert.ok(read('host.cjs').includes(`'calm' ? ${num('fc-quick') * 1.4} : ${num('fc-quick')}`), 'the chat comes back before the dialog has faded, or long after')
pass('the chat makes room exactly as the browser panel comes and goes')
for (const f of ['style.css', 'bar.css'])
  for (const [rule, does] of read(f).matchAll(/dialog[\w.-]*\[open\] \{([^}]*)\}/g)) assert.doesNotMatch(does, /\b(width|height|grid-|margin|translate|flex-)/, 'it changes its shape in the first picture of closing: ' + rule)
pass('a window keeps its size while it closes')
const { Side } = require(path.join(app, 'side-panel.cjs'))
const slides = async () => {
  const widths = [], b = { tabs: [1], state: () => ({}), files: [] }, side = Object.assign(Object.create(Side.prototype), { open: false, ready: false, part: 1, copies: [], options: {}, browser: b, tell() {}, paper: () => '', win: { getContentSize: () => [1340, 800], isDestroyed: () => false, webContents: { send() {} } } })
  side.relayout = () => widths.push(side.open ? Math.round(side.room(1340) * side.part) : 0)
  await side.show(); assert.equal(widths.at(-1), side.room(1340)); assert.ok(widths.length > 3 && widths.every((w, i) => !i || w >= widths[i - 1]), 'it grows step by step: ' + widths)
  const gone = side.hide(); await new Promise((r) => setTimeout(r, 200)); const at = widths.at(-1); widths.length = 0
  await side.show(); await gone
  assert.ok(side.open && side.ready && side.part === 1 && Math.min(...widths) >= at - 1, 'whoever changes their mind gets it back from where it is'); await side.hide(); assert.ok(!side.open && !side.leaving && widths.at(-1) === 0)
  pass('the browser panel comes and goes step by step, also when somebody changes their mind')
}
slides().catch((e) => { console.error('FAIL', e); process.exitCode = 1 })
// The question before a command is read in both themes, on a dark card and on a white one.
const page = read('workspace.css'), colour = (rule) => new RegExp('(?:^|\\})\\s*(?:/\\*[^*]*\\*/\\s*)?' + rule.replace(/[.()[\]]/g, '\\$&') + ' \\{[^}]*?\\bcolor: var\\((--c-[\\w-]+)\\)').exec(page)?.[1]
const shade = (rule) => { const name = colour(rule); return (name && new RegExp('^  ' + name + ': (#\\w{6});', 'm').exec(read('colors.css'))?.[1]) || assert.fail(rule + ' has no named color') }
const light = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0)
const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05) }
for (const part of ['.mna1RW_headline', '.mna1RW_headline::first-line']) for (const [theme, card] of [['', '#222224'], ['body:not([data-ds-dark-theme]) ', '#ffffff']]) assert.ok(contrast(shade(theme + part), card) > 7, theme + part + ' cannot be read')
pass('a permission question is readable in the light and in the dark theme')
assert.match(page, /\.hWmORq_body :is\([^)]*\bp\b[^)]*\bli\b[^)]*\) \{\s*unicode-bidi: plaintext/)
assert.match(page, /\.hWmORq_body li \{\s*text-align: left/)
assert.match(read('bar.html'), /<dialog id="dialog"[^>]* aria-labelledby="heading"/)
pass('right to left text starts on the right, and a dialog says its name')
for (const m of motion.matchAll(/@keyframes \w+ \{([\s\S]*?)\n\}/g)) for (const [, what] of m[1].matchAll(/^\s+([a-z-]+):/gm)) assert.ok(['opacity', 'scale', 'translate'].includes(what), what + ' has to be laid out again')
assert.match(motion, /prefers-reduced-motion: no-preference/)
pass('only cheap things move, and nothing moves where Windows says so')
assert.doesNotMatch(read('workspace.css'), /::highlight\([\w-]+\) \{[^}]*currentColor/, 'inside a highlight currentColor is black, so new words would flash dark')
const files = [...read('fonts/atkinson.css').matchAll(/url\(([^)]+)\)/g)].map((m) => m[1])
assert.equal(files.length, 4)
for (const f of files) assert.equal(fs.readFileSync(path.join(app, 'fonts', f)).toString('latin1', 0, 4), 'wOF2', f)
assert.match(read('fonts/OFL.txt'), /SIL OPEN FONT LICENSE Version 1\.1/)
pass('the typeface of the answers is complete and has its license with it')
assert.match(read('host.cjs'), /cardDraws \? '' : ':root\{--fc-still:1\}/)
pass('a PC without a working graphics card is told to keep the light still')
// Colors live in colors.css. Everywhere else they are used by name. A mask has no color, only how see-through it is.
const known = [...read('colors.css').matchAll(/^  (--c-[\w-]+): [^;]+;$/gm)].map((m) => m[1]), used = new Set(), loose = []
for (const f of fs.readdirSync(app).filter((f) => f.endsWith('.css') && f !== 'colors.css'))
  for (const [, name, value] of read(f).replace(/\/\*[\s\S]*?\*\/|"[^"]*"|'[^']*'/g, '').matchAll(/(?<![\w-])([\w-]+)\s*:([^;{}]*)(?=[;}])/g)) {
    for (const [, x] of value.matchAll(/var\((--c-[\w-]+)/g)) known.includes(x) ? used.add(x) : loose.push(`${f} uses an unknown ${x}`)
    if (!/mask|^--fc-(?:side|under)$/.test(name)) for (const [x] of value.matchAll(/#[\da-f]{3,8}\b|\b(?:rgb|hsl)a?\(|(?<![\w-])(?:white|black)(?![\w-])/gi)) loose.push(`${f} ${name}: ${x}`)
  }
assert.deepEqual(loose, []); assert.equal(new Set(known).size, known.length)
assert.deepEqual(known.filter((x) => !used.has(x)), [], 'a color nobody uses')
pass('every color has its name in one place')
// The themes of Personalize: complete for both pages, readable, and nothing at all for today's look.
const themes = require(path.join(app, 'themes.cjs')), usual = { theme: 'today', glow: 'always', motion: 'normal', textSize: 'normal' }
for (const where of ['bar', 'chat']) for (const theme of ['today', 'none', '__proto__', 'constructor']) assert.equal(themes.css({ ...usual, theme }, where), '')
assert.equal(Object.keys(themes.THEMES).length, 6)
for (const [id, t] of Object.entries(themes.THEMES)) {
  for (const text of ['ink', 'read', 'dim', 'mut']) for (const under of ['bg', 'side', 'card', 'pop', 'bubble']) assert.ok(contrast(t[text], t[under]) >= 4.5, `${id}: ${text} on ${under} is ${contrast(t[text], t[under]).toFixed(2)}`)
  const chat = themes.css({ ...usual, theme: id }, 'chat'), bar = themes.css({ ...usual, theme: id }, 'bar')
  assert.doesNotMatch(chat + bar, /undefined|NaN/)
  for (const x of known.filter((x) => /^--c-(?:gray-\d+[a-z]?|white(?:-a\d+)?)$/.test(x))) assert.ok(chat.includes(x + ':') && bar.includes(x + ':'), `${id} forgets ${x}`)
  assert.ok(chat.split('--dsw-static-neutral-').length > 30, 'the grays of the chat engine were not found')
}
for (const key of ['theme', 'glow', 'motion', 'textSize']) assert.match(read('host.cjs'), new RegExp(`\\b${key}: \\[`), key + ' is taken from the page only as one of its choices')
pass('six themes cover every gray of both pages and can be read')
// Settings are one list in two pages, and every tool has its place in the window Tools.
const bar = read('bar.js'), cut = (s, from, to) => s.slice(s.indexOf(from), s.indexOf(to, s.indexOf(from)))
const own = [...cut(bar, 'const sections = {', '\n}').matchAll(/^  (?:'([^']+)'|(\w+)): \['M/gm)].map((m) => m[1] || m[2])
const inChat = [...cut(read('workspace-preload.cjs'), "['look', 'Personalize'", '\n  ])').matchAll(/\['\w+', '([^']+)', '\w+'\]/g)].map((m) => m[1])
assert.ok(inChat.length >= 8); assert.deepEqual(own, ['General', ...inChat], 'the two lists of the settings differ')
for (const name of own.filter((x) => !['General', 'Plugins', 'Connectors'].includes(x))) assert.match(bar + read('stats.js') + read('phone.js'), new RegExp(`\\n\\s+'${name}',\\n\\s*\\)`), name + ' does not open inside the settings')
const box = cut(bar, 'function toolbox()', '\n}\n'), groups = Object.values(Function('return ' + cut(box, '{\n    \'Read and find\'', '\n  }\n') + '}')()).flat()
const tools = [...cut(box, 'for (const [title, subtitle', '\n  ])').matchAll(/\[\s*'([^']+)',\s*'[^']+',/g)].map((m) => m[1])
assert.equal(tools.length, 16); assert.deepEqual([...tools].sort(), [...groups].sort(), 'a tool without a group, or a group with a tool that is gone')
pass('the settings are one list, and every tool is in a group')
// The page after a growing answer. A line more every 400 ms, one frame every 16: it goes in small steps, arrives, and never goes back.
const engine = path.join(app, '../runtime/harness/node_modules/@deepseek-ai'), client = (name) => fs.readFileSync(path.join(engine, name, 'lib/client.js'), 'utf8')
const chat = client('dsh-client-ui-chat'), from = chat.indexOf('function scrollMetrics(element)'), to = chat.indexOf('function useScrollFollow', from)
const follows = (reduced, grows = 28, every = 16) => {
  let now = 0, frame, tall = 2000
  const row = { getBoundingClientRect: () => ({ top: 300 - el.scrollTop }) }, steps = []
  const el = { clientHeight: 600, top: 1400, get scrollHeight() { return tall }, get scrollTop() { return this.top }, set scrollTop(y) { this.top = Math.min(Math.max(0, y), tall - 600) }, scrollTo({ top }) { this.scrollTop = top }, isConnected: true, querySelectorAll: () => [row], querySelector: () => row }
  const world = { performance: { now: () => now }, requestAnimationFrame: (f) => ((frame = f), 1), cancelAnimationFrame: () => (frame = null), matchMedia: () => ({ matches: reduced }), getComputedStyle: () => ({ getPropertyValue: () => '' }), document: {} }
  const { ScrollFollow, scrollMetrics } = Function(...Object.keys(world), chat.slice(from, to) + ';return{ScrollFollow,scrollMetrics}')(...Object.values(world))
  const page = new ScrollFollow(true, 24)
  page.sample(scrollMetrics(el))
  for (let i = 0; now < 4000; now = ++i * every) {
    const was = el.scrollTop, due = frame
    if (i % Math.round(400 / every) === 0 && now < 3000) { tall += i ? grows : 28; page.toBottom(el, scrollMetrics(el), 'instant') }
    if (due) { frame = null; due(now) }
    steps.push(el.scrollTop - was)
  }
  assert.equal(el.scrollTop, tall - 600, 'the newest line is not in sight')
  assert.ok(steps.every((x) => x >= 0), 'the page goes back')
  return Math.max(...steps)
}
const most = follows(false)
assert.ok(most > 0 && most < 8, `the page jumps by ${most} px`)
assert.equal(follows(true), 28, 'without movement the line is in sight at once')
// 420: a pasted brief made the page 1,900 px longer at once. The glide swung to the top of the chat and held it there until somebody turned the wheel.
for (const every of [1000 / 208, 1000 / 144, 16, 33, 50]) for (const grows of [300, 900, 1900, 9000, 60000]) follows(false, grows, every)
pass('the page glides after a growing answer, and stands still where Windows says so')
// Such a rule is worked out again for every part of the page with every new word. It made long chats falter.
for (const name of fs.readdirSync(engine).filter((x) => x.startsWith('dsh-client-ui-') && fs.existsSync(path.join(engine, x, 'lib/client.js')))) assert.ok(!/:nth-child\(n\+\d of [^{};]*:has\(/.test(client(name)), name + ' counts parts of the page in a style rule')
pass('no style rule counts parts of the page while an answer is written')
