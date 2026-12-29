# Working on FinalCommand

## Keep the chats and the model of this PC

New code is always added onto the FinalCommand that is already installed. It is never a fresh start.

Where everything lies. `<app>` is the folder of the installed app, on Windows the value `InstallLocation` in `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\FinalCommand`:

| What | Where |
| --- | --- |
| Chats, settings, memories | `<app>\data` |
| The AI model and its list | `<app>\models` (`manifest.json` names each file with its checksum) |
| The voice files | `<app>\models\voice` |
| The person's own files | `<app>\workspace` |
| Copies of the chats | `<app>\backups` |

Git ignores all of these, so a pull never touches them, and neither does the setup. Never delete, move, empty or commit them.

### The two branches

| Branch | What it is |
| --- | --- |
| `testing` | The newest work. Pull requests go here. It was called `main` until 2026-12-29 |
| `release` | The final version that people install and get as an update. It only changes when a version is released |

Never push a branch called `main` again.

### Test what was pushed to testing

1. Use the installed app. Do not clone the repository into a new folder for it.
2. The first time only: close the app and run this in PowerShell.
   `$env:FC_BRANCH='testing'; irm https://raw.githubusercontent.com/73256Usman/FinalCommand/testing/setup/install.ps1 | iex`
3. After that the app looks at `testing` every hour. Its **Update** button, or "Check for updates" under Settings, Storage and backup, brings every new push. Only changed program parts are downloaded.
4. Before a new version opens the chats for the first time, the app copies them to `<app>\backups` by itself.

The line in README.md leads back to the released version.

### Test a branch before it is merged

This needs a copy of its own, so that unfinished work never opens the real chats.

- Never download the model again. When a copy without a model is asked for the one that the installed app has, it copies that file and checks it. Copying the folder `<app>\models` while the app is closed works too.
- Reuse the copy of an earlier test and switch its branch, instead of making another one.
- Do not link `models` or `data` to the installed app. Whoever deletes something in the copy would delete the real thing.

## Checks

`node docs/RunChecks.cjs` runs every suite, `node docs/RunChecks.cjs UpdateChecks` a single one. Most of them need Windows.
