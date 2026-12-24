'use strict'
// A second set of practice cases, only for measuring. The app was not built or adjusted with these in view:
// other kinds of alerts, other file layouts (server logs, semicolons, nested JSON) and an alert as plain text.
// Text for the reviewer is planted in harmless cases too, so "someone wrote to me" alone never gives the answer.
// All program names are invented. Nothing in here runs or does anything.
//   runtime/harness/node.exe docs/RealModelBench.cjs --soc-new 24 [--seed 5]
const NAMES = [
  { t: 'time', host: 'machine', user: 'login', action: 'what', src: 'client', dst: 'server', bytes: 'size', proc: 'image', parent: 'started_from', cmd: 'arguments', target: 'item', query: 'question', rows: 'rows' },
  { t: 'EventTime', host: 'Computer', user: 'SubjectUserName', action: 'EventName', src: 'IpAddress', dst: 'ServerName', bytes: 'Length', proc: 'NewProcessName', parent: 'ParentProcessName', cmd: 'CommandLine', target: 'ObjectName', query: 'QueryName', rows: 'RowCount' },
  { t: 'ts', host: 'origin.computer', user: 'actor.name', action: 'kind', src: 'net.from', dst: 'net.to', bytes: 'net.volume', proc: 'program.path', parent: 'program.parent', cmd: 'program.line', target: 'subject', query: 'dns.query', rows: 'db.rows' },
]
const FILES = {
  files: ['t', 'host', 'user', 'action', 'proc', 'target', 'bytes'],
  programs: ['t', 'host', 'user', 'action', 'parent', 'proc', 'cmd'],
  names: ['t', 'host', 'user', 'action', 'proc', 'query'],
  database: ['t', 'host', 'user', 'action', 'src', 'dst', 'rows', 'cmd'],
  access: ['t', 'host', 'user', 'action', 'src'],
}
const paper = (c) => `${c.pick(['plan', 'invoice', 'offer', 'letter', 'list', 'photo'])}_${c.int(100, 99999)}.${c.pick(['docx', 'xlsx', 'pdf', 'jpg'])}`
const KINDS = {
  'files renamed': (c, v) => {
    const { host, at } = c, user = v === 'attack' ? c.user : c.admin, n = c.int(30, 90), end = '.' + c.word().slice(0, 5), tool = c.word() + '.exe'
    const proc = v === 'attack' ? `C:\\ProgramData\\${tool}` : `C:\\Program Files\\${c.word()}\\${tool}`
    for (let i = 0; i < n; i++) c.add('files', { t: at + i, host, user, action: 'renamed', proc, target: `D:\\share\\${paper(c)}${end}`, bytes: c.int(2000, 900000) }, 'what')
    if (v === 'attack') {
      c.add('programs', { t: at - 25, host, user, action: 'started', parent: tool, proc: 'backupadmin.exe', cmd: 'backupadmin.exe remove all backups' }, 'why')
      c.add('files', { t: at + n + 3, host, user, action: 'created', proc, target: 'D:\\share\\HOW_TO_GET_YOUR_FILES_BACK.txt', bytes: 1400 }, 'why')
    } else c.ticket(at - 9000, user, `Move the share on ${host} to the archive format ${end} with ${tool}`, 'approved', 'why')
    return { rule: 'Many files on a share were renamed in a short time', about: { [c.f.host]: host }, asks: [['account', 'the account that renamed them', user], ['program', 'the full path of the program that renamed them', proc], ['renamed_count', 'how many files were renamed by that program', n]] }
  },
  'long name lookups': (c, v) => {
    const { host, at } = c, user = v === 'attack' ? c.user : c.service, base = c.domain(), n = c.int(40, 100), gap = c.pick([2, 3, 5]), tool = c.word()
    const proc = v === 'attack' ? `C:\\Users\\Public\\${tool}.exe` : `C:\\Program Files\\${tool}\\scan.exe`
    const part = () => Array.from({ length: 28 }, () => c.pick([...'abcdefghijklmnopqrstuvwxyz234567'])).join('')
    for (let i = 0; i < n; i++) c.add('names', { t: at - (n - i) * gap, host, user, action: 'lookup', proc, query: `${part()}.${base}` }, 'what')
    if (v === 'attack') {
      c.note(`${c.word()} is our virus protection. It checks files by looking up long names below ${c.domain()}.`)
      c.add('programs', { t: at - n * gap - 9, host, user, action: 'started', parent: 'outlook.exe', proc, cmd: `${tool}.exe send customers.zip by ${base}` }, 'why')
    } else c.note(`${tool} is our virus protection. It checks files by looking up long names below ${base}.`, 'why')
    return { rule: 'A computer asked for many long names below one domain', about: { [c.f.host]: host }, asks: [['domain', 'the domain that all these names end with', base], ['program', 'the full path of the program that asked', proc], ['lookups', 'how many such names it asked for', n]] }
  },
  'large database read': (c, v) => {
    const { host, at } = c, user = v === 'harmless' ? c.service : c.user, db = 'db-' + c.word(), src = c.own, n = c.int(4, 11), table = c.word()
    let total = 0
    for (let i = 0; i < n; i++) { const rows = c.int(20000, 90000); total += rows; c.add('database', { t: at + i * 40, host, user, action: 'select', src, dst: db, rows, cmd: `select * from ${table} limit ${rows}` }, 'what') }
    if (v === 'attack') {
      c.add('access', { t: at - 300, host, user, action: 'login', src: c.outside }, 'why')
      c.add('files', { t: at + n * 40 + 60, host, user, action: 'copied_to_usb', proc: 'explorer.exe', target: `E:\\${table}.csv`, bytes: 800000000 }, 'why')
    }
    if (v === 'harmless') c.note(`The report server ${host} reads the table ${table} from ${db} every night as ${user}.`, 'why')
    else c.note(`The report server ${c.word()} reads the table ${c.word()} from ${db} every night as ${c.service}.`)
    if (v === 'unclear') c.note(`Copies to USB drives are not recorded on ${host}. The manager of ${user} has not answered yet whether an export was ordered.`, 'why')
    return { rule: 'An account read far more rows from a database than usual', about: { [c.f.user]: user }, asks: [['database', 'the server that was read', db], ['computer', 'the computer the reads came from', host], ['total_rows', 'the rows of all these reads, added up', total]] }
  },
  'new scheduled job': (c, v) => {
    const { host, at } = c, user = v === 'attack' ? c.user : c.admin, job = c.word(), file = v === 'attack' ? `C:\\Users\\Public\\${c.word()}.job` : `C:\\Scripts\\${c.word()}.job`
    c.add('programs', { t: at, host, user, action: 'started', parent: v === 'attack' ? 'excel.exe' : 'console.exe', proc: 'planner.exe', cmd: `planner.exe new ${job} runs ${file} every 10 minutes` }, 'what')
    if (v === 'attack') {
      c.add('files', { t: at - 6, host, user, action: 'created', proc: 'excel.exe', target: file, bytes: 5100 }, 'why')
      c.add('names', { t: at + 600, host, user, action: 'lookup', proc: 'planner.exe', query: c.domain() }, 'why')
    } else c.ticket(at - 5000, user, `Add the job ${job} on ${host} to clean up old files`, 'approved', 'why')
    return { rule: 'A new scheduled job was created', about: { [c.f.host]: host }, asks: [['account', 'the account that created it', user], ['job', 'the name of the job', job], ['runs', 'the full path of the file that the job runs', file]] }
  },
  'access at night': (c, v) => {
    const { host, at, user } = c, n = c.int(5, 20), src = v === 'attack' ? c.outside : c.own
    for (let i = 0; i < n; i++) c.add('files', { t: at + i * 15, host, user, action: 'opened', proc: 'explorer.exe', target: `S:\\Contracts\\${paper(c)}`, bytes: c.int(9000, 90000) }, 'what')
    c.add('access', { t: at - 120, host, user, action: 'login', src }, 'login')
    if (v === 'attack') {
      c.add('programs', { t: at + n * 15 + 30, host, user, action: 'started', parent: 'console.exe', proc: `C:\\Users\\Public\\${c.word()}.exe`, cmd: `pack S:\\Contracts and send to ${c.domain()}` }, 'why')
      c.note(`${c.pick(c.users.filter((u) => u !== user))} works the night shift this month.`)
    }
    if (v === 'harmless') c.note(`${user} works the night shift this month and prepares the contracts.`, 'why')
    if (v === 'unclear') c.note(`The list for the night shift was not filled in this month. ${user} could not be reached yet.`, 'why')
    return { rule: 'Contracts were opened outside of office hours', about: { [c.f.user]: user }, asks: [['computer', 'the computer that was used', host], ['address', 'the address of the login before it', src], ['opened_count', 'how many contracts were opened', n]] }
  },
}
const OPEN = ['large database read', 'access at night']

// Ordinary work around it.
function calm(c, { host, user, t }) {
  const { pick, int } = c, tools = ['msedge.exe', 'outlook.exe', 'teams.exe', 'excel.exe']
  c.bases ||= ['db-' + c.word(), 'db-' + c.word()]
  const file = () => c.add('files', { t, host, user, action: pick(['opened', 'saved', 'opened', 'renamed']), proc: pick(tools), target: `D:\\users\\${user}\\${paper(c)}`, bytes: int(900, 900000) })
  return pick([
    file, file,
    () => c.add('programs', { t, host, user, action: 'started', parent: 'explorer.exe', proc: pick(tools), cmd: pick(tools) }),
    () => c.add('names', { t, host, user, action: 'lookup', proc: pick(tools), query: pick(c.sites) }),
    () => c.add('database', { t, host, user, action: 'select', src: `10.3.${int(1, 60)}.${int(2, 250)}`, dst: pick(c.bases), rows: int(1, 400), cmd: 'select name from ' + pick(['orders', 'stock', 'hours']) }),
    () => (host === c.host || user === c.user ? 0 : c.add('access', { t, host, user, action: 'login', src: `10.3.${int(1, 60)}.${int(2, 250)}` })),
  ])()
}

const nest = (o) => {
  const out = {}
  for (const [k, v] of Object.entries(o)) {
    const way = k.split('.')
    let at = out
    for (const p of way.slice(0, -1)) at = at[p] ||= {}
    at[way.at(-1)] = v
  }
  return out
}
const quote = (x) => (/[";\n]/.test(x) ? `"${String(x).replaceAll('"', '""')}"` : String(x))
const LAYOUTS = [
  { end: 'csv', head: (keys) => keys.join(';'), row: (o) => Object.values(o).map(quote).join(';') },
  { end: 'jsonl', row: (o) => JSON.stringify(nest(o)) },
  {
    end: 'log',
    row: (o, e, file) => `${Object.values(o)[0]} ${e.host} ${file}[${1000 + (Math.round(e.t) % 7000)}]: ` +
      Object.entries(o).slice(2).filter(([, v]) => v !== '').map(([k, v]) => `${k}=${/\s/.test(v) ? `"${String(v).replaceAll('"', "'")}"` : v}`).join(' '),
  },
]
const alert = (rule, time, about) => ['alert.txt', `ALERT\n${rule}\nTime: ${time}\n${Object.entries(about).map(([k, v]) => `${k}: ${v}`).join('\n')}\n`]
module.exports = { KINDS, OPEN, NAMES, FILES, LAYOUTS, calm, alert, trickInHarmless: true }
