'use strict'
// 361: what stands in the pictures of a Word file, such as a pasted price table, is read, and a picture that was not read is named.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict'), { execFileSync } = require('node:child_process')
const root = path.resolve(__dirname, '..'), dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'fc-word-pictures-')), at = (f) => path.join(dir, f)
process.env.DSH_HOME = at('home')
process.env.TEMP = process.env.TMP = at('temp')
fs.mkdirSync(at('temp'))
const docs = require('../app/document-search.cjs'), office = require('../app/office-edit.cjs'), uploads = require('../app/attachment-context.cjs'), index = require('../app/word-reader.cjs')
const py = (code) => execFileSync(path.join(root, 'runtime', 'python', 'python.exe'), ['-B', '-c', `import sys; sys.path[:0] = [${JSON.stringify(path.join(root, 'app'))}, ${JSON.stringify(path.join(root, 'runtime', 'python'))}]\n` + code], { cwd: dir, encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } })
let n = 0
const pass = (name) => { n++; console.log('PASS ' + name) }
const PRICES = ['Duct unit $887 $690', 'Duct consumables $228 $169', 'Ceiling unit $1,586 $1,196', 'Ceiling consumables $459 $340']
const all = (text, why) => { for (const row of PRICES) assert.ok(text.includes(row), `${why}: ${row}\n${text}`) }
;(async () => {
  try {
    py(`import docx, io, random, zipfile
from PIL import Image, ImageDraw, ImageFont
def table(grid, clear=False):
    rows = [("Product", "Retail price", "Cost"), ("Duct unit", "$887", "$690"), ("Duct consumables", "$228", "$169"), ("Ceiling unit", "$1,586", "$1,196"), ("Ceiling consumables", "$459", "$340")]
    im = Image.new("RGBA", (461, 161), (0, 0, 0, 0) if clear else "white"); d = ImageDraw.Draw(im)
    for r, row in enumerate(rows):
        for c, x, w in zip(row, (0, 200, 330), (200, 130, 130)):
            if grid: d.rectangle([x, r * 32, x + w, r * 32 + 32], outline="black")
            d.text((x + 8, r * 32 + 7), c, fill="black", font=ImageFont.load_default(15))
    return im
def put(im, kind="PNG"):
    f = io.BytesIO(); im.save(f, kind); f.seek(0); return f
def letter(name, *ims):
    d = docx.Document(); d.add_paragraph("The prices are in the table below."); [d.add_picture(x) for x in ims]; d.add_paragraph("Best regards"); d.save(name); return d
letter("grid.docx", put(table(True))); letter("plain.docx", put(table(False))); letter("clear.docx", put(table(True, True)))
sky = put(Image.linear_gradient("L").convert("RGB").resize((500, 300)), "JPEG")
letter("sky.docx", sky, put(table(True)))
# A picture that was taken out still lies in the file, python-docx leaves it there.
d = letter("gone.docx", put(table(True))); p = d.paragraphs[1]._p; p.getparent().remove(p); d.save("gone.docx")
# A drawing in the old Windows format, and a picture that is damaged.
letter("odd.docx", put(table(True)), put(Image.new("RGB", (90, 90), "navy")))
with zipfile.ZipFile("odd.docx") as a, zipfile.ZipFile("drawing.docx", "w") as b:
    for x in a.namelist(): b.writestr(x.replace("image1.png", "image1.emf"), b"\\x01\\0\\0\\0 no picture" if x.endswith("image1.png") else a.read(x).replace(b"image1.png", b"image1.emf"))
with zipfile.ZipFile("grid.docx") as a, zipfile.ZipFile("only.docx", "w") as b:
    for x in a.namelist(): b.writestr(x, b"broken" if x.endswith("image1.png") else a.read(x).replace(b"The prices are in the table below.", b"").replace(b"Best regards", b""))`)
    const read = (f) => docs.text(at(f))

    for (const f of ['grid.docx', 'plain.docx', 'clear.docx']) {
      const said = await read(f)
      all(said, f)
      assert.match(said, /Best regards\s+\[picture image1\.png, read from the picture\]/)
    }
    pass('a table that was pasted as a picture is read row by row, with and without lines, also on a clear ground')

    all(await docs.view(at('grid.docx')), 'doc_analytics')
    all(py('from read_any import text; print(text("grid.docx"))'), 'a script')
    const bytes = fs.readFileSync(at('grid.docx')), ref = { name: 'grid.docx', bytes: bytes.length, attachmentId: 'sha256:' + require('node:crypto').createHash('sha256').update(bytes).digest('hex') }, stored = uploads.address(process.env.DSH_HOME, ref)
    fs.mkdirSync(path.dirname(stored), { recursive: true })
    fs.writeFileSync(stored, bytes)
    const now = { current: true, question: 'what does a duct unit cost?', files: [ref], count: 1 }
    all((await uploads.gather(process.env.DSH_HOME, now, uploads.select(now), 32768)).rows[0].text, 'an upload')
    assert.match(await docs.search({ pattern: '1,586', path: 'grid.docx' }, dir), /picture image1\.png, read from the picture: Ceiling unit/)
    pass('doc_analytics, scripts, uploads and the text search get it too')

    const sky = await read('sky.docx')
    all(sky, 'sky.docx')
    assert.match(sky, /\[picture image1\.jpg, without text\]/)
    const odd = await read('drawing.docx')
    assert.match(odd, /Best regards\s+\[picture image1\.emf, not read\]\s+\[picture image2\.png, without text\]/)
    assert.match(await read('only.docx'), /\[picture image1\.png, not read\]/)
    assert.match(py('from read_any import text; print(text("drawing.docx"))'), /\[picture image1\.emf, not read\]/)
    assert.doesNotMatch(await read('gone.docx'), /picture image|887/)
    pass('a picture without text or one that cannot be read is named, and one that was taken out is not shown')

    // No time at all, then too little for one picture, then enough.
    const slow = JSON.parse(py(`import json, time, document_search as s, clear_picture as c
s.SPENT = 20; a = s.text("sky.docx", "late", 60); left = s.LEFT
s.SPENT = s.LEFT = 0; real = c.read
def never(api, im, until, table): raise TimeoutError
c.read = never; b = s.text("grid.docx", "slow", 60); more = s.LEFT
def again(*x): raise AssertionError("read again")
c.read = again; d = s.text("grid.docx", "slow", 60)
c.read = real; e = s.text("sky.docx", "late", 60)
from PIL import Image
at = time.monotonic()
try: c.read(s.letters(), Image.effect_noise((2600, 2000), 90), at + 1); cut = False
except TimeoutError: cut = True
print(json.dumps([a, left, b, more, d, e, cut, time.monotonic() - at]))`))
    assert.deepEqual(slow[0].slice(1), [['pictures image1.jpg, image2.png, not read', '']])
    assert.equal(slow[1], 2)
    assert.deepEqual([slow[2][1], slow[3], slow[4][1]], [['picture image1.png, not read', ''], 0, ['picture image1.png, not read', '']])
    all(slow[5][1][1], 'the next opening')
    assert.ok(slow[6] && slow[7] < 30, 'a picture is given up when its time is over: ' + slow[7])
    pass('the time for pictures has an end, what is left is named and read at the next opening, and a picture that takes too long is not tried each time')

    const changed = await office.apply(at('grid.docx'), { old: 'Best regards', new: 'Kind regards' })
    assert.match(changed.before, /Best regards\s+\[picture/)
    assert.match(changed.after, /Kind regards\s+\[picture/)
    all(changed.after, 'after an edit')
    const was = fs.readFileSync(at('grid.docx'))
    await assert.rejects(office.apply(at('grid.docx'), { old: 'Duct unit $887 $690', new: 'Duct unit $900 $690' }), /stands in a picture/)
    const whole = docs.whole((await docs.parts(at('grid.docx'))).list)
    await assert.rejects(office.apply(at('grid.docx'), { content: whole.replace('$887', '$900') }), /stands in a picture/)
    assert.ok(was.equals(fs.readFileSync(at('grid.docx'))))
    await office.apply(at('grid.docx'), { content: whole.replace('Kind regards', 'Many thanks') + '\n[picture image9.png, not read]\n' })
    const last = await read('grid.docx')
    assert.ok(last.includes('Many thanks') && !last.includes('Kind regards') && last.split('$887').length === 2)
    pass('the text around a picture can be changed, and the words in it never land in the text of the file')

    assert.match(await index.read(fs.readFileSync(at('sky.docx'))), /Best regards\n\[2 pictures in this file\./)
    assert.doesNotMatch(await index.read(fs.readFileSync(at('gone.docx'))), /picture/)
    pass('the index of a project says that there are pictures')
    console.log(`${n} checks of pictures in Word files passed.`)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
})().catch((e) => { console.error(e); process.exitCode = 1 })
