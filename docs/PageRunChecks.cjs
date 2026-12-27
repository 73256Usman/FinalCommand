'use strict'
// 137: a calculator that opened with "NaN" in every card, and the answer said that it is ready to test. A page is now run once, and what a real
// browser would show is told. Pages that work, and pages that need something the trial run does not have, are left alone.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const app = path.join(__dirname, '..', 'app'), { faults } = require(path.join(app, 'page-script.cjs')), { defects } = require(path.join(app, 'defects.cjs'))
const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'fc-page-run-'))
let passed = 0, failed = 0
const check = (ok, what, got) => { if (ok) passed++; else { failed++; console.error('FAIL ' + what + (got === undefined ? '' : ': ' + JSON.stringify(got).slice(0, 900))) } }
const page = (body, script, head = '') => `<!DOCTYPE html>\n<html>\n<head><title>Page</title>${head}</head>\n<body>\n${body}\n<script>\n${script}\n</script>\n</body>\n</html>\n`
const CHART = '<script src="https://cdn.jsdelivr.net/npm/chart.js"></script>'
const bad = (what, html, ...want) => { const got = faults(html, dir); check(got.length && want.every((w) => got.some((g) => w.test(g))), what, got) }
const fine = (what, html) => { const got = faults(html, dir); check(!got.length, what + ' is left alone', got) }

function broken() {
  // The page of the report: the card and the field share an id.
  bad('137: one id on a card and on a field', page('<div class="kpi" id="cash">0</div>\n<label>Cash <input id="cash" type="number" value="50000"></label>', "const cash = document.getElementById('cash')\nfunction show() { document.querySelector('.kpi').textContent = '$' + Number(cash.value) }\nshow()"), /uses the id "cash" \(<div> in line 5 and <input> in line 6\)/, /shows "NaN" to the person in "cash"/)
  bad('a method that a list of elements does not have', page('<ul><li>One</li></ul><b id="n"></b>', "const tasks = document.querySelectorAll('li')\nfunction count() {\n  document.getElementById('n').textContent = tasks.filter((t) => t).length\n}\ncount()"), /as soon as it is opened.*TypeError: tasks\.filter is not a function, in line 9: .*\(called in line 11: count\(\)\)/)
  bad('a name that was never made', page('<p id="out"></p>', "const cost = 4\ndocument.getElementById('out').textContent = revenue - cost"), /ReferenceError: revenue is not defined, in line 8/)
  bad('a chart without its library', page('<canvas id="c"></canvas>', "new Chart(document.getElementById('c'), { type: 'bar', data: { labels: ['a'], datasets: [{ data: [1] }] } })"), /Chart is not defined.*never loads Chart\.js: add its <script src>/)
  bad('a chart with values that are none', page('<canvas id="c"></canvas>', "const rows = [{ m: 'Jan', total: 4 }, { m: 'Feb', total: 5 }]\nnew Chart(document.getElementById('c'), { type: 'line', data: { labels: rows.map((r) => r.m), datasets: [{ label: 'Sales', data: rows.map((r) => r.sales) }] } })", CHART), /has the chart "c" without one real number in "Sales"/)
  bad('a second chart on the same canvas', page('<input id="n" type="range" value="3"><canvas id="c"></canvas>', "function draw() { new Chart(document.getElementById('c'), { type: 'bar', data: { labels: ['a'], datasets: [{ data: [+document.getElementById('n').value] }] } }) }\ndocument.getElementById('n').addEventListener('input', draw)\ndraw()", CHART), /when the field "n" is changed.*Canvas is already in use/)
  bad('a button that stops the script', page('<button onclick="add()">Add</button><ul id="l"></ul>', "const items = null\nfunction add() { items.push('x') }"), /when the button "Add" is pressed.*Cannot read properties of null/)
  bad('a field of the data with another name', page('<div id="total"></div>', "const data = { monthly_revenue: 900 }\ndocument.getElementById('total').textContent = 'Total: ' + data.monthlyRevenue"), /shows "undefined" to the person in "total"/)
  bad('an object as text', page('<div id="total"></div>', "document.getElementById('total').innerHTML = `<b>${{ a: 1 }}</b>`"), /shows "\[object Object\]"/)
  bad('a name used before it is there', page('<div id="t"></div>', 'show()\nconst rate = 3\nfunction show() { document.getElementById("t").textContent = rate }'), /before initialization/)
  bad('an error after the page is ready', page('<div id="t"></div>', "document.addEventListener('DOMContentLoaded', async () => {\n  await Promise.resolve()\n  document.getElementById('t').textContent = settings.name\n})"), /settings is not defined, in line 9/)
  fs.writeFileSync(path.join(dir, 'calc.js'), 'const box = document.getElementById("t")\nbox.textContent = rate * 2\n')
  bad('an error in the file beside it', '<div id="t"></div>\n<script src="calc.js"></script>', /rate is not defined, in line 2 of calc\.js/)
  // The way it reaches the model: the check of a finished file.
  const file = path.join(dir, 'runway.html')
  fs.writeFileSync(file, page('<div id="t"></div>', "document.getElementById('t').textContent = Number('4 months')"))
  check(defects(file).some((d) => /shows "NaN"/.test(d)), 'a finished file is looked at', defects(file))
}
function working() {
  fine('a calculator', page('<input id="bill" type="number" value="50"><input id="tip" type="range" min="0" max="30" value="15"><output id="o"></output>', "const $ = (id) => document.getElementById(id), money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })\nconst show = () => { $('o').textContent = money.format(+$('bill').value * (1 + $('tip').value / 100)) }\nfor (const e of document.querySelectorAll('input')) e.addEventListener('input', show)\nshow()"))
  fine('a list that is kept', page('<form id="f"><input id="x" required><button>Add</button></form><ul id="l"></ul><span id="n"></span>', "let list = JSON.parse(localStorage.getItem('list') || '[]')\nconst draw = () => { const l = document.getElementById('l'); l.innerHTML = ''; for (const [i, t] of list.entries()) { const li = document.createElement('li'); li.dataset.i = i; li.textContent = t; li.classList.toggle('odd', i % 2); li.append(Object.assign(document.createElement('button'), { textContent: 'x', onclick: () => { list.splice(i, 1); save() } })); l.appendChild(li) } document.getElementById('n').textContent = `${list.length} open` }\nconst save = () => { localStorage.setItem('list', JSON.stringify(list)); draw() }\ndocument.getElementById('f').addEventListener('submit', (e) => { e.preventDefault(); const x = document.getElementById('x'); if (x.value.trim()) { list.push(x.value.trim()); x.value = ''; save() } })\ndraw()"))
  fine('tabs that use the event of the window', page('<button class="tab" onclick="go(\'a\')">A</button><button class="tab" onclick="go(\'b\')">B</button><section id="a">1</section><section id="b" hidden>2</section>', "function go(id) { document.querySelectorAll('section').forEach((s) => { s.hidden = s.id !== id }); document.querySelectorAll('.tab').forEach((t) => t.classList.remove('on')); event.target.classList.add('on') }"))
  fine('a game on a canvas', page('<canvas id="g" width="300" height="200"></canvas><p id="s"></p>', "const c = document.getElementById('g'), x = c.getContext('2d')\nlet at = 0, keys = {}\naddEventListener('keydown', (e) => { keys[e.key] = true })\nfunction loop() { x.clearRect(0, 0, c.width, c.height); x.fillStyle = '#0a0'; x.fillRect(at++ % c.width, 20, 10, 10); x.beginPath(); x.arc(20, 20, 5, 0, Math.PI * 2); x.fill(); document.getElementById('s').textContent = 'Score ' + at; requestAnimationFrame(loop) }\nloop()"))
  fine('a chart that is drawn again', page('<select id="y"><option value="1">One</option><option value="2">Two</option></select><canvas id="c"></canvas>', "let chart\nfunction draw() { chart?.destroy(); chart = new Chart(document.getElementById('c').getContext('2d'), { type: 'line', data: { labels: ['a', 'b', 'c'], datasets: [{ label: 'x', data: [1, 2, 3].map((v) => v * document.getElementById('y').value) }] }, options: { plugins: { tooltip: { callbacks: { label: (i) => i.parsed.y } } } } }) }\ndocument.getElementById('y').onchange = draw\ndraw()", CHART))
  fine('gaps in a line of a chart', page('<canvas id="c"></canvas>', "new Chart('c', { type: 'line', data: { labels: ['a', 'b', 'c'], datasets: [{ label: 'now', data: [1, null, 3] }, { label: 'later', data: [NaN, NaN, 4] }] } })", CHART))
  fine('a clock', page('<time id="t"></time>', "const tick = () => { document.getElementById('t').textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }\ntick(); setInterval(tick, 1000)"))
  fine('words about code', page('<p>JavaScript shows <b>NaN</b> and undefined for these.</p><pre>[object Object]</pre>', "document.title = 'Lesson'"))
  fine('an error that is caught', page('<p id="t"></p>', "try { nothing.here } catch { document.getElementById('t').textContent = 'No data' }"))
  fine('a card and a part of it with one name in different scripts', page('<div id="cash">0</div><input id="cash-input" value="4">', "document.getElementById('cash').textContent = document.getElementById('cash-input').value"))
  fine('an icon that is drawn', page('<svg id="s" viewBox="0 0 10 10"></svg>', "const l = document.createElementNS('http://www.w3.org/2000/svg', 'line'); for (const [k, v] of Object.entries({ x1: 0, y1: 0, x2: 9, y2: 9 })) l.setAttribute(k, v); document.getElementById('s').appendChild(l)"))
  fine('a look from the web', page('<p id="t" class="text-xl"></p>', "tailwind.config = { theme: {} }\ndocument.getElementById('t').textContent = 'x'", '<script src="https://cdn.tailwindcss.com"></script>'))
}
// What the trial run cannot know is not told.
function unknown() {
  fine('data from a server', page('<p id="t">Loading</p>', "fetch('data.json').then((r) => r.json()).then((d) => { document.getElementById('t').textContent = d.name })"))
  fine('a library that is not here', page('<div id="m"></div>', "const map = L.map('m').setView([1, 2], 3)\nmap.nothing()", '<script src="https://unpkg.com/leaflet/dist/leaflet.js"></script>'))
  fine('a file that is not here', '<p id="t"></p><script src="gone.js"></script><script>document.getElementById("t").textContent = made.there</script>')
  fine('a file outside of the folder', '<p id="t"></p><script src="../../x.js"></script><script>document.getElementById("t").textContent = made.there</script>')
  fine('modules', page('<p id="t"></p>', '').replace('<script>', '<script type="module">\nimport { x } from "./x.js"\nx.y.z()\n'))
  fine('a part that is loaded later', page('<p id="t"></p>', "import('./x.js').then((m) => m.run())"))
  fine('an element by its name', page('<p id="box"></p>', "box.textContent = 'x'"))
  fine('a new part of browsers', page('<p id="t"></p>', "const a = new AudioContext(), g = a.createGain()\ng.connect(a.destination)\nSomethingNew.start()"))
  fine('a page that a program fills in', page('<p id="t">{{ name }}</p>', "document.getElementById('t').title = missing"))
  const from = Date.now()
  fine('a script without an end', page('<p id="t"></p>', 'while (true) {}'))
  check(Date.now() - from < 9000, 'a script without an end is stopped', Date.now() - from)
}
// The page gets nothing of the program that runs it.
function alone() {
  fs.writeFileSync(path.join(dir, 'secret.txt'), 'x')
  const seen = (code) => (/shows "undefined" to the person in "t"|undefined/.exec(faults(page('<p id="t"></p>', `let r = 'undefined'\ntry { r = String(${code}) } catch (e) { r = 'undefined' }\ndocument.getElementById('t').textContent = r`), dir).join(' ')) ? 'nothing' : 'something')
  for (const code of ["this.constructor.constructor('return typeof process')()", "typeof require", "typeof process", "globalThis.constructor.constructor('return typeof require')()", "document.constructor.constructor('return typeof process')()", "(() => { try { null.x } catch (e) { return e.constructor.constructor('return typeof process')() } })()"]) check(seen(code) === 'nothing', 'a page reaches nothing outside: ' + code, seen(code))
  const from = Date.now(), html = page('<p id="t"></p>', "document.getElementById('t').textContent = 'same'")
  faults(html, dir)
  const mid = Date.now()
  for (let i = 0; i < 50; i++) faults(html, dir)
  check(Date.now() - mid < Math.max(60, mid - from), 'the same page is run once', [mid - from, Date.now() - mid])
}
// 137: the check found the fault, and the page still stayed as it was: the last check named the file and never showed it, the model asked to read it
// first, and that was thrown away. Now the page and its lines stand in the question, a new fault may be told as well, and the person is told what stays.
function repaired() {
  const { annotate } = require(path.join(app, 'step-notes.cjs')), final = require(path.join(app, 'final-check.cjs')), name = 'runway.html'
  const at = path.join(dir, 'job'), file = path.join(at, name), ask = 'build a saas runway calculator with a table, then open it so i can test it'
  fs.mkdirSync(at)
  const table = (row) => page('<table><tbody id="rows"></tbody></table>', `const cash = 900, burn = 100, rows = []\nfor (let m = 1; m <= 3; m++) {\n  ${row}\n}\ndocument.getElementById('rows').innerHTML = rows.map((r) => '<tr><td>' + r.m + '</td><td>' + r.left + '</td></tr>').join('')`)
  const wrong = table('rows.push({ m, cash - burn * m })'), worse = table('rows.push({ m, left: cash - spend * m })'), right = table('rows.push({ m, left: cash - burn * m })')
  let n = 0
  const messages = [{ role: 'user', content: ask }], turn = { at: Date.now() - 50 }
  const step = (tool, input, said) => {
    messages.push({ role: 'assistant', content: '', tool_calls: [{ id: 'p' + ++n, type: 'function', function: { name: tool, arguments: JSON.stringify(input) } }] }, { role: 'tool', tool_call_id: 'p' + n, content: said })
    return annotate(messages, turn, at).at(-1).content
  }
  const save = (html) => { fs.writeFileSync(file, html); return step('write', { file_path: name, content: html }, `<path>${file}</path>\n<type>file</type>\n<content>\nCreated file\n</content>`) }
  const first = save(wrong)
  check(/no browser can read.*cash - burn \* m" has none.*correct this now with edit, before the page is opened/s.test(first), 'the step says it', first)
  step('desktop_ide', { action: 'open_vscode', file: name }, '{"error":"VS Code was not found on this computer."}')
  step('pwsh', { command: 'Start-Process runway.html' }, 'Error: No window can be opened in this session.')
  const q = final.question(messages, at, turn, 'The page is ready to test.')
  check(q.startsWith('Not done yet. ') && q.includes(wrong) && /<lines>[^]*rows\.push\(\{ m, cash - burn \* m \}\)/.test(q) && /old_string is the wrong line/.test(q), 'the page and its lines stand in the question', q.slice(0, 600))
  const told = final.notice(messages, at, 'The page is ready to test.', turn)
  check(/still open:\*\* runway\.html has a script that no browser can read/.test(told), 'the person is told', told)
  turn.finalChecks = 1
  check(!/The page runway/.test(final.question(messages, at, turn, 'Ready.')), 'the same fault is not asked for again and again')
  save(worse); turn.finalChecks = 2
  const next = final.question(messages, at, turn, 'Ready.')
  check(/spend is not defined/.test(next) && next.startsWith('Not done yet. '), 'another fault is told as well', next.slice(0, 400))
  save(right)
  check(!/The page runway/.test(final.question(messages, at, turn, 'Ready.')) && !/still open/.test(final.notice(messages, at, 'Ready.', turn)), 'a page that works is left alone')
  // A look must not use the question up.
  const again = { at: turn.at }
  save(wrong); check(final.peek(messages, at, again) && /The page runway/.test(final.question(messages, at, again)), 'a look does not use it up')
  // A page from before: what this job broke in it is told, and an old small thing is not.
  const old = { at: Date.now() - 50 }, was = page('<b id="t">1</b><input id="t">', "document.getElementById('t').textContent = 2")
  const made = fs.statSync(file).birthtimeMs; old.at = made + 3000
  fs.writeFileSync(file, was); fs.utimesSync(file, new Date(old.at + 100), new Date(old.at + 100))
  const change = [{ role: 'user', content: 'make the title of runway.html bigger' }, { role: 'assistant', content: '', tool_calls: [{ id: 'o1', type: 'function', function: { name: 'edit', arguments: JSON.stringify({ file_path: name, old_string: '1', new_string: '2' }) } }] }, { role: 'tool', tool_call_id: 'o1', content: 'Updated file' }]
  annotate(change, old, at)
  check(!/two elements/.test(final.notice(change, at, 'Done.', old)), 'an old small fault is not held against this job', final.notice(change, at, 'Done.', old))
  fs.writeFileSync(file, wrong); fs.utimesSync(file, new Date(old.at + 100), new Date(old.at + 100))
  check(/no browser can read/.test(final.notice(change, at, 'Done.', old)), 'a page that no longer works is told', final.notice(change, at, 'Done.', old))
  // What has a name, and what is no object.
  for (const [line, has] of [["const a = { b, 'c d': 1, [e]: 2, f() { return 1 }, ...g, get h() { return 2 } } +", 0], ['if (a) { b, c - 1 ', 0], ['x({ a, b.c })', 'b.c'], ['const f = () => { return { total: 1, a / b } }', 'a / b'], ['const o = { "x", y: 1 }', '"x"']]) {
    const got = faults(page('', line + (has ? '' : '\n}}}')), dir).join(' ')
    check(has ? got.includes(`"${has}" has none`) : !/has none/.test(got), 'names in ' + line, got)
  }
}
// 137: three calculators ran without an error, and none was right: one without sliders, one that opened with zeros and one with a field that did nothing.
function asked() {
  const at = path.join(dir, 'asked'), file = path.join(at, 'runway.html'), ask = 'build a runway calculator using the numbers here with sliders, a cash chart and a projection table'
  fs.mkdirSync(at)
  fs.writeFileSync(path.join(at, 'numbers.json'), JSON.stringify({ cash_on_hand: 960000, monthly_burn: 81000, revenue: { start: 23500, growth_pct: 4.5 } }))
  fs.utimesSync(path.join(at, 'numbers.json'), 1.7e9, 1.7e9)
  const see = (html, said = ask) => { fs.writeFileSync(file, html); return defects(file, { asked: said, part: said, fresh: true, folder: at }) }
  const field = (id, value, max, type = 'range') => `<label>${id} <input id="${id}" type="${type}" min="0" max="${max}" step="any"${value === '' ? '' : ` value="${value}"`}></label><b id="${id}Out"></b>`
  const sum = (burn = 'v.burn') => `const el = (id) => document.getElementById(id), money = (n) => '$' + Math.round(n).toLocaleString('en-US')
function draw() {
  const v = {}
  for (const id of ['cash', 'burn', 'start', 'growth']) v[id] = +el(id).value
  el('cashOut').textContent = money(v.cash); el('burnOut').textContent = money(v.burn); el('startOut').textContent = money(v.start); el('growthOut').textContent = v.growth + '%'
  let cash = v.cash, income = v.start, rows = ''
  const x = el('c').getContext('2d')
  x.clearRect(0, 0, 300, 100); x.beginPath()
  for (let m = 1; m <= 12; m++) { cash += income - ${burn}; income *= 1 + v.growth / 100; rows += '<tr><td>' + m + '</td><td>' + money(cash) + '</td></tr>'; x.lineTo(m * 20, 100 - cash / 1e4) }
  x.stroke(); el('rows').innerHTML = rows
}
document.querySelectorAll('input').forEach((i) => i.addEventListener('input', draw))
draw()`
  const all = (values, type) => ['cash', 'burn', 'start', 'growth'].map((id, i) => field(id, values[i], [5e6, 5e5, 2e5, 20][i], type)).join('\n') + '<canvas id="c"></canvas><table><tbody id="rows"></tbody></table>'
  const right = [960000, 81000, 23500, 4.5], is = (what, html, want, said) => { const got = see(html, said); check(want ? got.some((g) => want.test(g)) : !got.length, what, got) }
  is('a page as it was asked for is left alone', page(all(right), sum()))
  is('sliders that are only boxes', page(all(right, 'number'), sum()), /has no sliders, although the request names them/)
  is('boxes where no slider is asked for', page(all(right, 'number'), sum()), null, 'build a runway calculator using the numbers here')
  is('a page that opens with zeros', page(all([0, 0, 0, 0]), sum()), /does not begin with the numbers of numbers\.json: cash_on_hand 960,000, monthly_burn 81,000/)
  is('sliders that stand in their middle', page(all(['', '', '', '']), sum()), /cash, burn, start, growth have no value of their own, so a slider stands in its middle/)
  is('a slider that nothing uses', page(all(right), sum('60000')), /has a field that changes nothing on the page: "burn"/)
  is('two of them', page(all(right), sum('60000').replace('v.growth / 100', '0.05')), /has fields that change nothing on the page: "burn", "growth"/)
  is('a slider made by the script', page('<div id="box"></div><canvas id="c"></canvas><table><tbody id="rows"></tbody></table>', `document.getElementById('box').innerHTML = [['cash', 960000, 5e6], ['burn', 81000, 5e5], ['start', 23500, 2e5], ['growth', 4.5, 20]].map(([id, v, max]) => '<input type="range" id="' + id + '" max="' + max + '" step="any" value="' + v + '"><b id="' + id + 'Out"></b>').join('')\n` + sum()))
  is('values in thousands', page('<input type="range" id="a" max="2000" value="960"><input type="range" id="b" max="200" value="81"><b id="o"></b><p>Cash $960K, burn $81k, income $23.5K, growth 4.5%</p><canvas id="c"></canvas><table></table>', "const el = (id) => document.getElementById(id), go = () => { el('o').textContent = (el('a').value / el('b').value).toFixed(1) + ' months'; el('c').getContext('2d').fillRect(0, 0, +el('a').value, +el('b').value) }\nel('a').oninput = el('b').oninput = go\ngo()"))
  // A form says something only when its button is pressed, and a choice can put a field to rest.
  is('a form with a button', page('<input type="number" id="a" value="3"><input type="number" id="b" value="4"><input type="range" id="z" value="5"><b id="o"></b><button id="k">Add</button>', "const el = (id) => document.getElementById(id)\nel('z').oninput = () => { el('o').textContent = el('z').value * 2 }\nel('k').onclick = () => { el('o').textContent = +el('a').value + +el('b').value }"), null, 'a small page with a slider')
  is('a choice of two ways', page('<select id="s"><option value="1">Flat</option><option value="2">Rate</option></select><input type="number" id="a" value="3"><input type="number" id="b" value="4"><b id="o"></b>', "const el = (id) => document.getElementById(id), go = () => { el('o').textContent = el('s').value === '1' ? el('a').value * 7 : el('b').value * 9 }\nfor (const i of ['s', 'a', 'b']) el(i).addEventListener('input', go)\ngo()"), null, 'a small calculator')
  is('a goal that only matters above a limit', page('<input type="range" id="a" value="50"><input type="range" id="b" value="99"><b id="o"></b>', "const el = (id) => document.getElementById(id), go = () => { el('o').textContent = +el('a').value * 3 + (el('b').value < 20 ? ' low' : '') }\nel('a').oninput = el('b').oninput = go\ngo()"), null, 'a small calculator with sliders')
  const { lacks } = require(path.join(app, 'page-asked.cjs')), plain = '<body><div>Hi</div></body>', names = (said) => lacks(plain, said).map((p) => p.name).join()
  check(names('a landing page with a hero image slider') === '' && names('a page for my table tennis club, book a table online') === '' && names('a site without charts') === '', 'other sliders, tables and charts', [names('a landing page with a hero image slider'), names('a page for my table tennis club, book a table online'), names('a site without charts')])
  check(names('a dashboard with a bar chart and a data table') === 'chart,table', 'a chart and a table', names('a dashboard with a bar chart and a data table'))
}
// #137: the sliders and their boxes were two things that knew nothing of each other, or only a press on the button counted. The app connects them and runs the page again as proof.
function tied() {
  const { tie, tell } = require(path.join(app, 'page-run.cjs')), { before } = require(path.join(app, 'page-script.cjs')), at = path.join(dir, 'tied')
  fs.mkdirSync(at)
  const pair = (id, v, max) => `<div><label>${id}</label><input type="range" id="${id}" min="0" max="${max}" value="${v}"><input type="number" id="${id}Num" value="${v}"></div>`
  const body = pair('cash', 9000, 20000) + pair('burn', 700, 5000) + '<b id="o"></b>', sum = (end = 'Num') => `const el = (id) => document.getElementById(id)\nfunction update() { el('o').textContent = (el('cash${end}').value / el('burn${end}').value).toFixed(2) }\n`
  const all = "document.querySelectorAll('input').forEach((i) => i.addEventListener('input', update))\nupdate()"
  const no = (what, html) => { const got = tie(html, at); check(!got, what, got?.tied) }, yes = (what, html, want) => { const got = tie(html, at); check(got && want.test(got.tied) && !tell(got.text, at).length && !tie(got.text, at), what, got && [got.tied, tell(got.text, at)]); return got }
  const loose = page(body, sum() + all)
  check(/changes? nothing on the page: "cash", "burn"/.test(tell(loose, at).join()), 'the sliders move nothing', tell(loose, at))
  yes('a script that reads only the boxes', loose, /^connected the sliders "cash", "burn" with their boxes "cashNum", "burnNum"/)
  yes('a script that reads only the sliders', page(body, sum('') + all), /^connected the sliders/)
  yes('boxes that get the name of an element and not the element', page(body, sum() + "function sync(from, to) { to.value = from.value; update() }\n;['cash', 'burn'].forEach((id) => { el(id).addEventListener('input', (e) => sync(e.target, id + 'Num')); el(id + 'Num').addEventListener('input', (e) => sync(e.target, id)) })\nupdate()"), /^connected the sliders/)
  yes('sliders behind a button', page(body.replace(/<input type="number"[^>]*>/g, '') + '<button onclick="update()">Recalculate</button>', sum('') + 'update()'), /^made the sliders call update\(\) while they move/)
  no('pairs that follow each other already', page(body, sum() + "for (const id of ['cash', 'burn']) { el(id).oninput = () => { el(id + 'Num').value = el(id).value; update() }; el(id + 'Num').oninput = () => { el(id).value = el(id + 'Num').value; update() } }\nupdate()"))
  no('sliders without boxes that work', page(body.replace(/<input type="number"[^>]*>/g, ''), sum('') + all))
  no('a button that adds a line each time', page(body.replace(/<input type="number"[^>]*>/g, '') + '<ul id="l"></ul><button onclick="add()">Add</button>', "function add() { const li = document.createElement('li'); li.textContent = document.getElementById('cash').value + ' ' + document.getElementById('burn').value; document.getElementById('l').append(li) }"))
  no('a form of boxes with a button', page('<input type="number" id="a" value="3"><input type="number" id="b" value="4"><b id="o"></b><button onclick="go()">Calculate</button>', "function go() { document.getElementById('o').textContent = document.getElementById('a').value * document.getElementById('b').value }"))
  no('a slider next to a box for something else', page('<div><input type="range" id="size" value="20"><input type="number" id="copies" value="3"></div><b id="o"></b><i id="p"></i>', "const el = (id) => document.getElementById(id)\nel('size').oninput = () => { el('o').textContent = el('size').value * 2 }\nel('copies').oninput = () => { el('p').textContent = el('copies').value * 2 }"))
  no('a page with an error is not touched', page(body, sum() + all + '\nnothing.here()'))
  // A slider that begins at 50000 and moves by 10000 cannot stand on 255000, so the page opened with 260000.
  const { reach, look } = require(path.join(app, 'page-run.cjs')), slide = (a) => page(`<input type="range" id="burn" ${a}><b id="o"></b>`, "document.getElementById('o').textContent = 'Burn ' + document.getElementById('burn').value"), opens = (a) => look(slide(a), at)?.words
  check(opens('min="50000" max="1000000" step="10000" value="255000"') === 'Burn 260000' && opens('min="0" max="10" step="0.5" value="5.5"') === 'Burn 5.5' && opens('max="10" step="any" value="3.21"') === 'Burn 3.21' && opens('min="0" max="50" value="5.5"') === 'Burn 6' && opens('min="0" max="100" value="300"') === 'Burn 100', 'a slider stands on its steps', [opens('min="50000" max="1000000" step="10000" value="255000"'), opens('min="0" max="50" value="5.5"')])
  const set = (a) => { const r = reach(slide(a)); return r ? look(r.text, at).words : 'as it was' }
  check(set('min="50000" max="1000000" step="10000" value="255000"') === 'Burn 255000' && set('min="0" max="50" value="5.5"') === 'Burn 5.5' && set('min="0" max="100000" step="1000" value="140500"') === 'Burn 140500' && set("min='10' max='90' step='5' value='4'") === 'Burn 4', 'and gets steps that reach its value', [set('min="0" max="50" value="5.5"'), set('min="0" max="100000" step="1000" value="140500"'), set("min='10' max='90' step='5' value='4'")])
  check(['min="0" max="5000000" step="10000" value="1800000"', 'min="0" max="50" step="0.1" value="5.5"', 'min="0" max="50" step="any" value="5.55"', 'max="50"', 'min="0" max="${hi}" value="${v}"'].every((a) => set(a) === 'as it was' || /\$/.test(a) && !reach(slide(a))), 'sliders that are right stay')
  // The step that writes the page brings the lines along, and so does an edit that ends outside the script.
  const file = path.join(at, 'p.html'), turn = {}, call = (name, args) => { const c = { function: { name, arguments: JSON.stringify(args) } }; before(c, at, turn); return JSON.parse(c.function.arguments) }
  const made = call('write', { file_path: 'p.html', content: loose }).content
  check(made !== loose && !tell(made, at).length && /^connected/.test(turn.mended.get(file.toLowerCase())?.tied), 'the written page is connected', [...(turn.mended || [])])
  const both = call('write', { file_path: 'q.html', content: loose.replace('max="5000" value="700"', 'max="5000" step="500" value="700"') }).content
  check(/id="burn" min="0" max="5000" step="100" value="700"/.test(both) && !tell(both, at).length && /step from 500 to 100.* and it connected the sliders/.test(turn.mended.get(path.join(at, 'q.html').toLowerCase())?.tied), 'both at once', turn.mended.get(path.join(at, 'q.html').toLowerCase())?.tied)
  const boxes = loose.replace(/<input type="range"[^>]*>/g, ''), old = body.replace(/<input type="range"[^>]*>/g, '')
  fs.writeFileSync(file, boxes)
  const next = call('edit', { file_path: 'p.html', old_string: old, new_string: body }).new_string, now = boxes.replace(old, () => next)
  check(next !== body && !tell(now, at).length, 'an edit that adds the sliders', [next, tell(now, at)])
  fs.writeFileSync(file, loose)
  const inside = call('edit', { file_path: 'p.html', old_string: 'toFixed(2)', new_string: 'toFixed(1)' }).new_string
  check(inside === 'toFixed(1)', 'an edit inside the script stays as it is', inside)
  // Where the value of a field ends.
  const lost = tell(page('<input type="range" id="a" value="30"><input type="range" id="b" value="40"><b id="o"></b>', "const el = (id) => document.getElementById(id)\nfunction go() {\nconst a = +el('a').value\nconst b = +document.getElementById('b').value\nconst more = a * b\nel('o').textContent = a * 3\n}\nel('a').oninput = el('b').oninput = go\ngo()"), at).join()
  check(/"b" is read in line \d+ into b, which stands after that only in line \d+ \(const more = a \* b\), and more of line \d+ is used nowhere/.test(lost), 'the way of a value that changes nothing', lost)
}
// #137: "const mrr" that the loop raises each month, and a name declared twice. The app puts that right and runs the page as proof.
function healed() {
  const { heal, tell } = require(path.join(app, 'page-run.cjs')), { before } = require(path.join(app, 'page-script.cjs')), at = path.join(dir, 'healed')
  fs.mkdirSync(at)
  const box = '<input type="number" id="a" value="100"><b id="o"></b>', first = "const el = (id) => document.getElementById(id)\nfunction go() {\n  const mrr = +el('a').value\n", loop = "  for (let i = 0; i < 3; i++) {\n    mrr = mrr * 2\n  }\n", last = "  el('o').textContent = mrr\n}\nel('a').oninput = go\ngo()"
  const yes = (what, code, want) => { const html = page(box, code), got = heal(html, at); check(got && want.test(got.said) && !tell(got.text, at).length && !heal(got.text, at), what, got && [got.said, tell(got.text, at)]); return got },
    no = (what, code) => { const got = heal(page(box, code), at); check(!got, what, got?.said) }
  const fixed = yes('a fixed value that gets a new one', first + loop + last, /^made "mrr" in line \d+ a "let", because line \d+ gives it a new value$/)
  check(/let mrr = \+el/.test(fixed?.text) && fixed.text.replace('let mrr', 'const mrr') === page(box, first + loop + last), 'and nothing else changes', fixed?.text)
  yes('one that counts up', first + "  const n = 0\n  n++\n  ++n\n" + last, /^made "n" in line \d+ a "let"/)
  yes('two of them', first + "  const sum = 0\n  for (const x of [1, 2]) sum += x\n" + loop + last, /"sum"[^]*and made "mrr"/)
  const twice = yes('a name declared twice', first + '  const start = mrr\n  let mrr = start, left = 5\n' + loop + last, /^took the second declaration of "mrr" out, in line \d+, because line \d+ declares it already/)
  check(/\n {2}mrr = start; let left = 5\n/.test(twice?.text), 'and its neighbour keeps its own', twice?.text)
  no('a page that works', first + last)
  no('the same name in another function', "function a() { const x = 1; return x }\nfunction b() { const x = 2; return x }\ndocument.getElementById('o').textContent = a() + b()")
  no('another error', first + loop.replace('mrr * 2', 'nothing.here') + last)
  no('an import that nobody may change', "const list = Object.freeze([1])\n'use strict'\nlist.push(2)")
  // The step brings the change along, also where the declaration stands above the edited lines.
  const file = path.join(at, 'p.html'), turn = {}, call = (name, args) => { const c = { function: { name, arguments: JSON.stringify(args) } }; before(c, at, turn); return JSON.parse(c.function.arguments) }
  const made = call('write', { file_path: 'p.html', content: page(box, first + loop + last) }).content
  check(!tell(made, at).length && /^made "mrr"/.test(turn.mended.get(file.toLowerCase())?.tied), 'the written page works', [...turn.mended])
  const was = page(box, first + last)
  fs.writeFileSync(file, was)
  const step = call('edit', { file_path: 'p.html', old_string: "  el('o').textContent = mrr\n", new_string: loop + "  el('o').textContent = mrr\n" }), now = was.replace(step.old_string, () => step.new_string)
  check(was.split(step.old_string).length === 2 && now === page(box, (first + loop + last).replace('const mrr', 'let mrr')), 'and so does an edit', [step, now])
  // Which names an object has, when the script asks for another one.
  const other = tell(page(box, "const els = { cashIn: 'a', burnIn: 'a' }\nconst read = () => els.cashInput.value\nread()"), at)
  check(/"els" has no "cashInput", its names are cashIn, burnIn/.test(other), 'the names that are there', other)
  // One number of the file that the request is about, and that the page forgot.
  const { faults } = require(path.join(app, 'page-asked.cjs')), five = (list) => { const f = path.join(at, 'calc' + list.length + '.html'); fs.writeFileSync(f, page(list.map((v) => `<p>${v}</p>`).join('') + '<canvas></canvas><table></table>', '1')); return faults(f, 'build a calculator using the numbers here', at).join() }
  fs.writeFileSync(path.join(at, 'metrics.json'), '{"cash": 1800000, "mrr": 140000, "burn": 255000, "growth": 5.5, "margin": 80}'); fs.utimesSync(path.join(at, 'metrics.json'), new Date(Date.now() - 9e6), new Date(Date.now() - 9e6))
  check(/leaves out margin 80 of metrics\.json/.test(five(['1,800,000', '140,000', '255,000', '5.5'])), 'one of five numbers is missing', five(['1,800,000', '140,000', '255,000', '5.5']))
  check(!five(['1,800,000', '140,000', '255,000', '5.5', '80%']), 'all five are there', five(['1,800,000', '140,000', '255,000', '5.5', '80%']))
}
try { broken(); working(); unknown(); alone(); repaired(); asked(); tied(); healed() } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }) }
console.log(failed ? `PageRunChecks: ${failed} FAILED, ${passed} passed` : `PageRunChecks: ${passed} checks passed`)
process.exit(failed ? 1 : 0)
