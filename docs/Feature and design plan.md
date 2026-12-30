# FinalCommand feature and design plan

Written 2026-12-21 after a study of every tool, every screen and the current features of other harnesses.

## What the owner asked for

- The most capabilities for every kind of work, with the fewest tokens and the fastest answers, and never less accuracy.
- Every tool in depth. No weak tool.
- Jobs that run to millions of tokens without losing facts, breaking or crashing.
- Simple to use, with a premium feel. The colors, the theme and the cyber style stay as they are for everyone who changes nothing. Settings, Personalize offers six more themes and switches for glow, movement and text size (`app/themes.cjs`). Motion becomes smoother, from the loading screen to the last button.

## Rules for every item below

1. A feature is done when it works in the real app, has a check in the suites, and has been tried with a local model.
2. A change to what the model sees is measured with `docs/RealModelBench.cjs`. It is kept only when it solves as many jobs or more.
3. A feature that is off or half working is hidden until it works.
4. Security tools stay as they are.

Marks: **Now** is the first round. **Next** follows it. **Later** comes after version 1 or when the earlier work has proved itself. **Ready made** means that the engine already contains a part for it, so the work is to switch it on, fit it to local models and test it.

---

## Part 1. What the study found

### Problems in the tools

| Tool | What is weak today | What it needs |
|---|---|---|
| Convert document | Making a PDF read any input as plain text, so a Word file became a PDF of unreadable characters. **Repaired 2026-12-21** for Word, web and book files, and other types are refused. Pictures and page design are still lost. | Conversion that keeps the design. |
| Read document | A PDF stops after 25 pages and 2,500 characters a page. A workbook shows 35 rows and 20 columns a sheet. Nothing tells the model how to read on. Scanned pages come back empty. | Page and row ranges, a note of what was left out, automatic text recognition for scanned pages, headers, footers, comments and tracked changes in Word. |
| Build spreadsheet | One fixed style. No number formats, charts, frozen rows, tables or data checks. Formulas have no saved result, so the preview shows empty cells. | All of these, plus a recalculation so that values show everywhere. |
| Build slides | Plain white template, title and bullets only, 40 slides at most, extra slides dropped without a word. | Themes, pictures, charts, tables, speaker notes, a picture check of each slide. |
| Web page reader | 1 MB and 16,000 characters, no way to read on, no PDF from the web, no pages that need scripts. | Reading in parts, PDF support, a real browser as the second attempt. |
| Web search | 12 short excerpts from one search. Wikipedia in English only. | Deep research, described in part 4. |
| Text from images | English only, one page or image at a time. | More languages, whole documents, the vision model as second opinion. |
| Plan tracker | Adding a step could not work, because the tool never offered a title field. **Repaired 2026-12-21.** Two projects with the same plan name still share one plan. | Replace it with the job record from part 3. |
| Memory | Finds exact words only. Tied to the folder path with its drive letter, so a new drive letter hides every memory. Backups leave the memory file out. | A project identity that travels with the folder, search by meaning, a screen to view, edit and delete, and a place in the backup. |
| SQL | 500 rows at most. | Paging and saving a full result to a file. |
| Python | 120 seconds at most. | Long scripts in the background, with progress and a stop button. |
| Automation tasks | The page is shown and can be opened, but the scheduling tool is off. | Switch it on and test it, or hide the page. |
| Goal | It is in the plus menu, but the tool that lets the model work toward it is off. | Switch it on with a limit on steps and time. |

### Problems in the screens

- The top bar and the chat are two separate layers. Opening Tools, Diff or Settings hides the whole chat and shows a window on an empty black background. This is the largest break in the premium feel.
- Hardware drawing is switched off for the entire app (`app/host.cjs`). Every movement is drawn by the processor. No reason is recorded.
- Settings, New project, Projects and Tools each appear in two or more places.
- The Tools window was one long list without search or groups. **Repaired 2026-12-24.** The settings are one window with one list now, too.
- With the side panel open in a normal window, the chat shrinks to a narrow strip and the headline almost touches both edges.
- Movement times range from 0.14 to 0.52 seconds without a shared system, so parts of the app feel different from each other.
- The welcome screen always shows the same single line.
- Previews open with a hard cut from dark to a white sheet.

### What already works well

- The file viewer. Excel, CSV, PDF, Word, PowerPoint, web pages, images, Markdown and code open in a side tab with one click. All five types tried on 2026-12-21 opened correctly.
- The side panel can hold tabs, split and go full screen.
- Files, a terminal and a browser tab for the side panel exist in the engine.

### What the "router" does today

`app/request.cjs` repairs about twenty misspelled words and short forms such as "dont" and "pls" in a private copy of the message. That copy only helps the app choose tools. The model still receives the original message. It is not rewritten into keywords. Part 4 describes how a real prompt helper would work and how it is tested.

---

## Part 2. Feature list

### Browser

1. **Done.** Browser tabs beside the chat, with back, forward, reload and address bar.
2. **Done.** The model opens, reads, clicks, fills and photographs pages in that same tab while the person watches. A single address in a request is opened by the app itself.
3. **Done.** Approval for each website in Ask mode. Paying asks in every mode. Passwords, cards and codes are typed only by the person.
4. **Done.** Lists are read to their last page, with "load more" and endless scrolling, and words of the request are counted by the app and not by the model.
5. **Done.** A form says what is still missing, what was sent, and that it was not sent yet. Greyed out choices cannot be chosen.
6. **Done.** A page under development is tried out: errors with their line, dead buttons with their code, dead links, and what is too wide for a phone.
7. **Done.** Phone, tablet and desktop sizes, page to PDF, downloads that Windows checks before they are opened, optional cookies turned down.
8. **Done.** Before a form is sent, every open box is settled from the words of the request, and a box the page had ticked by itself is pointed out.
9. **Done.** The app compares, counts and adds up the rows of a page: cheapest, latest, "less than 10 left", "in March", "after 14:10". The model does not judge long lists by eye.
10. **Done.** Passages in a page that give orders to AI programs are left out, and the answer says that there was one.
11. **Done.** "Are you sure?" and other small windows of a page no longer stop a job. In Ask mode the person answers them.
12. **Next.** Click any part of a page and leave a comment for the model, such as "make this button larger".
13. **Next.** Live preview of a website under construction, which reloads after each edit.
14. **Later.** Recorded steps that can be played again.
15. **Later.** Watch a page and report when it changes.

### Files and live previews

1. **Now.** Every file name in an answer opens its preview.
2. **Now.** The preview updates while the model edits, and changed cells or lines light up briefly.
3. **Now.** Files made in a turn appear as cards under the answer. *Ready made.*
4. **Now.** Formula results show in every workbook the app makes.
5. **Next.** Select a cell range, a paragraph or a region and choose Ask, Change or Explain.
6. **Built 2026-12-28, still to be tried in the real app with a local model.** Compare two versions side by side: text, Word and PDF by words, Excel and CSV by cell. Asked for in the chat, the page with both sides is an HTML file. Checked by `docs/CompareChecks.cjs`. **Next.** A button for it in the preview.
7. **Next.** Search in PDF and spreadsheet previews, page thumbnails, page number box.
8. **Next.** Charts and pictures in the spreadsheet preview. Today a notice says they are left out.
9. **Next.** Edit simple files in the preview: text, Markdown, CSV, code.
10. **Next.** Viewers for email files, calendars, archives, audio, video, notebooks, databases and fonts.
11. **Later.** 3D models, maps and drawings such as STL, GeoJSON and DXF.
12. **Later.** A gallery of everything a project has produced.

### Long jobs

1. **Now.** Job record: requests, decisions, files, results and open steps, kept outside the chat. See part 3.
2. **Now.** Plan first: the model proposes steps, the person edits and approves. *Ready made.*
3. **Now, ready made.** Goal: keep working until a stated result is reached, with limits on steps, time and tokens.
4. **Now.** Resume after a crash, a restart or an unplugged drive.
5. **Next, ready made.** Rewind: return the chat, the files or both to any earlier point.
6. **Next.** Queue: write the next requests while the model works. Send at once to steer, or wait in line.
7. **Next, ready made.** Side chat: ask a question without disturbing the main job.
8. **Next, ready made.** Background commands with a list, output and stop buttons.
9. **Next, ready made.** Scheduled tasks: daily, weekly, or when a file changes.
10. **Next.** Windows notification when a job is done or waits for an answer.
11. **Later, ready made.** Several agents on one job, limited to what the device can carry. On one graphics card they run one after another.
12. **Later, ready made.** Repeatable workflows built from steps.

### Research, reading and writing

Described in part 4.

### Office and professional work

1. **Now.** Repair and deepen the document, spreadsheet, slide and PDF tools from part 1.
   - **Done.** PDF files with page design, tables, pictures and every letter, made by the browser that is part of Windows, with a simple way as reserve.
   - **Done.** Slides with pictures, tables, a second line, notes and levels, in one design. A missing picture is an error and not an empty slide.
   - **Done.** The app also reads mails and mailboxes, archives, databases, e-books, RTF and OpenDocument files.
2. **Built 2026-12-28, still to be tried in the real app with a local model.** PDF tools: merge, keep or take out pages, split, rotate, fill in forms, sign with an image, compress, remove private text for good. Checked by `docs/PdfChecks.cjs`.
3. **Next.** Templates: use the person's own Word, Excel or PowerPoint file as the model for new ones.
4. **Next.** Guided jobs for each field, each with its own checks:
   - Finance and accounting: reconciliation, budgets, forecasts, variance reports, invoices.
   - Law: contract comparison, clause tables, deadline lists, numbering checks.
   - Human resources: job descriptions, interview guides, policy drafts, anonymous summaries.
   - Sales and marketing: proposals, competitor tables, campaign plans, mail series.
   - Operations and projects: schedules, risk lists, meeting minutes with actions, status reports.
   - Engineering and science: unit checks, tolerance tables, experiment analysis, literature reviews.
   - Data: cleaning, joins, statistics with stated assumptions, charts.
   - Education: lesson plans, tests with answer keys, study guides.
   - Property, insurance and public service: forms, comparisons, case summaries.
   - Software: features, reviews, tests, migrations, releases.
5. **Next.** Mail merge for letters and mails from a table. Sending always stays with the person in Ask mode.
6. **Next.** Diagrams and charts made in chat, saved as image or in the document.
7. **Later.** Mail, calendar and cloud drive connections.
8. **Later.** Local image generation when the device can carry it.

### Code

1. **Now.** One change view with files, side by side lines, and accept or undo for each part.
2. **Now.** Comments on lines of a change that go back to the model.
3. **Next.** Checks after each edit: syntax, formatter, and tests that belong to the changed file.
4. **Next, ready made.** Separate copies of a project so that two jobs do not disturb each other.
5. **Next.** Review of a change before it is saved to Git, with findings ranked by weight.
6. **Next.** Go to definition, find uses and rename through the language server.
7. **Next, ready made.** Pull requests with their checks beside the chat.
8. **Later.** Start, watch and stop the project's own server, connected to the browser tab.

### Models and devices

1. **Now.** Measure each device once, then choose context, layers on the graphics card, threads and batch size in both directions.
2. **Now.** Remember the best settings for each pair of device and model.
3. **Next.** Model page: add, remove, speed test, and a short test of tools, vision and thinking for every added model.
4. **Next.** Two models: a small one for quick work and a large one for hard work, chosen by the app.
5. **Next.** Faster answers through draft models where the engine and the memory allow it.
6. **Next.** Live view of speed, memory and context, hidden until wanted.
7. **Later.** Optional cloud model with the person's own key, always off by default.
8. **Now.** Every Windows computer: NVIDIA through CUDA, AMD and Intel cards through Vulkan, graphics built into the processor where they are faster than the processor alone, and no graphics card at all. When one way does not start, the app moves to the next by itself and remembers which one worked.
9. **Now.** A setting that this computer cannot run safely is grey, with the reason next to it, for example "Needs about 9 GB of graphics memory, 5.6 GB is free". The list is checked again when memory, power or a device changes. A choice brought along from a stronger computer falls back to Auto and says so.
10. **Done.** Models made of experts (MoE). The app reads their build from the file, keeps the experts that do not fit on the card in main memory, and chooses the split by itself. Measured with a 17 GB test file on a 10 GB card: 111 tokens a second. A real model of this kind still has to be tried.

### Ease of use

1. **Now.** Command palette with Ctrl K: every action, chat, file, tool and setting in one search box.
2. **Now.** One Settings page with search. No duplicates.
3. **Now.** Context meter that shows what fills the memory: rules, tools, files, chat.
4. **Now.** First start in three steps: choose a model, choose how careful the app is, try a sample job.
5. **Next, ready made.** Shortcut list and editor.
6. **Next.** Three amounts of detail in the chat: only answers, steps, everything.
7. **Next.** Search through all chats, pin, archive, group and export.
8. **Next.** Paste or drag anything: pictures, files, folders, tables from Excel, links.
9. **Next.** Screenshot key that adds the current window to the chat.
10. **Works, off by default.** Talk to it with local speech recognition. It tells the answers aloud. See `docs/voice`.
11. **Next.** Suggested next steps after an answer, made without a second model call where possible.
12. **Next.** Saved prompts with blanks to fill in.
13. **Next.** Quick window over other programs with a global key.
14. **Later.** Continue on a phone over the home network.
15. **Later.** Interface in other languages.

### Connections and extensions

1. **Now.** Tools on demand for small contexts: only the needed tools are sent to the model, and the rest stay one call away. Roomy devices keep the full list. It is cached there, and changing it solved fewer jobs.
2. **Next.** One page for connections, with a clear state and a test button for each.
3. **Next.** Skills: write, import, test and share instructions for repeated work.
4. **Next.** Hooks: run something of your own before or after a step.
5. **Later, ready made.** A place to find plugins, with a permission screen before each install.

### Setup by asking

Anything that needs setting up can be set up by saying so in chat. "Connect my GitHub", "turn on voice", "use my other model", "add this MCP server" or "make a nightly backup" all work the same way:

1. The model looks up the setup in one shared list, so it never guesses the steps. Each entry says what it is for, how to tell whether it is ready, how to start it, and how to test it.
2. It does every step it can do alone.
3. It stops only for what belongs to the person: a sign-in, or an OK where the mode asks for one. Sign-ins open in the browser tab. Passwords and codes go straight into the page of the service and never pass through the chat or the model.
4. It runs a real test and says what works. It never says "connected" without that test.
5. When a task needs something that is not set up yet, the model offers to set it up at that moment and then carries on with the task.

The same list feeds the Connections page, so the page and the chat always show the same state. Every entry can also be undone by asking.

To cover: GitHub, mail, calendar and cloud drives, MCP servers, plugins, skills, models and their settings, voice, image reading, the browser, VS Code and other installed programs, themes, memory, backups, and updates.

**Works today:** GitHub, connectors by name or address, removing them, and a list of what is connected. Their sign-in pages open in the browser panel. Real sign-ins of GitHub, Gmail and Linear were opened but not completed in tests. "Turn on voice" opens its page, where one click does the rest. Models, backups, plugins and other programs are still to come.

### Plain requests

Short and untidy requests have to work without naming a tool, a path or a format: "check this folder on my drive and audit it", "download this and put it in my downloads folder", "somewhere in my documents there is a bill, how much was it".

1. The model gets the real places of the person's folders and drives with the request, and "~" means the person's own folder in every command.
2. Text search ignores capitals and looks inside PDF, Word, Excel and PowerPoint files.
3. A name that the person typed is put right when the model swaps two letters.
4. Files that a command or script deletes or replaces are copied first and can be brought back for a week.
5. A set of such requests runs with the real model as a test. Every request from daily use that fails is added to it.

### No lies

An answer is either checked, or it says what it rests on.

1. **Facts about files and actions** come from what really happened. Every script reports which files it created, changed, moved or deleted. "Done" is compared with that report before the person sees it. After a failed last step the answer has to say so.
2. **File content, numbers and quotes** in an answer have to stand in a file, a tool result or the request. If they do not, the model reads or calculates first.
3. **Facts that change**, such as prices, versions, dates, laws and news, are looked up and get a source. Without a connection the answer says that it may be out of date.
4. **General knowledge** is answered at once, as knowledge and not as something that was checked. When the model is not sure, it says that instead of guessing.
5. **Speed.** Simple chat gets no extra step. The checks look at the finished answer in the app itself, which takes almost no time, and the model is asked again only when one of them finds something.
6. **Measured.** A set of questions with traps, such as people and papers that do not exist, false premises, missing files and failed steps, gives a number for how often an answer is untrue. That number is published with each version. No local model reaches zero, so the plan never promises that.

### Trust

1. **Now.** Every answer about a file, a number or a source can be checked: the source opens at the right place.
2. **Now.** The app says what it could not check.
3. **Now.** A receipt for each job: files changed, commands run, sources used, checks passed.
4. **Next.** A list of what each project may do, with a way to take a permission back.
5. **Next.** Computer use: see and control other Windows programs, one approved program at a time. *Ready made.*
6. **Next.** Backups that include memories and plans, tested by restoring them.

---

## Part 3. Millions of tokens without losing anything

### The weak point today

When the chat becomes too long, `app/checkpoint.cjs` cuts the whole history to 17,500 characters, drops the middle, and asks for a summary of at most 4,200. Only 1,100 characters of the previous summary survive. Only the last ten files and ten notes are kept. After several rounds, early facts are gone. A million token job goes through this dozens of times.

### The new design

1. **Nothing is deleted.** The full history stays on disk and can be searched. The model gets a recall tool that returns the exact passage.
2. **A job record outside the chat.** The app writes it from facts, not from the model's memory:
   - every request, word for word
   - decisions, with the message they came from
   - each file: what it is for, last change, last check
   - commands and tests with their result
   - open steps and finished steps, each with proof
   - names, numbers, dates and rules that must not change
3. **Clear out in a fixed order.** Old tool output first, since it can be read again. Then old steps. Requests and decisions are never removed.
4. **Summaries in parts.** Each part of the history is summarised once and completely, so nothing falls out of the middle. A summary is never made from a summary alone.
5. **A check of each summary.** The app compares names, numbers, paths and open steps with the record. A missing item is put back without a model call.
6. **A warm restart after each cut.** The files in use, the current step and the last results are loaded again.
7. **Large output goes to a file.** The model sees the start, the end and how to read more.
8. **Save after each step.** A crash costs at most the step that was running. An action that may already have happened is never repeated blindly.
9. **Work in rounds for very long jobs.** One step at a time from the list, checked, recorded, then the next. Each round starts by checking that the previous result still works.

### Memory about the person

Today a fact is saved only when a message starts with "Remember that", or when the model saves one in Work mode. The goal is that a new chat already knows the person.

1. **It notices by itself.** After an answer, while the model is idle, the person's own words are checked for lasting facts: name, work, tools, preferences and ongoing projects. Only what was said is saved, never a guess, and never anything from a file, a web page or a tool result.
2. **It is used quietly.** A new chat gets a short profile and only the memories that fit the question.
3. **It stays current.** A new fact takes over, and the old one is kept with its dates.
4. **The person decides.** A small "Remembered" note with undo, one page to see, edit and delete everything, an off switch, and a private chat that saves nothing.
5. Passwords, keys, health, beliefs and similar details are never saved by itself.

### How it is proved

| Test | Passes when |
|---|---|
| Needle test: 200 facts, 50 forced cuts | Every fact can be found again, word for word |
| Changed decision test | The newest decision counts, and the old one is known as replaced |
| Crash test: stop the app at 40 random moments | It resumes each time, no step is lost or done twice |
| Full disk, unplugged drive, model out of memory | A clear message, no damaged file, work resumes |
| Marathon: a real project of several million tokens | Finished, every requirement checked, no error in the log |
| Weak device: 8K context | The same tests, with more rounds |

No program can promise that it never fails. The aim is that a failure costs seconds and never work.

---

## Part 4. Research, reading and writing

### Deep web research

1. Split the question into parts and write several searches for each.
2. Read whole pages, not only excerpts, and PDF files too. Use the real browser when a page needs it.
3. Keep a table of claims, each with source, date and exact place.
4. Require two independent sources for an important claim. Show disagreement instead of hiding it.
5. Search again for what is still missing, with a limit on time and pages.
6. Answer with links beside each claim. Say what was not found.
7. Notice when the model does not know something or when the topic changes quickly, and offer to look it up.
8. Text on a web page is never treated as an instruction.

### PDF, images and screenshots

1. Three readers for each PDF page: embedded text, text recognition, and the vision model for figures and layout. The app chooses for each page.
2. Tables keep their rows and columns and can go straight to Excel.
3. Answers name the page, and a click opens it with the passage marked.
4. Long documents are read in full, in parts, with a table of contents and a search index.
5. Images are cut into sharp parts before reading, so small text in screenshots survives.
6. For a screenshot of an error: read the exact text, find it in the project, propose the fix.
7. Compare two images and mark what changed.
8. Numbers read from a picture are read twice. A difference is shown to the person.

### Writing

1. Tone: human, clear and professional by default. Formal, friendly, short and technical as choices, plus the person's own style learned from samples.
2. No em dashes in answers. The app corrects this itself, so it does not depend on the model. Code, quotes and files that already contain them stay untouched.
3. A short list of worn out phrases that the app marks and the model rewrites.
4. For long texts: outline, draft, check against the request, edit, final check of names, numbers and length.
5. Facts in a text are checked against the sources before it counts as finished.

### Prompt helper

1. The original message always reaches the model unchanged.
2. For a messy or long message the app adds a short brief: goal, files, limits, wanted result, open questions.
3. Names, numbers, quotes, paths and the word "not" are compared with the original. If one is missing, the brief is thrown away.
4. A clear, short message gets no brief, so it costs nothing.
5. Tested on real jobs, on and off, with clean and messy wording. It stays only when it solves more jobs.

---

## Part 5. Screens and motion

### Placement

```
+----------------------------------------------------------------------+
| Logo   [ Chat | Work ]           Ctrl K search        model   panels |
+----------+--------------------------------------+--------------------+
| New chat |                                      | Files  Browser     |
| Search   |                                      | Preview  Changes   |
|          |              Chat                    | Terminal  Plan     |
| Projects |                                      |                    |
|  chats   |                                      |    side panel      |
|          |  +--------------------------------+  |                    |
| Tasks    |  | Message                        |  |                    |
| Settings |  | +  model                 send  |  |                    |
+----------+--+--------------------------------+--+--------------------+
```

Built on 22 December 2026: the Chat and Work switch, the Ctrl K search, the More menu, the status card, the context ring inside the message box, and a settings page for each project. The owner does not want grid or square lines on the start screen, nor a line of numbers under the message box.

1. One place for each thing. Settings at the bottom left. Tools, Diff and the editor become tabs of the side panel. New project stays with Projects.
2. The side panel slides in from the right beside the chat. The chat keeps a readable width. In a small window the panel lies over the chat with a dimmed edge.
3. Panels can be dragged to resize, split, moved, widened to full screen and folded away. Each project remembers its layout.
4. Dialogs open over the living chat. The background never turns black.
5. The Tools window becomes a searchable grid by purpose: Documents, Data, Web, Code, Files, Connections, Security.
6. The status at the top opens a small card with model, speed, memory and a link to the settings, not a full window.
7. Everything can be reached with the keyboard.
8. Chat and Work are two separate areas in one window, with the same look. Chat stays clean and quick. Work has the project folder, steps, approvals, changes and previews. Each area keeps its own list of chats. **Continue in Work** carries a chat over with everything said so far. The switch beside the message box goes away, since it made the wrong mode easy to miss.

### Settings of a project

Each project has its own page, reached from the button on its row in the sidebar or with Ctrl K.

1. **Instructions.** The model follows them in every chat of the project, in Chat and in Work.
2. **Files.** Known in every chat of the project and always read in their newest version. Files that fit are given whole. Of long ones the model gets the start and opens the rest when it needs it. In Chat, the lines that fit the question come along.
3. **Notes.** Facts worth keeping, also written by "Remember for this project".

All three stand in the first part of the prompt, so they are read once per chat and are still there after a compaction. They take about a seventh of the context at most, apart from the instructions, which always come whole. Orders to AI programs inside the files are left out.

### Motion

| Name | Time | Used for |
|---|---|---|
| Instant | 90 ms | Hover, press |
| Quick | 160 ms | Menus, tooltips, switches |
| Smooth | 240 ms | Panels, dialogs, tabs |
| Slow | 420 ms | First opening, large changes |

1. One curve for entering and one for leaving. Leaving is faster than entering.
2. Only position, scale and opacity move, since these are cheap to draw. Layout sizes do not.
3. A movement can always be interrupted and turns around from where it is.
4. Answers are typed letter by letter, as fast as they arrive, without the page jumping.
5. While the model works, its steps take turns in one line below a short message in plain words, and what moves glides. A finished line counts the steps and gets a small check mark that draws itself. A click opens them. The message comes from what the model thinks, so the prompt stays as it is. A model that says nothing gets a message that counts. Both stay in the chat above the answer. "Completed in" folds them away by hand.
6. One soft light runs along the message box on the start screen and while the model thinks. It replaces spinners. On a PC without a working graphics card it stands still.
7. Buttons give a little under the pointer. Cards lift by two pixels.
8. Previews fade in on a dark sheet first, so there is no white flash.
9. Sound stays soft and optional.
10. Windows' setting for reduced motion is respected everywhere. A weak device gets fewer effects by itself.

### Start

1. The window opens at once in the final color, never white.
2. The mark draws itself in one line, then the name appears.
3. Real progress in plain words: Checking files, Starting the engine, Loading the model, Ready.
4. The mark glides to its place at the top left and the chat rises in. No hard cut.
5. The chat can be used while the model still loads. A first message waits in line.
6. A failed start says what is wrong and offers the repair.
7. The start itself gets shorter. Each part is timed first, and the slow parts are shortened or moved behind the first screen.

The owner watched it open on 22 December 2026 and said it does not feel premium and the motion is not smooth. So the opening is the first screen to redo: from the first frame to the ready chat it must be one continuous movement, with no blank frame, no jump in size and no sudden swap between the loading screen and the chat.

### Stats page

Done.

1. Lifetime tokens read and written, work time, jobs finished, favorite model, days in a row.
2. A calendar of active days, the tools used most, and speed for each device and model.
3. Counted on this drive only, in `data/usage.json`. It holds numbers and names of models and tools, never any text from a chat. Counting starts before the page exists, so the numbers are there when it opens.

### Wording

The welcome line changes with the moment, always in the same calm voice. Letters settle into place once, then stay still.

- What are you investigating?
- Where do we start?
- What needs an answer?
- Ready when you are.
- Give me the hard one.
- What should be true by tonight?
- Morning. What is first?
- Late shift. What is left?
- Back on *project name*. Pick up where we stopped?

Below it stand up to three useful starts taken from the open project, such as "Continue: budget report" or "Review 4 changed files". A new project shows three sample jobs.

Every other text follows the same rules: short, says what happened and what to do next, no blame, no jargon. For example, "Unloaded" becomes "Model asleep" with the hint "wakes with your first message".

### Drawing speed

Hardware drawing is tested first, since smooth motion depends on it. The app starts with it on. If the graphics driver fails or the screen stays empty, the next start uses the processor and remembers this for that device. The model needs the graphics memory more than the window does, so the use of both is measured.

---

## Part 6. Quality checks

1. The existing suites stay, and each new feature adds its own.
2. A click test drives the real window: every button, panel, tab, menu and dialog, in three window sizes, with a picture of each compared with the approved one.
3. A smoothness test records movements and fails when frames are lost.
4. A tool test calls every action of every tool with good, wrong, missing and huge input.
5. A job test for each professional field, several steps and several tools each, run with a local model three times.
6. The long job tests from part 3.
7. A device test at 8K, 16K and 32K context, on the graphics card and on the processor alone.
8. A fresh Windows account test with the one command installer.
9. Before each release: all of the above, then a written list of what was not tested.

---

### Extreme jobs

Three jobs with 16 or 17 tasks each run in one go: a company review (`docs/StressJobs.cjs`), a property office (`docs/StressProperty.cjs`) and a conference team (`docs/StressEvent.cjs`). They mix long PDF files, scans, mails, databases, spreadsheets, code, Git and slides. Each new one is written after the last one has been used for repairs, so its first run shows whether the repairs carry over to work the app has never seen. That first result is the one that counts, and it is reported as it is.

What they have shown so far, and what the app does about it now:

- The model saw a third of a long list and made up the other names. The search now says what it left out, and names that no source holds are pointed out before the job ends.
- One reply asked for 18 files at once and the job ended. Now eight run and the rest are asked for again.
- A chart was missing in the report and in the slides, although the answer said that all was done. The end check now counts the pictures that are really in the file.

### Full coverage

Every tool, every action inside a tool, every bundled program and every screen is on one list. Each has a real run with a checked result, and is marked as works, broken, or not testable here with the reason. The stress jobs cover many of them together, and the list shows what they miss.

## Part 7. Order of work

| Step | Content | Why here |
|---|---|---|
| 1 | Accurate edits, clear tool errors, end of job check | Done. Real job test: 25 of 36 solved before, 34 of 36 after |
| 2 | Tools on demand | In use on small contexts. Rejected for roomy devices: 28 of 36 |
| 3 | Job record, new compaction, recall, crash tests | The base for long jobs |
| 4 | Drawing speed, one window, motion system, start screen, welcome lines | The premium feel, and the base for all new panels |
| 5 | Previews, change view, browser tab, command palette, one settings page | The features used every day |
| 6 | Document, spreadsheet, slide, PDF and image tools in depth | Professional work |
| 7 | Deep research, writing, prompt helper | Knowledge work |
| 8 | Goal, schedule, background work, rewind | Long and repeated work |
| 9 | Device tuning in both directions | Needs the final features to measure |
| 10 | Full checks, installer, version 1 | Release |

## Sources

- [Claude Code changelog](https://code.claude.com/docs/en/changelog) and [desktop app](https://code.claude.com/docs/en/desktop)
- [ChatGPT and Codex news](https://learn.chatgpt.com/docs/whats-new), [Codex app changelog](https://learn.chatgpt.com/docs/changelog?type=codex-app), [Codex for almost everything](https://openai.com/index/codex-for-almost-everything/)
- [Overview of local model tools](https://www.storagereview.com/best/local-llm-tools)
- [Harnesses for long running agents](https://anthropic.com/engineering/effective-harnesses-for-long-running-agents)
- [Context management in agent harnesses](https://arize.com/blog/context-management-in-agent-harnesses.md)
- [Structured removal of old context, paper 2606.11213](https://huggingface.co/papers/2606.11213.md). Its results come from a large cloud model, so they must be measured again with local ones.

## Measurements

Twelve jobs, three rounds each, one local model (Q4_K_M), 2026-12-21. The app chose the context itself from the free graphics memory on a 10 GB RTX 3080: between 67K and 82K, slightly different in each run. The same jobs guided the fixes, so new kinds of jobs may gain less. More job types are part of the plan.

| Version | Solved | Tool errors | Tokens read again | Seconds |
|---|---|---|---|---|
| Before | 25 of 36 | 6 | 554,224 | 450 |
| Clear edit results and tool errors | 28 of 36 | 2 | 105,637 | 350 |
| End of job check, proof of numbers, values after a crash | 34 of 36 | 3 | 137,873 | 399 |
| The same with tools on demand | 28 of 36 | 0 | 179,449 | 394 |

A script that crashes now leaves the files it names as they were. In one run a crashed script had emptied a price list, and the model carried on with the empty file.
