'use strict'
// Run every offline suite: node docs/RunChecks.cjs [--all-failures] [--app <folder>] [Suite ...]
// Suites run in a temporary copy, so chats, settings and models are never touched.
// --all-failures lists every failed assertion instead of stopping at the first one.
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  { spawn, spawnSync } = require('node:child_process')
const root = path.resolve(__dirname, '..')
const suites =
  'ShortPathChecks OpenChecks SafeStepsChecks PhoneChecks PhonePairChecks PhoneStayChecks PhoneAskChecks PhonePageChecks NewLookChecks CalcPageChecks PageRunChecks SocCaseChecks IssueChecks KeptChatChecks PreviewIssueChecks ToolIssueChecks PaymentListChecks SummaryTabChecks BudgetPlanChecks SameFileChecks SourceTextChecks OddFileChecks LoopIssueChecks WebIssueChecks LookUpChecks ColumnChecks TableSumChecks AskedSumChecks ToldChecks SheetIssueChecks BudgetChecks ScriptBookChecks KeptBookChecks KeptPaperChecks MemoryIssueChecks RequestIssueChecks TrailChecks ReportedChecks OfficeEditChecks SameInstallChecks EarlyChecks MadeUpChecks InstallerChecks UpdateChecks SpareRoomChecks ChangesChecks ProblemChecks FirstDayChecks ThisPcChecks OldValueChecks ModelStoreChecks CompleteChecks AreaChecks ScriptChangeChecks SilentSlipChecks PatienceChecks FileNameChecks ChatTitleChecks LongJobChecks MixupChecks ProtectChecks MotionChecks StepNameChecks DefectChecks SheetChecks LiveAppChecks ProjectChecks OpenGapChecks BrowserChecks KindChecks OutlookChecks OfficeChecks WordPictureChecks MoeChecks StepChecks AboutChecks AccessChecks Checks ArchiveChecks ContinuityChecks DeskChecks DoctorChecks DocumentChecks PdfChecks CompareChecks FeedbackChecks GitChecks HardwareChecks LibraryChecks ProjectPythonChecks ProtocolChecks QuantChecks RecordChecks ResearchChecks ResearchLabChecks ResilienceChecks RoutingChecks SetupChecks ScenarioChecks TaskChecks ToolGroupChecks TuningChecks JobNotesChecks LiveFactsChecks ClockChecks MeantChecks OutsideChecks ListChecks ListPageChecks AdChecks PlacesChecks ActionChecks ClaimChecks TruthChecks WorkedOutChecks TurnChecks UsageChecks WorkChecks WorkPlanChecks QuietChecks AutoChecks AutoLookChecks PageViewChecks ToolCatalogAudit Integration Regression VoiceChecks'.split(
    ' ',
  )
const args = process.argv.slice(2)
const everything = args.includes('--all-failures')
const at = args.indexOf('--app')
const app = at < 0 ? path.join(root, 'app') : path.resolve(args[at + 1])
const named = args.filter((x, i) => !x.startsWith('--') && (at < 0 || i !== at + 1))
const unknown = named.filter((x) => !suites.includes(x))
if (unknown.length) throw Error('Unknown suite: ' + unknown.join(', '))

function collectFailures() {
  const assert = require('node:assert'),
    strict = require('node:assert/strict')
  let failed = 0
  const soften = (f) =>
    function (...a) {
      const note = (e) => {
        failed++
        const line = (e.stack || '').split('\n').find((s) => /[\\/]docs[\\/](?!RunChecks)\w+\.cjs/.test(s) && !/\b(?:ok|check|pass|good)\b \(/.test(s))
        // "Expected values to be strictly deep-equal:" says nothing alone. What differs stands in the lines below it.
        console.log('FAILED ' + String(e.message).replace(/\s*\n\s*/g, ' ').slice(0, 500) + '  @' + (line?.match(/(\w+\.cjs:\d+)/)?.[1] || '?'))
      }
      try {
        const r = f.apply(this, a)
        return r?.catch ? r.catch(note) : r
      } catch (e) {
        note(e)
      }
    }
  for (const target of new Set([assert, strict]))
    for (const k of ['ok', 'equal', 'strictEqual', 'notEqual', 'notStrictEqual', 'deepEqual', 'deepStrictEqual', 'match', 'doesNotMatch', 'throws', 'doesNotThrow', 'rejects'])
      target[k] = soften(target[k])
  process.on('exit', () => {
    if (failed) process.exitCode = 1
  })
}
if (process.env.FC_COLLECT_FAILURES && require.main !== module) return collectFailures()

// Windows may give the temp folder a short 8.3 name. The app compares full names.
// Everything a suite creates lies in the same folder and goes with it, also if the suite was stopped.
const away = fs.realpathSync.native(os.tmpdir()), place = fs.mkdtempSync(path.join(away, 'fc-checks-')), copy = path.join(place, 'app'), temp = path.join(place, 'temp')
const links = ['runtime'].filter((x) => fs.existsSync(path.join(root, x)))
// Many suites plan with the two models that this app was tuned on, and hardly any PC has both. Stand-ins of the same
// size and checksum make a run the same everywhere. The files are sparse, so they take no room on the drive.
function standIns(dir) {
  const rows = [
    { id: 'Q4_K_M', name: 'Vector.gguf', size: 5977979776, sha256: 'a289c02933eed000fbb233abefb22345c89a6b9d4888f054b16997553c33de4c' },
    { id: 'Q6_K', name: 'Sentinel.gguf', size: 7930641280, sha256: '33f60b03529e2f58238bb90b288b5ff74432d9e87bee17035bdc9cbc7c68faf2' },
  ]
  fs.mkdirSync(dir)
  // The part that reads pictures belongs to both and is in no list.
  for (const m of [...rows, require(path.join(copy, 'app', 'vision.cjs')).projector]) {
    const file = path.join(dir, m.name)
    fs.writeFileSync(file, '')
    if (spawnSync('fsutil', ['sparse', 'setflag', file], { windowsHide: true }).status !== 0) throw Error('No sparse files on this drive: ' + dir)
    fs.truncateSync(file, m.size)
  }
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(rows))
}
function clean(place) {
  const copy = path.join(place, 'app')
  // Remove the links themselves first. Their targets are the real installation.
  for (const x of ['runtime', 'models']) {
    const link = path.join(copy, x)
    if (fs.lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) fs.unlinkSync(link)
  }
  if (['runtime', 'models'].some((x) => fs.lstatSync(path.join(copy, x), { throwIfNoEntry: false })?.isSymbolicLink())) return console.error('Temporary links remain in ' + copy)
  fs.rmSync(place, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
// This one inspects the real installation, including files that the copy leaves out. It only reads there.
const inPlace = new Set(at < 0 ? ['DoctorChecks', 'PageViewChecks', 'SameInstallChecks'] : [])
function run(name) {
  return new Promise((resolve) => {
    const base = inPlace.has(name) ? root : copy
    const started = Date.now(),
      // Keep engine imports inside the copy, so it loads the copied app and not the real one.
      flags = ['--preserve-symlinks', ...(everything ? ['-r', path.join(copy, 'docs', 'RunChecks.cjs')] : [])]
    const child = spawn(process.execPath, [...flags, path.join(base, 'docs', name + '.cjs')], {
      cwd: base,
      windowsHide: true,
      env: { ...process.env, TEMP: temp, TMP: temp, ...(everything ? { FC_COLLECT_FAILURES: '1' } : {}) },
    })
    let out = ''
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (out += d))
    const timer = setTimeout(() => child.kill(), 300000)
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ name, code, out, ms: Date.now() - started })
    })
  })
}
async function main() {
  fs.mkdirSync(temp, { recursive: true })
  // What a run left behind that was stopped by force.
  for (const n of fs.readdirSync(away)) if (/^fc-checks-/.test(n) && fs.existsSync(path.join(away, n, 'temp')) && Date.now() - fs.statSync(path.join(away, n)).mtimeMs > 2 * 3600e3) try { clean(path.join(away, n)) } catch {}
  for (const d of ['data/harness', 'data/temp', 'workspace']) fs.mkdirSync(path.join(copy, d), { recursive: true })
  fs.cpSync(app, path.join(copy, 'app'), { recursive: true })
  fs.cpSync(path.join(root, 'docs'), path.join(copy, 'docs'), { recursive: true })
  fs.cpSync(path.join(root, 'setup'), path.join(copy, 'setup'), { recursive: true })
  fs.copyFileSync(path.join(root, 'START HERE.txt'), path.join(copy, 'START HERE.txt'))
  for (const x of links) fs.symlinkSync(path.join(root, x), path.join(copy, x), 'junction')
  standIns(path.join(copy, 'models'))
  const queue = named.length ? [...named] : [...suites]
  let bad = 0
  const worker = async () => {
    for (let name; (name = queue.shift()); ) {
      const r = await run(name)
      if (r.code !== 0) bad++
      console.log((r.code === 0 ? 'PASS  ' : 'FAIL  ') + r.name + '  ' + (r.ms / 1000).toFixed(1) + ' s')
      if (r.code !== 0) {
        const lines = r.out.split(/\r?\n/).filter((s) => s.trim() && !/^PASS|^ok  |node:internal/.test(s))
        const failures = lines.filter((s) => s.startsWith('FAILED '))
        const crash = lines.filter((s) => !s.startsWith('FAILED ')).slice(everything ? -8 : 0).slice(0, 8)
        for (const s of [...failures, ...(failures.length && !/Error/.test(crash.join()) ? [] : crash)]) console.log('      ' + s.replaceAll(copy, '.').slice(0, 600))
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(2, Math.min(6, os.cpus().length >> 1)) }, worker))
  console.log(bad ? bad + ' suites failed.' : 'All suites passed.')
  process.exitCode = bad ? 1 : 0
}
main().finally(() => clean(place))
