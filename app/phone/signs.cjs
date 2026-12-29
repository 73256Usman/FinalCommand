'use strict'
// What the words of a command or a script tell about it: what it can do, so that the phone can say so, and whether it is
// something that only the person at the PC may allow.
// A list like this has gaps, and whoever wants to get past it can. What protects is that the person sees the whole step
// and gives the yes with their face. The list is there for the moment in which somebody reads too fast.

// Nobody can see these signs, or they turn the text around them. Between two letters of other scripts a joiner belongs there.
const UNSEEN = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u00ad\u061c\u115f\u1160\u180e\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\u2800\u3164\ufeff\uffa0\u{e0000}-\u{e007f}]|(?<![^\x00-\x7f])[\u200c\u200d]|[\u200c\u200d](?![^\x00-\x7f])/gu
const unseen = (s) => { UNSEEN.lastIndex = 0; return UNSEEN.test(s) }

// One gap is one space. That also keeps every search below short.
const even = (s) => s.replace(/[^\S\n]+/g, ' ').replace(/ ?\n[ \n]*/g, '\n').trim()
// A command the way the PC reads it: a line that goes on is one line, signs that only split a word are gone, and dashes and
// quotes from a letter are plain ones.
const bare = (s) => even(s.replace(/[\u2012-\u2015]/g, '-').replace(/[\u2018-\u201b]/g, "'").replace(/[\u201c-\u201f]/g, '"').replace(/[`\\^]\r?\n/g, ' ').replace(/(?<=[\w-])["'`^]{1,9}(?=[\w-])/g, ''))

// Where a command begins: at the start of a line, after a sign that ends the one before, in brackets, after a word such as
// sudo, and inside cmd /c "...". A folder in front of its name does not change what it is.
const BEGIN = String.raw`(?:^|[;|&({\n]|\$[\w:]{1,60} ?= ?|\b(?:do|then|else|sudo|xargs|env|time|nohup) |(?: \/[ck]| -c(?:ommand)?) ?(?=[^ ])) ?(?:& ?)?`
const START = BEGIN + String.raw`(?:["'](?:[\w:.\\/ ()$%~-]{0,200}[\\/])?|(?:[\w:.\\/$%~-]{0,200}[\\/])?)`
const run = (names, more = '', flags = 'i') => new RegExp(`${START}(?:${names})(?:\\.(?:exe|com|cmd|bat|ps1))?(?=$|[\\s"';|&)}])["']?${more}`, flags)
const git = (more) => run('git', ` (?:(?:-[cC] \\S{1,200}|--?[\\w-]{1,60}(?:=\\S{1,200})?) ){0,6}(?:${more})`)
// What still belongs to the same command.
const REST = String.raw`[^\n;|&]{0,400}?`
// A line of Python that loads one of these.
const load = (names) => new RegExp(String.raw`(?:^|[\n;]|["']) ?(?:import|from) (?:[\w.]{1,60}(?: as \w{1,40})? ?, ?){0,20}(?:${names})\b`)

// Each entry has two lists: how a command is called, and what stands somewhere in the text of a command or a script.
// ---- What it can do. The phone says it, and the person may allow it. ----
const CAN = {
  delete: [[
    run('remove-item|ri|rm|rmdir|rd|del|erase|clear-content|clc|clear-recyclebin|shred|unlink|truncate|sdelete(?:64)?|rimraf'),
    run('robocopy', REST + ' \\/(?:mir|purge)\\b'),
    git(`clean\\b|rm\\b|restore\\b|stash (?:drop|clear)|worktree remove|reset\\b${REST} --hard\\b|checkout\\b${REST} (?:--(?= |$)|\\.(?= |$)|-f\\b|--force\\b)|(?:branch|tag)\\b${REST} (?:-d|--delete)\\b|push\\b${REST} (?:--delete\\b|:\\S)`),
    run('docker|podman', ' (?:[\\w-]{1,40} )?(?:rm|rmi|prune|down)\\b'),
  ], [
    / -(?:exec|execdir|ok) (?:\S{0,200}[\\/])?(?:rm|unlink|shred)\b| -delete\b/i,
    /\]::delete\w*\b|\.delete\( ?(?:\$true)? ?\)/i,
    /\b(?:drop (?:table|database|schema|view|index)|delete from|truncate table)\b/i,
    /\bos ?\. ?(?:remove|unlink|rmdir|removedirs|truncate)\b|\bfrom os import [^\n]{0,200}\b(?:remove|unlink|rmdir|removedirs)\b|\brmtree\b|\.(?:unlink|rmdir|rm|unlinkSync|rmdirSync|rmSync) ?\(|\bsend2trash\b|\brimraf\b|\bDeno\.remove/,
  ]],
  install: [[
    run('winget|choco|scoop|brew|apt|apt-get|dnf|yum|pacman|snap', ' (?:-\\S{1,60} ){0,4}(?:install|upgrade|update|uninstall|remove|import|add|reinstall)\\b'),
    run('pip[\\d.]*|pipx|uv|conda|mamba|poetry|pdm|pipenv|npm|pnpm|yarn|bun|composer|cargo|go|gem|bundle|dotnet|nuget|code|cursor|rustup|nvm|fnm|volta', ' (?:(?:pip|tool|global|package|new|self|env|workload)(?= ) |-\\S{1,60} ){0,4}(?:install|i|ci|add|update|upgrade|remove|uninstall|rm|sync|get|create|exec|dlx|restore|--(?:un)?install-extension)\\b'),
    run('yarn|npx|uvx|bunx|pnpx', '(?:(?= ?(?:$|[;|&)\\n]))| (?!(?:run|test|start|build|lint|dev)\\b))'),
    run('msiexec|(?:install|update|uninstall)-(?:module|package|script|psresource|packageprovider|windowsfeature)|(?:add|remove)-appxp\\w{1,30}'),
    run('[\\w.-]{0,60}(?:setup|install(?:er)?)[\\w.-]{0,60}\\.(?:exe|msi)'),
  ], [
    /(?:^|\s)-m (?:pip|ensurepip|pipx|uv) (?:-\S{1,60} ){0,4}(?:install|uninstall|download)\b/i,
  ]],
  send: [[
    git('push\\b|send-email\\b|lfs push\\b'),
    run('gh', ' (?!(?:[\\w-]{1,40} )?(?:list|view|status|diff|checks|watch|search|help|--help|--version)\\b)'),
    run('npm|pnpm|yarn|bun|cargo|poetry|pdm|uv|flit|twine|gem|dotnet|nuget|vsce|docker|podman|helm', ' (?:[\\w-]{1,40} )?(?:publish|unpublish|upload|push|deprecate)\\b'),
    run('scp|sftp|ssh|rsync|ftp|rclone|nc|ncat|telnet|mail|sendmail|aws|az|gcloud|gsutil|azcopy|vercel|netlify|firebase|heroku|flyctl|wrangler|kubectl|terraform|pulumi|ansible[\\w-]{0,20}|serverless|railway|surge|ngrok|cloudflared|send-mailmessage'),
    // Small and large letters differ here: -F sends a form, -f only keeps quiet about errors.
    run('curl', String.raw`[^\n;|]{0,2000}? (?:-[A-Za-z]{0,9}[dFT](?![\w-])|--data|--form|--upload-file|--json|(?:-X|--request) ?["']?(?:POST|PUT|PATCH|DELETE))`, ''),
  ], [
    / -method ["']?(?:post|put|patch|delete)\b|\.(?:upload(?:string|data|file|values)|(?:post|put|patch|send)async)(?:taskasync)? ?\(/i,
    /\b(?:requests|httpx|session|client|axios|http|got|ky) ?\. ?(?:post|put|patch|delete) ?\(|\b(?:smtplib|ftplib|paramiko|nodemailer|twilio)\b|\bmethod\b["']? ?[:=] ?["'](?:post|put|patch|delete)["']|\.sendall ?\(/i,
  ]],
  net: [[
    run('curl|wget|aria2c|iwr|irm|invoke-webrequest|invoke-restmethod|start-bitstransfer|ping|tracert|nslookup|resolve-dnsname|test-netconnection|test-connection|nmap|yt-dlp|gh'),
    git('clone|pull|fetch|submodule|ls-remote'),
  ], [
    /\bnet\.(?:webclient|webrequest|http|sockets)\b|\bhttpclient\b|\.download(?:string|file|data)\w{0,20} ?\(/i,
    load('requests|httpx|urllib3?|aiohttp|http\\.client|socket|websockets?|pycurl|selenium|playwright|yfinance|boto3'),
    /\burlopen ?\(|\bfetch ?\(|\b(?:require ?\(|from|import) ?["'](?:node:)?(?:https?|http2|net|tls|dgram|dns|ws|axios|got|undici|node-fetch)["']|\( ?[a-z]{0,2}["']https?:\/\//i,
  ]],
  open: [[
    run('start-process|saps|start|explorer|wt|code|cursor|ii|invoke-item|notepad|mspaint|calc|chrome|msedge|firefox|open|xdg-open|excel|winword|powerpnt'),
  ], [
    /\bdiagnostics\.process\]::start\b|\bos ?\. ?startfile\b|\bwebbrowser ?\. ?open/i,
  ]],
}

// ---- What only the person at the PC may allow. ----
const KEYS = /\b(?:hklm|hkcu|hkcr|hku|hkcc):|registry::|\bhkey_/i, WRITES = /\b(?:set|new|remove|rename|copy|move|clear)-item(?:property)?\b|\b(?:sp|ni|ri|rp|mi|cpi|rni) /i
const ONLY = {
  // Part of it cannot be read, or is made into a command while it runs.
  hidden: [[
    run('iex|invoke-expression'),
    run('powershell|pwsh', '[^\\n]{0,200}? [-/]e(?:c|n[a-z]{0,20})?(?= |$)'),
    // The name of the command comes out of a variable or a bracket.
    /(?<!&)& ?[$({]|(?:^|[;|({\n]) ?\. [$({]|(?:^|[;|&({\n]| \/[ck] ?["']?) ?%\w{1,60}%(?= |$)/i,
    /\| ?(?:sudo )?(?:[\w:.\\/-]{0,200}[\\/])?(?:(?:ba|z|da|k)?sh|(?:python[\d.]{0,6}|py|node|pwsh|powershell|cmd|perl|ruby)(?:\.exe)?(?: -)?(?= ?(?:$|[;|&\n)])))(?=$|[ ;|&\n)])/i,
    /\b(?:ba|z|da)?sh -c ["']?\$\(|<\( ?(?:curl|wget)\b/i,
  ], [
    /\bfrombase64string\b|\[scriptblock\]::create|\.invoke(?:script|command)? ?\(|\bdllimport\b| -(?:memberdefinition|typedefinition)\b|\bassembly\]::(?:load|unsafeload)/i,
  ]],
  // A sign-in, or a place where passwords lie.
  sign: [[
    run('cmdkey|vaultcmd|mimikatz|procdump(?:64)?|ssh-keygen|ssh-add|ssh-copy-id|get-(?:storedcredential|secret)|passwd'),
    run('gh', ' auth (?!status\\b)'),
    git('credential[\\w-]{0,30}\\b|config\\b' + REST + '\\bcredential\\b'),
    run('npm|pnpm|yarn|az|aws|gcloud|docker|podman|heroku|vercel|netlify|firebase|fly|flyctl|wrangler|supabase|railway|huggingface-cli|hf|doctl|poetry|pip|twine|cargo|nuget|op|bw|glab|azd|stripe|ngrok|cloudflared|eas|expo|wandb|kaggle|claude|codex|gemini|ollama|code|cursor', ' (?:-\\S{1,60} ){0,3}(?:(?:sso|account|cloud|user|auth|registry|config|tunnel) ){0,2}(?:login|logout|signin|signout|adduser|auth|token|configure|get-access-token|print-access-token|get-login-password|add-authtoken)\\b'),
    run('net1?', ' use\\b'),
  ], [
    /\bget-credential\b|\bconvert(?:to|from)-securestring\b|\bcryptunprotectdata\b|\bprotecteddata\b|\blsass\b/i,
    /[\\/"']login data(?:["'\\/]|$)|\blogins\.json\b|\bkey[34]\.db\b|\bcookies\.sqlite\b|[\\/]network[\\/]cookies\b|\bbrowser_?cookie3?\b|\b(?:import|from) keyring\b|\bkeyring ?\. ?get|\bwin32cred\b/i,
  ]],
  // It changes what protects this PC, or how Windows itself runs.
  system: [[
    run('reg', ' (?:add|delete|import|copy|restore|load|unload|save)\\b'),
    run('schtasks', '(?![^\\n;|&]{0,400} \\/query\\b)'),
    run('sc', ' (?:\\\\\\\\\\S{1,60} )?(?:create|config|delete|stop|start|pause|continue|failure|sdset)\\b'),
    run('net1?', ' (?:start|stop|user|localgroup|group|share|accounts|session|config)\\b'),
    run('format', ' [a-z]:'),
    run('wmic', '(?![^\\n;|]{0,400}\\b(?:get|list)\\b)'),
    run('certutil', '(?![^\\n;|&]{0,100}[-/](?:hashfile|dump)\\b)'),
    run('netsh|regedit|bcdedit|bcdboot|bootrec|diskpart|vssadmin|wbadmin|wevtutil|dism|manage-bde|fsutil|secedit|gpupdate|auditpol|icacls|cacls|takeown|runas|sudo|psexec(?:64)?|shutdown|logoff|rundll32|regsvr32|mshta|wscript|cscript|bitsadmin|installutil|setx|systemctl|crontab|visudo|useradd|usermod|iptables|ufw'),
    // The program that brings the phone here, and FinalCommand itself.
    run('tailscale', '(?! (?:status|ip|version|ping|whois|netcheck|help)\\b)'),
    (s) => /\b(?:stop-process|spps|kill|taskkill|pkill|killall)\b/i.test(s) && /\b(?:finalcommand|tailscaled?|llama-server|msmpeng)\b(?![\\/])/i.test(s),
  ], [
    (s) => /\bset-executionpolicy\b/i.test(s) && !/ -scope process\b/i.test(s),
    /\b(?:add|set|remove|start|update)-mp\w{3,40}\b|\bmpcmdrun\b/i,
    /\b(?:new|set|remove|enable|disable|rename|reset|clear|add|grant|revoke|block|unblock)-(?:net|dns|smb|wsman|vpn|tpm|bitlocker|psremoting|pssession|windows(?:optional|capab)|computer|local(?:user|group)|service\b|acl\b|authenticode)\w{0,40}/i,
    /\b(?:start|stop|restart|suspend|resume)-service\b|\b(?:invoke|set|new|remove|register)-(?:cim|wmi)\w{1,30}\b|\b(?:restart|stop|checkpoint|restore)-computer\b| -verb ["']?runas\b/i,
    /\b(?:register|unregister|set|enable|disable|start|stop|new)-scheduled\w{1,30}\b/i,
    /\b(?:format-volume|clear-disk|initialize-disk|(?:remove|new|resize|set)-partition|set-disk|(?:clear|remove|limit)-eventlog)\b/i,
    (s) => KEYS.test(s) && WRITES.test(s),
    /\bmicrosoft\.win32\.registry|\bregwrite\b|\bregdelete\b|\bschedule\.service\b|setenvironmentvariable ?\([^\n]{0,300}["'\].](?:user|machine)\b/i,
    /start menu[\\/]{1,2}programs[\\/]{1,2}startup|\bshell:(?:common )?startup\b|\$profile\b|drivers[\\/]{1,2}etc[\\/]{1,2}hosts\b|\bcurrentversion[\\/]{1,2}run/i,
    load('ctypes|cffi|winreg|_winapi|wmi|win32(?:api|security|service|serviceutil|process|net|ts|profile|event|file|pipe|job)|ntsecuritycon|servicemanager'),
  ]],
  // The own keys of the app, which it hands to its programs.
  own: [[], [/(?:env:|%|\$\{?|environ[^\n]{0,12}["']|getenv ?\( ?["']|process\.env[.["']{1,3})(?:FINALCOMMAND|DSH|FC)_\w/i]],
  // The mouse, the keyboard, or a program with a window of its own.
  screen: [[], [load('pyautogui|pynput|pywinauto|keyboard|mouse|win32com|win32gui|win32clipboard|comtypes|uiautomation'), /\bsendkeys\b/i]],
}
const INNER = /\b(?:python[\d.]{0,6}|py|node|deno|bun|ruby|perl)(?:\.exe)?\b/i
// Text that a script makes into a program. A method of that name, such as re.compile or model.eval, is something else.
const PY = /(?<![\w.])(?:exec|eval|compile|__import__) ?\(|\bimportlib ?\. ?import_module\b|\bmarshal ?\. ?loads\b|\b__builtins__\b|\bimport builtins\b|\bgetattr ?\( ?(?:os|sys|subprocess|shutil|importlib)\b/
const JS = /(?<![\w.])eval ?\(|\bnew Function ?\(|\bvm ?\. ?(?:run|compile)/
const DECODED = /\bb64decode\b|\bfromhex\b|\batob ?\(|["']base64["']/
// Another computer in the network. Windows signs in there by itself as soon as such a place is opened.
const AWAY = [/(?<![\w:\\/.])\\\\(?![.?]\\)[\w.$-]{1,100}\\{1,2}[\w$]/, /(?:^|[\s"'(=,])\/\/(?![.?]\/)[\w.-]{1,100}\/[\w$.]/], AWAY_SCRIPT = [/[rR]["']\\\\(?![.?]\\)[\w.-]{2,100}\\[\w$]|["']\\\\\\\\[\w.-]{2,100}\\\\/]
// It starts other programs.
const STARTS = /\bsubprocess\b|\bos ?\. ?(?:system|popen|exec\w{1,4}|spawn\w{1,5}|posix_spawn\w?|startfile)\b|\bfrom os import [^\n]{0,200}\b(?:system|popen|exec\w{1,4}|spawn\w{1,5})\b|\bpexpect\b|\bcreate_subprocess|\bchild_process\b|\bexeca\b|\bshelljs\b|\bBun\.spawn|\bDeno\.(?:run|Command)\b/

// Files that Windows or a shell reads by itself, or that say who may sign in. To write there is to change a setting of the PC.
const SETS = /start menu[\\/]+programs[\\/]+startup|^[a-z]:[\\/]+(?:windows|programdata)[\\/]|^[\\/]etc[\\/]|(?:^|[\\/])(?:microsoft\.\w{1,40}_)?profile\.ps1$|(?:^|[\\/])\.(?:bashrc|bash_profile|bash_login|profile|zshrc|zprofile|zshenv|gitconfig)$|(?:^|[\\/])\.ssh[\\/]/i
// Files of a project from which other programs start something later on, without a question.
const LATER = /(?:^|[\\/])(?:\.git[\\/](?:hooks[\\/]|config$)|\.husky[\\/]|\.github[\\/]workflows[\\/]|\.vscode[\\/](?:tasks|settings|launch)\.json$|\.devcontainer[\\/])/i

const some = (list, s) => list.some((x) => (typeof x === 'function' ? x(s) : x.test(s)))
/** What stands in a text: { can, only }, two sets of the names above. called: names of commands count too. */
function find(s, called) {
  const hits = (table) => Object.keys(table).filter((k) => some(table[k][1], s) || (called && some(table[k][0], s)))
  return { can: new Set(hits(CAN)), only: new Set(hits(ONLY)) }
}
const away = (text) => some(AWAY, text)
/** What a command for PowerShell, cmd or bash tells. */
function command(text) {
  const s = bare(text), found = find(s, true)
  if (INNER.test(s) && (PY.test(s) || JS.test(s))) found.only.add('hidden')
  if (away(text)) found.only.add('away')
  return found
}
/** What a script tells. The names of commands count only where it starts other programs: "del" is also a word of Python. */
function script(text, js = false) {
  const s = even(text), found = find(s, false)
  if ((js ? JS : PY).test(s)) found.only.add('hidden')
  if (some(AWAY_SCRIPT, text)) found.only.add('away')
  if (STARTS.test(s)) {
    if (DECODED.test(s)) found.only.add('hidden')
    // subprocess.run(["git", "push"]) reads like: git push
    const more = find(bare(s.replace(/["'] ?, ?[rf]?["']/g, ' ').replace(/["'([]+/g, '\n')), true)
    for (const k of more.can) found.can.add(k)
    for (const k of more.only) found.only.add(k)
  }
  return found
}
module.exports = { command, script, away, unseen, UNSEEN, BEGIN, SETS, LATER, bare }
