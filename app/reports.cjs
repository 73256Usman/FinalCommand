'use strict'
const fs = require('node:fs'),
  path = require('node:path')
const { unzipSync, zipSync, strToU8, strFromU8 } = require('../runtime/harness/node_modules/fflate')
const escape = (t) =>
  t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
function parse(title, body) {
  if (
    typeof title !== 'string' ||
    typeof body !== 'string' ||
    title.length > 128 ||
    body.length > 65000 ||
    !body.trim() ||
    !title.trim()
  )
    throw Error('Enter a title and up to 65,000 characters of text.')
  const clean = (t) => t.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').trim()
  const blocks = [['Title', clean(title)]]
  let code = false
  for (const row of clean(body).split(/\r?\n/)) {
    const line = row.trim()
    if (line.startsWith('```')) {
      code = !code
      continue
    }
    if (!line) continue
    if (code) {
      blocks.push(['Code', row])
      continue
    }
    const text = line.replace(/\*\*([^*\n]+)\*\*/g, '$1').replace(/\x60([^\x60]+)\x60/g, '$1')
    const m = text.match(/^(#{1,4}|[-*])\s+(.+)$/)
    if (m && m[2] === blocks[0][1] && blocks.length === 1) continue
    blocks.push(
      m
        ? [m[1].startsWith('#') ? (m[1].length > 2 ? 'Heading2' : 'Heading1') : 'ListBullet', m[2]]
        : ['Normal', text],
    )
  }
  if (blocks.length < 2 || blocks.length > 2000)
    throw Error('Add report text or split a long document into sections.')
  return blocks
}
function docx(blocks) {
  const zip = unzipSync(fs.readFileSync(path.join(__dirname, 'vendor', 'report.docx')))
  const xml = blocks
    .map(
      ([type, text]) =>
        '<w:p><w:pPr><w:pStyle w:val="' +
        (type === 'Code' ? 'Normal' : type) +
        '"/></w:pPr><w:r>' +
        (type === 'Code'
          ? '<w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="20"/></w:rPr>'
          : '') +
        '<w:t xml:space="preserve">' +
        escape(text) +
        '</w:t></w:r></w:p>',
    )
    .join('')
  const key = 'word/document.xml'
  const src = strFromU8(zip[key])
  if (!src.includes('FC_REPORT_CONTENT')) throw Error('Check the report template.')
  zip[key] = strToU8(src.replace(/<w:body>[\s\S]*?(?=<w:sectPr\b)/, () => '<w:body>' + xml))
  if (strFromU8(zip[key]).includes('FC_REPORT_CONTENT')) throw Error('Unable to populate the report.')
  return Buffer.from(zipSync(zip, { level: 4 }))
}
async function pdf(blocks) {
  const { BrowserWindow } = require('electron')
  const view = new BrowserWindow({
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      javascript: false,
      devTools: false,
      backgroundThrottling: false,
    },
  })
  try {
    view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    const html = blocks
      .map(([type, t]) => {
        const tag = {
          Title: 'h1',
          Heading1: 'h2',
          Heading2: 'h3',
          ListBullet: 'li',
          Code: 'pre',
          Normal: 'p',
        }[type]
        return '<' + tag + '>' + escape(t) + '</' + tag + '>'
      })
      .join('')
    const doc =
      '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><style>@page{size:letter;margin:1in}body{font:12pt/1.1 "Times New Roman";margin:0;color:#111;overflow-wrap:anywhere}h1,h2,h3{font-size:18pt;margin:0 0 6pt;break-after:avoid}h2,h3{margin-top:10pt;font-size:15pt}h3{font-size:13pt}p,li{margin:0 0 6pt;widows:2;orphans:2}li{margin-left:18pt}pre{white-space:pre-wrap;font:10pt Consolas;margin:0 0 1pt}</style><title>' +
      escape(blocks[0][1]) +
      '</title></head><body>' +
      html +
      '</body></html>'
    await view.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(doc))
    return await view.webContents.printToPDF({
      pageSize: 'Letter',
      preferCSSPageSize: true,
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate:
        '<div style="font:10pt Times New Roman;width:100%;text-align:center;padding-bottom:0.25in"><span class="pageNumber"></span></div>',
    })
  } finally {
    view.destroy()
  }
}
const reportName = (s) =>
  s
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 96)
    .trim()
    .replace(/\.+$/, '')
    .replace(/^(?:con|nul|prn|aux|com\d|lpt\d)(\.|$)/i, 'Report $&') || 'Report'
async function save(win, p, options) {
  const { title, body, format } = options
  if (!['docx', 'pdf'].includes(format)) throw Error('Choose Word or PDF.')
  const blocks = parse(title, body)
  const { dialog } = require('electron')
  const pick = await dialog.showSaveDialog(win, {
    title: 'Save a new report',
    defaultPath: path.join(p.folder, reportName(title) + '.' + format),
    filters: [{ name: format === 'pdf' ? 'PDF' : 'Word document', extensions: [format] }],
    properties: ['showOverwriteConfirmation', 'createDirectory'],
  })
  if (pick.canceled) return { canceled: true }
  const output = pick.filePath
  if (path.extname(output).toLowerCase() !== '.' + format || !path.isAbsolute(output))
    throw Error('Select a new .' + format + ' file.')
  if (fs.existsSync(output)) throw Error('Choose a new file name. This export preserves existing files.')
  require('./recovery.cjs').checkSpace(path.dirname(output))
  const payload = format === 'docx' ? docx(blocks) : await pdf(blocks)
  let file
  try {
    file = await fs.promises.open(output, 'wx')
    await file.writeFile(payload)
    await file.sync()
    await file.close()
  } catch (e) {
    if (file) {
      await file.close().catch(() => {})
      await fs.promises.unlink(output).catch(() => {})
    }
    throw Error('Could not save the report. Check the location and use a new file name.')
  }
  return { name: path.basename(output), size: payload.length }
}
async function last(home, sid) {
  if (!/^session-[a-f0-9-]{18,66}$/i.test(sid)) return ''
  const sessions = path.join(home, 'sessions')
  for (const group of await fs.promises.readdir(sessions, { withFileTypes: true })) {
    if (!group.isDirectory() || group.isSymbolicLink()) continue
    const dir = path.join(sessions, group.name, sid)
    const entries = await fs.promises.readdir(dir).catch(() => [])
    const name = entries
      .filter((n) => /^session\.v\d+\.jsonl\.zstd$/i.test(n))
      .sort((a, b) => Number(b.match(/\d+/)[0]) - Number(a.match(/\d+/)[0]))[0]
    if (!name) continue
    const f = path.join(dir, name)
    const stat = await fs.promises.lstat(f).catch(() => null)
    if (!stat?.isFile() || stat.size > 12 * 1024 ** 2) continue
    if ((await fs.promises.realpath(f)) !== f) continue
    const zlib = require('node:zlib')
    const text = await require('node:util').promisify(zlib.zstdDecompress)(await fs.promises.readFile(f), {
      maxOutputLength: 36 * 1024 ** 2,
    })
    const lines = text.toString('utf8').trim().split('\n')
    for (let i = lines.length - 1; i >= 0; i--) {
      const { type, data } = JSON.parse(lines[i])
      if (type === 'turn/start') return ''
      if (type === 'assistant/message') {
        const answer = data.message.content
          .filter((x) => x.type === 'text')
          .map((x) => x.text)
          .join('\n')
          .trim()
        return answer.length <= 65000 ? answer : ''
      }
    }
  }
  return ''
}
module.exports = { parse, docx, pdf, last, save, reportName }
