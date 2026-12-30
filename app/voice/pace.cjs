'use strict'
// Makes speech a little faster or slower without changing how high it sounds. Short pieces of the sound are laid over
// each other where they fit best. The sound comes in and goes out piece by piece.
const HOP = 480, LOOK = 240 // 20 ms and 10 ms at 24000 samples a second.
const LAST = 1440, FADE = 1920, QUIET = 0.02 // 60 ms, 80 ms, and a sound that nobody misses beside the loudest one.
class Pace {
  constructor(speed) { Object.assign(this, { speed, sound: new Float32Array(0), at: 0, tail: null, last: new Float32Array(0), top: 0 }) }
  push(more) {
    if (more.length) { this.last = join([this.last, more]).slice(-LAST); for (let i = 0; i < more.length; i += HOP) this.top = Math.max(this.top, power(more.subarray(i, i + HOP))) }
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
    const more = fade(this.last, this.top), last = this.speed === 1 || !this.tail ? more : this.push(join([more, new Float32Array(2 * HOP + LOOK)]))
    Object.assign(this, { tail: null, sound: new Float32Array(0), at: 0, last: new Float32Array(0), top: 0 })
    return last
  }
}
// The natural voice sometimes stops in the middle of its last sound, which sounds as if the word was cut off. Then the last
// wave of the voice goes on for a moment and dies away.
function fade(last, top) {
  if (last.length < LAST || power(last.subarray(-HOP)) < top * QUIET) return new Float32Array(0)
  const n = last.length, long = 720
  let lag = 0, most = -Infinity
  for (let k = 60; k <= n - long; k += 1) {
    let sum = 0, size = 1e-6
    for (let i = n - long; i < n; i++) { sum += last[i] * last[i - k]; size += last[i - k] ** 2 }
    const fit = sum / Math.sqrt(size)
    if (fit > most) { most = fit; lag = k }
  }
  return Float32Array.from({ length: FADE }, (_, i) => last[n - lag + (i % lag)] * (1 - i / FADE) ** 2)
}
function power(x) { let sum = 0; for (const v of x) sum += v * v; return Math.sqrt(sum / (x.length || 1)) }
function join(list) {
  const all = new Float32Array(list.reduce((n, x) => n + x.length, 0))
  let i = 0
  for (const x of list) { all.set(x, i); i += x.length }
  return all
}
module.exports = { Pace }
