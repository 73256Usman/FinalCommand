# Voice

How the voice of the app is made. It is off until somebody turns it on under Settings, Voice, and while it is off nothing of it is loaded. Its parts are downloaded on the first use from their makers, in a fixed version, and checked (`app/voice/parts.json`). What it hears and says stays on the PC.

| Part | Does | From | License |
|---|---|---|---|
| Keyword model, gigaspeech 3.3M | hears the name | [k2-fsa](https://github.com/k2-fsa/sherpa-onnx) | Apache 2.0 |
| Silero VAD | notices when somebody stops talking | [Silero](https://github.com/snakers4/silero-vad) | MIT |
| Parakeet TDT 0.6B v2 | writes down what was said | [NVIDIA](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v2), as int8 by k2-fsa | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| sherpa-onnx | runs the three above | [k2-fsa](https://github.com/k2-fsa/sherpa-onnx) | Apache 2.0 |
| Phonon 31M and ptts | light voices, on the processor | [Gradium](https://huggingface.co/gradium/phonon-31m-en) | Apache 2.0 |
| Qwen3-TTS 0.6B | natural voice, on the graphics card | [Qwen](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-0.6B-Base), as GGUF by [Serveurperso](https://huggingface.co/Serveurperso/Qwen3-TTS-GGUF) | Apache 2.0 |
| qwentts.cpp | runs the natural voice | [ServeurpersoCom](https://github.com/ServeurpersoCom/qwentts.cpp) | MIT, `LICENSE-qwentts.txt` |

The sound of Alfred was designed with a written description. It is not the voice of a real person. `alfred.spk` is the sound of the voice, and `alfred.rvq` with `alfred.txt` is a clip of ten seconds that shows how it talks. The voice copies the melody and the pauses of that clip, and it needs room for it in its memory: at most 200 steps.

## How it speaks

`app/voice/manner.cjs` holds the character: how it talks, what it calls the person, two to four examples for the model, and the few sentences that it knows by heart. `app/voice/spoken.cjs` turns the answer on the screen into what is said and drops every sentence with a number, name or unit that the answer does not have. The word for the person is put in by the app when the model forgets it.

The natural voice speaks up to 200 letters in one go. When each sentence was made by itself, each began at another height, up to five half tones apart, and that sounded like a machine.

## The natural voice and the engine

`app/voice/alfred-voice.exe` uses the engine files that the app already has, so it fits only the version it was built for. When `setup/parts.json` gets a new engine:

1. Change the version in `build.sh` and run it. It builds the program from `alfred-voice.cpp`, `alfred.patch` and `version.h`.
2. Put the program into `app/voice` and the SHA-256 of the new `ggml-base.dll` into `ENGINE` in `app/voice/card.cjs`.
3. Run `docs/VoiceChecks.cjs`.

Until then the light voice speaks instead. Nothing else of the app depends on it.
