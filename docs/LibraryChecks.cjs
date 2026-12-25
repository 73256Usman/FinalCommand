'use strict'
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const { library, clean, profile, requested, names, active } = require('../app/model-library.cjs')
const { plan } = require('../app/engine.cjs')
let n = 0
function pass(v, s) {
  assert.ok(v, s)
  console.log('PASS  ' + s)
  n++
}
require('../app/pro-bridge.cjs')
  .scratch(async (tmp) => {
    const root = path.join(tmp, 'Library QA Ω')
    const dir = path.join(root, 'models')
    fs.mkdirSync(dir, { recursive: true })
    fs.mkdirSync(path.join(root, 'data'))
    const x = library(root)
    pass(!x.error && !x.models.length, 'An empty library opens without a manifest')
    const fixture = (file, i) => {
      const buf = Buffer.alloc(1048576)
      buf.write('GGUF')
      buf.writeUInt32LE(3, 4)
      buf.writeUInt32LE(12, 8)
      buf.writeUInt32LE(1, 16)
      buf.writeUInt8(i, 1048500)
      fs.writeFileSync(file, buf)
      return file
    }
    const a = fixture(path.join(dir, 'A-Q4_K_M.gguf'), 1)
    const b = fixture(path.join(dir, 'B-Q4_K_M.gguf'), 2)
    await x.register(a)
    await x.register(b)
    pass(
      x.models.length === 2 && x.models[0].id !== x.models[1].id,
      'Two GGUF headers with the same quantization have distinct identities',
    )
    pass(
      x.entries().every((r) => r.custom && r.label !== 'Sentinel' && r.label !== 'Vector'),
      'Unrecognized digests never inherit a built-in profile',
    )
    await assert.rejects(x.register(fixture(path.join(dir, 'Copy.gguf'), 1)))
    pass(x.models.length === 2, 'Bit-identical copies cannot register twice')
    await assert.rejects(x.register(fixture(path.join(root, 'other.gguf'), 4)))
    pass(true, 'Reject files outside the installed model folder')
    for (const name of ['mmproj-web.gguf', 'part-00001-of-00002.gguf', 'draft.txt']) {
      await assert.rejects(x.register(fixture(path.join(dir, name), 3)))
      pass(true, 'Reject unsupported file ' + name)
    }
    const bad = path.join(dir, 'corrupt.gguf')
    fs.writeFileSync(bad, Buffer.alloc(1048576))
    await assert.rejects(x.register(bad))
    pass(true, 'Bad header never enters the library')
    const rows = (p, q) => x.models.map((m, i) => ({ id: m.id, label: i ? q : p }))
    // The name of a new model holds no technical ending. Two versions of one model are told apart by it.
    {
      const { names } = require('../app/model-library.cjs'), m = (name, n) => ({ id: 'i' + n, name, size: 1, sha256: String(n).repeat(64) }), of = (...l) => names(l.map(m)).map((x) => x.label)
      assert.deepEqual(of('Qwen3.5-4B-Q4_K_M.gguf', 'gemma-3-12b-it-UD-Q4_K_XL.gguf', 'Mistral_Small-IQ3_XXS.gguf', 'phi-4-f16.gguf', 'Big-Model-Q4_K_M-00001-of-00003.gguf'), ['Qwen3.5 4B', 'gemma 3 12b it', 'Mistral Small', 'phi 4', 'Big Model'])
      assert.deepEqual(of('Qwen3.5-4B-Q4_K_M.gguf', 'Qwen3.5-4B-Q8_0.gguf'), ['Qwen3.5 4B Q4_K_M', 'Qwen3.5 4B Q8_0'])
    }
    x.setNames(rows('Delta 1', 'Echo+2'))
    const reopened = library(root)
    pass(reopened.label(x.models[1].id) === 'Echo+2', 'Names survive a new process view')
    pass(
      requested('can you switch the model to Echo+2 please', x.list())?.id === x.models[1].id,
      'A name with punctuation can be requested in Work',
    )
    pass(
      !requested('do not switch to Echo+2', x.list()) && !requested('switch to Echo+2 or Delta 1', x.list()),
      'Negated and ambiguous model changes stay unselected',
    )
    assert.throws(() => x.setNames(rows('alpha', 'ALPHA')))
    pass(x.label(x.models[0].id) === 'Delta 1', 'Duplicate rejection preserves both names')
    for (const label of [
      'Auto',
      '<img>',
      '..',
      'Work',
      'a\nb',
      'more than thirty characters here 123',
      '私\u202E',
    ]) {
      assert.throws(() => clean(label))
      pass(true, 'Reject reserved, overlong or unsafe display name ' + n)
    }
    const hash = x.models[0].sha256
    const changed = x.models.map((m, i) => ({ ...m, name: 'New' + i + '.gguf', id: 'different' + i }))
    pass(
      names(changed, { [hash]: 'Known' })[0].label === 'Known',
      'Aliases follow the digest even when file and ID change',
    )
    const foreign = { ...x.models[0], id: 'Q6_K' }
    pass(!profile(foreign), 'A quantization tag cannot confer Work compatibility')
    const pc = { totalRam: 32000, freeRam: 17500, logical: 12, gpu: { type: 'cuda', free: 10400 } }
    const big = { ...x.models[1], size: 7 * 2 ** 30 }
    const small = { ...x.models[0], size: 3 * 2 ** 30 }
    const select = (h, quant = 'auto') =>
      plan({ ...pc, ...h }, { quant, backend: 'auto', ctx: 32768 }, [big, small])
    pass(
      select({}).model === big && select({}).ctx <= 8192,
      'An unknown model family gets a conservative context ceiling',
    )
    pass(
      select({ gpu: null }).model === small && select({ battery: true }).model === small,
      'CPU and battery profiles prefer the smaller installed GGUF',
    )
    pass(
      select({ gpu: { type: 'vulkan', free: 4900 } }).model === small,
      'Constrained Vulkan profile selects the smaller file',
    )
    pass(select({}, small.id).model === small, 'Manual choices use an immutable ID')
    if (active.models.some(profile))
      pass(
        profile(plan(pc, { backend: 'auto', quant: 'auto' }, [...active.models, big, small]).model),
        'An imported model does not displace a verified Auto profile',
      )
    x.setNames(rows('', ''))
    pass(
      x.list().every((r) => r.label === r.base),
      'Clearing both names restores independent defaults',
    )
    fs.unlinkSync(a)
    pass(
      !x.list()[0].installed && x.list()[1].installed,
      'A removed model is marked missing without hiding its neighbor',
    )
    // A model that was deleted by hand comes back as another file of the same name, or under another name.
    const count = x.models.length
    fs.writeFileSync(a, Buffer.concat([fs.readFileSync(b), Buffer.from('newer')]))
    await x.register(a)
    pass(x.models.length === count && x.list().every((r) => r.installed) && library(root).models.length === count, 'A newer file takes the place of a deleted one')
    await assert.rejects(x.register(a), /Already registered/)
    fs.renameSync(a, path.join(dir, 'Renamed.gguf'))
    await x.register(path.join(dir, 'Renamed.gguf'))
    pass(x.models.length === count && x.list().every((r) => r.installed), 'A renamed file is no second model')
    pass(x.blocked() === '' && library(path.join(tmp, 'nothing here')).blocked() === '', 'A sound library takes new models')
    const joined = path.join(tmp, 'Joined')
    fs.mkdirSync(joined)
    fs.symlinkSync(dir, path.join(joined, 'models'), 'junction')
    pass(/only a link/.test(library(joined).blocked()), 'A models folder that is a link is noticed before a download')
    fs.unlinkSync(path.join(joined, 'models'))
    fs.writeFileSync(path.join(dir, 'manifest.json'), 'bad')
    const broken = library(root)
    pass(broken.lost() && !broken.models.length, 'A damaged manifest cannot silently accept a partial catalog')
    console.log(n + ' model library checks passed.')
  })
  .catch((e) => {
    console.error(e.message, e.stack?.slice(0, 300))
    process.exitCode = 1
  })
