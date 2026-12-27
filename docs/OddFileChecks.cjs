'use strict'
// Issues 147 and 171: files that are not the usual comma table. A European CSV was read as nonsense, an empty file was never named,
// a file inside a zip could not be opened, a total did not match its own table, and nobody could look at a finished PDF.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const root = path.join(__dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-odd-files-'))
process.env.DSH_HOME = path.join(dir, 'home')
const { shape } = require('../app/table-shape.cjs'), { apart, correct } = require('../app/worked-out.cjs'), attachments = require('../app/attachment-context.cjs'), { runPython } = require('../app/local-tools.cjs')
let passed = 0, failed = 0
const check = (ok, what, got) => { ok ? passed++ : failed++; if (!ok) console.log('FAIL ' + what + (got === undefined ? '' : '\n     got: ' + JSON.stringify(got).slice(0, 900))) }
const at = (n) => path.join(dir, n)
;(async () => {
  // How a table is written.
  const euro = 'claim_id;status;amount_eur\nCLM-1701;approved;12.500,50\nCLM-1702;denied;3.200,00\nCLM-1703;approved;9.500,00\n'
  check(/";"/.test(shape(euro)) && /12500\.50/.test(shape(euro)), 'The mark between columns and the decimal comma are named', shape(euro))
  check(shape('id,name,amount\n1,Ann,12.50\n2,Bob,3.20\n') === '', 'An ordinary table needs no word', shape('id,name,amount\n1,Ann,12.50\n2,Bob,3.20\n'))
  check(shape('Dear all,\nplease find the notes; they are long.\nBye\n') === '', 'Nor does a letter')
  check(!/decimal/.test(shape('id;total\n1;1,200\n2;3,400\n')), 'Thousands with a comma are not called decimals', shape('id;total\n1;1,200\n2;3,400\n'))

  // The same after a script that went wrong.
  fs.writeFileSync(at('claims.csv'), euro)
  const run = (code) => runPython({ code, cwd: dir })
  let r = await run('import csv\nfor row in csv.DictReader(open("claims.csv")):\n    print(row["status"])')
  check(/delimiter=';'/.test(r.stderr), 'A missing column says that the file is parted by another mark', r.stderr)
  r = await run('import csv\nprint(sum(float(x["amount_eur"]) for x in csv.DictReader(open("claims.csv"), delimiter=";")))')
  check(/12\.500,50 means 12500\.50/.test(r.stderr), 'A number with a decimal comma is explained', r.stderr)
  r = await run('print(float("$1,250.00"))')
  check(!/decimal point here/.test(r.stderr) && r.stderr.includes('1,250.00'), 'An American amount gets the usual advice', r.stderr)
  r = await run('import csv\nopen("plain.csv","w").write("id,name\\n1,Ann\\n")\nprint(next(csv.DictReader(open("plain.csv")))["price"])')
  check(!/parted by/.test(r.stderr), 'A wrong name in an ordinary table is only that', r.stderr)

  // A total that is not the sum of the table beside it.
  const table = '| Claim | Status | Amount |\n|---|---|---|\n| CLM-1701 | approved | 12,500.50 |\n| CLM-1703 | approved | 9,500.00 |\n'
  check(/add up to 22,000\.50, not €?22,000\.00/.test(correct('Approved payouts: €22,000.00\n\n' + table, '')), 'A total that lost the cents is put right', correct('Approved payouts: €22,000.00\n\n' + table, ''))
  check(/not 22,000\.60/.test(correct(table + '| **Total** | | **22,000.60** |\n', '')), 'Also in the last row of the table')
  for (const [text, why] of [
    ['Approved payouts: €22,000.50\n\n' + table, 'the right total'], ['Approved payouts: about €22,000.00\n\n' + table, 'a rounded total'],
    ['Total of all claims: 40,000.00\n\n' + table, 'a total of something else'], ['Total before tax: 21,900.00\n\n' + table, 'a total that says what it leaves out'],
    ['Total: 22,000.00\n\n' + table + '\n\n' + table, 'two tables'], [table + '| **Total** | | **22,000.50** |\n', 'a right last row'],
    ['Total: 100.00\n\n| Part | Share % |\n|---|---|\n| A | 49.50 |\n| B | 49.40 |\n', 'shares'],
  ]) check(apart(text).length === 0, 'No word about ' + why, apart(text))

  // An attached file with nothing in it.
  const frame = { current: 2, files: [{ name: 'claims.csv', bytes: 90 }, { name: 'empty_export.csv', bytes: 0 }] }
  check(/empty_export\.csv is empty \(0 bytes\)/.test(attachments.blank(frame, 'The payouts are 22,000.50.')), 'An empty file that the answer leaves out is named')
  check(attachments.blank(frame, 'empty_export.csv holds nothing.') === '' && attachments.blank({ ...frame, current: 0 }, 'Hello') === '' && attachments.blank({ current: 1, files: [frame.files[0]] }, 'Hello') === '', 'And only then')

  // A plain text becomes a page, not the print of a typewriter.
  const TEXTS = {
    resume: 'Jordan Ellis\nAustin, TX\n\nHighlights:\n- Led a team of 6 people\n- Cut cost by 20%\n\nExperience:\nOperations Lead, Northwind (2021 to 2026)\n',
    letter: 'Dear Ms Ott,\n\nthank you for the call. We would like to come on 3 March.\n\nPlease note:\nThe office is closed.\n\nBest regards\nAnna\n',
    prices: 'Item        Price\r\nTea          4.00\r\nCoffee       6.00\r\n',
  }
  for (const [n, t] of Object.entries(TEXTS)) fs.writeFileSync(at(n + '.txt'), t)
  r = await run(`import sys, glob, json, pathlib
sys.path.insert(0, ${JSON.stringify(path.join(root, 'runtime', 'python'))})
import fc_office, pypdfium2
import pypdfium2.raw as c
exe = ${JSON.stringify(path.join(root, 'runtime', 'integrations', 'pandoc', 'pandoc.exe'))}
exe = exe if pathlib.Path(exe).is_file() else (glob.glob(${JSON.stringify(root.replaceAll('\\', '/') + '/runtime/**/pandoc.exe')}, recursive=True) + [""])[0]
out = {}
for n in ("resume", "letter", "prices"):
    got = fc_office.convert(pathlib.Path(n + ".txt").resolve(), pathlib.Path(n + ".pdf").resolve(), exe)
    doc = pypdfium2.PdfDocument(n + ".pdf"); page = doc[0].get_textpage(); fonts = set()
    for i in range(page.count_chars()):
        b = (c.c_char * 80)() if hasattr(c, "c_char") else __import__("ctypes").create_string_buffer(80)
        c.FPDFText_GetFontInfo(page.raw, i, b, 80, None); fonts.add(b.value.decode("latin1"))
    out[n] = {"note": got.get("note", ""), "error": got.get("error"), "fonts": sorted(fonts), "text": page.get_text_range()}
print("OUT" + json.dumps(out))`)
  const made = JSON.parse(/OUT(.*)/.exec(r.stdout)?.[1] || '{}'), fixed = (x) => (x?.fonts || []).some((f) => /consol|courier|mono/i.test(f))
  check(made.resume && !fixed(made.resume) && /headings: Jordan Ellis, Highlights, Experience/.test(made.resume.note) && /Cut cost by 20%/.test(made.resume.text), 'A resume in plain text gets headings and a normal font', made.resume || r)
  check(made.letter && !fixed(made.letter) && !/became headings/.test(made.letter.note) && /Please note:/.test(made.letter.text), 'A letter keeps its words and gets no headings', made.letter)
  check(made.prices && fixed(made.prices) && /4\.00/.test(made.prices.text), 'Columns made with spaces keep letters of one width', made.prices)

  // The real tools.
  await run([
    'import zipfile', 'from fpdf import FPDF',
    'with zipfile.ZipFile("bundle.zip", "w") as z:', '    z.writestr("config/schedule.csv", "service,day\\nmail,Friday\\n"); z.writestr("notes.txt", "Müller calls".encode("cp1252")); z.writestr("a/x.txt", "one"); z.writestr("b/x.txt", "two"); z.writestr("logo.bin", b"\\0\\1\\2" * 50)',
    'p = FPDF(); p.set_font("Helvetica", size=14)', 'for t in ("Jordan Ellis", "Page two"): p.add_page(); p.cell(0, 10, t)', 'p.output("resume.pdf")',
  ].join('\n')).then((x) => check(x.exitCode === 0, 'The sample files are made', x.stderr))
  const pack = (n) => import(require('node:url').pathToFileURL(path.join(root, 'runtime/harness/node_modules/@deepseek-ai', n, 'lib/index.js')).href)
  const tools = new Map(), none = new Proxy(() => {}, { get: () => () => {}, apply: () => undefined }), saved = []
  const store = { imageLimits: { maxImageBytes: 2e7, maxMessageImageBytes: 2e7, mediaTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] }, saveImage: async (x) => { saved.push(x); return { attachmentId: 'a' + saved.length, mediaType: x.mediaType, bytes: x.data.length, width: 10, height: 10, name: x.name } } }
  const own = { tools: { register: (t) => tools.set(t.name, t) }, waterfall: async (...a) => a.at(-1)(), get: (n) => (n === 'attachments' ? store : n === 'llm' ? { resolveModelInfo: async () => ({ inputModalities: ['text', 'image'] }) } : undefined), workingDirectory: { ensure: async () => dir } }
  const ctx = new Proxy(own, { get: (o, k) => (k in o ? o[k] : typeof k === 'string' ? none : undefined) })
  own.inject = (_, f) => f(ctx)
  own.fs = new (await pack('dsh-fs-local')).default(ctx, { cwd: dir, diffBasisMaxBytes: 1e7 }); (await pack('dsh-tool-fs')).apply(ctx, { read: true, readImage: true, readLimit: 2000, readMaxLineLength: 2000, readMaxBytes: 50000, readStreamMinSize: 1e7 })
  const call = async (name, args) => { try { const value = await tools.get(name).execute(args, { signal: new AbortController().signal, arguments: args, agent: { session: { requestHeader: () => ({ config: { provider: 'p', model: 'm' } }) } } }); return tools.get(name).output.render(args, value)[0].text } catch (e) { return 'ERROR ' + e.message } }
  let text = await call('read', { file_path: at('bundle.zip/config/schedule.csv') })
  check(/mail,Friday/.test(text) && /ZipFile\(path\)\.read\("config\/schedule\.csv"\)/.test(text), 'A file inside a zip is read like any other', text)
  check(/mail,Friday/.test(await call('read', { file_path: at('bundle.zip/schedule.csv') })), 'Its folder may be left out')
  check(/Müller/.test(await call('read', { file_path: at('bundle.zip/notes.txt') })), 'Older Windows text keeps its letters')
  text = await call('read', { file_path: at('bundle.zip/x.txt') }); check(/more than one x\.txt[^]*a\/x\.txt, b\/x\.txt/.test(text), 'Two files with one name are both named', text)
  text = await call('read', { file_path: at('bundle.zip/policy.json') }); check(/holds no policy\.json[^]*config\/schedule\.csv/.test(text), 'A file that is not there says what is', text)
  check(/is no text/.test(await call('read', { file_path: at('bundle.zip/logo.bin') })), 'Data that is no text is not shown as text')
  check(/^ERROR/.test(await call('read', { file_path: at('missing.zip/a.txt') })), 'A zip that does not exist stays an error')
  text = await call('read_image', { file_path: at('resume.pdf') })
  check(/page 1 of 2/.test(text) && saved[0]?.data.subarray(1, 4).toString() === 'PNG' && saved[0].mediaType === 'image/png', 'A page of a PDF can be looked at', text)
  check(/page 2 of 2/.test(await call('read_image', { file_path: at('resume.pdf'), page: 2 })), 'Every page of it')
  text = await call('read_image', { file_path: at('resume.pdf'), page: 9 }); check(/has 2 pages, so there is no page 9/.test(text), 'A page that is not there says how many there are', text)
  text = await call('read_image', { file_path: at('report.docx') }); check(/convert_doc/.test(text) && /report\.png/.test(text), 'A Word file says how to look at it', text)
  check(!fs.readdirSync(path.join(process.env.DSH_HOME, 'cache', 'documents')).some((f) => /^(?:page-|zip-)/.test(f)), 'Nothing of it stays behind')
})().catch((e) => check(false, 'The checks ran to the end', e.stack)).finally(() => {
  fs.rmSync(dir, { recursive: true, force: true })
  console.log(`OddFileChecks: ${passed} passed, ${failed} failed`)
  process.exitCode = failed ? 1 : 0
})
