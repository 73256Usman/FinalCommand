'use strict'
// The read tool and the text search on mails, OpenDocument files, e-books, rich text, archives and databases.
// Every file is made here the way real programs write it, encodings included.
const assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const { execFileSync } = require('node:child_process')
const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-kinds-')))
process.env.DSH_HOME = path.join(home, 'home')
const docs = require('../app/document-search.cjs')
let n = 0
const pass = (name) => { n++; console.log('PASS ' + name) }
const MAKE = String.raw`
import base64, io, mailbox, os, sqlite3, sys, zipfile
from email.message import EmailMessage
os.chdir(sys.argv[1])
def mail(subject, body, html=None, attach=None, coded=True):
    m = EmailMessage(); m['From'] = 'Zoë Ångström <zoe@example.org>'; m['To'] = 'office@example.org'; m['Subject'] = subject; m['Date'] = 'Tue, 01 Dec 2026 09:00:00 +0100'
    m.set_content(body, cte='base64' if coded else '7bit')
    if html: m.add_alternative(html, subtype='html')
    if attach: m.add_attachment(attach, maintype='application', subtype='pdf', filename='Rechnung März.pdf')
    return m
open('a.eml','wb').write(bytes(mail('Überweisung für Flat 7', 'The meter shows 4711 kWh.\nGrüße', attach=b'x' * 3000)))
only = EmailMessage(); only['Subject'] = 'Offer'; only.set_content('<html><head><style>p{color:red}</style></head><body><p>Total &euro; 1,250</p><table><tr><td>Desk</td><td>990</td></tr></table></body></html>', subtype='html', cte='quoted-printable')
open('b.eml','wb').write(bytes(only))
open('plain.eml','wb').write(bytes(mail('Plain one', 'The secret word is walnut.', coded=False)))
box = mailbox.mbox('c.mbox')
for i in range(3): box.add(mail(f'Letter {i + 1}', f'Number {i + 100}'))
box.flush(); box.close()
NS = 'xmlns:office="o" xmlns:text="t" xmlns:table="b" xmlns:draw="d"'
def od(name, body):
    with zipfile.ZipFile(name, 'w') as z:
        z.writestr('content.xml', f'<office:document-content {NS}><office:automatic-styles><x>style words</x></office:automatic-styles><office:body>{body}</office:body></office:document-content>')
od('d.odt', '<office:text><text:h text:outline-level="2">Fees</text:h><text:p>Pay <text:span>40</text:span> euros &amp; go</text:p><table:table table:name="T"><table:table-row><table:table-cell><text:p>Desk</text:p></table:table-cell><table:table-cell><text:p>990</text:p></table:table-cell></table:table-row></table:table></office:text>')
od('e.ods', '<office:spreadsheet><table:table table:name="Rent &amp; more"><table:table-row><table:table-cell><text:p>Flat</text:p></table:table-cell><table:table-cell table:number-columns-repeated="2"><text:p>7</text:p></table:table-cell><table:table-cell/><table:table-cell><text:p>end</text:p></table:table-cell><table:table-cell table:number-columns-repeated="16000"/></table:table-row></table:table><table:table table:name="Second"><table:table-row><table:table-cell><text:p>x</text:p></table:table-cell></table:table-row></table:table></office:spreadsheet>')
od('f.odp', '<office:presentation><draw:page draw:name="p1"><text:p>First slide</text:p></draw:page><draw:page draw:name="p2"><text:p>Goal 2027</text:p></draw:page></office:presentation>')
with zipfile.ZipFile('g.epub', 'w') as z:
    z.writestr('META-INF/container.xml', '<container><rootfiles><rootfile full-path="OEBPS/book.opf"/></rootfiles></container>')
    z.writestr('OEBPS/book.opf', '<package><manifest><item href="two%20b.xhtml" id="b"/><item id="a" href="one.xhtml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>')
    z.writestr('OEBPS/two b.xhtml', '<html><body><h1>Second</h1><p>The key is under the pot.</p></body></html>')
    z.writestr('OEBPS/one.xhtml', '<html><body><h1>First</h1><p>Hello</p></body></html>')
open('h.rtf','wb').write(rb"{\rtf1\ansi\ansicpg1252{\fonttbl{\f0 Arial;}}{\*\generator Word 2.0;}\f0 Price: \'80 1.250\par Gr\'fc\'dfe \u8222?quoted\u8220?\par\trowd Desk\cell 990\cell\row}")
open('m.rtf','wb').write(rb"{\rtf1\ansi{\fonttbl{\f0 Arial;}}\pard\b\fs36 Well report\b0\fs22\par\pard Pump one runs since May without any fault at all.\par\pard\b Costs\b0\par\pard\b Note:\b0  the price holds.\line second line\par}")
import docx
from docx.shared import Pt
w = docx.Document(); w.add_paragraph().add_run('Harbour rules').font.size = Pt(20)
w.add_paragraph('Boats must leave the harbour before noon on every first Monday of the month, without exception.')
w.add_paragraph().add_run('Fees').bold = True
q = w.add_paragraph(); q.add_run('Note: ').bold = True; q.add_run('fees rise in May, and nobody is told about it before then.')
w.add_paragraph('Annex', style='Title'); w.save('n.docx')
db = sqlite3.connect('i.db'); db.execute('create table repairs(id integer primary key, flat text, cost real)'); db.executemany('insert into repairs(flat,cost) values(?,?)', [(f'Flat {i}', i * 10.5) for i in range(1, 41)]); db.execute('create view dear as select * from repairs where cost>300'); db.commit(); db.close()
open('other.db','wb').write(b'\x00\x01notes of another program' * 9)
with zipfile.ZipFile('j.zip', 'w') as z:
    z.write('i.db', 'office/2025/old.db'); z.writestr('office/readme.txt', 'One line for each repair.'); z.writestr('big.bin', b'\0' * 5000)
import duckdb
duckdb.sql("copy (select i as id, 'n' || i as name from range(25) t(i)) to 'k.parquet' (format parquet)")
from fpdf import FPDF
p = FPDF(); p.set_font('Helvetica', size=11)
for i in range(60): p.add_page(); p.multi_cell(0, 5, f'Page number {i + 1}. ' + 'The committee reviewed the plan and agreed on it. ' * 30)
p.output('long.pdf')
`
async function main() {
  const work = path.join(home, 'work')
  fs.mkdirSync(work, { recursive: true }); fs.mkdirSync(path.join(home, 'home'), { recursive: true })
  fs.writeFileSync(path.join(home, 'make.py'), MAKE)
  execFileSync(path.resolve(__dirname, '../runtime/python/python.exe'), ['-I', path.join(home, 'make.py'), work], { stdio: 'inherit' })
  const at = (f) => path.join(work, f)
  const names = ['a.eml', 'b.eml', 'c.mbox', 'd.odt', 'e.ods', 'f.odp', 'g.epub', 'h.rtf', 'm.rtf', 'n.docx', 'i.db', 'j.zip', 'k.parquet', 'long.pdf']
  const got = Object.fromEntries(await Promise.all(names.map(async (f) => [f, await docs.text(at(f))])))

  assert.match(got['a.eml'], /From: Zoë Ångström <zoe@example\.org>/); assert.match(got['a.eml'], /Subject: Überweisung für Flat 7/)
  assert.match(got['a.eml'], /Attachments: Rechnung März\.pdf \(application\/pdf, 3 KB\)/); assert.match(got['a.eml'], /4711 kWh\.\nGrüße/)
  assert.match(got['b.eml'], /Total € 1,250/); assert.match(got['b.eml'], /Desk \| 990/); assert.doesNotMatch(got['b.eml'], /color|</)
  assert.match(got['c.mbox'], /\[mail 3\][\s\S]*Subject: Letter 3[\s\S]*Number 102/)
  pass('mails are read with their words, not their encoding')

  assert.match(got['d.odt'], /## Fees\nPay 40 euros & go/); assert.match(got['d.odt'], /Desk \| 990/); assert.doesNotMatch(got['d.odt'], /style words/)
  assert.match(got['e.ods'], /\[sheet Rent & more\]\s+Flat \| 7 \| 7 \|  \| end\n/); assert.match(got['e.ods'], /\[sheet Second\]\s+x/)
  assert.match(got['f.odp'], /\[slide 2\]\s+Goal 2027/)
  assert.match(got['g.epub'], /\[part 1\]\s+First[\s\S]*\[part 2\]\s+Second[\s\S]*under the pot/)
  assert.match(got['h.rtf'], /^\[This is the text taken out of h\.rtf\. A script gets the same with: from read_any import text; text\(path\)\]\nPrice: € 1\.250\nGrüße „quoted“\nDesk \| 990/); assert.doesNotMatch(got['h.rtf'], /Arial|Word/)
  assert.match(got['m.rtf'], /\]\n# Well report\nPump one[^\n]*\n## Costs\nNote: the price holds\.\nsecond line/)
  assert.match(got['n.docx'], /# Harbour rules\nBoats[^\n]*\n## Fees\nNote: fees[^\n]*\n# Annex/)
  pass('OpenDocument, e-books and rich text')
  pass('a heading is known by its style, its size or its bold letters')

  assert.match(got['i.db'], /2 tables: repairs, dear[\s\S]*\[table repairs\]\s+40 rows\. Columns: id INTEGER, flat TEXT, cost REAL\nid \| flat \| cost\n1 \| Flat 1 \| 10\.5/)
  assert.equal(docs.text(at('other.db')), undefined, 'a file of another program is left alone')
  assert.match(got['j.zip'], /3 files:\noffice\/2025\/old\.db \(\d+ KB\)[\s\S]*not beside the archive[\s\S]*One line for each repair/)
  assert.match(got['k.parquet'], /25 rows\. Columns: id BIGINT, name VARCHAR/)
  pass('archives and databases show what is inside and how to go on')

  const first = got['long.pdf'].split('\n')[0], kept = /plain text: (.+?)\]$/.exec(first)?.[1]
  assert.match(first, /^\[60 parts, \d+ words\. To find something in it use grep/); assert.match(fs.readFileSync(kept, 'utf8'), /\[page 60\]\s+Page number 60/)
  pass('a long document says first how to find something in it')

  const hit = async (pattern) => docs.search({ pattern }, work)
  assert.match(await hit('4711'), /a\.eml/); assert.match(await hit('under the pot'), /g\.epub/)
  assert.doesNotMatch(await hit('walnut'), /plain\.eml/, 'the normal search has this one already')
  pass('the text search looks inside them too')
  console.log(`${n} checks passed.`)
}
main().catch((e) => { console.error('FAIL', e); process.exitCode = 1 }).finally(() => fs.rmSync(home, { recursive: true, force: true }))
