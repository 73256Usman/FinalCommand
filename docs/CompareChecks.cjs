'use strict'
// Two versions of a file: what differs in their words or cells. The files are made here, the tool is called as the model calls it, and every
// difference that was put in has to be told, and nothing else.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawnSync } = require('node:child_process')
const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-compare-'))), root = path.join(__dirname, '..')
process.env.DSH_HOME = path.join(temp, 'home')
process.env.FC_KEEP = path.join(process.env.DSH_HOME, 'temp', 'undo', 'commands')
fs.mkdirSync(process.env.FC_KEEP, { recursive: true })
// Nothing in the temp folder is kept, so that has to be another one than the folder of the work.
process.env.TEMP = process.env.TMP = path.join(process.env.DSH_HOME, 'temp')
// Elsewhere the packages come with the Python on the PATH.
process.env.PYTHONPATH = process.platform === 'win32' ? ['research', 'science'].map((x) => path.join(root, 'runtime', x)).join(';') : path.join(root, 'runtime', 'python')
const app = (n) => require('../app/' + n), { docAnalytics, meant, output, pair } = app('pro-workbench.cjs')
let count = 0
const failed = [], check = (ok, what, got) => { count++; if (!ok) failed.push(what + (got === undefined ? '' : ': ' + JSON.stringify(got)?.slice(0, 900))) }
const dir = path.join(temp, 'work'), at = (f) => path.join(dir, f), has = (f) => fs.existsSync(at(f)), text = (f, s) => fs.writeFileSync(at(f), s)
fs.mkdirSync(dir)
const MAKE = String.raw`import sys,re,zipfile,random,datetime
import openpyxl,docx
from fpdf import FPDF
d=sys.argv[1]+'/'
def book(name,sheets,shown=None):
    wb=openpyxl.Workbook(); wb.remove(wb.active)
    for t,rows in sheets.items():
        ws=wb.create_sheet(t)
        for r in rows: ws.append(r)
    wb.save(d+name)
    if shown:
        # What Excel worked out stands beside each formula.
        z=zipfile.ZipFile(d+name); parts={n:z.read(n) for n in z.namelist()}; z.close(); x=parts['xl/worksheets/sheet1.xml'].decode()
        for c,v in shown.items():
            x,n=re.subn(r'(<c r="%s"[^>]*><f>[^<]*</f>)<v ?/?>(?:</v>)?'%c,r'\g<1><v>%s</v>'%v,x); assert n==1,c
        parts['xl/worksheets/sheet1.xml']=x.encode()
        with zipfile.ZipFile(d+name,'w') as o:
            for n,b in parts.items(): o.writestr(n,b)
A=[['Rate',0.19],[],['Item','Net','Gross'],['Desk',100,'=B4*(1+$B$1)'],['Chair',50,'=B5*(1+$B$1)'],['Total','=SUM(B4:B5)','=SUM(C4:C5)']]
B=[['Offer 7'],['Rate',0.19],[],['Item','Net','Gross'],['Desk',100,'=B5*(1+$B$2)'],['Lamp',10,'=B6*(1+$B$2)'],['Chair',50,59.5],['Total','=SUM(B5:B7)','=SUM(C5:C7)']]
book('offer1.xlsx',{'Offer':A,'Notes':[['x','y'],[1,2]],'Old':[['gone']]},{'C4':119,'C5':59.5,'B6':150,'C6':178.5})
book('offer2.xlsx',{'Offer':B,'Notes':[['x','y'],[1,2]],'New':[['a'],['b']]},{'C5':119,'C6':11.9,'B8':160,'C8':190.4})
book('same.xlsx',{'Offer':A,'Notes':[['x','y'],[1,2]],'Old':[['gone']]},{'C4':119,'C5':59.5,'B6':150,'C6':178.5})
book('raw1.xlsx',{'S':[['a',1,'=B1*2']]}); book('raw2.xlsx',{'S':[['a',1,'=B1*3']]}); book('raw3.xlsx',{'S':[['a',1,2]]})
book('name1.xlsx',{'Plan':A[2:5],'Rest':[['r',1]]}); book('name2.xlsx',{'Plan 2027':A[2:5],'Rest':[['r',1]]})
r=random.Random(4); big=[['Number','City','State','Sum']]+[[f'C-{i}',r.choice(['Oslo','Bergen']),r.choice(['open','paid']),r.randint(1,99)] for i in range(3000)]
book('list1.xlsx',{'L':big}); more=[big[0]]+sorted(big[1:],key=lambda x:(x[3],x[0])); more=[list(x) for x in more]
for x in more:
    if x[0]=='C-77': x[3]=1000
more=[x for x in more if x[0]!='C-5']+[['C-9000','Oslo','open',5]]
book('list2.xlsx',{'L':more})
book('wide1.xlsx',{'W':[['Name','Age','City'],['Ann',30,'Oslo'],['Bob',41,'Rome']]}); book('wide2.xlsx',{'W':[['Name','Phone','Age','City'],['Ann',77,30,'Oslo'],['Bob',88,42,'Rome']]})
book('kind1.xlsx',{'K':[['d',datetime.date(2026,5,1),True,1.10,'1']]}); book('kind2.xlsx',{'K':[['d',datetime.date(2026,6,1),False,1.1,'1 ']]})
P=['Rental contract','The rent is 900 euros per month and is due on the first day of each month.','The tenant may keep one cat in the flat.','Notice has to be given three months before the end.','He said "yes" and left.']
Q=['Rental contract','Notice has to be given three months before the end.','The rent is 950 euros per month and is due on the third day of each month.','Smoking is not allowed on the balcony.','He said \u201cyes\u201d and left.']
def doc(n,ps,fee,bold=False):
    x=docx.Document()
    for p in ps: x.add_paragraph().add_run(p).bold=bold
    t=x.add_table(1,2); t.cell(0,0).text='Fee'; t.cell(0,1).text=fee; x.save(d+n)
doc('lease1.docx',P,'100'); doc('lease2.docx',Q,'120'); doc('bold.docx',P,'100',True)
T=['The rent is 900 euros per month and is due on the first day of each month. It is paid into the account of the landlord. The deposit is three rents.','The flat has two rooms. The cellar belongs to it.','It ends on 31 December 2026. No other agreement was made.']
def pdf(n,ps,w):
    f=FPDF(); f.set_auto_page_break(False); f.set_font('Helvetica',size=12)
    for k,t in enumerate(ps): f.add_page(); f.cell(0,8,'Company X confidential',new_x='LMARGIN',new_y='NEXT'); f.multi_cell(w,7,t); f.set_y(-20); f.cell(0,8,f'Page {k+1} of {len(ps)}')
    f.output(d+n)
pdf('lease1.pdf',T,120); pdf('narrow.pdf',T,80); pdf('lease2.pdf',[T[0].replace('900','950'),T[1]+' A parking space is part of it.',T[2]],90)
f=FPDF(); f.add_page(); f.output(d+'empty.pdf')`
function make() {
  const script = path.join(temp, 'make.py'), exe = process.platform === 'win32' ? path.join(root, 'runtime', 'python', 'python.exe') : 'python3'
  fs.writeFileSync(script, MAKE)
  const r = spawnSync(exe, [script, dir], { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' }, windowsHide: true })
  if (r.status) throw new Error(r.stderr || String(r.error))
  text('a.csv', 'id;name;age\n1;Ann;30\n2;Bob;41\n3;Cem;22\n'), text('b.csv', 'id;name;age\n1;Ann;31\n3;Cem;22\n4;Dan;9\n'), text('comma.csv', 'id,name,age\r\n1,Ann,30\r\n2,Bob,41\r\n3,Cem,22\r\n')
  text('a.txt', 'one\ntwo\nthree\n\nfour five six\n'), text('b.txt', 'one\nthree\n\nfour 5 six\nseven\n'), text('page.txt', '<script>alert(1)</script>\none & two\n'), text('page2.txt', '<script>alert(2)</script>\none & two\n')
  text('x.bin', Buffer.from([1, 0, 2, 0, 9])), text('y.bin', Buffer.from([1, 0, 3, 0, 9])), text('locked.xlsx', 'no workbook'), text('notes.db', 'x'), text('notes2.db', 'y')
}
const run = (file, other, more = {}) => docAnalytics({ action: 'compare_files', file, other, ...more }, dir)
const list = (r) => (r.differences || []).join('\n')
async function cells() {
  let r = await run('offer1.xlsx', 'offer2.xlsx'), s = list(r)
  check(r.older === 'offer1.xlsx' && r.newer === 'offer2.xlsx' && r.same === false, 'which one is the older one is said', r)
  for (const want of ['Row Offer!1 is new: Offer 7', 'Row Offer!6 is new: Lamp | 10 | 11.9', 'Offer!C7 (was C5), Chair: the formula =B5*(1+$B$1) is now the typed value 59.5', 'Offer!B8 (was B6), Total: 150 -> 160 (the formula is still =SUM(B5:B7))', 'Offer!C8 (was C6), Total: 178.5 -> 190.4 (the formula is still =SUM(C5:C7))', 'The sheet Old with 1 row is gone.', 'The sheet New with 2 rows is new.']) check(s.includes(want), want, r)
  check(r.differences.length === 7 && r.result === '3 changed, 3 added, 1 removed', 'a formula that only moved along with its row is no difference', r)
  r = await run('offer1.xlsx', 'same.xlsx')
  check(r.same === true && !r.differences && /same/.test(r.result), 'the same cells in two files', r)
  r = await run('raw1.xlsx', 'raw2.xlsx')
  check(list(r) === 'C1, a: the formula =B1*2 is now =B1*3' && /never worked out/.test(r.note), 'formulas that nobody has worked out yet', r)
  r = await run('raw1.xlsx', 'raw3.xlsx')
  check(list(r) === 'C1, a: the formula =B1*2, never worked out in the old file, is now the typed value 2', 'a formula without a result that became a typed number', r)
  r = await run('name1.xlsx', 'name2.xlsx')
  check(list(r) === 'The sheet Plan is now called Plan 2027.', 'a sheet with a new name', r)
  r = await run('list1.xlsx', 'list2.xlsx'), s = list(r)
  check(/^D\d+ \(was D79\), C-77: \d+ -> 1000$/m.test(s) && /is gone: C-5 \|/.test(s) && /is new: C-9000 \| Oslo \| open \| 5/.test(s) && r.differences.length === 4 && /rows or paragraphs stand in another place/.test(s), 'a sorted list: the one new value, row and missing row are found', r)
  r = await run('wide1.xlsx', 'wide2.xlsx')
  check(list(r) === 'Column B is new: Phone\nC3 (was B3), Bob: 41 -> 42', 'a column that was put in', r)
  r = await run('kind1.xlsx', 'kind2.xlsx')
  check(list(r) === 'B1, d: 2026-05-01 -> 2026-06-01\nC1, d: TRUE -> FALSE', 'dates, yes and no, and a number written in another way', r)
  r = await run('a.csv', 'b.csv')
  check(list(r) === 'C2, Ann: 30 -> 31\nRow 3 is gone: 2 | Bob | 41\nRow 4 is new: 4 | Dan | 9', 'two CSV files', r)
  r = await run('a.csv', 'comma.csv')
  check(r.same === true, 'another separator is no difference', r)
}
async function words() {
  let r = await run('lease1.docx', 'lease2.docx'), s = list(r)
  check(/moved here from another place\) "900" -> "950"/.test(s) && /"first" -> "third"/.test(s), 'a price that changed in a paragraph that moved', r)
  check(/^Removed: "The tenant may keep one cat in the flat\."$/m.test(s) && /^Added: "Smoking is not allowed on the balcony\."$/m.test(s) && /"100" -> "120" {2}in: "Fee \| \[120\]"/.test(s) && r.differences.length === 5, 'new and missing paragraphs, a cell of a table, and no curly quotes', r)
  r = await run('lease1.docx', 'bold.docx')
  check(r.same === true && /differ in something that is not compared/.test(r.result), 'only the look is different', r)
  r = await run('lease1.pdf', 'lease2.pdf')
  check(/^Page 1: "900" -> "950"/m.test(list(r)) && /^Page 2: added: "A parking space is part of it\."$/m.test(list(r)) && r.differences.length === 2, 'two PDFs whose lines end in other places', r)
  r = await run('lease1.pdf', 'narrow.pdf')
  check(r.same === true, 'lines that only break in other places', r)
  r = await run('a.txt', 'b.txt')
  check(list(r) === 'Line 2: removed: "two"\nLine 4: "five" -> "5"  in: "four [5] six"\nLine 5: added: "seven"', 'plain text by its lines', r)
  fs.copyFileSync(at('a.txt'), at('copy.txt'))
  r = await run('a.txt', 'copy.txt')
  check(r.same === true && /byte by byte/.test(r.result), 'a copy', r)
  r = await run('a.csv', 'lease1.docx')
  check(r.same === false && /not by cell/.test(r.note), 'a table and a text', r)
}
async function pages() {
  let r = await run('offer1.xlsx', 'offer2.xlsx', { outputPath: 'both.html' }), s = has('both.html') ? fs.readFileSync(at('both.html'), 'utf8') : ''
  check(path.resolve(r.created || '') === at('both.html') && /<del>178\.5<\/del>/.test(s) && /<ins>190\.4<\/ins>/.test(s) && /<h2>New<\/h2>/.test(s) && !/<h2>Notes<\/h2>/.test(s), 'a page with both sides, without the sheet that is the same', r)
  r = await run('list1.xlsx', 'same.xlsx', { outputPath: 'x.docx' })
  check(/end in \.html/.test(r.error) && !has('x.docx'), 'a page is no Word file', r)
  await run('page.txt', 'page2.txt', { outputPath: 'safe.html' })
  s = fs.readFileSync(at('safe.html'), 'utf8')
  check(!/<script/i.test(s) && s.includes('&lt;script') && s.includes('one &amp; two') && !/https?:\/\//.test(s), 'what stands in a file is only shown and never runs', s.slice(-600))
  r = await run('lease1.docx', 'bold.docx', { outputPath: 'none.html' })
  check(!r.created && !has('none.html') && /no page was made/.test(r.result), 'nothing differs, so there is no page', r)
  r = await run('a.txt', 'b.txt', { outputPath: 'both.html' })
  check(/undo_file/.test(r.replaced), 'a page that was there is replaced and kept', r)
}
async function wrong() {
  for (const [a, b, want] of [['a.txt', 'gone.txt', /not found/i], ['a.txt', 'a.txt', /same file/], ['a.txt', '', /needs two files/], ['x.bin', 'y.bin', /no text/], ['offer1.xlsx', 'locked.xlsx', /could not be opened/], ['notes.db', 'notes2.db', /sql_query/], ['lease1.pdf', 'empty.pdf', /no text/]]) {
    const r = await run(a, b)
    check(want.test(r.error) && !r.differences, `${a} and ${b || 'nothing'}`, r)
  }
  const r = await docAnalytics({ action: 'compare_files', file: 'a.txt|b.txt|page.txt' }, dir)
  check(/one pair after the other/.test(r.error), 'three files', r)
}
async function names() {
  for (const [a, want] of [[{ action: 'compare', file: 'a.txt', other: 'b.txt' }, 'a.txt,b.txt'], [{ action: 'diff', files: ['a.txt', 'b.txt'] }, 'a.txt,b.txt'], [{ action: 'compare_files', file: 'a.txt|b.txt' }, 'a.txt,b.txt'], [{ action: 'compare_files', files: '["a.txt", "b.txt"]' }, 'a.txt,b.txt'], [{ action: 'compare_documents', old_file: 'a.txt', new_file: 'b.txt' }, 'a.txt,b.txt'], [{ action: 'compare_files', file1: 'a.txt', file2: 'b.txt' }, 'a.txt,b.txt']]) {
    check(meant(a) === 'compare_files' && pair(a).join() === want, 'what a call means ' + JSON.stringify(a), [meant(a), pair(a)])
    const r = await docAnalytics(a, dir)
    check(r.older === 'a.txt' && r.newer === 'b.txt' && r.differences?.length === 3, 'and it runs ' + JSON.stringify(a), r)
  }
  check(output({ action: 'compare_files', file: 'a.txt', other: 'b.txt', path: 'c' }) === '' && output({ action: 'compare_files', file: 'a.txt', other: 'b.txt', outputPath: 'c.html' }) === 'c.html', 'where the page goes')
  const ask = app('ask-words.cjs').words('doc_analytics', { action: 'compare_files', file: 'a.txt', other: 'b.txt' })
  check(ask[0] === 'Compare these two files?' && /With: b\.txt/.test(ask[1]), 'the question says what is done', ask)
  const { intent } = app('work-connectors.cjs')
  for (const s of ['What changed between old.docx and new.docx?', 'Compare offer_v1.pdf with offer_v2.pdf', 'Which cells differ between a.xlsx and b.xlsx?']) check(!intent(s).fileTool && !intent(s).select, 'no reader is forced on: ' + s, intent(s).select)
  const { GROUPS } = app('tool-groups.cjs')
  for (const s of ['compare these two files', 'what is the difference between old.txt and new.txt', 'what changed between the two versions']) check(GROUPS.documents.words.test(s), 'a small device gets the tool for: ' + s)
  for (const s of ['compare the prices of these two phones', 'write a poem about the sea']) check(!GROUPS.documents.words.test(s), 'and not for: ' + s)
}
// A page that was there before the chat is not replaced by a comparison.
function kept() {
  process.env.FINALCOMMAND_KEY = 'x'
  const gate = (outputPath) => app('file-access.cjs').gate({ get: () => ({ current: () => 'full-files' }) }, { name: 'doc_analytics', arguments: { action: 'compare_files', file: 'a.txt', other: 'b.txt', outputPath }, agent: { session: { id: 'compare-chat', header: { cwd: dir, createdAt: Date.now() + 5000 } } } }, { kind: 'allow' })
  const r = gate('both.html')
  check(r.kind === 'deny' && /both_2\.html/.test(r.reason) && gate('fresh.html').kind === 'allow', 'an older page keeps its place', r)
}
// Auto and Ask know folders as Windows writes them.
function asking() {
  if (process.platform !== 'win32' && !process.env.FC_CHECK_ASKING) return console.log('CompareChecks: the questions of Ask and Auto are checked on Windows only')
  const auto = app('auto-mode.cjs'), calm = app('harmless.cjs'), up = '..' + path.sep, a = { action: 'compare_files', file: 'a.txt', other: 'b.txt' }
  const runs = (more) => auto.fine('doc_analytics', { ...a, ...more }, dir, 'chat'), quiet = (more) => calm.quiet('doc_analytics', { ...a, ...more }, dir)
  check(quiet({}) && runs({}) && runs({ outputPath: 'new.html' }) && !quiet({ outputPath: 'new.html' }), 'two files of the project are compared without a question, and Ask asks before a page is written')
  for (const more of [{ other: up + 'b.txt' }, { file: up + 'a.txt' }, { other: '.env' }, { newer: up + 'b.txt' }, { file: 'a.txt|' + up + 'b.txt' }]) check(!quiet(more) && !runs(more), 'asked first: ' + JSON.stringify(more))
  for (const more of [{ outputPath: up + 'x.html' }, { outputPath: 'x.ps1' }, { output: 'x.html' }]) check(!quiet(more) && !runs(more), 'asked first: ' + JSON.stringify(more))
}
;(async () => {
  make()
  await cells(), await words(), await pages(), await wrong(), await names()
  kept()
  asking()
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  console.log(failed.length ? `CompareChecks: ${failed.length} of ${count} failed\n- ${failed.join('\n- ')}` : `CompareChecks: ${count} passed`)
  process.exitCode = failed.length ? 1 : 0
})()
