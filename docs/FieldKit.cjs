'use strict'
// Small helpers for the hard jobs of each field. See FieldJobs.cjs.
const { spawnSync } = require('node:child_process')
const { PY } = require('./StressJobs.cjs')
const SEED = Number(process.env.FC_FIELD_SEED) || 4711
const cents = (n) => Math.round((n + Number.EPSILON * Math.sign(n)) * 100 + (n > 0 ? 1e-7 : -1e-7)) / 100
const sum = (list) => list.reduce((a, b) => a + b, 0)
const close = (a, b, e = 0.0101) => a !== undefined && a !== null && a !== '' && Math.abs(Number(String(a).replace(/,/g, '')) - b) <= e
const need = (list) => { const bad = list.filter(([ok]) => !ok).map(([, name]) => name); if (bad.length) throw Error(bad.slice(0, 4).join('; ') + (bad.length > 4 ? ` and ${bad.length - 4} more` : '')) }
// "4,096.5" and "4 096,50" as plain numbers, for looking up a value in a text.
const digits = (s) => String(s).replace(/(?<=\d)[,\u00a0\u202f ](?=\d{3}(?!\d))/g, '')
const run = (code, input, ...args) => { const p = spawnSync(PY, ['-I', '-c', 'import json,sys\n' + code, ...args], { input, encoding: 'utf8', timeout: 90000, windowsHide: true, maxBuffer: 1 << 28, env: { ...process.env, PYTHONIOENCODING: 'utf8', PYTHONDONTWRITEBYTECODE: '1' } }); if (p.status) throw Error((p.stderr || 'timeout').trim().split('\n').at(-1)); return p.stdout.trim() ? JSON.parse(p.stdout) : null }
const KINDS = {
  table: 'import csv\nprint(json.dumps([[c.strip() for c in r] for r in csv.reader(open(sys.argv[1],encoding="utf-8-sig",newline="")) if r]))',
  // Works out every formula of a workbook, without Excel. Only what such models need.
  calc: `
import openpyxl,re,math
b=openpyxl.load_workbook(sys.argv[1]);done={}
def cell(s,a):
    a=a.replace("$","");k=(s,a)
    if k in done: return done[k]
    done[k]=0;v=b[s][a].value
    if isinstance(v,str) and v.startswith("="): v=ev(s,v[1:])
    done[k]=v;return v
def area(s,x):
    if ":" not in x: return cell(s,x)
    return [cell(s,c.coordinate) for r in b[s][x.replace("$","")] for c in r]
def flat(a):
    for x in a:
        if isinstance(x,(list,tuple)): yield from flat(x)
        elif isinstance(x,(int,float)): yield x
F={"SUM":lambda *a:sum(flat(a)),"AVERAGE":lambda *a:sum(flat(a))/len(list(flat(a))),"MAX":lambda *a:max(flat(a)),"MIN":lambda *a:min(flat(a)),"ROUND":lambda x,n=0:round(x,int(n)),"ABS":abs,"SQRT":math.sqrt,"PI":lambda:math.pi,"EXP":math.exp,"POWER":lambda a,c:a**c,"SUMPRODUCT":lambda a,c:sum(x*y for x,y in zip(flat(a),flat(c))),"NPV":lambda r,*a:sum(x/(1+r)**(i+1) for i,x in enumerate(flat(a))),"IF":lambda c,a,d=0:a if c else d}
def ev(s,e):
    refs=[]
    def ref(m):
        sh=(m[1] or m[2] or s).strip();refs.append(area(sh,m[3]));return f"_r[{len(refs)-1}]"
    e=re.sub(r"(?:'([^']+)'!|([A-Za-z_][\\w.]*)!)?(\\$?[A-Z]{1,3}\\$?\\d+(?::\\$?[A-Z]{1,3}\\$?\\d+)?)(?![\\w(])",ref,e)
    e=re.sub(r"(\\d+(?:\\.\\d+)?)%",r"(\\1/100)",e).replace("^","**").replace("<>","!=")
    return eval(e,{"__builtins__":{},**F},{"_r":[0 if x is None else x for x in refs]})
out=[]
for s in b.worksheets:
    for r in s.iter_rows():
        for c in r:
            if isinstance(c.value,str) and c.value.startswith("="):
                try:
                    v=cell(s.title,c.coordinate)
                    if isinstance(v,(int,float)): out.append(v)
                except Exception: pass
print(json.dumps(out))`,
  word: 'import docx\nd=docx.Document(sys.argv[1]);print(json.dumps([[p.text for p in d.paragraphs if p.style.name.startswith(("Heading","Title"))],"\\n".join([p.text for p in d.paragraphs]+[" | ".join(c.text for c in r.cells) for t in d.tables for r in t.rows]),sum(1 for r in d.part.rels.values() if "image" in r.reltype),len(d.tables)]))',
  book: 'import openpyxl\nprint(json.dumps({s.title:[[c.value for c in r] for r in s.iter_rows()] for s in openpyxl.load_workbook(sys.argv[1]).worksheets},default=str))',
  sheet: 'import openpyxl\nx=json.load(sys.stdin);w=openpyxl.Workbook();w.remove(w.active)\nfor n,rows in x.items():\n  s=w.create_sheet(n)\n  for r in rows: s.append(r)\nw.save(sys.argv[1])',
}
const python = (kind, ...args) => run(KINDS[kind], undefined, ...args)
module.exports = { SEED, cents, sum, close, need, digits, run, python, word: (f) => python('word', f), book: (f) => python('book', f), sheet: (f, name, rows) => run(KINDS.sheet, JSON.stringify(typeof name === 'string' ? { [name]: rows } : name), f) }
