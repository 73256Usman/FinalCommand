'use strict'
// Smooth movement needs the graphics card. A driver that fails with it is remembered for this PC,
// and the next start draws with the processor.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const REST = 14 * 86400000 // A new driver may work, so it is tried again after two weeks.
function drawing(folder, now = Date.now) {
  const file = path.join(folder, 'drawing.json')
  const pc = [os.hostname(), os.cpus()[0]?.model.trim(), os.release()].join(' / ')
  const read = () => {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')) || {} } catch { return {} }
  }
  const write = (state) => {
    try {
      const all = read()
      all[pc] = { state, at: now() }
      fs.writeFileSync(file, JSON.stringify(all))
    } catch {} // The next start only tries again.
  }
  const mine = () => read()[pc]
  return {
    // True: draw with the card. A first start that never reached "works" counts as failed.
    begin() {
      const m = mine()
      if (m?.state === 'works') return true
      if (m && (m.state === 'fails' || m.state === 'trying') && now() - m.at < REST) {
        if (m.state === 'trying') write('fails')
        return false
      }
      write('trying')
      return true
    },
    works: () => mine()?.state === 'trying' && write('works'),
    fails: () => write('fails'),
    // Closed normally before the picture was checked. That says nothing about the driver.
    left: () => mine()?.state === 'trying' && write('unknown'),
  }
}
// One color everywhere means that nothing was drawn.
function empty(bitmap) {
  for (let i = 4; i < bitmap.length; i += 4 * 97) if (Math.abs(bitmap[i] - bitmap[0]) + Math.abs(bitmap[i + 1] - bitmap[1]) + Math.abs(bitmap[i + 2] - bitmap[2]) > 12) return false
  return true
}
module.exports = { drawing, empty }
