<p align="center">
  <img src="docs/media/trailer.webp" width="100%" alt="FinalCommand makes a budget spreadsheet, answers a question about a rental contract, builds a to-do page and looks up opening hours.">
</p>
<p align="center"><sub>Real recordings of the app. The waiting is shortened.</sub></p>

# FinalCommand

**Your own AI, on your own Windows PC.** Ask for something in plain words and FinalCommand does the work: it reads your documents, makes real files, builds small apps and looks things up on the web. The part that thinks runs on your computer, so there is no account and no monthly limit.

## What it does well

- **Makes real files.** Ask for a budget, a letter or a presentation and you get a real Excel, Word or PowerPoint file. Click it and it opens right inside the app.
- **Reads what you give it.** Drop in a contract, a long PDF, a photo or a screenshot and ask about it.
- **Builds things that work.** A web page, a small tool, a game. It opens what it made in a browser next to the chat, presses the buttons itself and repairs what it finds.
- **Looks things up.** For questions about today it searches the web and shows where the answer came from.
- **Changes nothing behind your back.** It asks before it changes or deletes a file. You can see every change afterwards and undo it with one click.
- **Remembers you.** Say "remember that I like short answers" and every chat knows it. You can read and delete what it remembers.
- **Fits your PC.** It looks at your computer, suggests a model that suits it and sets everything up. A strong graphics card makes it fast, but it also runs without one.
- **Works without internet.** Once a model is on your PC, chatting and working with files needs no connection.
- **Fits in one folder.** Put it on a fast USB drive and use it on another Windows PC.

## Install

1. Press the Windows key, type **PowerShell** and open it.
2. Paste this line and press Enter:

```powershell
irm https://raw.githubusercontent.com/73256Usman/FinalCommand/release/setup/install.ps1 | iex
```

3. A window opens. Choose the drive and click **Install**.

You see how far it is and how long it still takes. Then FinalCommand opens and helps you choose a model. That is one more download, and after it you can write your first message.

**What you need:** Windows 10 or 11 and about 10 GB of free space, plus room for models (3 to 8 GB for most). You don't need to be an administrator, and you don't need any other programs.

## Try this first

- "Make a budget spreadsheet for January to March, with totals."
- Add a contract and ask "How much is the deposit, and when can I cancel?"
- "Build a simple to do list page and open it."
- "Look up the opening hours of the Louvre."

## What it is not good at yet

We would rather tell you now than have you find out later.

- **It can be wrong.** The models that fit on a home PC are smaller than the big ones online. FinalCommand checks a lot of their work, but please check numbers, names and dates that matter.
- **Long, complicated jobs can go wrong.** One thing at a time works much better than ten things in one message.
- **Without a graphics card it is slow.** A short answer takes seconds, but making a file can take several minutes.
- **Web answers are only as good as the pages it finds.** Look at the sources when it matters.
- **Windows only**, for now.
- **Windows may warn you.** The app is new and not signed yet. PCs with Smart App Control or strict company rules may not let it run. The setup tries this first and tells you before it downloads anything big.

## Good to know

- **Interrupted?** Paste the same line again. It goes on where it stopped. The same line also repairs a broken installation.
- **Updates:** a small **Update** button appears at the top when there is a new version. Your chats, projects, settings and models stay as they are, and if the new version does not start, you get the old one back.
- **Remove it:** Windows Settings, Apps, FinalCommand. Your projects stay.
- **Your data:** chats, files and memories stay in the FinalCommand folder. Something leaves your PC only when it uses the web or a service you connected yourself.

## Found a problem?

Click the three dots at the top right and choose **Report a problem**. You see the whole report before it is sent, and it holds no chats, file names or other personal details. You can also open an issue here. Every report helps.

Every program the setup downloads comes from its original maker in a fixed version and is checked before it is used. The full list is in [setup/parts.json](setup/parts.json).
