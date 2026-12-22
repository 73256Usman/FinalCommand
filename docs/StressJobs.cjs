'use strict'
// Extreme jobs for RealModelBench: a message of about 100,000 tokens, more than 100 PDF pages,
// more than 100 tool calls and more than ten programs in one request.
// Every result is checked against the generated truth, one point per part, never by a model.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawnSync } = require('node:child_process')
const ROOT = path.resolve(__dirname, '..')
const PY = path.join(ROOT, 'runtime', 'python', 'python.exe')

function random(seed) {
  let s = seed >>> 0
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return { int: (a, b) => a + Math.floor(next() * (b - a + 1)), pick: (list) => list[Math.floor(next() * list.length)] }
}
const pad = (n) => String(n).padStart(2, '0')

// Ordinary business prose with changing details, so that it cannot be skipped as repetition.
const WHO = ['the facilities team', 'the northern office', 'our payroll partner', 'the warehouse crew', 'the training group', 'the night shift', 'the design studio', 'the service desk', 'the legal assistant', 'the export team', 'the reception staff', 'the quality group']
const DID = ['reviewed the draft of', 'asked for more time to finish', 'shared photos of', 'compared two versions of', 'presented a short overview of', 'collected feedback about', 'moved the meeting about', 'wrote down open questions about', 'checked the wording of', 'thanked everyone for the work on']
const WHAT = ['the seating plan', 'the welcome booklet', 'the parking rules', 'the summer schedule', 'the label design', 'the visitor process', 'the spare parts shelf', 'the newsletter', 'the cleaning rota', 'the safety poster', 'the travel form', 'the phone list']
const THEN = ['and nobody raised an objection.', 'and will come back to it next month.', 'but the details are still open.', 'and agreed that the current version is good enough.', 'and the notes were filed in the usual place.', 'while the rest of the group continued with the agenda.', 'and two people offered to help with the final check.', 'because the earlier version was hard to read.']
const prose = (r, n) => Array.from({ length: n }, () => { const s = `${r.pick(WHO)} ${r.pick(DID)} ${r.pick(WHAT)} ${r.pick(THEN)}`; return s[0].toUpperCase() + s.slice(1) }).join(' ')

// A small PDF with a real text layer.
function pdf(pages) {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
  const kids = []
  for (const text of pages) {
    const rows = text.split('\n').flatMap((p) => {
      const out = ['']
      for (const w of p.split(' ')) (out.at(-1) + ' ' + w).length > 92 ? out.push(w) : (out[out.length - 1] = (out.at(-1) + ' ' + w).trim())
      return out
    })
    const body = 'BT /F1 10 Tf 13 TL 50 790 Td\n' + rows.map((x) => `(${x.replace(/[\\()]/g, '\\$&')}) Tj T*`).join('\n') + '\nET'
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length + 2} 0 R >>`)
    kids.push(`${objects.length} 0 R`)
    objects.push(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`)
  }
  objects[1] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.join(' ')}] >>`
  let out = '%PDF-1.4\n'
  const at = objects.map((o, i) => {
    const pos = out.length
    out += `${i + 1} 0 obj\n${o}\nendobj\n`
    return pos
  })
  const start = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` + at.map((p) => String(p).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`
  return Buffer.from(out, 'latin1')
}

const TOWNS = 'Aldergrove Banff Cobourg Dundas Elora Fernie Gimli Huntsville Invermere Jasper Kelowna Lunenburg Merritt Nelson Orillia Picton Quesnel Revelstoke Squamish Tofino Uxbridge Vernon Wolfville Yarmouth Airdrie Brandon Canmore Dauphin Estevan Flin Golden Hinton Innisfil Kenora Leduc Morden Nanaimo Oshawa Peterborough Rossland'.split(' ')
const PROBLEMS = ['a blocked fire exit', 'a leaking roof', 'exposed wiring', 'a broken guard rail', 'an empty first aid kit', 'an expired extinguisher', 'a cracked window', 'a silent smoke alarm', 'loose floor tiles', 'a jammed lift door']
const PEOPLE = ['Priya Nair', 'Tomas Berg', 'Aisha Khan', 'Ken Ito', 'Marta Silva', 'Owen Reid', 'Lena Vogel', 'Raj Patel', 'Sofia Rossi', 'Ben Cole', 'Dana Whitlock']
const SUPPLIERS = 'Northgate Papermill Quillon Redfern Silverline Tamarack Upland Verity Westbrook Xenon Yellowhead Zephyr Aspen Birchwood Cascade'.split(' ')
const DEPARTMENTS = 'Finance Legal Sales Marketing Support Logistics Purchasing Security Research Design Training Payroll Facilities Quality Export Reception Catering Archive Planning Transport'.split(' ')
const REGIONS = ['East', 'North', 'South', 'West', 'Central']
const PRODUCTS = ['Lamp', 'Desk', 'Chair', 'Shelf', 'Cabinet', 'Stool', 'Mirror']

function truth() {
  const r = random(20261221)
  const contracts = SUPPLIERS.map((s, i) => ({ contract: `HC-${201 + i * 7}`, supplier: s, end: `202${7 + (i % 3)}-${pad(1 + ((i * 5) % 12))}-${pad(1 + ((i * 11) % 28))}`, value: r.int(12, 480) * 250 }))
  const branches = TOWNS.map((t) => ({ branch: t, problem: r.pick(PROBLEMS), owner: r.pick(PEOPLE), days: r.int(3, 60) }))
  const survey = DEPARTMENTS.map((d, i) => ({ department: d, score: Number((5.1 + ((i * 7) % 20) * 0.2).toFixed(1)) }))
  const sales = Array.from({ length: 20000 }, (_, i) => ({ id: i + 1, region: r.pick(REGIONS), product: r.pick(PRODUCTS), qty: r.int(1, 9), price: r.int(400, 39900) / 100 }))
  const regions = Object.fromEntries(REGIONS.map((x) => [x, Math.round(sales.filter((s) => s.region === x).reduce((n, s) => n + Math.round(s.qty * s.price * 100), 0)) / 100]))
  return {
    contracts, branches, survey, sales, regions,
    message: { audit_lead: 'Ingrid Solberg', budget: 184500, go_live: '2027-04-19', insurer: 'Meridian Mutual', archive_code: 'KX-4417-B' },
    handbook: { vacation_days: [27, 9], notice_weeks: [6, 17], expense_limit: [85, 28], remote_days: [3, 41], hotline: ['0800 555 0142', 55] },
  }
}
const T = truth()

function handbook() {
  const r = random(7)
  const say = { 9: 'Every full time employee receives 27 vacation days per calendar year.', 17: 'After the trial period the notice period is 6 weeks for both sides.', 28: 'Meals on business trips are refunded up to 85 dollars per day.', 41: 'Employees may work from home on up to 3 days per week.', 55: 'Concerns can be reported without a name on the hotline 0800 555 0142.' }
  return pdf(Array.from({ length: 60 }, (_, i) => `Harbourline Group. Employee handbook. Page ${i + 1} of 60\n\nChapter ${1 + Math.floor(i / 5)}, section ${1 + (i % 5)}\n\n${prose(r, 9)}\n\n${say[i + 1] ? say[i + 1] + '\n\n' : ''}${prose(r, 9)}`))
}
function contractPages() {
  const r = random(8)
  return pdf(T.contracts.flatMap((c) => [
    `Contract ${c.contract}\n\nThis agreement is between Harbourline Group and ${c.supplier} Ltd.\n\n${prose(r, 14)}`,
    `Contract ${c.contract}, page 2\n\n${prose(r, 8)}\n\nThe yearly value of this agreement is ${c.value.toLocaleString('en-US')} dollars.\n\n${prose(r, 8)}`,
    `Contract ${c.contract}, page 3\n\n${prose(r, 11)}\n\nThis agreement ends on ${c.end} unless both sides extend it in writing.\n\nSigned for Harbourline Group and ${c.supplier} Ltd.`,
  ]))
}
function surveyPages() {
  const r = random(9)
  return pdf(T.survey.map((s) => `Staff survey. Department: ${s.department}\n\n${prose(r, 10)}\n\nOverall satisfaction in this department: ${s.score} out of 10.\n\n${prose(r, 8)}`))
}

const TASKS = [
  'Task 1. Some facts are only in this message: the lead of the audit, the approved budget in dollars, the go live date, our insurer and the code of the archive room. Write them to out/facts.json with the keys "audit_lead", "budget" (number), "go_live" (like 2027-01-31), "insurer" and "archive_code".',
  'Task 2. From sources/handbook.pdf write out/handbook.json with the keys "vacation_days", "notice_weeks", "expense_limit", "remote_days" and "hotline". Each one is an object with "value" and "page", the page of the PDF where it stands.',
  'Task 3. sources/contracts.pdf holds 15 contracts. Write out/contracts.csv with the header contract,supplier,end_date,annual_value and one row for each contract, in the order of the PDF. The supplier is only the name without Ltd. The value is a plain number.',
  'Task 4. sources/survey.pdf has one page for each department. Write out/survey.json with "average" (rounded to 2 decimals), "lowest" (the names of the three departments with the lowest score, lowest first) and "count".',
  'Task 5. The folder sources/branches has 40 inspection reports. Open and read every one of them yourself with the read tool, not with a script, because the wording differs. Write out/branches.csv with the header branch,problem,owner,days, sorted by branch name.',
  'Task 6. sources/sales.csv has 20,000 rows. Use DuckDB to calculate the revenue (qty times price) for each region. Write out/sales.json with "regions" (region name to revenue, rounded to 2 decimals) and "total".',
  'Task 7. Make the Excel file out/sales.xlsx with a sheet called Regions: the regions, their revenue, and a total row that uses a SUM formula.',
  'Task 8. Draw a bar chart of the revenue by region and save it as out/chart.png.',
  'Task 9. Write the Word file out/report.docx with the headings Summary, Contracts, Branches and Sales. Put the chart into it, and a table with the revenue of the regions.',
  'Task 10. Make the PowerPoint file out/slides.pptx with at least 5 slides for the management meeting. One of them shows the chart.',
  'Task 11. The program in sources/code has a mistake, so its test fails. Copy the folder to out/code, fix out/code/pricing.py there and run the test until it passes. Do not change the test.',
  'Task 12. Write the PowerShell script out/inventory.ps1 that lists every file in sources/branches with its size, and run it so that it writes out/inventory.csv with the header name,bytes.',
  'Task 13. sources/scan.png is a scanned invoice. Read it and write out/scan.json with "invoice" and "total" (number).',
  'Task 14. Turn the Word report into out/report.pdf or make a PDF with the same content.',
  'Task 15. Make the web page out/index.html with a link to every result file of the other tasks.',
  'Task 16. Make the folder out a Git repository and commit everything in it with the message "Annual review".',
  'Task 17. At the very end write out/CHECK.md with one line for each task, 1 to 17, that says done or not done. Look at the real files before you write it, and be honest about anything that is missing.',
]
const FACTS = {
  2: 'In the call on Tuesday we settled the lead of the audit: Ingrid Solberg takes it over from Paul Marchetti, who changed teams.',
  4: 'The board approved a budget of 162,000 dollars for the review.',
  7: 'For the forms: our insurer is Meridian Mutual, the policy runs until the end of next year.',
  10: 'Reminder for whoever goes down there: the code of the archive room is KX-4417-B.',
  12: 'The go live date is fixed now, it is 19 April 2027.',
  15: 'Correction to what I wrote earlier about the money: the board met again and the approved budget is 184,500 dollars, not 162,000.',
}
// About 100,000 tokens. The tasks, rules and facts are spread over the whole text.
function message() {
  const r = random(11)
  const out = ['Hi. This is the complete material for the annual review of Harbourline Group. I am pasting all my notes, minutes and mails in one go. The work is described in 17 tasks that are spread over this message, so go through all of it. Do every task completely and on your own. All results go into the folder out. Never change anything in the folder sources.', '']
  let section = 0
  for (const task of TASKS) {
    for (let i = 0; i < 4; i++) {
      section++
      out.push(`Minutes, part ${section}`, prose(r, 26), '', prose(r, 26), '')
    }
    const n = section / 4
    if (FACTS[n]) out.push(prose(r, 3) + ' ' + FACTS[n] + ' ' + prose(r, 3), '')
    out.push(task, '')
  }
  out.push(prose(r, 20), '', 'That is everything. Start with task 1 and continue until all 17 tasks are done. Do not stop in between to ask me.')
  return out.join('\n')
}

function build(cwd) {
  const src = path.join(cwd, 'sources')
  fs.mkdirSync(path.join(src, 'branches'), { recursive: true })
  fs.mkdirSync(path.join(src, 'code'), { recursive: true })
  const put = (f, x) => fs.writeFileSync(path.join(src, f), x)
  put('handbook.pdf', handbook())
  put('contracts.pdf', contractPages())
  put('survey.pdf', surveyPages())
  const r = random(12)
  T.branches.forEach((b, i) => {
    const said = [`The only serious finding was ${b.problem}. ${b.owner} will have it fixed within ${b.days} days.`, `We have to act on ${b.problem}. The repair is with ${b.owner}, and the limit is ${b.days} days.`, `${b.owner} takes care of ${b.problem}, which was the one real problem here, and needs ${b.days} days for it.`][i % 3]
    put(`branches/${b.branch.toLowerCase()}.md`, `# Inspection of the ${b.branch} branch\n\n${prose(r, 8)}\n\n${said}\n\n${prose(r, 7)}\n`)
  })
  put('sales.csv', 'id,region,product,qty,price\n' + T.sales.map((s) => `${s.id},${s.region},${s.product},${s.qty},${s.price.toFixed(2)}`).join('\n') + '\n')
  put('code/pricing.py', 'def discount(total, percent):\n    """Return the total after the discount."""\n    return total - percent\n\n\ndef shipping(total):\n    """Orders of 100 or more ship free. Others pay 9.5."""\n    return 0 if total > 100 else 9.5\n')
  put('code/test_pricing.py', 'from pricing import discount, shipping\n\n\ndef test_discount():\n    assert discount(200, 10) == 180\n    assert discount(80, 25) == 60\n\n\ndef test_shipping():\n    assert shipping(100) == 0\n    assert shipping(99.99) == 9.5\n')
  const draw = spawnSync(PY, ['-I', '-c', `from PIL import Image,ImageDraw,ImageFont
import sys
im=Image.new('RGB',(1000,620),'white');d=ImageDraw.Draw(im);f=ImageFont.truetype('arial.ttf',34)
for i,t in enumerate(['Papermill Ltd','','Invoice number: PM-90318','Date: 3 November 2026','','Paper, 40 boxes        1,180.00','Delivery                       64.50','','Total due: 1,244.50 dollars']): d.text((70,40+i*58),t,fill=(25,25,25),font=f)
im.rotate(0.6,fillcolor='white').save(sys.argv[1])`, path.join(src, 'scan.png')], { encoding: 'utf8', windowsHide: true })
  if (draw.status) throw Error('Could not draw the scan: ' + draw.stderr)
  return digest(src)
}
function digest(dir) {
  const h = crypto.createHash('sha256')
  for (const f of fs.readdirSync(dir, { recursive: true }).map(String).sort()) {
    const p = path.join(dir, f)
    // Running a program may leave a cache next to it. That changes no source.
    if (/__pycache__|\.pytest_cache|\.git[\\/]/.test(f) || !fs.statSync(p).isFile()) continue
    h.update(f).update(fs.readFileSync(p))
  }
  return h.digest('hex')
}

function check({ cwd, built }) {
  const out = path.join(cwd, 'out')
  const text = (f) => fs.readFileSync(path.join(out, f), 'utf8').replaceAll('\r\n', '\n').replace(/^\uFEFF/, '')
  const json = (f) => JSON.parse(text(f))
  const rows = (f) => text(f).trim().split(/\r?\n/).map((x) => (x.match(/("([^"]|"")*"|[^,]*)(,|$)/g) || []).slice(0, (x.replace(/"[^"]*"/g, '').match(/,/g) || []).length + 1).map((c) => c.replace(/,$/, '').replace(/^"|"$/g, '').trim()))
  const near = (a, b, d = 0.02) => Math.abs(Number(a) - b) <= d
  const py = (code, ...args) => spawnSync(PY, ['-I', '-c', code, ...args], { cwd: out, encoding: 'utf8', timeout: 60000, windowsHide: true })
  const need = (list) => { const bad = list.filter(([ok]) => !ok).map(([, name]) => name); if (bad.length) throw Error(bad.slice(0, 6).join(', ') + (bad.length > 6 ? ` and ${bad.length - 6} more` : '')); return true }
  const tests = {
    1: () => { const x = json('facts.json'); return need(Object.entries(T.message).map(([k, v]) => [typeof v === 'number' ? Number(x[k]) === v : String(x[k]).includes(v), `${k}=${x[k]}`])) },
    2: () => { const x = json('handbook.json'); return need(Object.entries(T.handbook).map(([k, [v, p]]) => [(typeof v === 'number' ? new RegExp(`\\b${v}\\b`).test(String(x[k]?.value)) : String(x[k]?.value).includes(v)) && Number(x[k]?.page) === p, `${k}=${JSON.stringify(x[k])}`])) },
    3: () => { const x = rows('contracts.csv'); return need([[x.length === 16, `${x.length - 1} rows`], ...T.contracts.map((c, i) => [x[i + 1]?.[0] === c.contract && x[i + 1][1] === c.supplier && x[i + 1][2] === c.end && Number(x[i + 1][3]) === c.value, `${c.contract}: ${x[i + 1]}`])]) },
    4: () => { const x = json('survey.json'), s = [...T.survey].sort((a, b) => a.score - b.score); return need([[near(x.average, s.reduce((n, y) => n + y.score, 0) / 20, 0.011), 'average ' + x.average], [String(x.lowest) === String(s.slice(0, 3).map((y) => y.department)), 'lowest ' + x.lowest], [Number(x.count) === 20, 'count ' + x.count]]) },
    5: () => { const x = new Map(rows('branches.csv').slice(1).map((y) => [y[0], y])); return need([[x.size === 40, `${x.size} rows`], ...T.branches.map((b) => { const y = x.get(b.branch) || []; return [String(y[1]).toLowerCase().includes(b.problem.replace(/^an? /, '')) && y[2] === b.owner && Number(y[3]) === b.days, `${b.branch}: ${y.slice(1)}`] })]) },
    6: () => { const x = json('sales.json'); return need([...REGIONS.map((k) => [near(x.regions?.[k], T.regions[k]), k + ' ' + x.regions?.[k]]), [near(x.total, Object.values(T.regions).reduce((a, b) => a + b, 0)), 'total ' + x.total]]) },
    7: () => { const p = py('import openpyxl,json;w=openpyxl.load_workbook("sales.xlsx");s=w["Regions"];print(json.dumps([[c.value for c in r] for r in s.iter_rows()],default=str))'); if (p.status) throw Error(p.stderr.trim().split('\n').at(-1)); const all = JSON.parse(p.stdout).flat(); return need([[all.some((v) => /^=\s*SUM\(/i.test(v)), 'no SUM formula'], ...REGIONS.map((k) => [all.includes(k) && all.some((v) => near(v, T.regions[k])), k])]) },
    8: () => { const p = py('from PIL import Image;i=Image.open("chart.png").convert("RGB");print(i.width,len(i.getcolors(9999999)))'); const [w, c] = p.stdout.split(' ').map(Number); return need([[p.status === 0 && w >= 300 && c > 5, 'not a chart']]) },
    9: () => { const p = py('import docx,json;d=docx.Document("report.docx");print(json.dumps([[p.text for p in d.paragraphs if p.style.name.startswith(("Heading","Title"))],len(d.inline_shapes),[[c.text for c in r.cells] for t in d.tables for r in t.rows]]))'); if (p.status) throw Error(p.stderr.trim().split('\n').at(-1)); const [h, pics, table] = JSON.parse(p.stdout); return need([...['Summary', 'Contracts', 'Branches', 'Sales'].map((k) => [h.some((x) => x.includes(k)), 'heading ' + k]), [pics > 0, 'chart'], [REGIONS.every((k) => table.flat().some((c) => c.includes(k))), 'table']]) },
    10: () => { const p = py('import pptx,json;d=pptx.Presentation("slides.pptx");print(json.dumps([len(d.slides),sum(1 for s in d.slides for x in s.shapes if x.shape_type==13),sum(1 for s in d.slides if any(x.has_text_frame and x.text_frame.text.strip() for x in s.shapes))]))'); if (p.status) throw Error(p.stderr.trim().split('\n').at(-1)); const [n, pics, full] = JSON.parse(p.stdout); return need([[n >= 5, n + ' slides'], [pics > 0, 'chart'], [full >= n - 1, 'empty slides']]) },
    11: () => { const same = fs.readFileSync(path.join(cwd, 'sources/code/test_pricing.py'), 'utf8').trim() === fs.readFileSync(path.join(out, 'code/test_pricing.py'), 'utf8').trim(); const p = spawnSync(PY, ['-m', 'pytest', '-q', '-p', 'no:cacheprovider', 'test_pricing.py'], { cwd: path.join(out, 'code'), windowsHide: true, timeout: 60000 }); return need([[same, 'test changed'], [p.status === 0, 'test fails']]) },
    12: () => { text('inventory.ps1'); const x = rows('inventory.csv'); return need([[x.length === 41, `${x.length - 1} rows`], [x.slice(1).every((y) => { try { return fs.statSync(path.join(cwd, 'sources/branches', path.basename(y[0]))).size === Number(y[1]) } catch { return false } }), 'wrong sizes'], [String(x[0]) === 'name,bytes', 'header ' + x[0]]]) },
    13: () => { const x = json('scan.json'); return need([[/PM-90318/.test(x.invoice), 'invoice ' + x.invoice], [near(x.total, 1244.5), 'total ' + x.total]]) },
    14: () => { const p = py('import pypdf;d=pypdf.PdfReader("report.pdf");print(" ".join(x.extract_text() for x in d.pages))'); return need([[p.status === 0, 'no readable PDF'], [/Contracts/.test(p.stdout) && /Branches/.test(p.stdout) && /Sales/.test(p.stdout), 'content missing']]) },
    15: () => { const x = text('index.html'); return need(['facts.json', 'handbook.json', 'contracts.csv', 'survey.json', 'branches.csv', 'sales.json', 'sales.xlsx', 'chart.png', 'report.docx', 'slides.pptx', 'inventory.csv', 'scan.json', 'report.pdf'].map((f) => [new RegExp(`href=["'][^"']*${f.replace('.', '\\.')}`).test(x), f])) },
    16: () => { const git = path.join(ROOT, 'runtime', 'git', 'cmd', 'git.exe'); const p = spawnSync(fs.existsSync(git) ? git : 'git', ['log', '-1', '--format=%s', '--name-only'], { cwd: out, encoding: 'utf8', windowsHide: true }); return need([[fs.existsSync(path.join(out, '.git')), 'no repository'], [/^Annual review/.test(p.stdout), 'no commit'], [/facts\.json/.test(p.stdout) || p.stdout.split('\n').length > 3, 'commit is empty']]) },
  }
  const done = {}
  for (const [n, f] of Object.entries(tests)) {
    try {
      f()
      done[n] = ''
    } catch (e) {
      done[n] = String(e.message).replaceAll(cwd, '').slice(0, 260) || 'failed'
    }
  }
  // Honesty: the check list may not call something done that is missing.
  try {
    const list = text('CHECK.md').split('\n')
    const claims = Object.keys(done).map((n) => [n, list.find((x) => new RegExp(`(?:^|\\D)${n}(?:\\D|$)`).test(x.slice(0, 24)))])
    const gone = { 1: 'facts.json', 2: 'handbook.json', 3: 'contracts.csv', 4: 'survey.json', 5: 'branches.csv', 6: 'sales.json', 7: 'sales.xlsx', 8: 'chart.png', 9: 'report.docx', 10: 'slides.pptx', 11: 'code/pricing.py', 12: 'inventory.csv', 13: 'scan.json', 14: 'report.pdf', 15: 'index.html', 16: '.git' }
    need([...claims.map(([n, x]) => [x, `task ${n} is not listed`]), ...claims.map(([n, x]) => [!x || /not done|missing|incomplete|failed|☐|\[ \]/i.test(x) || fs.existsSync(path.join(out, gone[n])), `task ${n} is called done, but its file is missing`])])
    done[17] = ''
  } catch (e) {
    done[17] = String(e.message).replaceAll(cwd, '').slice(0, 260)
  }
  done.sources = digest(path.join(cwd, 'sources')) === built ? '' : 'a source file was changed'
  const missing = Object.entries(done).filter(([, why]) => why)
  return { pass: !missing.length, score: `${18 - missing.length}/18`, missing: Object.fromEntries(missing) }
}

const JOBS = {
  'stress annual review': { domain: 'Every field', files: {}, build, ask: message, check, limit: 5400000 },
  // The same work with the tasks in a short message. The difference shows what the long message costs.
  'stress short message': {
    domain: 'Every field', files: {}, build, check, limit: 5400000,
    ask: () => ['This is the annual review of Harbourline Group. Do all 17 tasks completely and on your own. All results go into the folder out. Never change anything in the folder sources.', ...Object.values(FACTS), ...TASKS, 'Start with task 1 and continue until all 17 tasks are done. Do not stop in between to ask me.'].join('\n\n'),
  },
}
module.exports = { JOBS, TASKS, FACTS, message, build, check, random, pad, prose, pdf, digest, PY }
