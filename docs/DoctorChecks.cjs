'use strict'
const doctor = require('../app/doctor.cjs'),
  fs = require('node:fs'),
  path = require('node:path')
const assert = require('node:assert/strict')
let count = 0
function pass(ok, item) {
  assert.ok(ok, item)
  count++
  console.log('PASS  ' + item)
}
require('../app/pro-bridge.cjs')
  .scratch(async (temp) => {
    const result = await doctor.inspect()
    pass(
      result.checks.filter((c) => c.label !== 'Drive').every((c) => c.ok),
      'Host and required installation files present',
    )
    pass(!JSON.stringify(result).includes(process.cwd()), 'Health response excludes private file paths')
    const root = path.join(temp, 'Moved installation Ω')
    fs.mkdirSync(path.join(root, 'models'), { recursive: true })
    const record = {
      id: 'example',
      name: 'config.gguf',
      size: 3,
      sha256: require('node:crypto').createHash('sha256').update('abc').digest('hex'),
    }
    const write = (m) => fs.writeFileSync(path.join(root, 'models', 'manifest.json'), JSON.stringify(m))
    const f = path.join(root, 'models', record.name)
    write([record])
    fs.writeFileSync(f, 'abc')
    fs.rmSync(path.join(root, 'models', 'manifest.json'))
    pass(doctor.weights(root).length === 0, 'A fresh installation without a model is healthy')
    write([record])
    fs.writeFileSync(path.join(root, 'models', 'pictures.json'), JSON.stringify({ example: { name: 'mmproj-' + 'a'.repeat(24) + '.gguf', size: 3, sha256: record.sha256 } }))
    pass(doctor.weights(root).length === 2, 'The part that reads pictures is checked too')
    fs.rmSync(path.join(root, 'models', 'pictures.json'))
    const row = doctor.weights(root)[0]
    pass(
      await doctor.verifyFile(row, true),
      'Model integrity survives a different root with spaces and Unicode',
    )
    fs.writeFileSync(f, 'cba')
    pass(
      (await doctor.verifyFile(row, false)) && !(await doctor.verifyFile(row, true)),
      'Full verification catches equal-size corruption',
    )
    fs.writeFileSync(f, 'a')
    pass(!(await doctor.verifyFile(row, false)), 'Quick check detects incomplete model')
    pass(!(await doctor.inspect({ root })).ok, 'An incomplete installation cannot pass')
    const rows = async (o) => (await doctor.inspect({ root, ...o })).checks.length
    pass((await rows({ models: false })) === (await rows()) - 1, 'The setup looks at the app and leaves the models out')
    write([record, record])
    assert.throws(() => doctor.weights(root))
    pass(true, 'Reject duplicate model records')
    write([{ ...record, name: '../config.gguf' }])
    assert.throws(() => doctor.weights(root))
    pass(true, 'Reject a model path outside the model folder')
    fs.writeFileSync(path.join(root, 'models', 'manifest.json'), '{')
    pass(
      (await doctor.inspect({ root })).checks.some((r) => r.label === 'Models' && !r.ok),
      'Unreadable manifest reported cleanly',
    )
    console.log(count + ' diagnostic checks passed.')
  })
  .catch((e) => {
    console.error(e.message)
    process.exitCode = 1
  })
