// Passes the microphone on in pieces of a tenth of a second.
class Mic extends AudioWorkletProcessor {
  constructor() { super(); this.piece = new Int16Array(1600); this.n = 0 }
  process([[one]]) {
    if (one) for (const x of one) {
      this.piece[this.n++] = Math.max(-1, Math.min(1, x)) * 32767
      if (this.n === 1600) { this.port.postMessage(this.piece.buffer, [this.piece.buffer]); this.piece = new Int16Array(1600); this.n = 0 }
    }
    return true
  }
}
registerProcessor('mic', Mic)
