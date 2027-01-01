'use strict'
// Single cross-platform source of truth for OS binaries, Apple Silicon Metal unified memory,
// disk space checks, and automatic hardware-tier scaling (budget laptop -> workstation).
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')

const platform = process.platform
const arch = process.arch
const isWin = platform === 'win32'
const isMac = platform === 'darwin'
const isLinux = platform === 'linux'
const isAppleSilicon = isMac && arch === 'arm64'

function exeName(base) {
  return isWin && !/\.(?:exe|bat|cmd|ps1)$/i.test(base) ? base + '.exe' : base
}

function firstExisting(candidates, fallback) {
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c
  }
  return fallback
}

function pythonBin(root) {
  return firstExisting(
    isWin
      ? [
          path.join(root, 'runtime', 'python', 'python.exe'),
          path.join(root, 'runtime', 'python', 'Scripts', 'python.exe'),
        ]
      : [
          path.join(root, 'runtime', 'python', 'bin', 'python3'),
          path.join(root, 'runtime', 'python', 'bin', 'python'),
          path.join(root, 'runtime', 'python', 'python3'),
        ],
    isWin ? 'python.exe' : 'python3',
  )
}

function ruffBin(root) {
  return firstExisting(
    isWin
      ? [
          path.join(root, 'runtime', 'python', 'ruff.exe'),
          path.join(root, 'runtime', 'python', 'Scripts', 'ruff.exe'),
          path.join(root, 'runtime', 'tools', 'ruff.exe'),
        ]
      : [
          path.join(root, 'runtime', 'python', 'bin', 'ruff'),
          path.join(root, 'runtime', 'tools', 'ruff'),
        ],
    '',
  )
}

// The search program that comes with the harness.
function rgBin(root) {
  return firstExisting([path.join(root, 'runtime', 'harness', 'node_modules', '@vscode', `ripgrep-${platform}-${isWin ? 'x64' : arch}`, 'bin', exeName('rg'))], exeName('rg'))
}

function nodeBin(root) {
  return firstExisting(
    isWin
      ? [path.join(root, 'runtime', 'harness', 'node.exe')]
      : [path.join(root, 'runtime', 'harness', 'bin', 'node'), path.join(root, 'runtime', 'harness', 'node')],
    process.execPath,
  )
}

function llamaServerBin(root, backend) {
  const name = exeName('llama-server')
  const order =
    backend === 'metal'
      ? ['metal', 'cpu']
      : backend === 'cuda'
        ? ['cuda', 'vulkan', 'cpu']
        : backend === 'vulkan'
          ? ['vulkan', 'cpu']
          : ['cpu', 'metal', 'vulkan', 'cuda']
  for (const b of order) {
    const p = path.join(root, 'runtime', b, name)
    if (fs.existsSync(p)) return p
  }
  return path.join(root, 'runtime', backend || 'cpu', name)
}

function isExecutableFile(fullPath, dirent) {
  if (!dirent?.isFile?.()) return false
  if (isWin) return /\.(?:exe|bat|cmd|ps1)$/i.test(dirent.name)
  if (/\.(?:dll|dylib|so|txt|md|json|yml|yaml|py|pyc|h|c|zip|tar|gz)$/i.test(dirent.name)) return false
  try {
    const st = fs.statSync(fullPath)
    return (st.mode & 0o111) !== 0
  } catch {
    return false
  }
}

function freeDiskMiB(targetPath) {
  try {
    if (typeof fs.statfsSync === 'function') {
      const s = fs.statfsSync(targetPath)
      return Math.floor((Number(s.bavail) * Number(s.bsize)) / 1048576)
    }
  } catch {}
  return 16384 // safe assumption when statfs is unavailable
}

function appleUnifiedGpu(totalRamMiB, freeRamMiB, plat = platform, cpuArch = arch) {
  if (plat !== 'darwin' || cpuArch !== 'arm64') return null
  // Apple Silicon Metal wired memory budget is ~66%-75% of total unified RAM (macOS reserves ~2.5-4 GB).
  const wiredCap = totalRamMiB >= 32000 ? Math.floor(totalRamMiB * 0.75) : Math.floor(totalRamMiB * 0.68)
  const reserve = totalRamMiB <= 8500 ? 2600 : totalRamMiB <= 16500 ? 3600 : 4500
  const usable = Math.max(0, Math.min(wiredCap, totalRamMiB - reserve, Math.max(freeRamMiB + 2200, Math.floor(wiredCap * 0.8))))
  if (usable < 2400) return null
  return {
    type: 'metal',
    id: 'Metal0',
    name: os.cpus?.()[0]?.model?.trim() || 'Apple Silicon Metal',
    total: wiredCap,
    free: usable,
    unified: true,
    shared: false,
  }
}

// Automatically compute optimal kvType, batch, ubatch, cacheRam, diskCacheCapMiB, and allowSpec
// for ANY machine from a 4 GB VRAM / 8 GB RAM budget laptop to Apple Silicon & 48 GB multi-GPU workstations.
// read: how many tokens of a chat this model reads in a second here, 0 if that was never measured. size: the whole model, also where only a part of it counts here.
function tuneForHardware(h, modelSizeMiB, effectiveGpuFree, rootPath, { eco = false, spread = false, read = 0, size = modelSizeMiB } = {}) {
  const freeRam = h.freeRam || 0
  const totalRam = h.totalRam || freeRam
  const hasGpu = !!h.gpu && effectiveGpuFree >= 1800
  const isMetal = h.gpu?.type === 'metal'
  const headroom = hasGpu ? effectiveGpuFree - modelSizeMiB : freeRam - modelSizeMiB
  const diskFree = freeDiskMiB(rootPath || process.cwd())

  // KV cache quantization: use q4_0 on tight 4-6.5 GB VRAM GPUs to double usable context without OOM; q8_0 elsewhere.
  const kvType = hasGpu && (effectiveGpuFree < 6800 || headroom < 1400) ? 'q4_0' : 'q8_0'

  // Prefill batch / micro-batch sizes scale smoothly from budget laptop to 24GB+ workstation.
  let batch = 2048,
    ubatch = 512
  if (!hasGpu) {
    // The engine only notices a stop between two batches. A processor needs 20 seconds for 512 tokens.
    if (freeRam < 6500 || h.battery) {
      batch = 128
      ubatch = 128
    } else {
      batch = 256
      ubatch = 256
    }
  } else if (effectiveGpuFree >= 18000) {
    batch = 4096
    ubatch = 1024
  } else if (effectiveGpuFree < 6800 || headroom < 1200) {
    batch = 1024
    ubatch = 256
  }

  // RAM prompt cache: never starve low-RAM laptops or unified-memory Macs.
  let cacheRam = 4096
  if (isMetal) {
    cacheRam = totalRam >= 48000 ? 8192 : totalRam >= 24000 ? 4096 : totalRam >= 16000 ? 2048 : 512
  } else if (freeRam >= 40000) {
    cacheRam = 12288
  } else if (freeRam >= 20000) {
    cacheRam = 8192
  } else if (freeRam >= 10000) {
    cacheRam = 4096
  } else if (freeRam >= 6000) {
    cacheRam = 1024
  } else if (freeRam >= 3500) {
    cacheRam = 512
  } else {
    cacheRam = 0
  }

  // A graphics card reads a long chat in a few seconds. One chat of 500 to 900 MiB on the drive took up to six seconds, each time, and gigabytes a day (issue 365).
  const quick = hasGpu && !isMetal && !h.gpu.shared && !spread && (read ? read >= 1500 : h.gpu.type === 'cuda' && (h.gpu.total || 0) >= 8000)
  // Disk KV cache requires cacheRam > 0 and at least 6 GB free on the portable drive.
  const diskCacheCapMiB = !quick && cacheRam > 0 && diskFree >= 6144 ? Math.min(4096, Math.max(512, Math.floor(diskFree * 0.15))) : 0

  // This memory fills up with every chat and every small question of the app, and stays full. So it is as large as it is useful, and not as large as the PC allows
  // (issue 360): the engine held 5.6 GB for a model that lay on the card. The chat on screen is not in it. A long one takes about 1,400 MiB.
  // Where a chat is read in seconds, short ones are enough. Where it takes minutes, two long ones have room, and more of them where the drive takes none.
  const oneRam = Math.min(cacheRam, 4096), large = size > 10000 ? 4 : size > 4500 ? 1.5 : 1
  cacheRam = Math.min(cacheRam, ((quick ? 1024 : diskCacheCapMiB ? 3072 : 4096) * large) / (eco ? 2 : 1))

  // Disable speculative decoding on ultra-tight VRAM/RAM so we never OOM on low-end GPUs.
  const allowSpec = hasGpu && !h.battery && effectiveGpuFree >= 6500 && headroom >= 900

  let tier = 'mid-gpu'
  if (!hasGpu) tier = freeRam < 6500 ? 'cpu-low' : 'cpu-standard'
  else if (isMetal) tier = totalRam >= 32000 ? 'apple-silicon-pro' : totalRam >= 16000 ? 'apple-silicon' : 'apple-silicon-8gb'
  else if (effectiveGpuFree >= 36000) tier = 'workstation'
  else if (effectiveGpuFree >= 18000) tier = 'high-gpu'
  else if (effectiveGpuFree < 6800) tier = 'low-vram'

  return { tier, kvType, batch, ubatch, cacheRam, diskCacheCapMiB, allowSpec, quick, oneRam, freeDiskMiB: diskFree }
}

module.exports = {
  platform,
  arch,
  isWin,
  isMac,
  isLinux,
  isAppleSilicon,
  exeName,
  pythonBin,
  ruffBin,
  nodeBin,
  rgBin,
  llamaServerBin,
  isExecutableFile,
  freeDiskMiB,
  appleUnifiedGpu,
  tuneForHardware,
}
