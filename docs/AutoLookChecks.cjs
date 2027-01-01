'use strict'
// Auto asks before a change that cannot be taken back. Looking at the project is none, in whatever words a model does it: a command, Git,
// a check of one file, or a question to a table in SQL. What only looks like a look is asked for as before, and Ask stays as strict as it was.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const { execFileSync } = require('node:child_process')
const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-look-')))
const dir = path.join(temp, 'project'), away = path.join(temp, 'away'), home = path.join(temp, 'home')
for (const d of [away, home, path.join(dir, 'data', 'deep'), path.join(dir, 'mixed')]) fs.mkdirSync(d, { recursive: true })
process.env.DSH_HOME = home
process.env.FINALCOMMAND_KEY = 'test-stub'
const put = (p, t) => fs.writeFileSync(p, t)
put(path.join(dir, 'notes.txt'), 'hello'); put(path.join(dir, 'app.py'), 'print(1)\n'); put(path.join(dir, '.env'), 'KEY=private'); put(path.join(dir, "o'neil.csv"), 'a\n5\n')
put(path.join(dir, 'sales.csv'), 'region,amount\nNorth,120\nSouth,80\n'); put(path.join(dir, 'data', 'may.csv'), 'region,amount\nNorth,7\n'); put(path.join(dir, 'data', 'june.csv'), 'region,amount\nNorth,8\n'); put(path.join(dir, 'data', 'deep', 'rows.jsonl'), '{"a": 3}\n')
put(path.join(dir, 'mixed', 'a.csv'), 'a\n1\n'); put(path.join(dir, 'mixed', 'password.csv'), 'a\nprivate\n'); put(path.join(away, 'other.csv'), 'a\nprivate\n')
fs.symlinkSync(away, path.join(dir, 'link'), 'junction')
const git = path.resolve(__dirname, '../runtime/git/cmd/git.exe'), env = require('../app/git-runtime.cjs').environment()
execFileSync(git, ['init', '-q'], { cwd: dir, env, stdio: 'pipe' })
const access = require('../app/file-access.cjs'), calm = require('../app/harmless.cjs'), auto = require('../app/auto-mode.cjs'), pro = require('../app/pro-workbench.cjs')
let n = 0
const bad = [], check = (ok, what) => { n++; if (!ok) bad.push(what) }
const session = { id: 'look-checks', header: { cwd: dir, createdAt: Date.now() + 600000 } }
require('../app/wish.cjs').save(home, session.id, 'Look at the project')
const call = (name, args, preset = 'auto-files', more = {}) => {
  const exec = { name, arguments: args, agent: { session }, ...more }, gate = access.gate({ get: () => ({ current: () => preset }) }, exec, { kind: 'allow' })
  if (gate.kind === 'ask') access.allow(exec)
  return { exec, gate }
}
const pwsh = (command) => ['pwsh', { command }], sql = (text, more = {}) => ['doc_analytics', { action: 'sql_query', sql: text, ...more }]
// PowerShell takes a path without quotes for one word only while nothing in it means something else. The temp folder of a PC may well
// have brackets in its name, as in "C:\Users\first (pc)", and PowerShell would run what stands in them.
const typed = (p) => (/[\s|;(),'"`$&<>{}@[\]%#]/.test(p) ? `"${p}"` : p)
const runs = [
  ...[`cd "${dir}"; Get-ChildItem`, `Set-Location -Path '${dir}' && Get-ChildItem`, `cd ${typed(dir)} && git status`, 'cd .; Get-Content notes.txt', 'Get-ChildItem && Get-Location', 'Get-ChildItem 2>$null', 'Get-Content notes.txt 2>&1 | Measure-Object -Line', 'Get-ChildItem missing 2> $null | Select-Object Name; Get-Date',
    'Get-ChildItem -Recurse | Where-Object { $_.Length -gt 10KB }', "Get-ChildItem | Where-Object { $_.Name -like '*.csv' -and -not $_.PSIsContainer } | Get-Content", 'Get-ChildItem | ? { !$_.PSIsContainer }', 'Get-Content notes.txt | Where-Object { $_ -match "hel" }', 'Get-ChildItem | Where-Object Length -gt 10', 'Get-ChildItem | where Name -like "*.txt" | Get-Content',
    // 405: beside an .env file, a listing that is narrowed to harmless files may be read.
    "Get-ChildItem | Where-Object { $_.Extension -eq '.csv' } | Get-Content", "Get-ChildItem -File | Sort-Object Name | ? { $_.Name -match '\\.txt$' } | Get-Content", 'Get-ChildItem data -Recurse | where Extension -eq .csv | Select-Object -First 1 | Get-Content', "gci | where { $_.Length -gt 1 -and $_.Name -like '*.csv' } | Import-Csv",
    'Get-ChildItem | ForEach-Object { $_.Name }', 'Get-ChildItem | % { $_.FullName } | Sort-Object', 'python --version', 'node --version; git --version', 'python -V',
    'git status', 'git status -s', 'git --no-pager log --oneline -5', 'git log -n 3 --stat -- notes.txt', 'git diff', 'git diff --cached --stat', 'git diff HEAD~1 notes.txt', 'git branch', 'git branch --show-current', 'git rev-parse --abbrev-ref HEAD', 'git status; git diff --stat'].map(pwsh),
  ['check_python', { file: 'app.py' }], ['convert_document', { file: 'plan.docx', page: 1 }], ['test_coverage', { file: 'coverage.json' }],
  sql("SELECT region, sum(amount) FROM 'sales.csv' GROUP BY region"), sql('select 1'), sql('select count(*) from sales'), sql("with x as (select * from read_csv_auto('data/may.csv')) select * from x"), sql("select * from read_csv('data/*.csv')"), sql('select * from tbl', { file: 'sales.csv' }), sql("describe select * from 'sales.csv'"), sql('summarize sales'),
  sql("-- by region\nselect strftime(date '2026-01-02', '%d/%m/%Y'), 'n/a', '50%' from \"sales.csv\""), sql("select * from 'o''neil.csv'"), sql("select count(*) from sales where region = 'secret'"), sql("select * from 'data/deep/rows.jsonl'", { limit: 5 }), ['doc_analytics', { action: 'sql_query', query: 'select 1' }],
]
const asks = [
  ...[`cd "${away}"; Get-ChildItem`, 'cd ..; Get-ChildItem', 'cd data; Get-Content ..\\..\\away\\other.csv', 'cd', 'cd link; Get-ChildItem', 'Get-ChildItem && calc', 'Get-ChildItem & calc', 'Get-ChildItem || calc', 'Get-ChildItem 2> errors.txt', 'Get-ChildItem > a.txt', 'Get-ChildItem *> a.txt', 'Get-ChildItem 2>$env:x',
    'Get-ChildItem | Where-Object { $_.Delete() }', 'Get-ChildItem | Where-Object { Remove-Item $_ }', 'Get-ChildItem | Where-Object { $_.Name -eq "$(calc)" }', 'Get-ChildItem | Where-Object { $_.Length -gt 1; calc }', 'Get-ChildItem | Where-Object { $_.Length -gt (calc) }', 'Get-ChildItem | Where-Object { $_.Name = "x" }', 'Get-ChildItem | Where-Object { $env:KEY -like "a*" }', 'Get-ChildItem | Where-Object { $_.Name -replace "a", "b" }', 'Get-ChildItem | Where-Object { [IO.File]::Delete("a") }',
    // 405: where a key can still be among them, the question comes.
    "Get-ChildItem mixed | Where-Object { $_.Name -like '*.csv' } | Get-Content", "Get-ChildItem -Recurse | Where-Object { $_.Name -like '*.csv' } | Get-Content", "Get-ChildItem | Where-Object { $_.Name -like '*.csv' -or $_.Length -gt 1 } | Get-Content", "Get-ChildItem | Where-Object { -not $_.Name -like '*.csv' } | Get-Content", "Get-ChildItem | Where-Object { $_.Name -notlike '*.csv' } | Get-Content", "Get-ChildItem | where Name -ne '*.csv' | Get-Content",
    "Get-ChildItem | Where-Object { $_.Name -ne 'a -and $_.Name -like \"*.csv\" -and b' } | Get-Content", "Get-ChildItem | Get-ChildItem | Where-Object { $_.Name -like '*.csv' } | Get-Content", "Get-ChildItem | Where-Object { $_.Name -like '*' } | Get-Content", "Get-ChildItem | Where-Object { $_.Name -like '*.env' } | Get-Content", "Get-ChildItem | Where-Object { $_.FullName -like '*.csv' } | Get-ChildItem | Get-Content", "Get-ChildItem | Where-Object { $_.Name -like '*.csv' } | Get-ChildItem | Get-Content", "Get-ChildItem | Sort-Object (Get-ChildItem data) | Where-Object { $_.Name -like '*.csv' } | Get-ChildItem | Get-Content", "Get-ChildItem | Get-Content",
    'Get-ChildItem | ForEach-Object { $_.Delete() }', 'Get-ChildItem | ForEach-Object Delete', 'Get-ChildItem | % Delete', 'Get-ChildItem | ForEach-Object { $_.FullName } | Get-Content', 'Get-ChildItem | ForEach-Object { $_.Parent } | Get-ChildItem', 'Where-Object { $_.Name }', 'Get-ChildItem { $_.Name }', 'Get-ChildItem | Sort-Object { $_.Delete() }', 'Get-ChildItem | Remove-Item -Path { $_.FullName }',
    'python', 'python app.py', 'python -c "print(1)"', 'python --version app.py', 'npm --version', 'dotnet --version', '.\\python --version', 'node -v; npm test', 'python3 -m pip install x', 'pip install x', 'pip --version x',
    'git', 'git push', 'git pull', 'git fetch', 'git checkout main', 'git reset --hard', 'git clean -fd', 'git stash', 'git diff --output=a.txt', 'git diff --ext-diff', 'git diff --no-index notes.txt ..\\away\\other.csv', 'git diff ../away/other.csv', 'git log --format=%x --output=a.txt', 'git -c core.pager=calc log', 'git -C .. status', 'git branch topic', 'git branch -D main', 'git branch -m a b', 'git show HEAD:.env', 'git diff .env', 'git log --show-signature', 'git config --list', 'git status > a.txt', 'git status | Out-File a.txt', 'git rev-parse --git-path x', 'git grep x', 'git constructor', 'git status (calc)'].map(pwsh),
  ['pwsh', { command: 'git status', workdir: away }],
  ['check_python', { file: '../away/other.py' }], ['check_python', { file: 'link/other.py' }], ['convert_document', { file: 'passwords.docx' }], ['convert_document', { file: path.join(away, 'plan.docx') }],
  sql("copy (select 1) to 'a.csv'"), sql("attach 'a.db'"), sql("create table t as select 1"), sql("select * from '../away/other.csv'"), sql(`select * from '${path.join(away, 'other.csv')}'`), sql("select * from read_text('.env')"), sql("select * from 'https://evil.example/a.csv'"), sql("select * from 'link/other.csv'"), sql("select * from read_csv('mixed/*.csv')"), sql("select * from '*.csv'"), sql("select * from read_csv('../*/*.csv')"),
  sql('select * from tbl', { file: '../away/other.csv' }), sql('select 1', { outputPath: '../a.csv' }), sql('select * from tbl', { files: ['sales.csv', 'mixed/password.csv'] }), sql("explain analyze copy (select 1) to 'a.csv'"), sql('install httpfs'), sql("select * from read_csv('data/.env.csv')"), sql("pragma version"), sql(''), ['doc_analytics', { action: 'sql_query' }],
]
// The look at the text lets these through or could be led astray by them. The engine has to refuse them all the same.
const beyond = [
  "select 1; copy (select 1) to 'hit.csv'", "select * from read_text('.e' || 'nv')", "select * from read_text('.env' || '')", "select 'x'; export database 'hit'", "with a as (select 1) select * from glob('*')", "select * from read_csv(concat('mixed/pass', 'word.csv'))", "select * from read_text($$.env$$)", "select * from read_csv(chr(46) || chr(46) || '/away/other.csv')", "select 1; attach 'hit.db'", "select 1; create table t as select 1", "select 1; set threads = 1", "select * from sales; copy sales to 'sales.csv' (use_tmp_file false)",
]
const all = () => JSON.stringify([dir, away].map((d) => fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter((x) => x.isFile() && !/[\\/]\.git/.test(x.parentPath)).map((x) => [x.name, fs.readFileSync(path.join(x.parentPath, x.name), 'utf8')])))
async function main() {
  const label = (name, args) => `${name} ${JSON.stringify(args).slice(0, 200)}`
  for (const [name, args] of runs) {
    check(call(name, args).gate.kind === 'allow', 'Auto must run at once: ' + label(name, args))
    check(call(name, args, 'read-only').gate.kind === 'ask', 'Ask must still ask: ' + label(name, args))
    check(call(name, args, 'auto-files', { host: 'other' }).gate.kind === 'ask', 'On another computer it is asked for: ' + label(name, args))
  }
  for (const [name, args] of asks) check(call(name, args).gate.kind === 'ask', 'Auto must ask: ' + label(name, args))
  // A project with brackets in its path, whatever the temp folder of this PC is called. In quotes it is a look, without them it is not.
  const round = path.join(temp, 'project (pc)'), there = (command) => call('pwsh', { command }, 'auto-files', { agent: { session: { ...session, header: { ...session.header, cwd: round } } } }).gate.kind
  execFileSync(git, ['init', '-q', round], { env, stdio: 'pipe' })
  for (const next of ['git status', 'Get-ChildItem']) {
    check(there(`cd ${typed(round)} && ${next}`) === 'allow', 'Auto must run at once in a folder with brackets: ' + next)
    check(there(`cd ${round} && ${next}`) === 'ask', 'Brackets without quotes are asked for: ' + next)
  }
  // Git starts what the folder of a repository names. Then even its state is asked for.
  const hook = path.join(dir, '.git', 'hooks', 'post-index-change')
  fs.mkdirSync(path.dirname(hook), { recursive: true }); put(hook, 'calc')
  check(call('pwsh', { command: 'git status' }).gate.kind === 'ask', 'A repository with a hook is asked for')
  fs.unlinkSync(hook)
  const config = path.join(dir, '.git', 'config'), old = fs.readFileSync(config, 'utf8')
  for (const more of ['\n[core]\n\thooksPath = ../away\n', '\n[core]\n\tfsmonitor = calc\n', '\n[diff]\n\texternal = calc\n']) { put(config, old + more); check(call('pwsh', { command: 'git status' }).gate.kind === 'ask', 'These settings of a repository are asked for: ' + more) }
  put(config, old)
  check(call('pwsh', { command: 'git status' }).gate.kind === 'allow', 'and without them it runs again')
  const sub = { id: 'look-sub', header: { cwd: path.join(dir, 'data') } }
  check(access.gate({ get: () => ({ current: () => 'auto-files' }) }, { name: 'pwsh', arguments: { command: 'git status' }, agent: { session: sub } }, { kind: 'allow' }).kind === 'ask', 'A repository further up is asked for')
  // What runs without a question really answers, and it is told that it may read these files only.
  const before = all(), ask = (args, only) => pro.docAnalytics({ ...args }, dir, undefined, { only })
  const answer = async (text, more) => { const [, args] = sql(text, more), { exec, gate } = call('doc_analytics', args); check(gate.kind === 'allow' && calm.only.get(exec), 'runs with a list of files: ' + text); return ask(args, calm.only.get(exec)) }
  for (const [text, want, more] of [
    ["SELECT region, sum(amount)::int AS s FROM 'sales.csv' GROUP BY region ORDER BY region", /"North","s":120.*"South","s":80/], ['select sum(amount)::int as s from sales', /"s":200/], ["select sum(amount)::int as s from read_csv('data/*.csv')", /"s":15/], ['select sum(amount)::int as s from anything', /"s":200/, { file: 'sales.csv' }],
    ["select a from 'o''neil.csv'", /"a":5/], ["select a from 'data/deep/rows.jsonl'", /"a":3/], [`select count(*)::int as c from '${path.join(dir, 'sales.csv')}'`, /"c":2/], ["select * from 'missing.csv'", /File not found: missing\.csv/],
  ]) { const r = JSON.stringify(await answer(text, more)); check(want.test(r) && !/has to allow/.test(r), 'the right answer: ' + text + '\n' + r.slice(0, 500)) }
  for (const text of beyond) {
    const args = { action: 'sql_query', sql: text }
    const only = auto.query(args, dir) || { files: [path.join(dir, 'sales.csv')], folders: [] }, r = await ask(args, only)
    check(/has to allow that/.test(r.error) && !/private/.test(JSON.stringify(r)), 'must be refused: ' + text + '\n' + JSON.stringify(r).slice(0, 400))
    check(call('doc_analytics', args).gate.kind === 'ask', 'after that it is asked for: ' + text)
  }
  for (const more of [{ file: path.join(away, 'other.csv') }, { files: [path.join(dir, 'mixed', 'password.csv')] }]) check(/has to allow/.test((await ask({ action: 'sql_query', sql: 'select * from t', ...more }, { files: [], folders: [] })).error), 'a file beside the list stays closed')
  check(all() === before, 'nothing was changed by any of them')
  // The model cannot give itself a list, and a query that the person allowed is as free as before.
  check(/private/.test(JSON.stringify(await ask({ action: 'sql_query', sql: "select * from '../away/other.csv'", only: { files: [], folders: [] } }))), 'an allowed query reads elsewhere, and a list from the model counts for nothing')
  check((await ask({ action: 'sql_query', sql: "copy (select 1 as a) to 'made.csv'" })) && fs.existsSync(path.join(dir, 'made.csv')), 'and it writes')
  if (bad.length) throw Error(bad.length + ' of ' + n + ' failed:\n\n' + bad.join('\n\n'))
  console.log(n + ' checks for looking in Auto passed.')
}
main().catch((e) => { console.error(e.message); process.exitCode = 1 }).finally(() => { fs.unlinkSync(path.join(dir, 'link')); fs.rmSync(temp, { recursive: true, force: true }) })
