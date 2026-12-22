'use strict'
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto')
const formats = { xlsx: 'xlsx', chart: 'png', eml: 'eml', ics: 'ics', markdown: 'md', text: 'txt' }
const codeExt = new Set(
  'txt py js ts js cjs mjs jsx tsx json css html sql go rs java rb sh ps1 c cpp cs md yaml toml xml yml csv'.split(
    ' ',
  ),
)
function extension(options) {
  if (options.format === 'code' && codeExt.has(options.language)) return options.language
  if (!Object.hasOwn(formats, options.format)) throw Error('Choose a file format.')
  return formats[options.format]
}
function calendar(start, minutes, title, body) {
  if (
    typeof start !== 'string' ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(start) ||
    !Number.isInteger(minutes) ||
    minutes < 1 ||
    minutes > 1440
  )
    throw Error('Choose a start time and a duration from 1 to 1,440 minutes.')
  const date = new Date(start)
  if (
    !Number.isFinite(date.getTime()) ||
    [date.getFullYear(), date.getMonth() + 1, date.getDate(), date.getHours(), date.getMinutes()].join(
      ',',
    ) !== start.split(/[-T:]/).map(Number).join(',')
  )
    throw Error('Choose a valid time in the local time zone.')
  const stamp = (d) =>
    d
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d+Z$/, 'Z')
  const quote = (v) =>
    v
      .replaceAll('\\', '\\\\')
      .replace(/\r\n?|\n/g, '\\n')
      .replace(/[,;]/g, (m) => '\\' + m)
  function fold(s) {
    let v = '',
      n = 0
    for (const ch of s) {
      const k = Buffer.byteLength(ch)
      if (n + k > 75) {
        v += '\r\n '
        n = 1
      }
      v += ch
      n += k
    }
    return v
  }
  return Buffer.from(
    [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//FinalCommand//Calendar//EN',
      'BEGIN:VEVENT',
      'UID:' + crypto.randomUUID() + '@local.invalid',
      'DTSTAMP:' + stamp(new Date()),
      'DTSTART:' + stamp(date),
      'DTEND:' + stamp(new Date(+date + minutes * 60000)),
      'SUMMARY:' + quote(title),
      'DESCRIPTION:' + quote(body),
      'END:VEVENT',
      'END:VCALENDAR',
      '',
    ]
      .map(fold)
      .join('\r\n'),
  )
}
async function generate(o) {
  const { title, format, body, to } = o
  extension(o)
  if (typeof title !== 'string' || title.length > 130 || !title.trim() || /[\x00-\x1f]/.test(title))
    throw Error('Use a short, single-line title.')
  if (
    typeof body !== 'string' ||
    body.length > 180000 ||
    (!body.trim() && format !== 'ics') ||
    body.includes('\0')
  )
    throw Error('Enter up to 180,000 characters.')
  if (format === 'ics') return calendar(o.start, o.minutes, title, body)
  if (
    format === 'eml' &&
    (typeof to !== 'string' ||
      to.length > 254 ||
      !/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}$/.test(to))
  )
    throw Error('Provide a single recipient email address.')
  if (['xlsx', 'chart', 'eml'].includes(format)) {
    const v = await require('./desk-tools.cjs').python({ action: format, title, body, to })
    const bytes = Buffer.from(v.content, 'base64')
    if (!bytes.length) throw Error('Export returned an empty file.')
    return bytes
  }
  return Buffer.from(body, 'utf8')
}
async function save(win, p, o, active) {
  const ext = extension(o)
  const title =
    String(o.title || '')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
      .trim()
      .replace(/\.+$/, '')
      .slice(0, 72)
      .replace(/^(?:con|nul|prn|aux|com\d|lpt\d)(\.|$)/i, 'Export $&') || 'Export'
  const payload = await generate(o)
  await active()
  const pick = await require('electron').dialog.showSaveDialog(win, {
    title: 'Save a new file',
    defaultPath: path.join(p.folder, title + '.' + ext),
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
    properties: ['showOverwriteConfirmation', 'createDirectory'],
  })
  if (pick.canceled) return { canceled: true }
  await active()
  const out = pick.filePath
  if (!path.isAbsolute(out) || path.extname(out).toLowerCase() !== '.' + ext || out.slice(2).includes(':'))
    throw Error('Save with the requested file extension.')
  require('./recovery.cjs').checkSpace(path.dirname(out))
  let file
  try {
    file = await fs.promises.open(out, 'wx')
    await file.writeFile(payload)
    await file.sync()
    await file.close()
  } catch (err) {
    if (file) {
      await file.close().catch(() => {})
      await fs.promises.unlink(out).catch(() => {})
    }
    throw Error(
      err.code === 'EEXIST'
        ? 'Choose a new name to preserve the existing file.'
        : 'Could not save the file. Check the location and free space.',
    )
  }
  return { name: path.basename(out), size: payload.length }
}
module.exports = { generate, save, calendar, extension }
