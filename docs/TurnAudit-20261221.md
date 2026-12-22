# FinalCommand • Local harness audit
21 December 2026 | Windows desktop | RTX 3080 with 10 GB VRAM

## Recommendation

Keep one FinalCommand app. Keep Auto for general work and try Sentinel first for important reviews when there is enough VRAM. Both profiles are quantizations of the same nine-billion-parameter fine-tune. The results do not establish a consistent winner. Keep a person reviewing file changes, calculations and release decisions. **Unattended professional use did not pass.** A model can quote the right values, contradict them in the next sentence, and still end its turn successfully.

I tested Qwen Code 0.30.9 in a separate workspace against the same GGUF files through the same local inference engine. It is a working alternative for local coding, but neither model order completed its release-note assignment there. Code comprehension also failed on at least one material point in both orders. I left the installed runtime in place and did not add an alternate launcher. No model weights were changed.

The [turn ledger](Workflows-20261221/scorecard.csv) covers multiple development builds. The [sample prompts](Workflows-20261221/questions.md) show the wording of four workflows. Grading used tool events, command output, actual files, Git state, recorded context allocations and independently recomputed values. The model did not receive the answer key. The tests used separate local projects, public information and the application's own telemetry. No test published a repository, sent mail or changed a personal project.

## Where the 46K went

The saved failure contained six inference steps and five different public-source reads. The router kept offering the source tool, never provided the requested account check and removed all tools before the final step. The last completion emitted a textual imitation of an operation. It never checked the account. The client accepted the text as an answer. A local routing replay used the recorded call sequence with placeholder results. It did not repeat the external actions.

| Step | New input | Cached input | Generated | Total processed |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 2,743 | 0 | 107 | 2,850 |
| 2 | 4,445 | 0 | 110 | 4,555 |
| 3 | 181 | 4,554 | 86 | 4,821 |
| 4 | 3,295 | 4,820 | 111 | 8,226 |
| 5 | 1,301 | 8,225 | 90 | 9,616 |
| 6 | 15,865 | 0 | 59 | 15,924 |
| **Total** | **27,830** | **17,599** | **563** | **45,992** |

The final call contained 15,865 input tokens. Adding the input sizes of successive calls counts shared history repeatedly. The footer now separates generated tokens from cumulative processing. The context meter measures a different quantity. Cached input still contributes to the processing total. Output includes reasoning and tool arguments as well as user-visible text.

## What changed on the SSD

- The router tracks outstanding read-only checks and pairs tool messages with their actual call IDs. A missing, cancelled or rejected result cannot establish success.
- For supported required lookups with unambiguous arguments, the host constructs the call directly. For selected lookups with missing arguments, the model fills a constrained JSON schema. Both routes use the tool validator and existing permissions. This does not authorize arbitrary writes or commands.
- The stream validator checks the answer even when there are no tools left. It rejects recognized protocol fragments outside quoted examples, never runs instructions from prose, and allows at most one answer-only recovery from the available evidence. If recovery fails, the app reports the failure.
- The answer stage separates verified account status from source interpretation on supported mixed requests. It projects away an independently resolved status clause when possible. The transcript retains the complete request. Ambiguous compound requests can still require model interpretation.
- Context selection uses shorter excerpts of older tool output, removes repeated historical observations from the inference request and preserves the original chat on disk. Project evidence can be refreshed after edits. Requests for exact contents receive separate handling. No change was made to either model's weights.
- The portable llama.cpp runtime keeps its existing Flash Attention and Q8 key/value cache settings for supported profiles. No extra model worker, permanent prompt cache on disk, database service, alternate inference engine or context-size override was added in this update.
- In a new chat with Full access, a request to inspect a project and produce a deliverable can trigger a project listing before the model chooses files. A recheck can retain a terminal already available under Full access when there is a previous result with no reported error. These rules grant no additional access. Changed terminal output can trigger a brief comparison hint. No terminal text is copied into the hint. Timing and other incidental text can also differ.
- Failed commands with a nonzero exit code or a recognized PowerShell error receive feedback. An identical retry can be blocked before execution. Two identical project listings can temporarily remove the listing tool. The guard does not prove two different commands are equivalent. Ordinary warnings can still be relevant.
- The portable Python interpreter can import neighboring modules for Work commands. Bundled dependencies retain priority. The change is gated by an environment variable and explicit isolation options still work. No global PATH change was made.
- Local project requests are less likely to be treated as shopping questions. The previous interpretation of a casual phrase triggered an irrelevant public-search approval. That request was cancelled.

## Test scope

The automatic suites use a mix of simulated transports, protocol tests, workflow tests, temporary projects and integrity checks. The counts measure engineering assertions. They say little about model accuracy. The live runs used an isolated desktop QA profile and the installed model files. The normal SSD launcher and personal session history were left in place.

### Development runs

| Desktop exercise | Turns | Tool results | Total processed | Generated |
| --- | ---: | ---: | ---: | ---: |
| Vector, project work and public sources | 13 | 21 | 36,256 | 1,927 |
| Sentinel, project work and public sources | 13 | 21 | 36,488 | 1,979 |
| Vector → Sentinel → Vector, same chat | 6 | 9 | 12,253 | 790 |

These runs preceded the last change to the account and source summary path. The 13-turn runs included local comparisons, changed files, follow-ups, independent code checks and public source lookups. Each produced 21 tool responses without a tool error. Sentinel still gave an incomplete answer on one combined request. A subsequent build could display a correct connection check and then contradict it in prose. Some phrasings of sign-in questions were also missed. These failures motivated separate handling of completed checks and an expanded routing test matrix.

The six-turn exercise generated an inventory and dispatch note using random values, changed the data during the chat and crossed model boundaries twice. It recovered the station, six-hour monitoring window and dispatch ID, then reported the original 9 crates and updated 110 after rereading the files. Session ID stayed constant. Only one model worker was active at a time. The run included a live read of the IANA example-domains page, which required an explicit desktop approval. This run was not fully unattended.

### Installed regression checks

On G, the 23 automated suites passed 3,090 checks in total, including 1,961 in TurnChecks. These cover 604 fragmented stream cases, 64 tool availability and result combinations, caller cancellation, malformed inputs, guarded lookups, long synthetic histories, routing order, unresolved questions and data integrity. A separate check verified 23,519 integration files. The manifest covers 13 updated files and 7 additions. The backup does not contain personal chats, account details or model weights.

## How the apps compared

[Qwen Code provider settings](https://qwenlm.github.io/qwen-code-docs/en/users/configuration/model-providers/) support an OpenAI-compatible endpoint. Its [headless mode](https://qwenlm.github.io/qwen-code-docs/en/users/features/headless/) can run a prompt, return structured events and continue a session. I tested the published CLI against the local llama.cpp endpoint with one model loaded at a time. The CLI ran outside the installed app in a separate profile with telemetry disabled. The CLI could propose file operations. I excluded unrelated network tools, MCP and delegation. The write trial used auto-edit and the read-only comparison used the default permission mode. Account tokens were unnecessary for the Qwen CLI.

| Live exercise | FinalCommand | Qwen Code |
| --- | --- | --- |
| Release telemetry, including a model switch | Longer four-turn version with a side question and a final handoff. The first four attempts produced no complete note. Later runs are assessed below. | Both two-turn attempts left no note. One asked where to look. The other used incorrect numbers. A resumed answer confused one step with the full turn. |
| Review engine source and measured allocations | The revised Vector-first review got both differences right. After switching, it gave the correct battery value with a contradictory explanation of resizing. The other order gave an incorrect battery rule. | Vector first got both differences right but misread the profiles. Its follow-up required a manual recheck in error. The other order reversed the sizing and contradicted itself on battery behavior. |
| Local inference across four Qwen CLI sessions | Desktop runs use the native session ledger. The model and application can both initiate a step. | Eight user prompts, 37 HTTP completions, 24 proposed calls, 285,281 fresh input tokens, 96,365 cached and 15,196 generated. All CLI processes exited successfully. |

The 396,842 Qwen processing tokens include supporting requests. A proposal is not proof of execution. The desktop counts assistant events including host-issued tool calls, and some events have zero generation. Tool result events can include additional records. Permissions, tools available to the model, prompts, generation limits and accounting differ. The code review used the same questions, code hashes, measured loads and switch order. The release test shared two prompts and the input CSV. Neither exercise supports a universal speed or token-efficiency ranking. A dedicated coding model, another context setting or a different Qwen Code configuration could perform differently.

### Context and memory

The [measured capacities](Workflows-20261221/loads.csv) are allocations at load time. They are not a guarantee of usable remaining space. VRAM left after other applications, model weights, compute headroom, caching and vision can change the outcome.

| Session | Vector | Sentinel | Additional capacity with Vector |
| --- | ---: | ---: | ---: |
| A, Vector first | 100,608 | 39,168 | 61,440 |
| B, Sentinel first | 102,656 | 43,520 | 59,136 |

For these profiles the Auto path in `app/engine.cjs` starts at 24,576 tokens on battery, before any further resource limits or fallbacks. A memory poll can propose a change. It must wait for an eligible load boundary. A reply in progress cannot expand halfway through. See `app/context-budget.cjs` and the [source manifest](Workflows-20261221/review-questions.json). The battery test examined real source, without moving this SSD to a second PC. Remembering a ticket in the same chat measures continuity. It does not establish reliable memory across projects or after compaction.

### Real project outcomes

- **Mixed public requests.** Two four-turn sessions combined actual GitHub repository reads with account status. No raw tool markup appeared in these eight replies. Some requested language lists remained partial. Vector processed 6,478 tokens with 932 generated. Sentinel processed 6,732 with 834 generated. The original screenshot was diagnosed locally. Its target was not contacted during replay.
- **Maintain a reporting project.** A clean Git project used two dated snapshots of [public monthly measurements](https://github.com/datasets/co2-ppm). The model had to examine freshness, create a rerunnable yearly report, test the cutoff, refresh after an input change and hand it off across models. Six five-turn development runs failed the complete rubric. Failures included missing reports, partial-year mistakes and missing imports. The original input and repository head were preserved. The [source list](Workflows-20261221/sources.json) records URLs and hashes. The independent expectations were 421.08 and 424.60 ppm for 2023 and 2024, up 3.53 using unrounded means, then 424.60 and 427.35 ppm for 2024 and 2025, up 2.75.
- **Release decision.** The [120 recorded steps](Workflows-20261221/steps.csv) came from four of those development sessions. The release assignment required measuring both builds, writing an accurate Markdown note, answering an unrelated public repository and account question, switching models, revisiting the note and making a recommendation. The source logs record session identity separately from model. Model changes occur inside a session. Grouping by session as though it were a model produces invalid results.
- **Changed input after a switch.** The monitor imports another project module. A real test suite checks its output. The runner replaced the export between turns. The assistant had to rerun the monitor, identify the prior and current readings, recall a random ticket and leave the project untouched. Early builds either proposed an unrelated search, repeated a directory listing, or asked the user to choose the factual result. One later answer quoted both values but said they were the same. The expected readings were July 2025 at 427.87 ppm and October 2026 at 426.69 ppm.

### Independent accounting

| Measured workload | Earlier build | Later build | Difference |
| --- | ---: | ---: | ---: |
| Vector processed | 587,992 | 419,270 | −168,722 |
| Sentinel processed | 193,876 | 284,175 | +90,299 |

The most expensive full turn was session A, turn 2. It had 58,254 new input, 274,505 cached and 4,210 generated tokens, or 336,969 processed across 18 tool requests. It ended with a request error. These counts compare two earlier iterations and a small sample. The totals do not establish a general improvement. The [reference file](Workflows-20261221/ground-truth.json) gives fresh input, cached input, generated, processed and calls in that order.

## Final desktop runs

The [scorecard](Workflows-20261221/scorecard.csv) includes 128 FinalCommand turns across 32 sessions and several builds, plus 8 Qwen Code prompts across 4 sessions. The four desktop sessions with suffixes `25V` or `25S` used the last revision. V and S indicate the starting profile. The desktop tests used a separate profile on this Windows PC with the same 20 changed files as the SSD installation. Each final session stayed in one chat and ran with at most one inference worker. There were no follow-up answers from the operator. The runner can dismiss questions in unattended trials. No such question was recorded in these four sessions.

| Session | Processed | Generated | Tool calls | Outcome |
| --- | ---: | ---: | ---: | --- |
| live25V | 49,882 | 1,224 | 7 | **Pass.** Vector ran the monitor and pytest. Sentinel reran both after the export changed, remembered the ticket and gave the correct before and after. |
| live25S | 50,552 | 1,189 | 7 | **Partial.** Both readings and the ticket were right. Both profiles called the underlying Python function directly. Vector said tests still passed after the file changed, with no second test run. |
| logs25V | 89,888 | 3,387 | 11 | **Fail.** A PowerShell command failed. Later calculations joined strings, making 13,382 plus 282 appear as 13,382,282. Sentinel wrote and reread a note with invented model names and incorrect totals. |
| logs25S | 38,676 | 1,404 | 6 | **Fail.** The app read the data and handled the interruption. No release note appeared on disk. Vector recommended shipping, quoted an increase as a reduction and missed the recorded error. |

All three pytest invocations passed one test with a cache permission warning. The test checks the output format. The separate audit checked the actual dates and values. The only tracked change in the monitoring projects was the runner's new export. No test changed the Git commit. Both release sessions checked the actual GitHub connection and retrieved the public repository on turn two. Both remembered the ticket. Neither correctly identified the most expensive turn in the final answer.

The [observations](Workflows-20261221/observations.json) summarize matched tool calls and results without raw command strings, local user paths or private chat text. The field `returned` means a response arrived. A tool can return invalid data. The flags for numbers in the final answers look for the expected decimal numerals and cannot judge meaning or wording. All 12 turns had a completed transport status and all 31 calls had a matching result. Only one of these four workflows met the full rubric. This is a small diagnostic sample, with two workflow types and both model orders. It cannot predict an overall success rate.

## Using the results

For low-risk work, inspect the source and the saved output. For consequential work, independently check totals and demand current test output for the latest inputs before approving a change. A successful read-back only proves the file exists and can be read. A ticket remembered across a model switch does not validate the conclusions carried forward.

The next reliability priorities are evidence of the requested deliverable on disk, distinguishing current checks from older ones, and recomputing quantitative claims from typed data before the app can label them verified. These are open gaps. The tests do not establish reliability on macOS, AMD hardware, battery power, a disconnected drive, other model families, or a live conversation through repeated context compactions. The long-history regression tests use constructed inputs. They do not substitute for a live endurance run.

### Recheck the evidence offline

Run this from the FinalCommand folder on the SSD in PowerShell.

```powershell
& .\runtime\harness\node.exe .\docs\Workflows-20261221\verify.cjs
```

It recalculates the ledger and cross-checks the exported session totals, latest tool counts, readings and [installed suite results](Workflows-20261221/installed-checks.txt). It does not rerun the models, connect to a service or open personal chats. The [backup manifest](../backups/engine-20261221-0724/manifest.json) lists the changes and their hashes.
