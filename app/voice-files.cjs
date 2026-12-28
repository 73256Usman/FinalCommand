'use strict'
// The files that the voice needs: the ear for "Hey Jarvis" and the voice itself. They come once, when the voice is
// turned on for the first time, with a checksum for each. Everything after that works without the internet.
const fs = require('node:fs'),
  path = require('node:path')
const { Store } = require('./model-store.cjs')
const WAKE = 'https://github.com/livekit/livekit-wakeword/releases/download/v2.2.0/'
const VOICE = 'https://huggingface.co/Supertone/supertonic-3/resolve/3cadd1ee6394adea1bd021217a0e650ede09a323/'
const FILES = [
  [WAKE, '', 'hey_jarvis.onnx', 7406177, '8b554c50809888ac14f67fa21acc3bd85e58f5678ee4f2be5d0041f9a2e62843'],
  [VOICE, 'onnx/', 'duration_predictor.onnx', 3700147, 'c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db'],
  [VOICE, 'onnx/', 'text_encoder.onnx', 36416150, 'c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff'],
  [VOICE, 'onnx/', 'tts.json', 8253, '42078d3aef1cd43ab43021f3c54f47d2d75ceb4e75f627f118890128b06a0d09'],
  [VOICE, 'onnx/', 'unicode_indexer.json', 277676, '9bf7346e43883a81f8645c81224f786d43c5b57f3641f6e7671a7d6c493cb24f'],
  [VOICE, 'onnx/', 'vocoder.onnx', 101424195, '085de76dd8e8d5836d6ca66826601f615939218f90e519f70ee8a36ed2a4c4ba'],
  [VOICE, 'onnx/', 'vector_estimator.onnx', 256534781, '883ac868ea0275ef0e991524dc64f16b3c0376efd7c320af6b53f5b780d7c61c'],
  [VOICE, 'voice_styles/', 'F1.json', 292046, 'bbdec6ee00231c2c742ad05483df5334cab3b52fda3ba38e6a07059c4563dbc2'],
  [VOICE, 'voice_styles/', 'F2.json', 292423, '7c722c6a72707b1a77f035d67f0d1351ba187738e06f7683e8c72b1df3477fc6'],
  [VOICE, 'voice_styles/', 'F3.json', 290794, '12f6ef2573baa2defa1128069cb59f203e3ab67c92af77b42df8a0e3a2f7c6ab'],
  [VOICE, 'voice_styles/', 'F4.json', 291808, 'c2fa764c1225a76dfc3e2c73e8aa4f70d9ee48793860eb34c295fff01c2e032b'],
  [VOICE, 'voice_styles/', 'F5.json', 291479, '45966e73316415626cf41a7d1c6f3b4c70dbc1ba2bee5c1978ef0ce33244fc8d'],
  [VOICE, 'voice_styles/', 'M1.json', 291748, 'e35604687f5d23694b8e91593a93eec0e4eca6c0b02bb8ed69139ab2ea6b0a5b'],
  [VOICE, 'voice_styles/', 'M2.json', 292055, 'b76cbf62bac707c710cf0ae5aba5e31eea1a6339a9734bfae33ab98499534a50'],
  [VOICE, 'voice_styles/', 'M3.json', 290198, 'ea1ac35ccb91b0d7ecad533a2fbd0eec10c91513d8951e3b25fbba99954e159b'],
  [VOICE, 'voice_styles/', 'M4.json', 291522, 'ca8eefad4fcd989c9379032ff3e50738adc547eeb5e221b82593a6d7b3bac303'],
  [VOICE, 'voice_styles/', 'M5.json', 291469, 'dd22b92740314321f8ae11c5e87f8dd60d060f15dd3a632b5adf77f471f77af2'],
].map(([site, folder, as, size, sha256]) => ({ url: site + folder + as, as, size, sha256 }))
const total = FILES.reduce((n, f) => n + f.size, 0)

// The same careful download that models use: it goes on after a lost connection, and a file with other content is refused.
class VoiceFiles extends Store {
  constructor({ dir, changed, free }) {
    super({ library: { dir, models: [], blocked: () => '' }, dir, hardware: async () => ({}), changed, free })
  }
  here() {
    return FILES.every((f) => {
      try { return fs.statSync(path.join(this.dir, f.as)).size === f.size } catch { return false }
    })
  }
  async get() {
    if (this.working) return this.job.end
    fs.mkdirSync(this.dir, { recursive: true })
    // A file that was cut off or damaged is in the way of the good one.
    for (const f of FILES) {
      const at = path.join(this.dir, f.as)
      if (fs.existsSync(at) && fs.statSync(at).size !== f.size) fs.rmSync(at)
    }
    const missing = FILES.filter((f) => !fs.existsSync(path.join(this.dir, f.as)))
    const size = missing.reduce((n, f) => n + f.size, 0), room = await this.free()
    const full = size + 2e9 > room && size > 0 ? `The voice needs ${Math.ceil(size / 1e6)} MB, and this drive is almost full. Please free up some space and try again.` : ''
    return this.start({ name: 'The voice', files: missing, total: size, full })
  }
  async run(offer, signal) {
    this.pace = { at: Date.now(), from: 0 }
    for (const f of offer.files) await this.fetch(f, path.join(this.dir, f.as), signal)
    return {}
  }
  // What was finished stays, so that the next try is shorter.
  async cancel() {
    this.job?.stop.abort()
    await this.job?.end
  }
}
module.exports = { VoiceFiles, FILES, total }
