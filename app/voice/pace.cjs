'use strict'
// Makes speech a little faster or slower without changing how high it sounds. Short pieces of the sound are laid over
// each other where they fit best. The sound comes in and goes out piece by piece.
const HOP = 480, LOOK = 240 // 20 ms and 10 ms at 24000 samples a second.
class Pace {
  constructor(speed) { Object.assign(this, { speed, sound: new Float32Array(0), at: 0, tail: null }) }
  push(more) {
    if (this.speed === 1) return more
    const s = new Float32Array(this.sound.length + more.length), out = []
    s.set(this.sound); s.set(more, this.sound.length)
    this.tail ??= new Float32Array(HOP)
    while (Math.round(this.at) + LOOK + 2 * HOP <= s.length) {
      const near = Math.round(this.at), from = Math.max(0, near - LOOK)
      let best = near, most = -Infinity
      for (let p = from; p <= near + LOOK; p += 4) {
        let sum = 0, size = 1e-6
        for (let i = 0; i < HOP; i += 4) { sum += this.tail[i] * s[p + i]; size += s[p + i] ** 2 }
        const fit = sum / Math.sqrt(size)
        if (fit > most) { most = fit; best = p }
      }
      const piece = new Float32Array(HOP)
      for (let i = 0; i < HOP; i++) piece[i] = this.tail[i] * (1 - i / HOP) + s[best + i] * (i / HOP)
      out.push(piece)
      this.tail = s.slice(best + HOP, best + 2 * HOP)
      this.at += HOP * this.speed
    }
    const drop = Math.max(0, Math.floor(this.at) - LOOK)
    this.sound = s.slice(drop)
    this.at -= drop
    return join(out)
  }
  end() {
    if (this.speed === 1 || !this.tail) return new Float32Array(0)
    const last = this.push(new Float32Array(2 * HOP + LOOK))
    this.tail = null
    this.sound = new Float32Array(0)
    this.at = 0
    return last
  }
}
function join(list) {
  const all = new Float32Array(list.reduce((n, x) => n + x.length, 0))
  let i = 0
  for (const x of list) { all.set(x, i); i += x.length }
  return all
}
module.exports = { Pace }
