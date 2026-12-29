# FinalCommand  /  Tool choices

See **Capability guide.md** for examples, data formats and a category-by-category list of the installed and unavailable capabilities.

## Use the built-in tools first

In **Work**, ask for the result in your own words. You can use Tools to inspect the available actions. Tool availability varies with your session, installed plugins, accounts and host. The expanded Work session on this PC registered **95 tools**, including eight local text utilities. A smaller selection is sent to the model for a focused step. In Chat the model has no callable tools.

| Need | Available in this installation | Boundary |
|---|---|---|
| Public web research | Search, public HTTPS reader, source previews, named links, Wikipedia, Crossref and an external browser handoff | The reader cannot operate a signed-in website or render a script-dependent app. Check source text and dates. |
| Files and development | Project search, code map, ripgrep, file edits, PowerShell, Git, Ruff, pytest and portable Python libraries | Inspect command effects. Running a test suite can execute project code. Use a separate environment for untrusted work. |
| GitHub | Device-specific sign-in, repository review, cloning, Git branches, diff, commit, pull and a push review | Sign-in and publication each need their own checks. No live repository was modified as a test. |
| Documents and data | Selected PDF pages and images, Word, CSV, TSV, Excel, charts, text and code exports, report export to Word and PDF. Changes to a PDF: pages, splitting, turning, forms, a signature picture, a smaller file, private text taken out. Two versions of a file compared: words in text, Word and PDF, cells in Excel and CSV | A comparison looks at words, values and formulas and not at fonts, pictures or layout. A signature picture is no digital signature. Private text inside a scan or a picture is not found, so look through the file before passing it on. Verify scanned values. Reading an image is different from extracting searchable text from a whole scanned book. |
| Research notes | Local project sources, keyword and meaning search, saved notes, chat and project memory, compaction and backups | Keep source material and a separate physical backup. Summary accuracy is limited. |
| Everyday tasks | Local audio transcription, unsent email drafts, calendar files, notifications and Windows app permissions | The Gmail handoff reached Google's sign-in page. Saving inside an authenticated mailbox and automatic desktop form filling are unverified. |

## Installed extensions

The SSD includes Playwright MCP 0.0.88, Chromium build 1259, GitHub MCP 2.4.1, Chrome DevTools MCP 1.17.0, Context7 4.9.15, Tesseract 5.5.4 with English data, Serena 2.1.0, Bandit 1.9.4, OSV-Scanner 2.8.0 and MarkItDown 0.1.10. Package details are recorded in Integration packages.json. The two original profiles support Work. An unqualified imported GGUF starts in text Chat.

Select Work. Each tool appears in the session catalog and is added to the current model request only when relevant. The app uses a restricted set of actions from each server. The local model does not receive arbitrary protocol access or connection tokens.

| Component | Example request | What the app checks |
|---|---|---|
| [Playwright MCP](https://github.com/microsoft/playwright-mcp) | Use Playwright on page.html and click “Show total” | A temporary Chromium preview, one uniquely named button, then a fresh snapshot. No personal cookies or signed-in session. External page resources are restricted. |
| [GitHub MCP](https://github.com/github/github-mcp-server) | Show CI runs for GitHub microsoft/vscode | Reviewed lookup of recent workflow runs, open issues or pull requests on this PC’s GitHub account. The Git workflow handles writes separately. |
| [Tesseract](https://tesseract-ocr.github.io/tessdoc/) | Can u OCR page 2 of scan.pdf | Local English OCR on one page or image. Verify identifiers against the original. |
| [Serena](https://github.com/oraios/serena) | What classes are in main.py? | Offline Python symbol outline from an isolated file copy using Jedi. Use the project code map for wider navigation. |
| [OSV-Scanner](https://google.github.io/osv-scanner/) | Check dependencies in requirements.txt | Review the public names and versions before an online lookup. Supports plain pinned Python requirements and simple npm v2 or v3 lockfiles. Unsupported entries stop the check. |
| [Bandit](https://bandit.readthedocs.io/) | Run Bandit on main.py | A local static review with rule IDs and lines. A clean result cannot establish that code is safe. |
| [MarkItDown](https://github.com/microsoft/markitdown) | Read slides.pptx as Markdown | Text extraction for PPTX, DOCX, PDF and XLSX. Ask for a section number to continue. Layout and OCR are separate. |
| [Context7](https://github.com/upstash/context7) | Context7 React useState | Reviewed online documentation search. Leave secrets out of your query. Check the library and version shown. |
| [Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp) | Check page.html with DevTools | A temporary Chromium snapshot and console messages. The preview may differ from a deployed site. |

For a source comparison, name one project CSV, TSV, TXT or Markdown file and include one or two public HTTPS addresses. You can also compare two websites directly. Each address is reviewed. Only public addresses go to those sites. The local file stays on the computer. The answer can use a limited excerpt. Check sign-off decisions against the original.

Quote project-relative paths containing spaces. For example, “convert \"weekly notes.docx\" to Markdown section 2”. Use a separate message to request a change after reviewing a result. New helpers never grant write access.

## Other useful categories

- **Data work.** A read-only SQLite browser for copied datasets is useful before adding database servers. Start with schema, bounded previews, export and explicit read-only enforcement. Connect SQL Server, PostgreSQL, Redis or MongoDB only for projects that use them. Do not enter database passwords in chat.
- **Research.** arXiv and PubMed search are useful for literature reviews. Retain paper IDs and source links. Try an additional web search provider only when the current service misses relevant sources. Keep private terms out of hosted searches.
- **Communication.** For regular mailbox or calendar work, choose the provider you actually use. Begin with search and draft permissions. Add Gmail, Microsoft 365, Slack, Teams, Notion, OneDrive, Drive, Jira or Linear as separate opt-in connectors. Require an explicit review before publishing, inviting, posting or sending. Avoid running several overlapping integrations for the same account.
- **Operations.** Docker, Sentry and Kubernetes are project-specific. Test against disposable data and read-only roles. The availability of a portable app does not make a container engine or a cluster portable.
- **Automation.** Evaluate n8n or Zapier only for a defined workflow with a known destination, a cancellation path and duplicate prevention. A task queue should report pending, failed and completed states independently of model text.
- **Memory.** Keep the current local storage. Context Mode, Mem0 and Haystack were evaluated separately. The local tests did not justify replacing the existing memory system. See the validation report for the specific failure cases.
- **Additional harnesses and all-in-one gateways.** Keep one desktop app. A large catalog can raise prompt cost, expose overlapping tools and add sign-in paths. A directory entry or a tool count does not establish trust or quality. Do not use unrestricted shell, browser-profile, credential or offensive automation bundles as everyday defaults.

## Acceptance criteria for new tools

A test should cover a typical casual request, a misspelling, a follow-up, a negative request, a denied action, wrong-project access, expired credentials, a disconnected network and an app restart. Verify the actual file, website, repository or account state independently of the generated reply. Compare correct calls, incorrect actions, completion time, new prompt tokens and peak memory against the existing tool. Include the lower-memory model and a smaller context profile.

