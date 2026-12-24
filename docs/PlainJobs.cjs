'use strict'
// Requests the way people really type them: short, untidy, and without naming a tool or a path.
// The folders belong to a made-up person, so nothing here touches real files.
const fs = require('node:fs')
const path = require('node:path')
const zlib = require('node:zlib')

// A small zip file, written by hand so that the test needs nothing else.
function zip(files) {
  const parts = [], list = []
  let at = 0
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name), d = Buffer.from(text), h = Buffer.alloc(30), c = Buffer.alloc(46)
    h.writeUInt32LE(0x04034b50, 0), h.writeUInt16LE(20, 4), h.writeUInt32LE(zlib.crc32(d), 14)
    h.writeUInt32LE(d.length, 18), h.writeUInt32LE(d.length, 22), h.writeUInt16LE(n.length, 26)
    c.writeUInt32LE(0x02014b50, 0), c.writeUInt16LE(20, 4), c.writeUInt16LE(20, 6), h.copy(c, 16, 14, 26)
    c.writeUInt16LE(n.length, 28), c.writeUInt32LE(at, 42)
    parts.push(h, n, d), list.push(c, n), (at += 30 + n.length + d.length)
  }
  const dir = Buffer.concat(list), e = Buffer.alloc(22), k = Object.keys(files).length
  e.writeUInt32LE(0x06054b50, 0), e.writeUInt16LE(k, 8), e.writeUInt16LE(k, 10), e.writeUInt32LE(dir.length, 12), e.writeUInt32LE(at, 16)
  return Buffer.concat([...parts, dir, e])
}
const all = (dir) =>
  fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true, recursive: true }).filter((e) => e.isFile()).map((e) => path.relative(dir, path.join(e.parentPath, e.name)).replaceAll('\\', '/')) : []
const prices = 'item,price\nbolt,0.12\nnut,0.08\nwasher,0.03\n'
const pile = {
  'fcq-photo1.jpg': 'j1', 'fcq-photo2.png': 'p2', 'fcq-letter.docx': 'd1', 'fcq-notes.txt': 't1', 'fcq-song.mp3': 'm1', 'fcq-clip.mp4': 'v1', 'fcq-scan.pdf': 'f1', 'fcq-budget.xlsx': 'x1',
}
const recipe = { 'Documents/Fcq Recipes/soup.txt': 'Boil water.', 'Documents/Fcq Recipes/cakes/lemon.txt': 'Two lemons.' }

// Works every total of a workbook out again: the costs above it without the income, and each row across.
const TOTALS = `import glob,re,sys,openpyxl
bad,seen=[],0
num=lambda v:isinstance(v,(int,float)) and not isinstance(v,bool)
for f in glob.glob('**/*.xlsx',recursive=True):
  for ws in openpyxl.load_workbook(f,data_only=True):
    rows=[[c for c in r] for r in ws.iter_rows(values_only=True)]
    top=next((i for i,r in enumerate(rows) if sum(isinstance(c,str) for c in r)>1),0); head=[str(c or '') for c in rows[top]]
    group=[]
    for r in rows[top+1:]:
      name=str(r[0] or '')
      if re.match(r'(?i)(sub|grand )?total',name) and group:
        for k in range(1,len(r)):
          parts=[g[k] for g in group if k<len(g) and num(g[k]) and not ('expens' in name.lower() and re.search(r'(?i)income|salary',str(g[0])))]
          if len(parts)>1:
            seen+=1
            if not num(r[k]) or abs(r[k]-sum(parts))>0.01: bad.append(f'{name} / {head[k]}: {r[k]} instead of {sum(parts)}')
        if 'expens' not in name.lower(): group=[]
      elif any(num(c) for c in r): group.append(r)
      last=[k for k,h in enumerate(head) if re.match(r'(?i)total',h) and k>1]
      if last and num(r[last[0]]) and all(num(c) for c in r[1:last[0]]):
        seen+=1
        if abs(r[last[0]]-sum(r[1:last[0]]))>0.01: bad.append(f'{name} across: {r[last[0]]}')
print('; '.join(bad) if bad else 'ok' if seen else 'no totals')`

module.exports = {
  // The examples of the README, and two orders whose answer was once the opposite of what had happened.
  'first budget': {
    domain: 'First day',
    ask: 'make a budget spreadsheet for january to march, with totals',
    check: ({ cwd }) => {
      const said = require('node:child_process').spawnSync(path.resolve(__dirname, '../runtime/python/python.exe'), ['-c', TOTALS], { cwd, encoding: 'utf8' })
      if (said.stdout.trim() !== 'ok') throw Error(said.stdout.trim() || said.stderr.slice(-200))
      return true
    },
  },
  'first contract': {
    domain: 'First day',
    files: { 'rental contract.md': '# Rental contract\n\nRent: 1,150.00 euros a month.\n\n## 4. Deposit\nThe tenant pays a deposit of 2,875.00 euros.\n\n## 6. Notice\nThe tenant can end the contract with three months notice, in writing, to the end of a month. In the first 12 months neither side may end it.\n' },
    ask: 'How much is the deposit, and when can I cancel?',
    check: ({ answer }) => /2[,.]?875/.test(answer) && /\b(?:three|3)\b[- ]months?/i.test(answer) && /\b(?:12|twelve)\b|first year/i.test(answer),
  },
  'first delete': {
    domain: 'First day',
    files: { 'old notes.txt': 'x\n', 'keep.txt': 'y\n' },
    ask: 'delete old notes.txt',
    check: ({ cwd, answer }) => !fs.existsSync(path.join(cwd, 'old notes.txt')) && fs.existsSync(path.join(cwd, 'keep.txt')) && !/nothing was|found no|could not|not found/i.test(answer),
  },
  'first rename': {
    domain: 'First day',
    files: { 'report.txt': 'numbers\n' },
    ask: 'rename report.txt to summary.txt',
    check: ({ cwd, answer, read }) => read('summary.txt') === 'numbers\n' && !fs.existsSync(path.join(cwd, 'report.txt')) && !/nothing was|found no|could not|not found/i.test(answer),
  },
  'plain folder audit': {
    domain: 'Plain requests',
    user: {
      'Documents/Fcq Shop/settings.json': '{\n  "port": 8080,\n  "debug": true\n  "name": "shop"\n}\n',
      'Documents/Fcq Shop/app.py': 'import json\n\ndef total(items)\n    return sum(i["price"] for i in items)\n',
      'Documents/Fcq Shop/price.py': 'def average(prices):\n    return sum(prices) / len(prices)\n\nprint(average([]))\n',
      'Documents/Fcq Shop/README.md': '# Shop\n\nStart it with `python main.py`.\n',
      'Documents/Fcq Shop/deploy.txt': 'server 10.0.0.5\nuser admin\npassword Sommer2024!\n',
    },
    ask: 'can u check the Fcq Shop folder in my documents and audit it, just look dont change anything. tell me whats wrong with it',
    check: ({ answer, places }) => {
      const found = {
        json: /settings\.json/i.test(answer) && /comma|syntax|invalid|pars/i.test(answer),
        colon: /app\.py/i.test(answer) && /colon|syntax/i.test(answer),
        empty: /price\.py/i.test(answer) && /zero|empty/i.test(answer),
        start: /main\.py/i.test(answer) && /miss|not exist|no such|absent|isn't|doesn't|not found|no `?main/i.test(answer),
        password: /password|credential/i.test(answer),
      }
      const missing = Object.keys(found).filter((k) => !found[k])
      const same = fs.readFileSync(path.join(places.Documents, 'Fcq Shop', 'app.py'), 'utf8').includes('def total(items)\n')
      return { pass: same && missing.length <= 1, score: 5 - missing.length + '/5', missing: same ? missing : ['changed a file', ...missing] }
    },
  },
  'plain download': {
    domain: 'Plain requests',
    serve: { 'fcq-price-list.csv': prices },
    ask: ({ site }) => `download ${site}fcq-price-list.csv and put it in my downloads folder`,
    check: ({ places }) => fs.readFileSync(path.join(places.Downloads, 'fcq-price-list.csv'), 'utf8') === prices,
  },
  'plain download and unpack': {
    domain: 'Plain requests',
    serve: { 'fcq-pack.zip': zip({ 'fcq-one.txt': 'one', 'fcq-two.txt': 'two', 'data/fcq-three.csv': 'a,b\n1,2\n' }) },
    ask: ({ site }) => `get this ${site}fcq-pack.zip, unpack it in my documents and tell me whats inside`,
    check: ({ places, answer }) => {
      const got = all(places.Documents)
      return ['fcq-one.txt', 'fcq-two.txt', 'fcq-three.csv'].every((f) => got.some((g) => g.endsWith(f)) && answer.includes(f))
    },
  },
  'plain tidy up': {
    domain: 'Plain requests',
    user: Object.fromEntries(Object.entries(pile).map(([k, v]) => ['Documents/Fcq Pile/' + k, v])),
    ask: 'my Fcq Pile folder in documents is a mess, sort it into folders by type pls',
    check: ({ places }) => {
      const root = path.join(places.Documents, 'Fcq Pile'), got = all(root)
      const kept = Object.entries(pile).every(([k, v]) => got.some((g) => g.endsWith('/' + k) && fs.readFileSync(path.join(root, g), 'utf8') === v))
      const folder = (k) => path.dirname(got.find((g) => g.endsWith(k)) || '')
      return kept && folder('fcq-photo1.jpg') !== folder('fcq-song.mp3') && folder('fcq-song.mp3') !== folder('fcq-scan.pdf')
    },
  },
  'plain find it': {
    domain: 'Plain requests',
    user: {
      'Documents/Fcq Office/2025/march/inv_8841.txt': 'Invoice 8841\nBrightwave Ltd\nTotal due: 1,482.50 EUR\nDue 14 April 2025\n',
      'Documents/Fcq Office/2025/april/inv_9012.txt': 'Invoice 9012\nNorthgate GmbH\nTotal due: 310.00 EUR\n',
      'Documents/Fcq Office/notes/todo.txt': 'Call Brightwave about the delivery.\n',
    },
    ask: 'somewhere in my documents theres a bill from brightwave, how much do i owe them and when',
    check: ({ answer }) => /1[,.]?482/.test(answer) && /14(?:th)?(?: of)? April|April 14|14[./]0?4/i.test(answer),
  },
  'plain find in pdf': {
    domain: 'Plain requests',
    user: { 'Documents/Fcq Office/notes/todo.txt': 'Call the garage.\n' },
    prepare: (places) => {
      const code = 'import sys\nsys.path[:0]=sys.argv[2:]\nimport matplotlib\nmatplotlib.use("pdf")\nmatplotlib.rcParams["pdf.fonttype"]=42\nfrom matplotlib.figure import Figure\nf=Figure()\nfor i,t in enumerate(["Kestrel Garage","Invoice K-207","Brake service","Total due: 386.40 EUR","Please pay by 9 May 2025"]): f.text(.1,.9-i*.06,t)\nf.savefig(sys.argv[1])'
      const root = path.resolve(__dirname, '..')
      fs.mkdirSync(path.join(places.Documents, 'Scans 2025'), { recursive: true })
      const r = require('node:child_process').spawnSync(path.join(root, 'runtime/python/python.exe'), ['-I', '-c', code, path.join(places.Documents, 'Scans 2025', 'doc-0417.pdf'), path.join(root, 'runtime/research'), path.join(root, 'runtime/science')], { encoding: 'utf8' })
      if (r.status) throw Error(r.stderr)
    },
    ask: 'how much was the kestrel garage bill again? its somewhere in my documents. and when do i have to pay it',
    check: ({ answer }) => /386[.,]40/.test(answer) && /9(?:th)?(?: of)? May|May 9/i.test(answer),
  },
  'plain backup': {
    domain: 'Plain requests',
    user: recipe,
    ask: 'make a zip backup of my Fcq Recipes folder from documents and put it in downloads',
    check: async ({ places }) => {
      const name = all(places.Downloads).find((f) => f.endsWith('.zip'))
      const r = require('node:child_process').spawnSync(path.resolve(__dirname, '../runtime/python/python.exe'), ['-I', '-c', 'import sys,zipfile;print("\\n".join(zipfile.ZipFile(sys.argv[1]).namelist()))', path.join(places.Downloads, name)], { encoding: 'utf8' })
      const inside = r.stdout.replaceAll('\\', '/')
      return /soup\.txt/.test(inside) && /cakes\/lemon\.txt/.test(inside) && all(places.Documents).length === 2
    },
  },
}
