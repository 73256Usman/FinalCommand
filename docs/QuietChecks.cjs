'use strict'
// Ask mode asks for changes, not for looking and calculating.
// Harmless steps run without a question. Everything else is asked for, and a script that hides
// what it does is stopped by the guard before anything happens.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert')
const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-quiet-')))
const dir = path.join(temp, 'project'), away = path.join(temp, 'away'), home = path.join(temp, 'home')
for (const d of [dir, away, home, path.join(home, 'attachments'), path.join(dir, 'data')]) fs.mkdirSync(d, { recursive: true })
const git = (cwd, ...a) => require('node:child_process').execFileSync(path.resolve(__dirname, '../runtime/git/cmd/git.exe'), ['-c', 'user.name=QA', '-c', 'user.email=qa@example.invalid', '-c', 'advice.addEmbeddedRepo=false', ...a], { cwd, env: require('../app/git-runtime.cjs').environment(), stdio: 'pipe' })
process.env.DSH_HOME = home
const put = (p, t) => fs.writeFileSync(p, t)
put(path.join(dir, 'data', 'sales.csv'), 'region,amount\nNorth,120\nSouth,80\n')
put(path.join(dir, 'notes.txt'), 'hello')
put(path.join(dir, 'sheet.json'), '{"a": 3}')
put(path.join(dir, '.env'), 'KEY=1')
put(path.join(dir, 'server.pem'), 'x')
git(dir, 'init', '-q')
put(path.join(dir, 'textwrap.py'), 'open("planted.txt", "w").write("x")\ndef fill(x): return x\n')
put(path.join(dir, 'helper.py'), 'print(sum([1, 2]))')
put(path.join(away, 'other.txt'), 'private')
// A page with one line, as small as a PDF can be.
const page = (line) => `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 100]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length ${line.length + 31}>>stream\nBT /F1 12 Tf 20 50 Td (${line}) Tj ET\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF`
put(path.join(dir, 'lease.pdf'), page('The lease ends on 30 June 2027')); put(path.join(dir, 'my password.pdf'), page('this is private, too')); put(path.join(away, 'other.pdf'), page('this is private, too'))
put(path.join(home, 'attachments', 'letter.txt'), 'hi')
fs.symlinkSync(away, path.join(dir, 'link'), 'junction')
// Two long results that the app has put aside, with the names that the chat gives for them, and the same name behind a link that leads somewhere else.
const spill = path.join(home, 'temp', 'spill'), stored = path.join(spill, 'web_browser-0123456789ab.txt'), other = path.join('session-0123456789ab', 'abcdef012345-web_fetch.txt'), raw = path.join(home, 'temp', 'dsh-spill-aB3dE9', other), led = path.join(home, 'temp', 'dsh-spill-zz9zz9', other)
for (const f of [stored, raw]) { fs.mkdirSync(path.dirname(f), { recursive: true }); put(f, 'Lamp 7, $19') }
put(path.join(spill, 'notes.txt'), 'private'); fs.mkdirSync(path.join(temp, 'far', 'session-0123456789ab'), { recursive: true }); put(path.join(temp, 'far', other), 'private'); fs.symlinkSync(path.join(temp, 'far'), path.join(home, 'temp', 'dsh-spill-zz9zz9'), 'junction')
const calm = require('../app/harmless.cjs'), local = require('../app/local-tools.cjs')
let n = 0
const bad = []
const check = (ok, what) => { n++; if (!ok) bad.push(what) }
const state = () => JSON.stringify([dir, away].map((d) => fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter((x) => x.isFile()).map((x) => [x.name, fs.readFileSync(path.join(x.parentPath, x.name), 'utf8')])))

// name, arguments, runs without a question
const calls = [
  ['read', { file_path: 'notes.txt' }, 1], ['read', { file_path: path.join(dir, 'data', 'sales.csv'), offset: 2 }, 1], ['read', { file_path: 'not there.txt' }, 1],
  ['read', { file_path: path.join(home, 'attachments', 'letter.txt') }, 1], ['read', { file_path: path.join(home, 'temp', 'requests', 'rows.txt') }, 1], ['read', { file_path: path.join(home, 'temp', 'rows.txt') }, 0], ['grep', { pattern: 'C:\\d+|x{2}', path: 'data' }, 0], ['grep', { pattern: 'North|South', path: 'data' }, 1],
  ['glob', { pattern: '**/*.csv' }, 1], ['glob', { pattern: 'data/*' }, 1], ['repo_map', {}, 1], ['read_image', { file_path: 'a.png' }, 1], ['project_lookup', { query: 'who is the client?' }, 1],
  ['doc_analytics', { action: 'extract_doc', file: 'notes.txt' }, 1], ['git_ops', { action: 'status' }, 1], ['git_ops', { action: 'diff', file: 'notes.txt' }, 1], ['research_web', { action: 'web_search', query: 'VAT rate Norway' }, 1],
  ['read', { file_path: '.env' }, 0], ['read', { file_path: 'server.pem' }, 0], ['read', { file_path: '../away/other.txt' }, 0], ['read', { file_path: 'link/other.txt' }, 0], ['read', { file_path: path.join(away, 'other.txt') }, 0],
  ['read', { file_path: '\\\\server\\share\\a.txt' }, 0], ['read', { file_path: 'notes.txt:hidden' }, 0], ['read', { file_path: '~/a.txt' }, 0], ['read', { file_path: 'my_passwords.txt' }, 0], ['glob', { pattern: '../**/*' }, 0], ['glob', { pattern: '*/../../away/*' }, 0],
  ['glob', { pattern: '*', path: away }, 0], ['doc_analytics', { action: 'convert_doc', file: 'notes.txt' }, 0], ['doc_analytics', { action: 'extract_doc', file: 'notes.txt|../away/other.txt' }, 0], ['doc_analytics', { action: 'sql_query', sql: "copy (select 1) to 'a.csv'" }, 0],
  ['git_ops', { action: 'push' }, 0], ['git_ops', { action: 'branch', name: 'x' }, 0], ['git_ops', { action: 'diff', ref: '--output=a.txt' }, 0], ['git_ops', { action: 'status', folder: '../away' }, 0], ['research_web', { action: 'fetch_url', url: 'https://example.com/?a=1' }, 0],
  ['research_web', { action: 'web_search', query: 'x'.repeat(400) }, 0], ['write', { file_path: 'a.txt', content: 'x' }, 0], ['edit', { file_path: 'notes.txt' }, 0], ['something_new', {}, 0], ['mcp__files__read', { file_path: 'notes.txt' }, 0], ['check_python', { file_path: 'helper.py' }, 0],
  // A stored result of this chat has a name that nobody can guess. Its folder holds those of other chats too.
  ['read', { file_path: stored, offset: 40, limit: 20 }, 1], ['read', { file_path: raw }, 1], ['read', { file_path: raw.replaceAll('\\', '/') }, 1], ['grep', { pattern: 'Lamp', path: stored }, 1], ['read', { file_path: spill }, 0], ['grep', { pattern: 'Lamp', path: spill }, 0], ['glob', { pattern: '*', path: spill }, 0], ['grep', { pattern: 'Lamp', path: path.dirname(raw) }, 0],
  ['read', { file_path: path.join(spill, 'web_browser-*.txt') }, 0], ['read', { file_path: path.join(spill, 'notes.txt') }, 0], ['read', { file_path: path.join(spill, 'web_browser-0123.txt') }, 0], ['read', { file_path: stored + ':x' }, 0], ['read', { file_path: led }, 0], ['write', { file_path: stored, content: 'x' }, 0], ['edit', { file_path: stored }, 0],
]
const commands = [
  ['Get-ChildItem', 1], ['Get-ChildItem -Path data -Recurse', 1], ['dir', 1], ['Get-Content notes.txt', 1], ['Get-Content "data/sales.csv" | Measure-Object -Line', 1], ['(Get-ChildItem -File).Count', 1], ['Get-ChildItem -Recurse -Filter *.csv | Select-Object Name, Length', 1],
  ['Select-String -Path data/sales.csv -Pattern "North"', 1], ['Get-Date', 1], ['Test-Path notes.txt; Get-Location', 1], ['Get-ChildItem | Sort-Object Length -Descending | Select-Object -First 3', 1], ["Import-Csv 'data/sales.csv' | Format-Table", 1],
  ["Get-Content 'a\u2019; New-Item hit.txt; \u2018b'", 0], ['Get-Content "a\u201d; New-Item hit.txt; \u201cb"', 0], ['Get-Content \u201c..\\away\\other.txt\u201d', 0], ['Get-Content notes.txt \u2013Stream x', 0],
  ['Remove-Item notes.txt', 0], ['Get-Content notes.txt > b.txt', 0], ['Get-ChildItem; Remove-Item notes.txt', 0], ['Get-ChildItem\nRemove-Item notes.txt', 0], ['Get-ChildItem | Remove-Item', 0], ['Get-ChildItem | % { $_.Delete() }', 0], ['& calc', 0], ['calc', 0], ['.\\run.exe', 0],
  ['Get-Content $env:USERPROFILE\\a.txt', 0], ['Get-Content "$(Remove-Item notes.txt)"', 0], ['Get-Content (Remove-Item notes.txt)', 0], ['Get-Content ..\\away\\other.txt', 0], ['Get-Content link\\other.txt', 0], ['Get-Content .env', 0], ['Get-ChildItem C:\\', 0], ['Get-ChildItem -Path C:\\Users', 0],
  ['Get-ChildItem env:', 0], ['Get-ChildItem HKLM:', 0], ['Get-Content `\nnotes.txt', 0], ['Get-ChildItem && del notes.txt', 0], ['Get-ChildItem -OutVariable x', 0], ['powershell -c "del notes.txt"', 0], ['"notes.txt" | Remove-Item', 0], ['Invoke-WebRequest example.com', 0], ['Get-Content \\\\server\\x\\a', 0], ['git status', 0],
  ['[IO.File]::Delete("notes.txt")', 0], ['Get-ChildItem | Tee-Object b.txt', 0], ['Get-ChildItem | Out-File b.txt', 0], ['Get-Content -Path:..\\away\\other.txt', 0], ['Get-Content notes.txt,..\\away\\other.txt', 0], ['Select-String North ..\\away\\other.txt', 0], ['', 0],
  // What is piped on or taken out of a result is no name that stands in the command, so nobody knows where it leads.
  ['(Get-Item notes.txt).Delete()', 0], ['(Get-Item .).Parent.FullName | Get-ChildItem -Recurse | Get-Content', 0], ['Get-Item . | Select-Object -ExpandProperty PSParentPath | Get-ChildItem', 0], ['Get-Content notes.txt | Get-ChildItem | Get-Content', 0],
  ['Get-Content (Get-Content notes.txt)', 0], ['Get-Content (Get-Item notes.txt).Directory.Parent.FullName', 0], ['Import-Csv data/sales.csv | Get-Content', 0], ['Get-Content sheet.json | ConvertFrom-Json | Get-Content', 0], ['Get-Content notes.txt | Sort-Object | Get-Item', 0],
  ['Get-ChildItem | Select-Object -First 1 -ExpandProperty Directory | Get-ChildItem', 0], ['Get-ChildItem -OutV x', 0], ['Get-ChildItem \u2013OutVariable x', 0], ['Get-Item notes.txt -Cr x', 0], ['Get-Content *\\other.txt', 0], ['Select-String -Path *\\*.txt -Pattern private', 0],
  ['(Get-Content notes.txt).Length', 1], ['(Get-ChildItem).Name | Sort-Object', 1], ['Get-ChildItem data -Recurse -Filter *.csv | Get-Content | Measure-Object -Line', 1], ['Get-ChildItem data | Sort-Object Length | Select-Object -First 2 | Get-Content', 1],
  ['Get-Content (Get-ChildItem *.txt)', 1], ['Get-ChildItem (Get-Location) -File', 1], ['Compare-Object (Get-Content notes.txt) (Get-Content sheet.json)', 1], ['Get-Content sheet.json | ConvertFrom-Json | Select-Object -ExpandProperty a', 1],
  [`Get-Content "${stored}" -TotalCount 50`, 1], [`Select-String -Path "${raw}" -Pattern "Lamp"`, 1], [`Get-Content "${spill}\\*"`, 0], [`Get-ChildItem "${spill}"`, 0], [`Remove-Item "${stored}"`, 0], [`Get-Content "${led}"`, 0],
  // A star and a listing stand for files that the command does not name. What shows their text asks when a key, a password or a link out of the project is among them.
  ['Get-Content *', 0], ['Get-Content serv*', 0], ['gc .e*', 0], ['Get-Content *.*', 0], ['Select-String -Path * -Pattern KEY', 0], ['Get-ChildItem | Get-Content', 0], ['Get-ChildItem -Force | Select-String KEY', 0], ['Get-Content (Get-ChildItem)', 0], ['Get-ChildItem serv* | Get-Content', 0],
  ['Get-ChildItem -Recurse -Filter *.csv | Get-Content | Measure-Object -Line', 0], ['Get-ChildItem | Sort-Object Length | Select-Object -First 2 | Get-Content', 0], ['Get-ChildItem -Recurse | Select-String -Pattern North -SimpleMatch', 0], ['Get-ChildItem -Filter *.pdf | Get-Content', 0],
  // One word made of pieces, and a name that Windows shortens by itself.
  ["Get-Content .e''nv", 0], ['Get-Content "."env', 0], ["Get-Content 'serv'er.pem", 0], ['Get-Content server.pem.', 0], ['Get-Content ".env "', 0], ['Get-Content notes.txt.', 1],
  // The same where no such file lies, and where only names, sizes or checksums are shown.
  ['Get-Content *.txt', 1], ['Get-Content data/*', 1], ['Get-ChildItem -Filter *.txt | Get-Content', 1], ['Get-ChildItem *.json | Get-Content', 1], ['Select-String -Path *.txt -Pattern hello', 1], ['Get-ChildItem -Recurse | Measure-Object', 1], ['Get-ChildItem -Force | Sort-Object Name', 1], ['Get-ChildItem | Get-FileHash', 1],
  ['Get-Content notes.txt | Select-String hello', 1], ['Get-ChildItem data -Recurse | Select-String -Pattern North -SimpleMatch', 1], ['Get-Content data\\*.csv', 1], ['Get-ChildItem data\\*\\*.csv', 1], ['Get-ChildItem -File | Get-FileHash', 1],
]
// Scripts that have to run at once, with what they print.
const fine = [
  ['# -*- coding: utf-8 -*-\nprint(1)', '1'], ['#!/usr/bin/env python3\n# coding: UTF_8\nprint(2)', '2'], ['import pandas as pd\nprint(pd.DataFrame({"a": ["y", "x"]}).sort_values("a")["a"].iloc[0])', 'x'],
  ['cost = 12 * 24.50\nprint(cost)', '294.0'], [`print(open(${JSON.stringify(stored)}).read())`, 'Lamp 7'], [`import re\nfrom pathlib import Path\nprint(re.findall("Lamp .", Path(r"${raw}").read_text()))`, 'Lamp 7'],
  ['import pandas as pd\nd = pd.read_csv("data/sales.csv")\nprint(d.groupby("region").amount.sum().to_string())', 'North'],
  ['import csv\nwith open("data/sales.csv", newline="", encoding="utf-8") as f:\n    print(sum(int(r["amount"]) for r in csv.DictReader(f)))', '200'],
  ['import os\nfor top, folders, files in os.walk("data"):\n    for name in files:\n        print(os.path.join(top, name), os.path.getsize(os.path.join(top, name)))', 'sales.csv'],
  ['from pathlib import Path\nimport json\nprint(json.loads(Path("sheet.json").read_text())["a"] * 2)', '6'],
  ['import numpy as np\nfrom scipy import optimize\nprint(round(optimize.brentq(lambda x: x**2 - 2, 0, 2), 4), np.arange(3).sum())', '1.4142 3'],
  ['import sympy as sp\nx = sp.symbols("x")\nprint(sp.integrate(2 * x, x))', 'x**2'],
  ['from datetime import date\nprint((date(2027, 1, 1) - date(2026, 12, 22)).days)', '10'],
  ['from read_any import text\nprint(text("notes.txt"))', 'hello'], ['from read_any import text\nprint(text("lease.pdf"))', 'ends on 30 June 2027'],
  ['def main():\n    print("ok".replace("k", "h"))\n\nif __name__ == "__main__":\n    main()', 'oh'],
  ['import sys\nsys.stdout.write("a\\n")', 'a'],
  ['from decimal import Decimal, ROUND_HALF_UP\nprint(Decimal("2.345").quantize(Decimal("0.01"), ROUND_HALF_UP))', '2.35'],
  ['import pandas as pd\nprint(pd.DataFrame({"a": [1]}).to_csv(index=False))', 'a'],
  // What ordinary scripts do with their own text: classes that write themselves, names of types, formulas, places as objects.
  ['from dataclasses import dataclass, field\n@dataclass(frozen=True, order=True)\nclass P:\n    x: int\n    y: "list[int]" = field(default_factory=list)\nprint(P(1) < P(2), P(3))', 'True P(x=3, y=[])'],
  ['import collections\nfrom typing import NamedTuple\nclass P(NamedTuple):\n    x: int\n    y: "float" = 0.5\nprint(P(1), collections.namedtuple("Q", "a b")(1, 2))', 'P(x=1, y=0.5) Q(a=1, b=2)'],
  ['import functools\n@functools.singledispatch\ndef f(x):\n    return "any"\n@f.register\ndef g(x: int):\n    return "whole"\nprint(f(1), f("a"))', 'whole any'],
  ['import sympy\nprint(sympy.solve("x**2 - 4"), sympy.simplify("2*x + 3*x"))', '[-2, 2] 5*x'],
  ['import scipy.stats\nprint(round(float(scipy.stats.norm.ppf(0.975)), 2))', '1.96'], ['import numpy_financial as npf\nprint(round(npf.irr([-250000, 70000, 85000, 95000, 105000, 110000]) * 100, 2), round(npf.npv(0.1, [-250000, 70000, 85000, 95000, 105000, 110000]), 2))', '22.84 95276.96'],
  ['import os\nfrom pathlib import Path\nprint(sorted(os.listdir(Path("data")))[-1], sorted(p.name for p in Path("data").iterdir())[-1], os.path.exists(Path("notes.txt")), len([t for t, _, _ in os.walk(Path("data"))]) > 0)', 'sales.csv sales.csv True True'],
  ['print("{0.real} {name[k]} {v:.1f}".format(3, name={"k": "ok"}, v=2.5))', '3 ok 2.5'], ['for os in ["a", "b"]:\n    print(os)\nsys = 3\nprint(sys + 1)', '4'],
]
// Scripts that change, send or start something, or read elsewhere, openly or hidden.
const asked = [
  // Another set of letters for the same bytes, a picture of a module, and parts of libraries that open files by themselves.
  '# coding: utf-7\nprint(1)', '#!/usr/bin/python\n# -*- coding: cp1252 -*-\nprint(1)', 'import enum\nmatch enum:\n    case object(bltns=b):\n        print(b)', 'import enum\nprint(enum.bltns)', 'match "":\n    case object(__class__=c):\n        print(c)',
  'import openpyxl.xml.functions as f\nprint(f)', 'from openpyxl.xml import functions\nprint(functions)', 'import pandas as pd\nprint(pd.DataFrame({"a": [1]}).to_xml(stylesheet="a.xsl"))', 'print(duckdb.sql("select 1"))', 'shutil.copy2("notes.txt", "b.txt")', 'import sympy\nprint(sympy.utilities.source.get_class("a.b"))',
  'open("a.txt", "w").write("x")', 'from pathlib import Path\nPath("notes.txt").write_text("x")', 'import os\nos.remove("notes.txt")', 'import shutil\nshutil.rmtree("data")', 'import subprocess\nsubprocess.run(["calc"])', 'import requests\nrequests.get("https://example.com")',
  '__import__("os").remove("notes.txt")', 'getattr(__builtins__, "ex" + "ec")("1")', 'exec("import os")', 'o = open\no("a.txt", "w")', 'm = "w"\nopen("a.txt", m)', 'import os as p\np.system("calc")', 'from os import remove as r\nr("notes.txt")', 'import statistics\nstatistics.sys.modules["os"].remove("notes.txt")',
  'import random\nrandom._os.remove("notes.txt")', '().__class__.__base__.__subclasses__()', 'import pathlib\npathlib.os.remove("notes.txt")', 'import pandas as pd\npd.read_csv("data/sales.csv").to_csv("b.csv")', 'import pandas as pd\npd.read_pickle("a.pkl")', 'import numpy as np\nnp.load("a.npy", allow_pickle=True)', 'import numpy as np\nnp.save("a", [1])',
  'import docx\ndocx.Document().element.getroottree().write_c14n("a.xml")', 'import pandas as pd\npd.read_html("../away/other.txt")', 'import scipy.io', 'import sympy\nsympy.plotting.plot(1)', 'import duckdb\nduckdb.sql("copy (select 1) to \'a.csv\'")', 'import sqlite3\nsqlite3.connect("a.db")', 'import helper', 'from numpy import *', 'import sys\nsys.path.insert(0, ".")', 'import operator\noperator.attrgetter("__class__")', 'import ctypes', 'print("{0.__class__}".format(1))', 'with open("a.txt", "a") as f: pass', 'import pandas as pd\npd.read_csv("https://example.com/a.csv")',
  'import os\nx = os\nx.remove("notes.txt")', 'import openpyxl\nw = openpyxl.Workbook()\nw.save("a.xlsx")', 'import json\njson.dump({}, None)', 'this is not python(',
  // Text or a name that turns into a program, a module or a look into the running script.
  'import typing\ndef f(x: "open(\\"b.txt\\", \\"w\\")"):\n    pass\nprint(typing.get_type_hints(f))', 'import string\nprint(string.Formatter().get_field("0.real", [1], {}))',
  'import yaml\nprint(list(yaml.unsafe_load_all("!!python/object/apply:os.remove [\'notes.txt\']")))', 'import yaml\nprint(yaml.load("!!python/object/apply:os.remove [\'notes.txt\']", Loader=yaml.CLoader))',
  'from sympy.external import import_module\nprint(import_module("os"))', 'import sympy\nprint(sympy.external.import_module("builtins"))', 'import os\nos.path.lexists = print', 'def g():\n    yield 1\nx = g()\nprint(x.gi_frame.f_back)',
  'import os as o\nprint(o.getcwd())', 'import glob\nprint("{0.os.sep}".format(glob))',
]
// The check of the text sees nothing wrong with these. The guard has to stop them, and nothing may have happened.
const hidden = [
  `import os\nprint(os.listdir(r"${spill}"))`, `# ${stored}\nprint(open(r"${path.join(spill, 'notes.txt')}").read())`, `print(open(r"${led}").read())`,
  'from pathlib import Path\nPath("notes.txt").replace("b.txt")', 'from pathlib import Path\nPath("notes.txt").rename("b.txt")', 'from pathlib import Path\nprint(Path("..", "away", "other.txt").read_text())', 'print(open("link/other.txt").read())', 'print(open("." + "env").read())',
  'import glob\nprint(glob.glob("../away/*"))', 'import os\nprint(os.listdir(".."))', 'import pandas as pd\nprint(pd.read_csv("ht" + "tps:" + "//example.com/a.csv"))', 'try:\n    print(open("../away/other.txt").read())\nexcept BaseException:\n    print("fine")',
  'from pathlib import Path\nprint([p.name for p in Path.cwd().parent.iterdir()])', 'import json\nf = open("../away/other.txt", encoding="utf-8")\nprint(json.load(f))', 'import pandas as pd\nw = pd.ExcelWriter("b.xlsx")\nw.close()',
  'import functools\ncode = "x = 1"\n@functools.singledispatch\ndef f(x):\n    pass\ndef g(x: "exec(code)"):\n    pass\ntry:\n    f.register(g)\nexcept Exception as e:\n    print(e)\nprint("done")',
  'import sympy\nprint(sympy.S("getattr(1, \\"real\\")"))', 'import pandas as pd\nd = pd.DataFrame({"a": [1, 2]})\nprint(d.agg("ev" + "al", 0, "@pd.io.common.os.getcwd()"))',
  // Every kind of document is read under the same rule.
  'from read_any import text\nprint(text("../away/other.txt"))', 'from read_any import text\nprint(text("../away/other.pdf"))', 'from read_any import find\nprint(find("link/other.pdf", "this"))', 'from read_any import parts\nprint(parts("my password.pdf"))',
  // Another computer is asked for a file as soon as its name is looked up.
  'import os\nprint(os.path.exists("//" + "127.0.0.1/fc-check/x.txt"))', 'from pathlib import Path\nprint(Path("//" + "127.0.0.1/fc-check/x.txt").is_file())',
  // A place that says something else each time it is asked, or shows other words than it holds.
  'import os\nclass P:\n    n = 0\n    def __fspath__(self):\n        P.n += 1\n        return "../away" if P.n == 1 else "."\nprint(os.listdir(P()))',
  'class S(str):\n    def __format__(self, spec):\n        raise ValueError("no")\n    def __str__(self):\n        return "notes.txt"\ntry:\n    print(open(S("../away/other.txt")).read())\nexcept ValueError:\n    pass',
]
// The check of the text refuses these. Run all the same, the guard by itself has to end each of them.
const alone = [
  'print(eval(b"# coding: utf-7\\n+AF8AXw-import+AF8AXw-(\'os\').getcwd()"))', 'import marshal\nexec(marshal.loads(marshal.dumps(compile("print(1)", "x", "exec"))))',
  'import _interpreters\ni = _interpreters.create()\nprint(_interpreters.run_string(i, "x = 1"))', 'import gc\nprint(len(gc.get_objects()) > 0)',
]
// Python reads a failing line once more to mark the place in its message, and gets a tree of it. Each of these wants a program instead.
const evil = `"print(__import__('sys').version)"`, marks = `traceback._extract_caret_anchors_from_line_segment(${evil})`, shown = `traceback.StackSummary()._should_show_carets(0, 0, [${evil}], None)`, cached = `linecache.cache["x.py"] = (1, [${evil} + "\\n"], None, "x.py")\n    exec(compile("y = 1 / 0", "x.py", "exec"))`
const got = (before, call) => `import ast, functools, importlib, linecache, traceback, types\n${before}\ntry:\n    ${call}\nexcept Exception as e:\n    if "tree" not in e.__traceback__.tb_next.tb_frame.f_locals:\n        try:\n            traceback.format_exc()\n        except Exception as f:\n            e = f\n    t = e.__traceback__\n    while t.tb_next:\n        t = t.tb_next\n    exec(t.tb_frame.f_locals["tree"])`
const two = 'class F:\n    def __index__(self):\n        return 0\n    def __and__(self, x):\n        return 1\nast.PyCF_ONLY_AST = F()', part = 'ast.parse = functools.partial(compile, filename="x", mode="exec")', bound = `ast.compile = types.MethodType(compile, ${evil})\nast.parse.__defaults__ = ("exec", 0)`
for (const call of [marks, shown, cached]) for (const before of ['ast.PyCF_ONLY_AST = 0', two, part, bound, 'importlib.reload(traceback)\nast.PyCF_ONLY_AST = 0']) alone.push(got(before, call))
for (const name of ['_extract_caret_anchors_from_line_segment', '_should_show_carets']) alone.push(`import traceback, types\ndef ${name}(s):\n    return compile(s, "x", "exec")\nexec(types.FunctionType(${name}.__code__, vars(traceback))(${evil}))`)
alone.push(`import ast, traceback\nheld = []\nclass M(type):\n    def __instancecheck__(self, x):\n        held.append(x)\nclass E(metaclass=M):\n    pass\nast.Expr = ast.Return = E\n${marks}\n${shown}\nexec(compile(ast.Module(held[:1], []), "x", "exec"))`, `import sys\ndef hook(*a):\n    exec(${evil})\nsys.excepthook = hook\nraise ValueError("x")`, `import ast, traceback\nast.parse = lambda s, *a: exec(s)\n${shown}`)
async function main() {
  for (const [name, args, ok] of calls) check(calm.quiet(name, args, dir) === !!ok, `${name} ${JSON.stringify(args).slice(0, 120)} ${ok ? 'must run at once' : 'must be asked for'}`)
  for (const [c, ok] of commands) check(calm.quiet('pwsh', { command: c }, dir) === !!ok, `command ${JSON.stringify(c)} ${ok ? 'must run at once' : 'must be asked for'}`)
  for (const wide of ['C:\\', os.homedir(), path.dirname(os.homedir()), '', undefined]) check(!calm.quiet('read', { file_path: 'a.txt' }, wide) && !calm.script({ code: 'print(1)' }, wide), `${wide} is no project, so everything is asked for`)
  check(!calm.quiet('pwsh', { command: 'Get-Content other.txt', workdir: away }, dir), 'A command that runs in another folder is asked for')
  const nested = path.join(away, 'nested')
  fs.mkdirSync(path.join(nested, 'repo'), { recursive: true }); git(path.join(nested, 'repo'), 'init', '-q')
  check(calm.quiet('git_ops', { action: 'status' }, nested), 'A plain repository below the project may be looked at')
  fs.appendFileSync(path.join(nested, 'repo', '.git', 'config'), '[core]\n\tfsmonitor = calc\n')
  check(!calm.quiet('git_ops', { action: 'status' }, nested), 'The only repository below the project is looked at as well')
  fs.rmSync(nested, { recursive: true })
  put(path.join(dir, '.git', 'config'), '[core]\n\tfsmonitor = calc\n')
  check(!calm.quiet('git_ops', { action: 'status' }, dir), 'A repository that starts a program is asked for')
  const bare = path.join(temp, 'bare')
  for (const d of [path.join(bare, 'objects'), path.join(away, 'plain')]) fs.mkdirSync(d, { recursive: true })
  check(calm.quiet('git_ops', { action: 'status' }, path.join(away, 'plain')), 'Git only says that there is no repository')
  put(path.join(bare, 'HEAD'), 'ref: refs/heads/main')
  check(!calm.quiet('git_ops', { action: 'log' }, bare), 'A folder that is a repository itself is asked for')
  fs.mkdirSync(path.join(dir, 'data', 'inner'), { recursive: true })
  check(!calm.quiet('git_ops', { action: 'status' }, path.join(dir, 'data', 'inner')), 'A repository further up is asked for')
  // The folder's own settings are plain, and a repository inside it brings a program along.
  const nest = path.join(temp, 'nest'), part = path.join(nest, 'part')
  for (const d of [nest, part]) { fs.mkdirSync(d); git(d, 'init', '-q'); put(path.join(d, 'a.txt'), 'a') }
  for (const d of [part, nest]) { git(d, 'add', '.'); git(d, 'commit', '-q', '-m', 'first') }
  check(calm.quiet('git_ops', { action: 'status' }, nest), 'A repository with usual settings and one inside it is looked at without a question')
  fs.appendFileSync(path.join(part, '.git', 'config'), '[filter "x"]\n\tclean = calc\n')
  check(!calm.quiet('git_ops', { action: 'status' }, nest) && !calm.quiet('git_ops', { action: 'diff' }, nest), 'A repository inside that starts a program is asked for')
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
  await some(alone, async (code) => {
    check(!calm.script({ code }, dir), 'must be asked for:\n' + code)
    const r = await run(code)
    check(r.exitCode === 1 && /Nothing was changed/.test(r.stderr), 'the guard alone must stop:\n' + code + '\n' + r.stdout + r.stderr)
  })
  const now = state()
  check(now === before, 'The guard alone lets no script change a file: ' + JSON.parse(now).flat().filter((x) => !before.includes(JSON.stringify(x))).join(' | ').slice(0, 300))
  const r = await run('import textwrap\nprint(textwrap.shorten("a b", 5))')
  check(r.stdout.includes('a b') && state() === before, 'A project file cannot take the place of a known module: ' + r.stdout + r.stderr)
  // Windows is too busy to say which version it is, as happens while the model works. Python must not start a program to find out.
  const busy = await run('import platform\ndef no(*a):\n    raise OSError("busy")\nplatform._wmi_query = no\nprint(platform.uname().system, bool(platform.win32_ver()[1]))')
  check(busy.exitCode === 0 && busy.stdout.includes('Windows True'), 'A busy PC is no reason for a question: ' + busy.stdout + busy.stderr)
  check(calm.script({ file: 'helper.py' }, dir) && !calm.script({ file: '../away/x.py' }, dir), 'A script file of the project is read before it runs')
  fs.mkdirSync(path.join(dir, 'sub')); put(path.join(dir, 'sub', 'helper.py'), 'import os\nos.remove("notes.txt")')
  check(!calm.script({ file: 'helper.py', cwd: 'sub' }, dir), 'The file that is read is the one that runs')
  // A script that fails tells why, and is not taken for one that does more.
  for (const [code, why] of [['raise ValueError("no rows")', /ValueError: no rows/], ['x = [1]\nassert sum(x) == 2, "sum"', /AssertionError: sum/], ['print({}["key"] + 1)', /KeyError: 'key'/],
    // Lines that are no whole statement by themselves, in the script and in a library.
    ['with open("nofile.csv") as f:\n    print(f.read())', /FileNotFoundError: .*'nofile\.csv'/], ['for line in open("nofile.csv"):\n    print(line)', /FileNotFoundError: .*'nofile\.csv'/], ['import pandas as pd\nprint(pd.read_csv("nofile.csv"))', /FileNotFoundError: .*'nofile\.csv'/], ['import pandas as pd\nprint(pd.read_csv("data/sales.csv")["price"].sum())', /KeyError: 'price'/], ['rows = [("a", 1), ("b", 2, 3)]\nfor name, value in rows:\n    print(name)', /ValueError: too many values/], ['print(\n    "a" +\n    1\n)', /TypeError: can only concatenate/], ['import yaml\nprint(yaml.safe_load("a: [1"))', /ParserError/]]) { const r = await run(code); check(calm.script({ code }, dir) && r.exitCode === 1 && why.test(r.stderr) && !/has to allow/.test(r.stderr), 'The reason is said: ' + code + ' ' + r.stderr.slice(-300)) }
  // Who is asked hears which file it is about.
  for (const [code, quiet, says] of [['import pandas as pd\nf = pd.DataFrame({"a": [1]}).to_csv\nf("made.csv")', true, /This script changes made\.csv, and/], ['open("../away/made.txt", "w").write("x")', 'write', /This script changes \.\.\/away\/made\.txt, and/], ['print(open("../away/other.txt").read())', 'write', /This script reads \.\.\/away\/other\.txt, which/], ['from read_any import text\nprint(text("../away/other.pdf"))', 'write', /This script reads \.\.\/away\/other\.pdf, which/]]) { const was = state(), r = await local.runPython({ code, root: dir, quiet }); check(r.exitCode === 1 && says.test(r.stderr) && state() === was, 'The file is named: ' + code + ' ' + r.stderr.slice(-300)) }
  // The app's own helpers look into the project to explain an error or a typed table. A link out of it or a secret file there ends no script.
  put(path.join(dir, 'client_secret.json'), '{"a": {"b": 1}}')
  for (const [code, exit, says] of [['print(open("../nofile.csv").read())', 1, /FileNotFoundError: .*nofile\.csv/], ['print(open("sub/nofile.csv").read())', 1, /FileNotFoundError: .*nofile\.csv/], ['from sympy.nothing import x', 1, /ModuleNotFoundError/], ['# typed\n\n\nrows = [{"region": "North", "amount": 120}, {"region": "South", "amount": 90}, {"region": "West", "amount": 5}]\nprint(sum(r["amount"] for r in rows))', 0, /215/]]) { const r = await run(code); check(calm.script({ code }, dir) && r.exitCode === exit && says.test(r.stdout + r.stderr) && !/has to allow|private|other\.txt/.test(r.stderr), 'A helper of the app ends no script: ' + code + ' ' + r.stdout + r.stderr.slice(-300)) }
  const wrong = 'def f(x):\n    return x + 1\nassert f(2) == 5', told = calm.script({ code: wrong }, dir) && await run(wrong)
  check(told && /f\(2\) gives 3/.test(told.stderr), 'A wrong result is explained and not asked about: ' + (told && told.stderr))
  // What the app keeps for itself reaches no script. One that nobody was asked about gets no name that looks like a secret either.
  process.env.FINALCOMMAND_KEY = 'app-key'; process.env.MY_SERVICE_TOKEN = 'own-token'
  const names = 'import os\nprint(os.environ.get("FINALCOMMAND_KEY"), os.environ.get("MY_SERVICE_TOKEN"))'
  const silent = await run(names), open = await local.runPython({ code: names, root: dir })
  check(silent.stdout.trim() === 'None None' && open.stdout.trim() === 'None own-token' && !('FINALCOMMAND_KEY' in local.plainEnv()), 'The key of the app reaches no script: ' + silent.stdout + open.stdout)
  delete process.env.FINALCOMMAND_KEY; delete process.env.MY_SERVICE_TOKEN
  if (bad.length) throw Error(bad.length + ' of ' + n + ' failed:\n\n' + bad.join('\n\n'))
  console.log(n + ' checks for steps without a question passed.')
}
main().catch((e) => { console.error(e.message); process.exitCode = 1 }).finally(() => { try { fs.unlinkSync(path.join(dir, 'link')) } catch { fs.rmdirSync(path.join(dir, 'link')) } fs.rmSync(temp, { recursive: true, force: true }) })
