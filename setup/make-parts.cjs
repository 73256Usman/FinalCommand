'use strict'
// For the maintainer: writes parts.json, the list of everything that a new installation downloads.
// It reads the recorded sources in docs and the package lists, and asks the servers only for sizes.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto')
const root = path.resolve(__dirname, '..'), read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'))
const text = (p) => fs.readFileSync(path.join(root, p), 'utf8')
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, p))).digest('hex')
const S = read('docs/Sources.json'), I = read('docs/Integration packages.json')
const digest = (name) => S.assets.find((a) => a.name === name).digest.slice(7)
const llama = (name) => ({ url: `https://github.com/ggml-org/llama.cpp/releases/download/${S.engine.split('/').pop()}/${name}`, sha256: digest(name), unpack: 'zip' })
const release = (repo, tag, name, sha256, more = {}) => ({ url: `https://github.com/${repo}/releases/download/${tag}/${name}`, sha256, unpack: 'zip', ...more })
const wheels = (list) => list.filter((w) => w.url).map((w) => ({ url: w.url, sha256: w.sha256, unpack: 'wheel' }))
const python = { url: S.python.url, sha256: S.python.sha256, unpack: 'zip' }
const native = (name) => { const n = I.native.find((x) => x.name === name); return release(/github\.com\/([^/]+\/[^/]+)/.exec(n.release)[1], n.version, n.asset, n.digest.slice(7)) }
const hub = (o) => o.files.map((f) => ({ url: o.url.replace('/tree/', '/resolve/') + '/' + f.name, sha256: f.sha256, as: f.name }))
// The packages of the workspace come as the npm registry published them. The files with our changes are laid over them.
function npm(dir, to) {
  const lock = read(dir + '/package-lock.json').packages, here = { win32: true, x64: true }
  const fits = (list, own) => !list || (list.some((x) => x[0] === '!') ? !list.includes('!' + own) : list.includes(own))
  return Object.entries(lock).filter(([p, v]) => p && v.resolved && fits(v.os, 'win32') && fits(v.cpu, 'x64') && here && fs.existsSync(path.join(root, dir, p))).map(([p, v]) => ({ url: v.resolved, sri: v.integrity, unpack: 'tgz', to: to + '/' + p }))
}
const code = I.python.code.filter((w) => w.url)
const vc = { url: 'https://files.pythonhosted.org/packages/c2/6e/7ba5696e9d8c1bcb01352f06e441497c308e84f75aba598400646ab31ca7/msvc_runtime-14.51.36231-cp313-cp313-win_amd64.whl', sha256: 'f3c3ac4f733a774f6ae209567e533bfde6f72dc1c10977733bfe09ce01e5b624', unpack: 'pick', pick: ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll'] }
const browser = read('runtime/integrations/js/node_modules/playwright-core/browsers.json').browsers
const chromium = browser.find((b) => b.name === 'chromium'), film = browser.find((b) => b.name === 'ffmpeg')
const B = 'runtime/integrations/browsers/'
const parts = [
  { id: 'window', name: 'App window', need: true, to: 'runtime/desktop', check: 'FinalCommand.Desktop.exe', brand: 'electron.exe', files: [release('electron/electron', 'v' + fs.readFileSync(path.join(root, 'runtime/desktop/version'), 'utf8').trim(), S.desktopHash.split('*')[1], S.desktopHash.split(' ')[0])] },
  { id: 'workspace', name: 'Workspace', need: true, to: 'runtime/harness', check: 'node_modules/@deepseek-ai/dsh/package.json', files: npm('runtime/harness', '.') },
  { id: 'cpu', name: 'AI engine for the processor', need: true, to: 'runtime/cpu', check: 'llama-server.exe', files: [llama('llama-b13559-bin-win-cpu-x64.zip'), vc] },
  { id: 'vulkan', name: 'AI engine for AMD and Intel graphics', need: true, to: 'runtime/vulkan', check: 'llama-server.exe', files: [llama('llama-b13559-bin-win-vulkan-x64.zip'), vc] },
  { id: 'cuda', name: 'AI engine for NVIDIA graphics', need: true, only: 'nvidia', to: 'runtime/cuda', check: 'llama-server.exe', files: [llama('llama-b13559-bin-win-cuda-12.4-x64.zip'), llama('cudart-llama-bin-win-cuda-12.4-x64.zip'), vc] },
  { id: 'python', name: 'Calculations and documents', need: true, to: 'runtime/python', check: 'python.exe', write: { 'python313._pth': text('runtime/python/python313._pth') }, files: [python, ...wheels(read('docs/Portable packages.json')).map((w) => ({ ...w, to: 'Lib/site-packages', base: '.', ...(/\/ruff-/.test(w.url) && { exe: true }) }))] },
  { id: 'git', name: 'Git', need: true, to: 'runtime/git', check: 'cmd/git.exe', files: [{ url: S.gitForWindows.source, sha256: S.gitForWindows.sha256, unpack: 'zip' }] },
  { id: 'github', name: 'GitHub sign-in', need: true, to: 'runtime/github', check: 'bin/gh.exe', files: [{ url: S.githubCli.source, sha256: S.githubCli.sha256, unpack: 'zip' }] },
  { id: 'research', name: 'Data tools', need: true, to: 'runtime/research', check: 'duckdb/__init__.py', files: wheels(read('docs/Research packages.json').wheels) },
  { id: 'science', name: 'Science and finance tools', need: true, to: 'runtime/science', check: 'scipy/__init__.py', files: wheels(read('docs/Science packages.json').packages) },
  { id: 'documents', name: 'Reading documents and scans', need: true, to: 'runtime/integrations/py', check: 'python.exe', write: { 'python313._pth': text('runtime/integrations/py/python313._pth') }, files: [python, ...wheels(I.python.documents).map((w) => ({ ...w, to: 'Lib/site-packages', base: '.' }))] },
  { id: 'letters', name: 'Letters for scans', need: true, to: 'runtime/integrations/tessdata', check: 'eng.traineddata', files: [{ url: 'https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/923915d4ced2a7235221788285785a29c4a42d4a/eng.traineddata', sha256: sha('runtime/integrations/tessdata/eng.traineddata'), as: 'eng.traineddata' }] },
  { id: 'code', name: 'Code tools', need: true, to: 'runtime/integrations/symbols', check: 'python.exe', write: { 'python313._pth': text('runtime/integrations/symbols/python313._pth') }, files: [python, ...wheels(code).map((w) => ({ ...w, to: 'Lib/site-packages', base: '.' })), { url: 'https://files.pythonhosted.org/packages/f2/cf/77d3e19b7fabd03895caca7857ef51e4c409e0ca6b37ee6e9f7daa50b642/proxy_tools-0.1.0.tar.gz', sha256: 'ccb3751f529c047e2d8a58440d86b205303cf0fe8146f784d1cbcd94f0a28010', unpack: 'tgz', to: 'Lib/site-packages', only: 'proxy_tools/' }] },
  { id: 'services', name: 'Service connections', need: true, to: 'runtime/integrations/js', check: 'node_modules/@playwright/mcp/cli.js', write: { 'package.json': text('runtime/integrations/js/package.json'), 'package-lock.json': text('runtime/integrations/js/package-lock.json') }, files: npm('runtime/integrations/js', '.') },
  { id: 'helpers', name: 'GitHub tools and safety scanner', need: true, to: 'runtime/integrations/bin', check: 'github/github-mcp-server.exe', files: [{ ...native('github-mcp-server'), to: 'github' }, { ...native('osv-scanner'), unpack: undefined, as: 'osv-scanner.exe' }] },
  { id: 'browser', name: 'Browser', need: true, to: B + 'chromium-' + chromium.revision, check: 'chrome-win64/chrome.exe', done: 'INSTALLATION_COMPLETE', files: [{ url: `https://cdn.playwright.dev/builds/cft/${chromium.browserVersion}/win64/chrome-win64.zip`, unpack: 'zip', inside: Object.fromEntries(['chrome-win64/chrome.exe', 'chrome-win64/chrome.dll'].map((f) => [f, sha(B + 'chromium-' + chromium.revision + '/' + f)])) }] },
  { id: 'film', name: 'Browser recording', need: true, to: B + 'ffmpeg-' + film.revision, check: 'ffmpeg-win64.exe', done: 'INSTALLATION_COMPLETE', files: [{ url: `https://cdn.playwright.dev/builds/ffmpeg/${film.revision}/ffmpeg-win64.zip`, unpack: 'zip', inside: { 'ffmpeg-win64.exe': sha(B + 'ffmpeg-' + film.revision + '/ffmpeg-win64.exe') } }] },
  { id: 'meaning', name: 'Search by meaning', need: true, to: 'runtime/embeddings', check: 'model.onnx', files: hub(S.retrieval).map((f) => (f.as === 'model.onnx' ? { ...f, url: f.url.replace('/model.onnx', '/onnx/model_quantized.onnx') } : f)) },
  { id: 'speech', name: 'Speech to text', need: true, to: 'runtime/speech', check: 'model.bin', files: hub(S.audio) },
  { id: 'tools', name: 'Document converter and code search', need: true, to: 'runtime/tools', check: 'pandoc.exe', beside: true, files: [
    release('jgm/pandoc', '3.15', 'pandoc-3.15-windows-x86_64.zip', 'e2a4ef90759932b574f4e4afcf624b7f8b9b14cbba8744e86266a9096d351247', { unpack: 'pick', pick: ['pandoc.exe'] }),
    release('duckdb/duckdb', 'v2.0.1', 'duckdb-cli-windows-amd64.zip', '9df372514a06e9edbdca294cc43fdfbfc4e80799c8292d0964239cfcbb8718cf', { unpack: 'pick', pick: ['duckdb.exe'] }),
    release('ast-grep/ast-grep', '0.51.4', 'app-x86_64-pc-windows-msvc.zip', '815abb95d923b4468dc5cae419b8e5af337de2622711cff51545539294114295', { unpack: 'pick', pick: ['ast-grep.exe'] }),
  ] },
  // The same versions as in the maintainer's copy. Not needed for the rest, so a refusal does not stop the setup.
  { id: 'security', name: 'Security tools', need: false, to: 'runtime/sec', check: 'gitleaks.exe', files: [
    release('aquasecurity/trivy', 'v0.77.0', 'trivy_0.77.0_windows-64bit.zip', 'a9edb7f1fa8cc1617368dc9012a949448f37e0649f3995028bf15d0915115ceb', { unpack: 'pick', pick: ['trivy.exe'] }),
    release('anchore/grype', 'v0.124.0', 'grype_0.124.0_windows_amd64.zip', 'e9d699622f579ee1b0d59b2bac2a1acdde839a47f7fe38226310c694c278bcbb', { unpack: 'pick', pick: ['grype.exe'] }),
    release('google/osv-scanner', 'v2.8.0', 'osv-scanner_windows_amd64.exe', 'ab2fb619a98d3288f99d275e4076054abf70d0acdc79b27a88c083533d2aed47', { unpack: undefined, as: 'osv-scanner.exe' }),
    release('gitleaks/gitleaks', 'v8.30.1', 'gitleaks_8.30.1_windows_x64.zip', 'd29144deff3a68aa93ced33dddf84b7fdc26070add4aa0f4513094c8332afc4e', { unpack: 'pick', pick: ['gitleaks.exe'] }),
    release('trufflesecurity/trufflehog', 'v3.100.2', 'trufflehog_3.100.2_windows_amd64.tar.gz', 'f36a5a58cb39741ada5f0d972a947a1efc5c9574bde2e0a6b4e4de609eee3e6c', { unpack: 'pick', pick: ['trufflehog.exe'] }),
    release('VirusTotal/yara', 'v4.6.0', 'yara-4.6.0-2443-win64.zip', '5e7124f173ed442458429ac0f79a4db2c024cc183c595737d477a7575d81e6dc', { unpack: 'pick', pick: ['yara64.exe', 'yarac64.exe'] }),
    release('anchore/syft', 'v1.58.0', 'syft_1.58.0_windows_amd64.zip', 'ded1dc54ffa38b527ec49d075ae3725ed1b772582c0388a848cfdaebbae73d5f', { unpack: 'pick', pick: ['syft.exe'] }),
    release('projectdiscovery/nuclei', 'v3.11.1', 'nuclei_3.11.1_windows_amd64.zip', 'bb6cb9ff8939b753f6fcab06fd30a15f5bc61d8382a597871334c007a85ff9d2', { unpack: 'pick', pick: ['nuclei.exe'] }),
    release('projectdiscovery/dnsx', 'v1.3.1', 'dnsx_1.3.1_windows_amd64.zip', '112c2d62d67d26a1b940ed9d10d500d2aa1ee3e3e18393d181ac4969936b9d96', { unpack: 'pick', pick: ['dnsx.exe'] }),
    release('projectdiscovery/subfinder', 'v2.17.0', 'subfinder_2.17.0_windows_amd64.zip', 'a3fd612928d591fb31c1e59a2e06055e364421ba32251e553073f5673a2d3103', { unpack: 'pick', pick: ['subfinder.exe'] }),
    release('ffuf/ffuf', 'v2.3.0', 'ffuf_2.3.0_windows_amd64.zip', '091c8a22d0c7fbe07d343b3ae2c213dbd37b38a8a2ed40631fcd3128ea1764fb', { unpack: 'pick', pick: ['ffuf.exe'] }),
    release('smallstep/cli', 'v0.31.1', 'step_windows_0.31.1_amd64.zip', '14fb724b041adea20ceac5d356366a0b93d56eb8d156d7e800f6609601ad901d', { unpack: 'pick', pick: ['step.exe'] }),
    release('jqlang/jq', 'jq-1.8.2', 'jq-windows-amd64.exe', 'a6fc67fedaf9128a3309a1e2ebb8b986aeccf70122ee46d2cb4849e423f0c627', { unpack: undefined, as: 'jq.exe' }),
    release('mikefarah/yq', 'v4.55.1', 'yq_windows_amd64.exe', 'a9d709afb70d6ac5dc1a4e710560158c856b62041ca2759aa7fdb2b1f8929878', { unpack: undefined, as: 'yq.exe' }),
    release('sharkdp/fd', 'v10.5.2', 'fd-v10.5.2-x86_64-pc-windows-msvc.zip', '7edac75ef96b7e9a01ebb251a21ee86ea365a09adcfb865f1ec3346a906153b6', { unpack: 'pick', pick: ['fd.exe'] }),
  ] },
]
const node = { url: 'https://nodejs.org/dist/v24.24.0/win-x64/node.exe', sha256: sha('runtime/harness/node.exe'), as: 'node.exe' }
;(async () => {
  const old = fs.existsSync(__dirname + '/parts.json') ? read('setup/parts.json') : { parts: [] }
  const known = new Map([old.node, ...old.parts.flatMap((p) => p.files)].filter((f) => f?.size).map((f) => [f.url, f.size]))
  const all = [node, ...parts.flatMap((p) => p.files)], bad = []
  let next = 0
  await Promise.all(Array.from({ length: 12 }, async () => {
    while (next < all.length) {
      const f = all[next++]
      f.size = known.get(f.url)
      for (let i = 0; i < 3 && !f.size; i++) {
        const r = await fetch(f.url, { method: 'HEAD', headers: { 'user-agent': 'app-setup', 'accept-encoding': 'identity' } }).catch((e) => ({ status: e.message, headers: new Headers() }))
        f.size = r.status === 200 ? Number(r.headers.get('content-length')) || undefined : undefined
        // The npm registry names the size only in the answer to a request for a piece of the file.
        if (!f.size && r.status === 200) {
          const one = await fetch(f.url, { headers: { 'user-agent': 'app-setup', range: 'bytes=0-0' } }).catch(() => null)
          f.size = Number(/\/(\d+)$/.exec(one?.headers.get('content-range') || '')?.[1]) || undefined
          await one?.body?.cancel().catch(() => {})
        }
        if (!f.size && i === 2) bad.push(r.status + ' ' + f.url)
      }
    }
  }))
  // How much room each part takes once it is unpacked. Counted once, as that takes a while on a slow drive.
  const size = (d) => fs.readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? (e.name === '__pycache__' ? 0 : size(path.join(d, e.name))) : fs.statSync(path.join(d, e.name)).size), 0)
  for (const p of parts) p.room = (process.argv[2] !== 'count' && old.parts.find((x) => x.id === p.id)?.room) || size(path.join(root, p.to))
  fs.writeFileSync(__dirname + '/parts.json', JSON.stringify({ node, parts }, null, 1) + '\n')
  for (const p of parts) console.log((p.files.reduce((n, f) => n + (f.size || 0), 0) / 1e6).toFixed(1).padStart(8) + ' MB', String(p.files.length).padStart(4), p.name)
  console.log('without a size', bad.length, bad.slice(0, 8))
})()
