<p align="center">
  <img src="docs/media/trailer.webp" width="100%" alt="FinalCommand makes a budget spreadsheet, answers a question about a rental contract, builds a to-do page and looks up opening hours.">
</p>
<p align="center"><sub>Real recordings of the app. The waiting is shortened.</sub></p>

# FinalCommand

**A harness that turns a local AI model into something that gets real work done.**

FinalCommand is not an AI model. A model on its own can only write text. FinalCommand is everything around it: the tools, the files, the browser, the memory and the checks. You plug in the model you like and swap it whenever you want. Both run on your own Windows PC, so there is no account and no monthly limit.

## Why it exists

Many AI tools depend on big online models, so your files leave your PC. Others run locally but expect you to put the pieces together yourself. FinalCommand brings three things together:

- **Plug and play.** One line installs everything. It looks at your PC, suggests a model that suits it and sets it up.
- **Your data stays with you.** The model, your files and your chats are on your PC. Something leaves it only when you use the web or a service you connected yourself.
- **It helps small models do more.** It gives them the right tools, checks much of what they make and sends them back to fix what went wrong.

## What it does well

- **Makes real files.** Ask for a budget, a letter or a presentation and you get a real Excel, Word or PowerPoint file. Click it and it opens right inside the app.
- **Reads what you give it.** Drop in a contract, a long PDF, a photo or a screenshot and ask about it.
- **Builds things that work.** A web page, a small tool, a game. It opens what it made in a browser next to the chat, presses the buttons itself and repairs what it finds.
- **Looks things up.** For questions about today it searches the web and shows where the answer came from.
- **Browses without ads.** The browser next to the chat blocks adverts and trackers, with the lists of [EasyList](https://easylist.to/). The shield beside the address turns that off for a site. Adverts inside a video, as on YouTube, still play.
- **Changes nothing behind your back.** It asks before it changes or deletes a file. In Auto it makes changes inside your project by itself and asks only before risky steps, such as deleting, sending, or running a program or a script that changes files. You can see every change afterwards and undo it with one click. Where the app could keep no copy of the old content, for example of a very large file, that change has no Undo button.
- **Remembers you.** Say "remember that I like short answers" and every chat knows it. You can read and delete what it remembers.
- **Fits your PC.** A strong graphics card makes it fast, but it also runs without one.
- **Works without internet.** Once a model is on your PC, chatting and working with files needs no connection.
- **Fits in one folder.** Put it on a fast USB drive and use it on another Windows PC.

## Where it is going: a security team's own assistant

**The goal: an alert goes in, a finished case comes out, and every claim points to the log line that proves it.**

Security teams drown in alerts, and their logs are often too sensitive for an online AI. FinalCommand runs on their own machine, so the evidence can stay there. We want it to help with every step of a security operations center (SOC):

- **Prepare:** turn notes into clear playbooks and check software for known weak spots.
- **Detect:** write detection rules and test them on sample logs before anyone relies on them.
- **Triage:** sort alerts, group the ones that belong together and say why one matters.
- **Investigate:** search logs, files and network traffic, and build the timeline of what happened.
- **Phishing:** take a reported email apart, with its sender, links and attachments.
- **Respond:** suggest what to block or isolate, with the exact steps. A person always decides.
- **Report:** write the case report, the handover and a short version for management.
- **Hunt and improve:** look for new threats in old logs and turn past cases into better rules.

It is meant to work next to Splunk and other SIEM and EDR products, not to replace them.

**This is the plan, not a finished product.** Today FinalCommand can go through a log file, look inside saved network traffic, check a suspicious file, read a saved email and write a report. These are separate, basic tools. Putting them together into one case, checking every claim against the logs and connecting to SIEM and EDR products are still to come.

Everyday work stays part of it: documents, spreadsheets, research and small apps.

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

## Talk to it

Turn on **Voice** in the settings, say "Hey Alfred" and ask. It writes down what you say, does the work in the open chat, and tells you the answer aloud. It also hears its name from across the room, and "open Spotify" or "open my downloads" does just that. Give it any name you like, pick a voice and a character, and choose what it calls you. It is off until you turn it on, and everything it hears stays on your PC. It understands English.

## On your iPhone

Turn on **Phone** in the settings, and your iPhone gets a page of its own with your chats on it. Read along while an answer is written, send a message, stop a job, choose the model, or allow a single step with Face ID. The page comes straight from your PC, through a private network that only your own devices are in (Tailscale, free for personal use). Nobody else can open it, and no chat is stored on the phone. The PC has to be on: FinalCommand keeps it awake during a job, and goes on when you close its window. How all of this is protected is in [docs/phone](docs/phone/README.md).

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
- **Updates:** a small **Update** button appears at the top when there is a new version. Your chats, projects, settings and models stay as they are, and if the new version does not start, you get the old one back. Before a new version opens your chats for the first time, it saves a copy of them in the folder `backups`.
- **Storage:** the app clears its temporary files, old downloads and half finished ones by itself, and sooner when the drive gets full. Settings, Storage and backup shows what takes up space. Models take the most, and you can delete each one.
- **Remove it:** Windows Settings, Apps, FinalCommand. Your projects stay.
- **Your data:** chats, files and memories stay in the FinalCommand folder. Something leaves your PC only when it uses the web or a service you connected yourself.

## Found a problem?

Click the three dots at the top right and choose **Report a problem**. You see the whole report before it is sent, and it holds no chats, file names or other personal details. You can also open an issue here. Every report helps.

Every program the setup downloads comes from its original maker in a fixed version and is checked before it is used. The full list is in [setup/parts.json](setup/parts.json).

The voice uses Parakeet by NVIDIA (CC BY 4.0) and other open models. They are listed in [docs/voice](docs/voice/README.md).
