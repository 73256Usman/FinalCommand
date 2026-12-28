// Runs beside the page and packs the sound of the microphone into pieces of 80 ms, 16 bit each sample.
/* global AudioWorkletProcessor, registerProcessor */
class Mic extends AudioWorkletProcessor {
  constructor() {
    super()
    this.piece = new Int16Array(1280)
    this.at = 0
  }
  process([input]) {
    const sound = input[0]
    if (!sound) return true
    for (let i = 0; i < sound.length; i++) {
      this.piece[this.at++] = Math.max(-1, Math.min(1, sound[i])) * 32767
      if (this.at < this.piece.length) continue
      this.port.postMessage(this.piece.buffer, [this.piece.buffer])
      this.piece = new Int16Array(1280)
      this.at = 0
    }
    return true
  }
}
registerProcessor('fc-mic', Mic)
