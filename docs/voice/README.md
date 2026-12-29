# Voice

How the voice of the app is made. It is off until somebody turns it on under Settings, Voice, and while it is off nothing of it is loaded. Its parts are downloaded on the first use from their makers, in a fixed version, and checked (`app/voice/parts.json`). What it hears and says stays on the PC.

| Part | Does | From | License |
|---|---|---|---|
| Keyword model, gigaspeech 3.3M | hears the name | [k2-fsa](https://github.com/k2-fsa/sherpa-onnx) | Apache 2.0 |
| Silero VAD | notices when somebody stops talking | [Silero](https://github.com/snakers4/silero-vad) | MIT |
| Parakeet TDT 0.6B v2 | writes down what was said | [NVIDIA](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v2), as int8 by k2-fsa | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Smart Turn v3.2 | judges by the tone whether a sentence is over | [Pipecat](https://huggingface.co/pipecat-ai/smart-turn-v3) | BSD 2-Clause |
| WeSpeaker ResNet34-LM, VoxCeleb | tells voices apart | [WeSpeaker](https://github.com/wenet-e2e/wespeaker), as ONNX by k2-fsa | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| sherpa-onnx | runs the first three and the one before | [k2-fsa](https://github.com/k2-fsa/sherpa-onnx) | Apache 2.0 |
| Phonon 31M and ptts | light voices, on the processor | [Gradium](https://huggingface.co/gradium/phonon-31m-en) | Apache 2.0 |
| Qwen3-TTS 0.6B | natural voice, on the graphics card | [Qwen](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-0.6B-Base), as GGUF by [Serveurperso](https://huggingface.co/Serveurperso/Qwen3-TTS-GGUF) | Apache 2.0 |
| qwentts.cpp | runs the natural voice | [ServeurpersoCom](https://github.com/ServeurpersoCom/qwentts.cpp) | MIT, `LICENSE-qwentts.txt` |

The sound of Alfred was designed with a written description. It is not the voice of a real person. `alfred.spk` is the sound of the voice, and `alfred.rvq` with `alfred.txt` is a clip of ten seconds that shows how it talks. The voice copies the melody and the pauses of that clip, and it needs room for it in its memory: at most 200 steps.

## How it hears the name

Any name can be set, and speech to text has never seen most of them. It writes "Faraz" as "Pharaohs" and "Hey Priya" as "Hypria". So `app/voice/heard.cjs` turns the name and the written words into sounds and compares those. Consonants count much, vowels little, because they change with every accent. `words.called` says yes below 0.26. That limit was set on 24 practice names with 23 voices, and checked with other names, other voices and hours of speech that is not meant for the app.

1. The small keyword model listens all the time. It wakes by itself when it is sure.
2. When somebody begins to talk, the first second and then the first 1.7 seconds are written down, and the beginning is compared with the name.
3. In the middle of a conversation or of music a hint of the keyword model is enough to look at the last seconds.

Some names cannot be guessed from their letters: "Joaquin" is written as "Wakeen". After a change of the name the light voices say it once in silence, and spellings that come up twice are kept with the settings (`voiceSounds`). The button "Teach the name" does the same with the voice of the person. Only letters are kept, never sound. On a PC with less than 11 GB of memory only step 1 is there.

## When a request is over

Every pause of 0.2 seconds is judged by two parts at the same time: the words (`unfinished` in `app/voice/spoken.cjs`) and the tone (Smart Turn, `app/voice/turn.py`, in the Python of the app). `patience` turns both answers into the silence that has to follow. Smart Turn is an extra part: without it the words decide alone.

| What was said last | Silence that ends it |
|---|---|
| "um", "like", "let me think" | 4.5 to 6 seconds |
| A sentence that misses its thing, "Can you remind me to" | up to 4 seconds |
| A whole sentence, and the voice went down | 0.7 seconds |
| A whole sentence, and the voice stayed up | up to 2.6 seconds |
| Words without a dot, so the writing itself is not sure | 0.9 to 4 seconds, by the tone |

A guess can still be wrong, so it can be taken back: when the person goes on within four seconds of the first sound of the answer, the answer stops and the new words are joined to the request (`EARLY` in `app/voice/index.cjs`). That is not done once a tool that changes something has begun.

While somebody talks, the words so far are written every 0.4 seconds by the same Parakeet model, never two at once. After a sentence end behind ten seconds, the words before it are fixed and that sound is not written again.

## How it answers

`app/voice/flow.cjs` takes the answer apart while the model writes it, and the voice begins with the first sentence. The model gets `aloud` from `app/voice/manner.cjs` for that: the first sentence is one that can be spoken. It thinks less for a spoken request (`level`), because silent thinking is silence for the person.

After an answer the app listens for eight seconds without the name. Talking over the voice stops it, and what was said is the next request. What the voice itself says comes back through the microphone when there are no headphones, so words that are the voice's own are dropped (`echo` in `app/voice/spoken.cjs`). The option "Keep the talk going" in the settings turns both off.

Without the name, only the person who asked before is listened to. Their voice is turned into 256 numbers (`voice` in `app/voice/ear.cjs`) and compared with the numbers of what is heard then (`his` in `app/voice/index.cjs`). The numbers stay in memory and are forgotten at the next call by name. This part is extra too: until it is downloaded, everybody in the room is listened to in these moments. With recordings of 40 people and sentences of one to two seconds, the same person reached the limit of 0.22 in 98 of 100 cases, and somebody else in about one of ten.

## When it seems slow or deaf

`app/voice/diary.cjs` writes one line for every talk into `logs/voice.jsonl`: how loud the microphone was, how much sound was lost, every pause with what the words and the tone said, and when the request was sent, when the model wrote its first word and when the first sound came. Sound is never kept. The words of the request are in the line, and the file stays on the PC.

```
node docs/voice/Report.cjs 20
```

prints the last 20 talks in plain words and names the slowest part of each. On a PC without Node, `runtime\harness\node.exe` of the app does it.

## How it speaks

`app/voice/manner.cjs` holds the character: how it talks, what it calls the person, two to four examples for the model, and the few sentences that it knows by heart. `app/voice/spoken.cjs` turns the answer on the screen into what is said and drops every sentence with a number, name or unit that the answer does not have. The word for the person is put in by the app when the model forgets it.

The natural voice speaks up to 200 letters in one go. When each sentence was made by itself, each began at another height, up to five half tones apart, and that sounded like a machine.

## The natural voice and the engine

`app/voice/alfred-voice.exe` uses the engine files that the app already has, so it fits only the version it was built for. When `setup/parts.json` gets a new engine:

1. Change the version in `build.sh` and run it. It builds the program from `alfred-voice.cpp`, `alfred.patch` and `version.h`.
2. Put the program into `app/voice` and the SHA-256 of the new `ggml-base.dll` into `ENGINE` in `app/voice/card.cjs`.
3. Run `docs/VoiceChecks.cjs`.

Until then the light voice speaks instead. Nothing else of the app depends on it.
