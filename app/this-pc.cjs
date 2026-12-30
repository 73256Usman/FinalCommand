'use strict'
// What this computer is and what it does right now, read from Windows itself. It only looks: nothing is
// changed or sent, so no question is needed. A local model that has to write such a command each time gets
// units and names wrong, and sometimes answers without looking at all.
const { execFile } = require('node:child_process')
const path = require('node:path')

const shell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const HEAD = "$ErrorActionPreference='SilentlyContinue';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);"
// The scripts are fixed. What the model asks for never becomes part of them.
const SCRIPTS = {
  overview: `$o=Get-CimInstance Win32_OperatingSystem;$c=@(Get-CimInstance Win32_Processor -Property Name,NumberOfCores,NumberOfLogicalProcessors);$s=Get-CimInstance Win32_ComputerSystem -Property Name,Manufacturer,Model;$v=Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion';
@{name=$s.Name;maker=$s.Manufacturer;model=$s.Model;windows=$o.Caption;release=$v.DisplayVersion;build="$($o.BuildNumber).$($v.UBR)";boot=$o.LastBootUpTime.ToString('yyyy-MM-dd HH:mm');up=[int64]((Get-Date)-$o.LastBootUpTime).TotalMinutes;zone=(Get-TimeZone).DisplayName;
cpu=$c[0].Name;cores=($c|Measure-Object NumberOfCores -Sum).Sum;threads=($c|Measure-Object NumberOfLogicalProcessors -Sum).Sum;total=$o.TotalVisibleMemorySize;free=$o.FreePhysicalMemory;
gpus=@(Get-CimInstance Win32_VideoController|%{@{name=$_.Name;driver=$_.DriverVersion;w=$_.CurrentHorizontalResolution;h=$_.CurrentVerticalResolution;hz=$_.CurrentRefreshRate}});
drives=@(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=2 or DriveType=3'|%{@{id=$_.DeviceID;label=$_.VolumeName;size=$_.Size;free=$_.FreeSpace;kind=$_.DriveType}});
battery=@(Get-CimInstance Win32_Battery|%{@{left=$_.EstimatedChargeRemaining;status=$_.BatteryStatus;minutes=$_.EstimatedRunTime}})}|ConvertTo-Json -Depth 4 -Compress`,
  // Get-Process opens every program for its time and its description. With several hundred running that took longer than the 20 seconds below.
  running: `$t=@{};Get-Process|?{$_.MainWindowTitle}|%{$t[$_.ProcessName]+=1};
@{all=@(Get-CimInstance Win32_Process -Filter 'ProcessId<>0' -Property Name,WorkingSetSize,KernelModeTime,UserModeTime,ExecutablePath|Group-Object Name|%{$n=$_.Name -replace '\\.exe$';$f=($_.Group|?{$_.ExecutablePath}|Select-Object -First 1).ExecutablePath;
@{n=$n;c=$_.Count;m=($_.Group|Measure-Object WorkingSetSize -Sum).Sum;t=[int](($_.Group|%{$_.KernelModeTime+$_.UserModeTime}|Measure-Object -Sum).Sum/1e7);w=[int]$t[$n];d="$(if($f){[Diagnostics.FileVersionInfo]::GetVersionInfo($f).FileDescription})"}});
services=@(Get-Service|%{@{n=$_.Name;d=$_.DisplayName;s="$($_.Status)"}})}|ConvertTo-Json -Depth 4 -Compress`,
  installed: `@{programs=@(Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'|?{$_.DisplayName -and -not $_.SystemComponent -and -not $_.ParentKeyName}|%{@{n=$_.DisplayName;v="$($_.DisplayVersion)"}});
store=@(Get-AppxPackage|?{-not $_.IsFramework -and $_.SignatureKind -eq 'Store'}|%{@{n=$_.Name;v="$($_.Version)"}})}|ConvertTo-Json -Depth 4 -Compress`,
  network: `$w=netsh wlan show interfaces|Select-String '^\\s+(SSID|Signal)\\s*:';@{wifi=@($w|%{$_.Line.Trim()});
adapters=@([Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()|?{$_.OperationalStatus -eq 'Up' -and $_.NetworkInterfaceType -ne 'Loopback'}|%{$p=$_.GetIPProperties();@{n=$_.Name;d=$_.Description;ip=@($p.UnicastAddresses|?{$_.Address.AddressFamily -eq 'InterNetwork'}|%{"$($_.Address)"});gate=@($p.GatewayAddresses|?{$_.Address.AddressFamily -eq 'InterNetwork'}|%{"$($_.Address)"});dns=@($p.DnsAddresses|?{$_.AddressFamily -eq 'InterNetwork'}|%{"$_"});speed=[int64]$_.Speed}})}|ConvertTo-Json -Depth 5 -Compress`,
}
function ask(view, signal) {
  return new Promise((done, fail) => {
    execFile(shell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', HEAD + SCRIPTS[view]],
      { windowsHide: true, timeout: 20000, maxBuffer: 8e6, encoding: 'utf8', signal }, (error, out) => {
        try { done(JSON.parse(String(out).replace(/^\uFEFF/, '').trim())) } catch { fail(Error(error?.killed ? 'Windows did not answer within 20 seconds.' : 'Windows gave no usable answer.')) }
      })
  })
}
const list = (v) => (Array.isArray(v) ? v : v ? [v] : []).filter(Boolean)
const GB = 1024 ** 3
const size = (bytes) => bytes >= 1024 * GB ? (bytes / 1024 / GB).toFixed(2) + ' TB' : bytes >= GB ? (bytes / GB).toFixed(1) + ' GB' : Math.round(bytes / 1024 ** 2) + ' MB'
const span = (minutes) => {
  const d = Math.floor(minutes / 1440), h = Math.floor(minutes / 60) % 24, m = Math.round(minutes % 60)
  return [d && `${d} day${d > 1 ? 's' : ''}`, h && `${h} h`, `${m} min`].filter(Boolean).join(' ')
}
const plain = (s) => String(s || '').toLowerCase().replace(/\.exe$/, '').replace(/[^\p{L}\p{N}+#]/gu, '')
const hit = (name, ...where) => where.some((w) => plain(w).includes(plain(name)))

function overview(d, cards) {
  const gpu = list(d.gpus).filter((g) => g.name).map((g) => {
    const card = cards.find((c) => plain(c.name) === plain(g.name))
    return `Graphics: ${g.name}${card ? `, ${size(card.total * 1024 ** 2)} memory, ${size(card.free * 1024 ** 2)} free` : ''}, driver ${g.driver}${g.w ? `, screen ${g.w} x ${g.h} at ${g.hz} Hz` : ''}`
  })
  const STATE = { 1: 'on battery', 2: 'plugged in', 3: 'full', 4: 'low', 5: 'critical', 6: 'charging', 7: 'charging', 8: 'charging', 9: 'charging' }
  const power = list(d.battery).map((b) => `Battery: ${b.left}%${STATE[b.status] ? ', ' + STATE[b.status] : ''}${b.status === 1 && b.minutes > 0 && b.minutes < 6000 ? ', about ' + span(b.minutes) + ' left' : ''}`)
  return [
    `PC: ${d.name}${/system manufacturer|to be filled|default/i.test(d.maker + d.model) ? '' : `, ${d.maker} ${d.model}`}`,
    `System: ${d.windows}${d.release ? ' ' + d.release : ''}, build ${d.build}`,
    `On since: ${d.boot}, that is ${span(d.up)}. Time zone: ${d.zone}`,
    `Processor: ${String(d.cpu).trim()}, ${d.cores} cores, ${d.threads} threads, ${d.load}% busy now`,
    `Memory: ${size(d.total * 1024)} in total, ${size(d.free * 1024)} free, ${Math.round(100 - (d.free / d.total) * 100)}% used`,
    ...gpu,
    // "92% used" was once told aloud as a comfortable 92 percent, and "9% free" once stood on the screen as used. Without a percentage the model
    // counts it itself, and "how full is my disk?" was answered with 84 and with 47 instead of 92 and 95. "Full" has only one meaning.
    ...list(d.drives).filter((x) => x.size).map((x) => `Drive ${String(x.id).replace(':', '')}${x.label ? ` (${x.label})` : ''}: ${size(x.free)} free of ${size(x.size)}, ${Math.round(100 - (x.free / x.size) * 100)}% full${x.kind === 2 ? ', removable' : ''}`),
    ...(power.length ? power : ['Battery: none']),
  ].join('\n')
}
const process1 = (p) => `${p.n}${p.d && plain(p.d) !== plain(p.n) ? ` (${p.d})` : ''}: ${size(p.m)} memory${p.c > 1 ? `, ${p.c} processes` : ''}, ${span(p.t / 60)} processor time${p.w ? ', has a window' : ''}`
function running(d, name) {
  const all = list(d.all).filter((p) => p.n !== 'Idle').sort((a, b) => b.m - a.m), services = list(d.services)
  if (!name) return [`${all.length} different programs run now. The ones with the most memory:`, ...all.slice(0, 15).map(process1), 'Open windows: ' + (all.filter((p) => p.w).map((p) => p.d || p.n).join(', ') || 'none')].join('\n')
  const p = all.filter((x) => hit(name, x.n, x.d)), s = services.filter((x) => hit(name, x.n, x.d))
  return [
    p.length ? `Running now: yes.\n${p.slice(0, 12).map(process1).join('\n')}` : `No running program is called "${name}".`,
    s.length ? 'Services:\n' + s.slice(0, 15).map((x) => `${x.d}${x.d.includes(x.n) ? '' : ` (${x.n})`}: ${x.s.toLowerCase()}`).join('\n') : '',
  ].filter(Boolean).join('\n')
}
function installed(d, name) {
  const seen = new Set()
  const all = [...list(d.programs), ...list(d.store).map((x) => ({ ...x, store: true }))].filter((x) => { const k = plain(x.n) + x.v; return !seen.has(k) && seen.add(k) }).sort((a, b) => a.n.localeCompare(b.n))
  const line = (x) => `${x.n}${x.v ? ' ' + x.v : ''}${x.store ? ' (Store app)' : ''}`
  if (!name) return `${all.length} programs are installed:\n` + all.slice(0, 150).map(line).join('\n') + (all.length > 150 ? `\n${all.length - 150} more. Ask again with a name.` : '')
  const found = all.filter((x) => hit(name, x.n)), files = where(name)
  return [
    found.length ? 'Installed:\n' + found.slice(0, 30).map(line).join('\n') : `No installed program is called "${name}".`,
    files.length ? 'Can be started from a command line:\n' + files.join('\n') : '',
  ].filter(Boolean).join('\n')
}
// Command line tools often have no entry in the list of programs.
function where(name) {
  const fs = require('node:fs'), base = String(name).trim().replace(/\.(?:exe|cmd|bat)$/i, '')
  if (!/^[\w.+-]{1,60}$/.test(base)) return []
  // The harness puts its own tools first on the path. They are not what the person installed.
  const own = path.resolve(__dirname, '..').toLowerCase()
  const dirs = [...new Set(String(process.env.PATH || process.env.Path || '').split(';').map((d) => d.trim().replace(/^"|"$/g, '')).filter((d) => path.isAbsolute(d) && !d.startsWith('\\\\') && !d.toLowerCase().startsWith(own)))]
  return dirs.flatMap((d) => ['.exe', '.cmd', '.bat'].map((e) => path.join(d, base + e))).filter((f) => { try { return fs.statSync(f).isFile() } catch { return false } }).slice(0, 5)
}
function network(d) {
  const a = list(d.adapters).filter((x) => list(x.ip).length).sort((x, y) => list(y.gate).length - list(x.gate).length)
  if (!a.length) return 'This PC has no active network connection.'
  return [...a.map((x) => `${x.n} (${x.d}): address ${list(x.ip).join(', ') || 'none'}${list(x.gate).length ? `, router ${list(x.gate).join(', ')}` : ''}${list(x.dns).length ? `, name servers ${[...new Set(list(x.dns))].join(', ')}` : ''}, ${x.speed >= 1e9 ? x.speed / 1e9 + ' Gbit/s' : Math.round(x.speed / 1e6) + ' Mbit/s'}`), ...list(d.wifi), 'These are the addresses inside the own network. The public address is only known to a page on the web.'].join('\n')
}
// Free graphics memory comes from the driver, where there is one that tells it.
const cardsNow = () => new Promise((done) => execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'nvidia-smi.exe'), ['--query-gpu=name,memory.total,memory.free', '--format=csv,noheader,nounits'], { windowsHide: true, timeout: 5000 }, (e, out) =>
  done(e ? [] : String(out).trim().split(/\r?\n/).map((l) => l.split(',').map((x) => x.trim())).filter((x) => +x[1]).map(([name, total, free]) => ({ name, total: +total, free: +free })))))

// How busy the processor was while Windows answered.
const ticks = () => require('node:os').cpus().reduce((t, c) => ({ idle: t.idle + c.times.idle, all: t.all + Object.values(c.times).reduce((a, b) => a + b, 0) }), { idle: 0, all: 0 })

async function look(args = {}, signal) {
  const name = String(args.name || '').trim().slice(0, 80)
  let view = String(args.view || args.action || '').trim().toLowerCase()
  if (!SCRIPTS[view]) view = /install|program|app|version/.test(view) ? 'installed' : /run|process|service|task/.test(view) ? 'running' : /net|ip|wifi|address/.test(view) ? 'network' : name ? 'running' : 'overview'
  if (process.platform !== 'win32') return { error: 'This tool reads Windows PCs only.' }
  try {
    const before = ticks()
    const [d, cards] = await Promise.all([ask(view, signal), view === 'overview' ? cardsNow() : []])
    const now = ticks()
    d.load = Math.round(100 * (1 - (now.idle - before.idle) / Math.max(1, now.all - before.all)))
    return { view, text: view === 'overview' ? overview(d, cards) : view === 'running' ? running(d, name) : view === 'installed' ? installed(d, name) : network(d) }
  } catch (e) {
    signal?.throwIfAborted()
    return { error: e.message + ' Try it once more, or use pwsh.' }
  }
}
module.exports = { look, overview, running, installed, network, where, SCRIPTS }
