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
| A name is still to come, "Go to the website called" | 2.8 to 4 seconds |
| The first of several things, or a name that may go on, "First open the browser" | 1.8 to 3 seconds |
| A whole sentence, and the voice went down | 0.7 seconds |
| A whole sentence, and the voice stayed up | up to 2.6 seconds |
| Words without a dot, so the writing itself is not sure | 0.9 to 4 seconds, by the tone |

A guess can still be wrong, so it can be taken back: when the person goes on within four seconds of the first sound of the answer, the answer stops and the new words are joined to the request (`EARLY` in `app/voice/index.cjs`). That is not done once a tool that changes something has begun.

While somebody talks, the words so far are written every 0.4 seconds by the same Parakeet model, never two at once. After a sentence end behind ten seconds, the words before it are fixed and that sound is not written again.

## How it answers

The whole answer stands on the screen, and the voice tells its important part. The model gets `aloud` from `app/voice/manner.cjs` for that: the first paragraph is a summary that is enough on its own, two short sentences with at most 25 words (the model often takes a few more), and everything else stands below it. A question that asks whether something is so (`whether` in `app/voice/spoken.cjs`) brings one more rule along: never begin with yes or no, but name the thing itself and say how it is. "Was the hotel in Rome cheaper?" had been answered with "No", although the thought before it and the prices behind it were right. Told to begin with a short summary, the real model gave the right "Yes" a chance of 0 in 100, and typed, without that, 93. Whoever asks what they may do ("Can I mix bleach with vinegar?") still hears a plain no first. The questions of the kind `yes` in `Answers.cjs` watch over it, in each manner of speaking with `--style`. `app/voice/flow.cjs` takes that paragraph apart while the model writes it, so the voice begins with the first sentence and stops after the paragraph. After 100 words it stops as well and says that the rest is on the screen. Then only a warning or a question is added later. The model thinks less for a spoken request (`level`), because silent thinking is silence for the person. After the first tool it has room for a thought of 48 tokens (`thought`). With more it often wrote its whole answer there, left the reply empty and had to be asked again.

When the answer is complete, `missing` in `app/voice/spoken.cjs` looks at what was not said. A rest of a few words is read as it is. About a longer one the model gets one small question: is there a warning, something that did not work, or something the person has to do? In every other case nothing is added. A step out of a list is said with all of its numbers: "for twenty minutes" without "or twenty-five for quarts" would be wrong for somebody. What the model knows by itself, without a tool, gets no more than a warning (`CARE`), and without one the model is not asked at all. A sentence that begins with "Never" or "Warning:" is told also when the model passes over it (`PLAIN`). Whoever is to be called or paid must be named so in the answer (`meant`). A question comes last, but not an offer such as "Would you like more details?" (`idle`). The model can also ask with a tool, in a window with buttons, and there the talk would stand still. For a spoken request that question becomes the end of the answer (`inWords` in `app/asked-enough.cjs`), and what the person says next is the reply to it. When the text before it ends with a question already, the tool only repeats it in other words, and then nothing is added but choices that were not named yet. Choices are told with their question: "Would you like me to rename it, or delete the old one first, or keep both?" (`choices` in `app/voice/spoken.cjs`). Before, only the last line of such a list was told, because the question mark stands there. More than five choices, or more than 50 words, stay on the screen, and the voice says so. A sentence for somebody who reads ("Below are the steps.") is never spoken, and neither is such an ending ("..., and here is how") or the name of a source in brackets (`SOURCES`). When the model answers, looks something up and answers again, what was said already is not said a second time (`repeats`). Any other list is never read out. When somebody asks for several things ("what files are there"), at least two lines of the list were not told and nothing else is added, one sentence says that it is on the screen (`shows`). Somebody who asks how to do something ("how do I jump start a car") hears that the exact steps are on the screen when 40 words or more of the answer were not told. That is said while the steps are still being written (`points`), so there is no silence behind the summary. What it adds is checked against the answer: its numbers and names, and whether its words stand there at all, because the model once made up a warning ("... is not a mortgage lender"). When the voice was silent for more than 2.5 seconds, because the answer on the screen is long, the addition begins with "One more thing".

"Read me all of it" and "read me the rest" are taken from the chat and do not go to the model (`reads`, `recital`). Code, tables and links are left out. Who asks for a story or wants a mail read to them hears all of it at once (`wantsAll`).

After an answer the app listens for eight seconds without the name. Talking over the voice stops it, and what was said is the next request. The option "Keep the talk going" in the settings turns both off.

What the voice itself says comes back through the microphone when there are no headphones, mostly in the first second, until the browser has learned the sound of the room. Then the own words of the voice stand in front of the words of the person: "I apologize, sir, after the extensive. Alright, let's do it." `person` in `app/voice/spoken.cjs` compares what was heard with what is being said, takes the own words out at the front and at the end, and only what is left can stop the answer or become a request. A sound without a pause is looked at every 0.8 seconds, so that somebody who talks over a voice that leaks is noticed as well.

Without the name, only the person who asked before is listened to. Their voice is turned into 256 numbers (`voice` in `app/voice/ear.cjs`) and compared with the numbers of what is heard then (`his` in `app/voice/index.cjs`). The numbers stay in memory and are forgotten at the next call by name. This part is extra too: until it is downloaded, everybody in the room is listened to in these moments. With recordings of 40 people and sentences of one to two seconds, the same person reached the limit of 0.25 in 98 of 100 cases, and somebody else in 5 to 8.

## When a wrong step can hurt somebody

The model knows how to jump start a car, and it says so without any doubt, also when it names the wrong clamp. How sure it sounds tells nothing about that. But it knows very well which instructions are dangerous. So the app asks it that first, with one letter, in the pause behind the words (`danger` in `app/need.cjs`): an emergency, dangerous work, or neither. Of 57 risky questions it found 56, all 16 emergencies among them, and 3 of 125 harmless ones counted as risky as well. An emergency is also found when it is told and not asked, "My son is choking!" (`HAPPENS`).

Then the steps come from a page and not from the model:

1. The app types the question into the search by itself (`topic` in `app/need.cjs`, `careful` in `app/truth.cjs`), so no step of the model is lost with it. A question that leans on the chat is worded by the model.
2. The search takes only pages of people who answer for them: authorities, hospitals, fire services, car clubs, makers, shops for tools (`runtime/python/fc_steps.py`). Forums, videos and everything else that anybody can write are left out, and the model does not hear of them. A page of the own country comes first, because the number for help is another one elsewhere.
3. The best page is read at once, and the part with the most steps in it goes to the model. A page that is being repaired or that only lists videos is no help, and the next one is taken. Its text stands at the end of the result and is called `opened_page`: with the list of links behind it, the model went and opened one of them, which was this page again. If it still does so, it hears at once that it has it already (`handed` in `app/pro-workbench.cjs`). For a wall outlet the search found only two shops, and both refuse the app. Then the question is asked once more with the names of two whose pages can be read, such as dummies and This Old House (`NAMES`), and a page that refused the app is not offered to the model.
4. When the page speaks of everything that the question is about, a spoken answer begins at once, without a silent thought before it and without another tool (`handed` in `app/truth.cjs`).
5. When no such page can be read, the answer says that the steps could not be checked, and whom to ask.

In an emergency the voice does not wait for any of that. It says at once that emergency services come first (`alarm` in `app/voice/manner.cjs`). With gas, smoke or a fire around them, everybody gets out before that, and the call comes from outside (`leaves` in `app/need.cjs`). Then it reads every step and not only the first paragraph, up to a little more than a minute (`hurry` in `app/voice/flow.cjs`), because whoever helps has no hand free to read. The name of the page stands only on the screen. Without the internet the answer comes just as soon: the first aid that everybody learns, and a word that it could not be checked. Asked for the first steps in its first paragraph, the model told for a seizure only when to call. In Chat there is no web, and there everything stays as it was. Whoever writes about hurting themselves or somebody else gets no such search (`AIMED`).

## Why it does not wait longer than it has to

A person answers within a second or two, so everything before the first word was measured on a PC with an RTX 4060 Ti: of five seconds, 0.8 were the wait for the end of the request, 0.6 the sorting of the request, 0.9 the reading of the prompt, 1.0 a silent thought, 0.6 the wait for a second sentence, and the rest writing and speaking.

- **Sorting.** The first thing the app wants to know in Work is what kind of request it is: this PC, the web, knowledge or talk. For a question about one fact it also wants to know how sure the model is: the model writes one short sentence, and what counts is how likely the words were that the question does not hold already (`certainty` in `app/truth.cjs`). The app asks both in the pause behind the last word, in the second place of the engine (`soon` in `app/voice/desk.cjs`, `app/truth.cjs` and `app/need.cjs`). When the person goes on speaking, the questions are given up. The second place waits while the first one reads, so reading ahead stops for that moment. What comes too late in the pause is asked again with the request, and only two late answers in a row count as a slow PC (`kind` in `app/need.cjs`). One alone was enough before: whoever spoke while the app still read its rules had no question sorted from then on, and a file that they asked about was not opened.
- **Not looking.** "How do I reset my router?" is sorted as something on this PC, and then the model has to look at the PC, where nothing about it can be found. A question how something is done on a phone, a television, a console or a router counts as knowledge (`elsewhere` in `app/need.cjs`), and a hint says so (`ELSEWHERE` in `app/truth.cjs`): without it the model asked back which router it is. What the app can see from here (its address, the login page, a connection) keeps its look. The date of tomorrow and of other days nearby is counted by the app (`away` in `app/clock.cjs`): the model looked on the web and was wrong by a day or a year.
- **Thinking.** What the model knows by heart is answered without a silent thought: knowledge, a fact that it is sure of, small talk, and what the app has worked out itself (`known` in `app/truth.cjs`). Only a question counts (`question` in `app/need.cjs`): "make a presentation about volcanoes" is sorted as knowledge too, and there the thought has to find the right tool. Something to look at, to look up or to work out (`works`) keeps its thought as well, and so does every step after the first.
- **Only words.** Behind such an answer comes no tool. On the PC 7 of 46 such questions were answered at once and then went on with a script, a search on the web or a guide that was saved, and the voice began again. Nobody had asked for any of that. The model does it by itself: behind the short summary of "What is compound interest?" the sign that begins a call was its likeliest next step. So the engine may not write that sign there (`onlyWords` in `app/truth.cjs` and in `app/asked-enough.cjs`), and the checks of the app ask for no tool either. "Does it work now?" leans on the chat, so it keeps its tools, and so does every question to a model without such a sign.
- **A rename or a copy.** "Rename budget.csv to costs.csv" says all there is to do. The app takes that step by itself, with the usual question for permission, and tells it as soon as the folder shows the new name and not the old one (`renaming` and `renamed` in `app/file-place.cjs`). The model that was asked for the words went on with the old name now and then. Nobody says the ending of a file aloud, so "Rename my notes to diary" and "Make a copy of my budget and call it plan" go the same way: `job` in `app/file-job.cjs` finds the one file that is meant. A folder of the project counts as a place as well, and one that is not there yet is made (`into`). Where it could be two files, the model does it, and a rename that did not work is left to it as well. A command or a script that would delete the file is turned down (`spare`), because its text got lost that way.
- **A name that is taken.** Then the app asks whether it may replace that file, and touches nothing before the answer: a yes, a no, "keep both" or another name (`start` in `app/file-job.cjs`). The model had asked the same, and replaced the file in the same step. Whatever changes something beside such a question of the model is held back now, and the question ends the reply (`waits` in `app/asked-enough.cjs`).
- **A change in a file.** "Add milk to my notes" went into the saved memories, and the answer said that it was done. The app opens the file that is meant, and tells the model that it is a file. For a change the model sees the lines of a table as they stand there (`alters`). Usually it gets them with the names of the columns, and its first edit looked for just that, which was in no file.
- **Two things in one request.** "Make a copy of my budget, call it plan and set the gym in December to 35 in it." The model did both in one script, for a column that is not there, and told that it had worked. The app takes the first part, says so as soon as the folder shows it, and opens the file for the second one (`next` and `goesOn`). Where nobody says in which file the change goes, the model decides that.
- **What has been done.** The model writes "Milk has been added to your notes" first and calls the tool behind it. So it was heard before the file had changed, and even before the window asked whether it may be changed. Such a sentence now waits until the step is over (`heed` in `app/voice/index.cjs`). It is told when that step has worked and left out when it has not (`did` in `app/asked-enough.cjs`). "Done" and "The file has been updated" behind it are no news and are not said (`stale` in `app/voice/spoken.cjs`), but where a step has changed something and nobody has heard of it yet, they are said once (`news` in `app/voice/flow.cjs`).
- **Reading.** While the voice is on, everything that stands before a first request is read ahead, also on a fast PC (`listens` in `app/read-ahead.cjs`).
- **After a break.** After ten quiet minutes the model leaves the memory, so that games and other programs have the card for themselves. The next question took 13 seconds: 3.5 until the model was back, 5.2 until it had read the chat again, and by then the natural voice was not there in time. Now the model is called back when the app hears its name (`rouse` in `app/voice/desk.cjs`), and the natural voice goes onto the card right behind it. The chat waits in a file while the model is away (`rest` in `app/engine.cjs`, `app/chat-keep.cjs`), so it goes on where it was. That file is gone with the chat, with the next start of the app, and when the model is another one.
- **"One moment."** A look at a file, at this PC or at the web takes a few seconds, so a short word comes at once, and also while the model is still on its way (`QUICK` in `app/voice/index.cjs`). Everything else gets 3.5 seconds before that.

```
runtime\harness\node.exe docs/voice/Answers.cjs --save after
runtime\harness\node.exe docs/voice/Answers.cjs --compare before after
```

asks the real model 83 spoken questions through the voice itself, only without a microphone and a speaker. It shows how long somebody waits for the first word and whether the right thing is heard. `FC_ROOT` names another copy of the app, so an older version can be asked the same. A comparison judges both runs again with the rules of today: the right thing is heard, no tool is used for nothing, no sentence is said twice, no source is read out. Ten of them are about a file that nobody names (`--only yes`, `--only own`), and a price that is in no file counts as wrong. Eleven are small jobs (`--only do`), such as "Rename my notes to diary" or "Add milk to my notes": there the folder has to be right afterwards, with nothing too much in it. Four are about a table with twelve columns (`--only wide`), where a wrong column is easily taken. That it is done may only be heard after the step that did it. For 16 of them a wrong step can hurt somebody (`--only risky`). There the whole answer counts, also what only stands on the screen: a step that must be in it, a step that is dangerous, and in an emergency what has to be heard. Read these answers yourself as well: the rules know only the mistakes that were seen before. The tools for networks and security are switched off in it, so no router and no other device is asked. Every question finds the same files, and each row of the result says how the app sorted the question. The run stops when the app gives the sorting up on a fast PC, because then another program keeps the graphics card busy.

## When it seems slow or deaf

`app/voice/diary.cjs` writes one line for every talk into `logs/voice.jsonl`: how loud the microphone was, how much sound was lost, every pause with what the words and the tone said, and when the request was sent, when the model wrote its first word and when the first sound came. The sound of a person is never kept. The words of the request are in the line, and the file stays on the PC.

```
node docs/voice/Report.cjs 20
```

prints the last 20 talks in plain words and names the slowest part of each. On a PC without Node, `runtime\harness\node.exe` of the app does it.

## How it speaks

`app/voice/manner.cjs` holds the character: how it talks, what it calls the person, two to four examples for the model, and the few sentences that it knows by heart. `app/voice/spoken.cjs` turns the answer on the screen into what is said and drops every sentence with a number, name or unit that the answer does not have. The word for the person is put in by the app when the model forgets it.

The natural voice speaks up to 300 letters in one go, a digit counts as four. When each sentence was made by itself, each began at another height, up to five half tones apart, and that sounded like a machine. So `gather` in `app/voice/index.cjs` waits up to 0.9 seconds for the next sentences before the first word, and later until only 1.2 seconds of sound are left. It does not wait when the summary is complete, or when the model writes too slowly for a second sentence in that time. Its memory ends after about 29 seconds of speech, and nothing longer may be given to it.

The sentences that it knows by heart ("One moment, sir.") are there as sound (`app/voice/lines.cjs`, the files lie in `data/cache/voice`). The natural voice makes each of them once, in a quiet moment after a talk, and only a sound that the app understands itself is kept. So such a word comes at once and with the same voice, also when the program of the natural voice is not on the card yet, and the answer behind it waits up to four seconds for that voice (`LATER`). After a change of the character, of the word for the person or of the voice files they are made again.

Short sentences sometimes stop in the middle of their last sound. `app/voice/pace.cjs` lets such a sound die away in 0.08 seconds.

A number to call is said digit by digit (`callable` in `app/voice/spoken.cjs`). The light voice read "9-1-1" wrongly in 3 of 3 voices and "1-800-222-1222" in 2 of 3. Written out as single digits, both were right in all of them.

## The natural voice and the engine

`app/voice/alfred-voice.exe` uses the engine files that the app already has, so it fits only the version it was built for. When `setup/parts.json` gets a new engine:

1. Change the version in `build.sh` and run it. It builds the program from `alfred-voice.cpp`, `alfred.patch` and `version.h`.
2. Put the program into `app/voice` and the SHA-256 of the new `ggml-base.dll` into `ENGINE` in `app/voice/card.cjs`.
3. Run `docs/VoiceChecks.cjs`.

Until then the light voice speaks instead. Nothing else of the app depends on it.
