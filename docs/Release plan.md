# FinalCommand distribution plan

**This is a plan for a future public build.** The personal SSD installation contains research files, models, profiles and account data. It must stay separate from the public source tree.

## The goal (set by the project owner on 2026-12-21)

Cover as many workflows, tasks and professional fields as possible, with the fewest tokens and the fastest responses, and never lose quality or accuracy.

1. **Accuracy comes first.** A change that saves tokens or time but solves fewer jobs is not kept.
2. **The app never claims what it has not checked.** Results are compared with the real files, commands and sources. Anything that could not be checked is named as such. A model can always be wrong, so the app checks its work instead of trusting it.
3. **Every tool stays reachable, but only the needed ones are shown.** This gives many capabilities without spending tokens on all of them.
4. **Every change is measured** with `docs/RealModelBench.cjs`: jobs solved first, then tool errors, tokens and time.

The features, the tools in depth, long jobs, the screens and the order of work are in [Feature and design plan](Feature%20and%20design%20plan.md).

## Version 1 scope and installation (decided 2026-12-21)

- Version 1 supports Windows only. macOS comes later.
- The repository stays private until version 1 is ready for production, then becomes public.
- People install with one PowerShell command. The repository holds source, not programs. The command downloads each program from its publisher at a pinned version, checks its SHA-256 and stops on a mismatch.
- The installer needs no administrator rights, can resume after a lost connection, and never turns off or bypasses antivirus. Running it again repairs or updates the app without touching personal data.
- Every engine file that carries FinalCommand edits is tracked in git and laid over the pinned release.
- People get later versions inside the app (decided 2026-12-22). The app reads `app/version.json` on the `release` branch when it opens and every 12 hours, and shows an Update button when that number is higher than its own. It sends nothing about the person or the PC. The setup downloads only the parts that changed, swaps them all at once and goes back to the old version if the new one does not start or the power fails.
- **To release a version:** raise the number in `app/version.json`, write up to six short notes in it, run all suites and the test below, then merge `testing` into `release`. People never receive unfinished work from `testing`.
- **To try `testing`** on the app that is already installed, close it and paste this line into PowerShell once: `$env:FC_BRANCH='testing'; irm https://raw.githubusercontent.com/73256Usman/FinalCommand/testing/setup/install.ps1 | iex`. From then on this copy looks at `testing` every hour, and its Update button brings every change that was pushed there. Chats, settings, projects and models stay where they are, and only changed program parts are downloaded. The version under Storage and backup says `testing` and the number of the change. The usual line from the README leads back to the released version. Every change of version saves a copy of the chats first.
- **Before each release** install the previous version into an empty folder and update it through the button. Its chats, settings and models must stay.
- A new installation has the same functions and versions as the maintainer's copy (decided 2026-12-22). `docs/SameInstallChecks.cjs` stops a change that git does not have. Before a release, install into an empty folder and run `docs/CompareInstall.cjs`, which compares every file by content, then run all suites inside that folder.
- A fresh install starts in Ask. Each device can choose Full access for new chats in Settings.
- The app measures each device and adapts model, context and speed settings in both directions. A weak device stays smooth, and a powerful one gets a larger model, more context and faster settings. It remembers what worked for each device and each model.
- Security tools stay as they are. No new ones are planned.
- The clean Windows account test below must pass using only that command.

## Lessons from the public harness leaderboard (read 2026-12-21)

Source: the Harness Leaderboard and its article on Oppi, both on Hugging Face. The board runs 25 harnesses on the same open models. DeepSeek Harness, the base of FinalCommand, is in the group tied for first on tasks solved. FinalCommand itself has not been measured there.

Oppi raised another harness from 50.4% to 53.6% with changes to what tools return and a much shorter prompt. Its authors note that it was tuned on the same tasks, so the gain may be smaller elsewhere. Adopt these in order, and measure each one with local models:

1. After an edit, return the changed lines instead of only a success message.
2. When a call has a wrong or missing argument, name the argument and list what the tool expects. Accept common alternative names.
3. Shorten the system prompt and tool descriptions. Never mention a tool that is not offered.
4. Allow several edits to one file in one call.
5. Give every command a time limit, state it in the result, and leave background servers running after a timeout.
6. For long output keep the start and a larger part of the end, with the full text in a file.
7. Label images with their file name. Never send images to a model without vision.
8. Let the model recover from repeated identical failures before the turn ends.

Measure with several attempts per task. On the board, repeating the same harness changes about a quarter of the results.

## 1. Create a clean source distribution

- Start a new repository from an explicit list of source files, tests, compiled-in UI assets and build scripts. Omit all personal Git history and builds.
- Record pinned upstream versions, patches, licenses, dependencies, model download terms and a reproducible build process. Review use of all names, logos, fonts, icons, redistributable binaries, vendor notices and third-party licenses before distribution.
- Use an empty data directory on first launch. Exclude personal settings, device identifiers, session archives, OAuth codes, tokens, plugin configuration, saved prompts, caches, screenshots, databases, project files, backups, disk paths, logs, Git remotes and shell history. Test the resulting archive, including binary resources, for secrets and private metadata.
- Keep GitHub authentication per computer and account. A model or untrusted project must never supply an authorization decision.
- Use ordinary Windows privileges. Offer checksums, a signing plan, dependency inventory, upgrade procedure and rollback. Seek an independent security review before inviting other people to install it.

## 2. Support user-supplied models

- First target GGUF files supported by the bundled inference engine on Windows x64. Provide a file chooser with copy or link, verify available space, identify split files, calculate the digest and write an SSD-relative manifest. Do not execute model-supplied code.
- Read each model’s architecture, tokenizer, context limit and conversation format. Test a short conversation, a stop request, structured output, a harmless read-only tool, reasoning control and continuation. A model that fails a tool test stays available in Chat if ordinary conversation works.
- Treat reasoning, tool calling, vision, context and stop sequences as separate capabilities. Only show controls the chosen model actually supports. Require a compatible image projector for vision. Keep the user-facing label separate from the model identity and license in technical details.
- Estimate memory for weights, context, image processing and the desktop. Start conservatively. Only promote a faster setting after a first-response test succeeds. Cancel and unload cleanly on failure. Start in CPU mode if compatible acceleration is unavailable.
- Keep optional transcription, retrieval and developer packages separate from the core installer. Provide an offline import option for the helper models. Different model formats need their own adapters.

## 3. Acceptance checks before sharing

| Area | Required evidence |
| --- | --- |
| First launch | A clean Windows account without a system Python or Git installation, with networking off, can import a supported GGUF, chat, quit and relaunch. |
| Capabilities | Test two unrelated model families, a model without tools, incompatible vision files, missing and corrupt model parts, and a reasoner with different prompting rules. |
| Reliability | Cold launches, small displays, multi-monitor scaling, minimize and restore, power changes, graphics fallback, low disk space, safe disconnect and changed drive letters. |
| Work | Verify permission rejection, tool errors and interrupted tasks. Check commits and remote operations against a designated disposable test repository. |
| Long sessions | Repeated compaction, updates and deletions, project isolation, exact source citations, memory correction, reopening and recovery from backup. |
| Privacy | Inspect a fresh release archive and new profiles on separate PCs. No previous user identity, private files or network keys should appear. |
| Platforms | A native macOS release requires a separate signed build, runtime, Metal integration, keychain and permission checks. It needs its own test matrix. |

Do not publish the personal folder. The eventual release needs a final review and explicit approval to push or publish.


## Distribution boundaries for the current build

Include the launcher, interface, provider, prompts, defaults, model selection, validation, diagnostics and runtime installation recipes in the clean harness project. The new integrations have version records and a local integrity list. For distribution, recreate them from locked inputs on a clean host. The existing manifests are unsigned.

Decide separately how to deliver chat weights, the vision projector, embeddings, speech models, OCR language data and the portable browser. The private build now opens an empty model list, registers local single-file GGUFs and stores optional names by file digest. Unidentified models use text Chat. A release still needs clean-room installation tests, model removal and migration, license review, and per-model qualification for tools, images and reasoning. No public package was prepared.
