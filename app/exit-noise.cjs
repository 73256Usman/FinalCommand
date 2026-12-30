'use strict'
// When saving a workbook fails, Python goes on to clean up, cannot delete the open temporary file of openpyxl, and prints a second report below
// the real one: "PermissionError: ... 'openpyxl.ccltnzaw'". A model reads the last line, takes the workbook for locked by Excel, and writes the
// whole script anew while the real fault stays where it is.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const BLOCK = /^(?:Exception ignored in(?: atexit callback)?:? <function _openpyxl_shutdown\b[^\n]*|Error in atexit\._run_exitfuncs:[^\n]*)\r?\n(?:Traceback \(most recent call last\):\r?\n)?(?:[ \t]+[^\n]*\r?\n)*\w*Error: [^\n]*(?:\r?\n|$)/gm
function quieted(text) {
  const all = String(text || '')
  if (!all.includes('atexit')) return all
  return all.replace(BLOCK, (block) => {
    const file = /(["'])((?:(?!\1).)*[\\/]openpyxl\.\w+)\1/.exec(block)?.[2]
    if (!/openpyxl/.test(block) || !file) return block
    // The file is of no use any more, and nobody else would ever delete it.
    const at = path.resolve(file.replace(/\\\\/g, '\\'))
    try { if (/^openpyxl\.\w+$/.test(path.basename(at)) && fs.realpathSync(path.dirname(at)).toLowerCase() === fs.realpathSync(os.tmpdir()).toLowerCase()) fs.rmSync(at, { force: true }) } catch {}
    return ''
  })
}
// sys.exit(unittest.main(..., exit=False)) hands an object to sys.exit. Python prints it and ends with 1, also when every test passed, and a model
// that sees the 1 runs the same tests again and again.
const PASSED = /(^Ran [1-9]\d* tests? in [\d.]+s\r?\n\r?\nOK(?: \([^\r\n]*\))?\r?\n)<unittest\.main\.TestProgram object at 0x[0-9a-f]+>\s*(?![^])/im
const passed = (text) => { const s = String(text || ''); return PASSED.test(s) ? s.replace(PASSED, '$1The tests passed. The script ended with 1 only because sys.exit() got the result of unittest.main(exit=False), so this counts as 0.\n') : '' }
module.exports = { quieted, passed }
