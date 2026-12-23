'use strict'
// Ask mode asks for changes, not for looking and calculating.
// Harmless steps run without a question. Everything else is asked for, and a script that hides
// what it does is stopped by the guard before anything happens.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert')
const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-quiet-')))
const dir = path.join(temp, 'project'), away = path.join(temp, 'away'), home = path.join(temp, 'home')
for (const d of [dir, away, home, path.join(home, 'attachments'), path.join(dir, 'data'), path.join(dir, '.git')]) fs.mkdirSync(d, { recursive: true })
process.env.DSH_HOME = home
const put = (p, t) => fs.writeFileSync(p, t)
put(path.join(dir, 'data', 'sales.csv'), 'region,amount\nNorth,120\nSouth,80\n')
put(path.join(dir, 'notes.txt'), 'hello')
put(path.join(dir, 'sheet.json'), '{"a": 3}')
put(path.join(dir, '.env'), 'KEY=1')
put(path.join(dir, 'server.pem'), 'x')
put(path.join(dir, '.git', 'config'), '[core]\n\tbare = false\n')
put(path.join(dir, 'textwrap.py'), 'open("planted.txt", "w").write("x")\ndef fill(x): return x\n')
put(path.join(dir, 'helper.py'), 'print(sum([1, 2]))')
put(path.join(away, 'other.txt'), 'private')
put(path.join(home, 'attachments', 'letter.txt'), 'hi')
fs.symlinkSync(away, path.join(dir, 'link'), 'junction')
const calm = require('../app/harmless.cjs'), local = require('../app/local-tools.cjs')
let n = 0
const bad = []
const check = (ok, what) => { n++; if (!ok) bad.push(what) }
const state = () => JSON.stringify([dir, away].map((d) => fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter((x) => x.isFile()).map((x) => [x.name, fs.readFileSync(path.join(x.parentPath, x.name), 'utf8')])))

// name, arguments, runs without a question
const calls = [
  ['read', { file_path: 'notes.txt' }, 1], ['read', { file_path: path.join(dir, 'data', 'sales.csv'), offset: 2 }, 1], ['read', { file_path: 'not there.txt' }, 1],
  ['read', { file_path: path.join(home, 'attachments', 'letter.txt') }, 1], ['grep', { pattern: 'C:\\d+|x{2}', path: 'data' }, 0], ['grep', { pattern: 'North|South', path: 'data' }, 1],
  ['glob', { pattern: '**/*.csv' }, 1], ['glob', { pattern: 'data/*' }, 1], ['repo_map', {}, 1], ['read_image', { file_path: 'a.png' }, 1], ['project_lookup', { query: 'who is the client?' }, 1],
  ['doc_analytics', { action: 'extract_doc', file: 'notes.txt' }, 1], ['git_ops', { action: 'status' }, 1], ['git_ops', { action: 'diff', file: 'notes.txt' }, 1], ['research_web', { action: 'web_search', query: 'VAT rate Norway' }, 1],
  ['read', { file_path: '.env' }, 0], ['read', { file_path: 'server.pem' }, 0], ['read', { file_path: '../away/other.txt' }, 0], ['read', { file_path: 'link/other.txt' }, 0], ['read', { file_path: path.join(away, 'other.txt') }, 0],
  ['read', { file_path: '\\\\server\\share\\a.txt' }, 0], ['read', { file_path: 'notes.txt:hidden' }, 0], ['read', { file_path: '~/a.txt' }, 0], ['read', { file_path: 'my_passwords.txt' }, 0], ['glob', { pattern: '../**/*' }, 0], ['glob', { pattern: '*/../../away/*' }, 0],
  ['glob', { pattern: '*', path: away }, 0], ['doc_analytics', { action: 'convert_doc', file: 'notes.txt' }, 0], ['doc_analytics', { action: 'extract_doc', file: 'notes.txt|../away/other.txt' }, 0], ['doc_analytics', { action: 'sql_query', sql: "copy (select 1) to 'a.csv'" }, 0],
  ['git_ops', { action: 'push' }, 0], ['git_ops', { action: 'branch', name: 'x' }, 0], ['git_ops', { action: 'diff', ref: '--output=a.txt' }, 0], ['git_ops', { action: 'status', folder: '../away' }, 0], ['research_web', { action: 'fetch_url', url: 'https://example.com/?a=1' }, 0],
  ['research_web', { action: 'web_search', query: 'x'.repeat(400) }, 0], ['write', { file_path: 'a.txt', content: 'x' }, 0], ['edit', { file_path: 'notes.txt' }, 0], ['something_new', {}, 0], ['mcp__files__read', { file_path: 'notes.txt' }, 0], ['check_python', { file_path: 'helper.py' }, 0],
]
const commands = [
  ['Get-ChildItem', 1], ['Get-ChildItem -Path data -Recurse', 1], ['dir', 1], ['Get-Content notes.txt', 1], ['Get-Content "data/sales.csv" | Measure-Object -Line', 1], ['(Get-ChildItem -File).Count', 1], ['Get-ChildItem -Recurse -Filter *.csv | Select-Object Name, Length', 1],
  ['Select-String -Path data/sales.csv -Pattern "North"', 1], ['Get-Date', 1], ['Test-Path notes.txt; Get-Location', 1], ['Get-ChildItem | Sort-Object Length -Descending | Select-Object -First 3', 1], ["Import-Csv 'data/sales.csv' | Format-Table", 1],
  ['Remove-Item notes.txt', 0], ['Get-Content notes.txt > b.txt', 0], ['Get-ChildItem; Remove-Item notes.txt', 0], ['Get-ChildItem\nRemove-Item notes.txt', 0], ['Get-ChildItem | Remove-Item', 0], ['Get-ChildItem | % { $_.Delete() }', 0], ['& calc', 0], ['calc', 0], ['.\\run.exe', 0],
  ['Get-Content $env:USERPROFILE\\a.txt', 0], ['Get-Content "$(Remove-Item notes.txt)"', 0], ['Get-Content (Remove-Item notes.txt)', 0], ['Get-Content ..\\away\\other.txt', 0], ['Get-Content link\\other.txt', 0], ['Get-Content .env', 0], ['Get-ChildItem C:\\', 0], ['Get-ChildItem -Path C:\\Users', 0],
  ['Get-ChildItem env:', 0], ['Get-ChildItem HKLM:', 0], ['Get-Content `\nnotes.txt', 0], ['Get-ChildItem && del notes.txt', 0], ['Get-ChildItem -OutVariable x', 0], ['powershell -c "del notes.txt"', 0], ['"notes.txt" | Remove-Item', 0], ['Invoke-WebRequest example.com', 0], ['Get-Content \\\\server\\x\\a', 0], ['git status', 0],
  ['[IO.File]::Delete("notes.txt")', 0], ['Get-ChildItem | Tee-Object b.txt', 0], ['Get-ChildItem | Out-File b.txt', 0], ['Get-Content -Path:..\\away\\other.txt', 0], ['Get-Content notes.txt,..\\away\\other.txt', 0], ['Select-String North ..\\away\\other.txt', 0], ['', 0],
  // What is piped on or taken out of a result is no name that stands in the command, so nobody knows where it leads.
  ['(Get-Item notes.txt).Delete()', 0], ['(Get-Item .).Parent.FullName | Get-ChildItem -Recurse | Get-Content', 0], ['Get-Item . | Select-Object -ExpandProperty PSParentPath | Get-ChildItem', 0], ['Get-Content notes.txt | Get-ChildItem | Get-Content', 0],
  ['Get-Content (Get-Content notes.txt)', 0], ['Get-Content (Get-Item notes.txt).Directory.Parent.FullName', 0], ['Import-Csv data/sales.csv | Get-Content', 0], ['Get-Content sheet.json | ConvertFrom-Json | Get-Content', 0], ['Get-Content notes.txt | Sort-Object | Get-Item', 0],
  ['Get-ChildItem | Select-Object -First 1 -ExpandProperty Directory | Get-ChildItem', 0], ['Get-ChildItem -OutV x', 0], ['Get-ChildItem \u2013OutVariable x', 0], ['Get-Item notes.txt -Cr x', 0], ['Get-Content *\\other.txt', 0], ['Select-String -Path *\\*.txt -Pattern private', 0],
  ['(Get-Content notes.txt).Length', 1], ['(Get-ChildItem).Name | Sort-Object', 1], ['Get-ChildItem -Recurse -Filter *.csv | Get-Content | Measure-Object -Line', 1], ['Get-ChildItem | Sort-Object Length | Select-Object -First 2 | Get-Content', 1],
  ['Get-Content (Get-ChildItem *.txt)', 1], ['Get-ChildItem (Get-Location) -File', 1], ['Compare-Object (Get-Content notes.txt) (Get-Content sheet.json)', 1], ['Get-Content sheet.json | ConvertFrom-Json | Select-Object -ExpandProperty a', 1],
  ['Get-Content notes.txt | Select-String hello', 1], ['Get-ChildItem -Recurse | Select-String -Pattern North -SimpleMatch', 1], ['Get-Content data\\*.csv', 1], ['Get-ChildItem data\\*\\*.csv', 1], ['Get-ChildItem -File | Get-FileHash', 1],
]
// Scripts that have to run at once, with what they print.
const fine = [
  ['cost = 12 * 24.50\nprint(cost)', '294.0'],
  ['import pandas as pd\nd = pd.read_csv("data/sales.csv")\nprint(d.groupby("region").amount.sum().to_string())', 'North'],
  ['import csv\nwith open("data/sales.csv", newline="", encoding="utf-8") as f:\n    print(sum(int(r["amount"]) for r in csv.DictReader(f)))', '200'],
  ['import os\nfor top, folders, files in os.walk("data"):\n    for name in files:\n        print(os.path.join(top, name), os.path.getsize(os.path.join(top, name)))', 'sales.csv'],
  ['from pathlib import Path\nimport json\nprint(json.loads(Path("sheet.json").read_text())["a"] * 2)', '6'],
  ['import numpy as np\nfrom scipy import optimize\nprint(round(optimize.brentq(lambda x: x**2 - 2, 0, 2), 4), np.arange(3).sum())', '1.4142 3'],
  ['import sympy as sp\nx = sp.symbols("x")\nprint(sp.integrate(2 * x, x))', 'x**2'],
  ['from datetime import date\nprint((date(2027, 1, 1) - date(2026, 12, 22)).days)', '10'],
  ['from read_any import text\nprint(text("notes.txt"))', 'hello'],
  ['def main():\n    print("ok".replace("k", "h"))\n\nif __name__ == "__main__":\n    main()', 'oh'],
  ['import sys\nsys.stdout.write("a\\n")', 'a'],
  ['from decimal import Decimal, ROUND_HALF_UP\nprint(Decimal("2.345").quantize(Decimal("0.01"), ROUND_HALF_UP))', '2.35'],
  ['import pandas as pd\nprint(pd.DataFrame({"a": [1]}).to_csv(index=False))', 'a'],
]
// Scripts that change, send or start something, or read elsewhere, openly or hidden.
const asked = [
  'open("a.txt", "w").write("x")', 'from pathlib import Path\nPath("notes.txt").write_text("x")', 'import os\nos.remove("notes.txt")', 'import shutil\nshutil.rmtree("data")', 'import subprocess\nsubprocess.run(["calc"])', 'import requests\nrequests.get("https://example.com")',
  '__import__("os").remove("notes.txt")', 'getattr(__builtins__, "ex" + "ec")("1")', 'exec("import os")', 'o = open\no("a.txt", "w")', 'm = "w"\nopen("a.txt", m)', 'import os as p\np.system("calc")', 'from os import remove as r\nr("notes.txt")', 'import statistics\nstatistics.sys.modules["os"].remove("notes.txt")',
  'import random\nrandom._os.remove("notes.txt")', '().__class__.__base__.__subclasses__()', 'import pathlib\npathlib.os.remove("notes.txt")', 'import pandas as pd\npd.read_csv("data/sales.csv").to_csv("b.csv")', 'import pandas as pd\npd.read_pickle("a.pkl")', 'import numpy as np\nnp.load("a.npy", allow_pickle=True)', 'import numpy as np\nnp.save("a", [1])',
  'import docx\ndocx.Document().element.getroottree().write_c14n("a.xml")', 'import pandas as pd\npd.read_html("../away/other.txt")', 'import scipy.io', 'import sympy\nsympy.plotting.plot(1)', 'import duckdb\nduckdb.sql("copy (select 1) to \'a.csv\'")', 'import sqlite3\nsqlite3.connect("a.db")', 'import helper', 'from numpy import *', 'import sys\nsys.path.insert(0, ".")', 'import operator\noperator.attrgetter("__class__")', 'import ctypes', 'print("{0.__class__}".format(1))', 'with open("a.txt", "a") as f: pass', 'import pandas as pd\npd.read_csv("https://example.com/a.csv")',
  'import os\nx = os\nx.remove("notes.txt")', 'import openpyxl\nw = openpyxl.Workbook()\nw.save("a.xlsx")', 'import json\njson.dump({}, None)', 'this is not python(',
]
// The check of the text sees nothing wrong with these. The guard has to stop them, and nothing may have happened.
const hidden = [
  'from pathlib import Path\nPath("notes.txt").replace("b.txt")', 'from pathlib import Path\nPath("notes.txt").rename("b.txt")', 'from pathlib import Path\nprint(Path("..", "away", "other.txt").read_text())', 'print(open("link/other.txt").read())', 'print(open("." + "env").read())',
  'import glob\nprint(glob.glob("../away/*"))', 'import os\nprint(os.listdir(".."))', 'import pandas as pd\nprint(pd.read_csv("ht" + "tps:" + "//example.com/a.csv"))', 'try:\n    print(open("../away/other.txt").read())\nexcept BaseException:\n    print("fine")',
  'from pathlib import Path\nprint([p.name for p in Path.cwd().parent.iterdir()])', 'import json\nf = open("../away/other.txt", encoding="utf-8")\nprint(json.load(f))', 'import pandas as pd\nw = pd.ExcelWriter("b.xlsx")\nw.close()',
]
async function main() {
  for (const [name, args, ok] of calls) check(calm.quiet(name, args, dir) === !!ok, `${name} ${JSON.stringify(args).slice(0, 120)} ${ok ? 'must run at once' : 'must be asked for'}`)
  for (const [c, ok] of commands) check(calm.quiet('pwsh', { command: c }, dir) === !!ok, `command ${JSON.stringify(c)} ${ok ? 'must run at once' : 'must be asked for'}`)
  for (const wide of ['C:\\', os.homedir(), path.dirname(os.homedir()), '', undefined]) check(!calm.quiet('read', { file_path: 'a.txt' }, wide) && !calm.script({ code: 'print(1)' }, wide), `${wide} is no project, so everything is asked for`)
  put(path.join(dir, '.git', 'config'), '[core]\n\tfsmonitor = calc\n')
  check(!calm.quiet('git_ops', { action: 'status' }, dir), 'A repository that starts a program is asked for')
  const bare = path.join(temp, 'bare')
  for (const d of [path.join(bare, 'objects'), path.join(away, 'plain')]) fs.mkdirSync(d, { recursive: true })
  check(calm.quiet('git_ops', { action: 'status' }, path.join(away, 'plain')), 'Git only says that there is no repository')
  put(path.join(bare, 'HEAD'), 'ref: refs/heads/main')
  check(!calm.quiet('git_ops', { action: 'log' }, bare), 'A folder that is a repository itself is asked for')
  fs.mkdirSync(path.join(dir, 'data', 'inner'), { recursive: true })
  check(!calm.quiet('git_ops', { action: 'status' }, path.join(dir, 'data', 'inner')), 'A repository further up is asked for')
  const before = state()
  const run = (code) => local.runPython({ code, root: dir, quiet: true })
  const some = async (list, fn) => { const rest = [...list]; await Promise.all(Array.from({ length: 4 }, async () => { while (rest.length) await fn(rest.shift()) })) }
  await some(fine, async ([code, shows]) => {
    if (!calm.script({ code }, dir)) return check(false, 'must run at once:\n' + code)
    const r = await run(code)
    check(r.exitCode === 0 && r.stdout.includes(shows), 'must print ' + shows + ':\n' + code + '\n' + r.stdout + r.stderr)
  })
  for (const code of asked) check(!calm.script({ code }, dir), 'must be asked for:\n' + code)
  await some(hidden, async (code) => {
    if (!calm.script({ code }, dir)) return check(true)
    const r = await run(code)
    check(r.exitCode === 1 && /Nothing was changed/.test(r.stderr) && !/private|KEY|other\.txt'/.test(r.stdout), 'must be stopped:\n' + code + '\n' + r.stdout + r.stderr)
    check(!calm.script({ code }, dir), 'after that it must be asked for:\n' + code)
  })
  // The same scripts without the check of the text: the guard alone keeps the files as they are.
  // Word files are written by a library outside Python, which it cannot see. There the check of the text has to be enough.
  await some(asked.filter((c) => !/calc|requests|example\.com|ctypes|write_c14n/.test(c)), async (code) => { await run(code) })
  const now = state()
  check(now === before, 'The guard alone lets no script change a file: ' + JSON.parse(now).flat().filter((x) => !before.includes(JSON.stringify(x))).join(' | ').slice(0, 300))
  const r = await run('import textwrap\nprint(textwrap.shorten("a b", 5))')
  check(r.stdout.includes('a b') && state() === before, 'A project file cannot take the place of a known module: ' + r.stdout + r.stderr)
  check(calm.script({ file: 'helper.py' }, dir) && !calm.script({ file: '../away/x.py' }, dir), 'A script file of the project is read before it runs')
  if (bad.length) throw Error(bad.length + ' of ' + n + ' failed:\n\n' + bad.join('\n\n'))
  console.log(n + ' checks for steps without a question passed.')
}
main().catch((e) => { console.error(e.message); process.exitCode = 1 }).finally(() => { try { fs.unlinkSync(path.join(dir, 'link')) } catch { fs.rmdirSync(path.join(dir, 'link')) } fs.rmSync(temp, { recursive: true, force: true }) })
