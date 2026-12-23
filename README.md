# FinalCommand

An AI workspace that runs on your own Windows PC. It reads and writes documents, works with spreadsheets, code and the web, and uses a local model, so your chats and files stay with you.

## Install

1. Press the Windows key, type **PowerShell** and open it.
2. Paste this line and press Enter:

```powershell
irm https://raw.githubusercontent.com/73256Usman/FinalCommand/release/setup/install.ps1 | iex
```

3. A window opens. Choose the drive and click **Install**.

The window shows how far it is and how long it still takes. If you want to know more, **Show details** lists every file, where it comes from and whether its check passed. When it is ready, FinalCommand opens and helps you choose a model that suits your PC.

**What you need:** 64 bit Windows 10 (version 1809) or 11, about 10 GB of free space, and more for models. No administrator rights and no other programs. With an NVIDIA card the download is about 2.8 GB, otherwise about 2 GB.

## Good to know

- **Interrupted?** Paste the same line again. It goes on where it stopped.
- **Update?** When a new version is out, a small **Update** button appears at the top of the app. Click it and carry on working. The app restarts once at the end. Your chats, projects, settings and models stay as they are, and if the new version does not start, you get the old one back.
- **Repair?** Paste the same line again.
- **On a USB drive?** Choose the drive in the window. It then works on other PCs too.
- **Remove it?** Windows Settings, Apps, FinalCommand. Your projects stay.
- **No window?** Some PCs do not allow it. The setup then continues as text in PowerShell.

Every program comes from its original source (GitHub, npm, PyPI, python.org, nodejs.org, Hugging Face and Playwright) in a fixed version. Its checksum is compared before it is used. The full list is in [setup/parts.json](setup/parts.json).
