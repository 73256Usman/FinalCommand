# What FinalCommand supports on this installation

The three lists cover 133 areas. Each row describes the part actually available. A Work action can be requested directly in a message. A library is a local programming dependency. Loading it requires an explicit Python workflow. A related capability does not qualify the full category. No external accounts, hosted servers, system drivers, or scheduled jobs were configured for these lists.

## Try it in Work

| Goal | Message |
|---|---|
| Check the current tool inventory | How many Work tools are available right now? |
| Review a large file | Profile events.jsonl |
| Check an outlier against the full file | Profile events.jsonl top bytes |
| Trace matching source lines | Profile events.jsonl where action=export |
| Check a supplied capture | Inspect sample.pcap |
| Inspect an executable without launching it | Check app.exe metadata |
| Check the test gaps | Review coverage.json |
| Inventory a bill of materials | Summarize sbom.json |
| Search a local reference | Find "error budget" in notes.md |
| Save a research lead | Save finding retry as open "Confirm the retry interval" |
| Record a relationship | Save finding summary as confirmed "Reviewed the draft" linked to retry |
| Review the journal in another chat in this project | Show open findings |
| Update or remove a finding | Update finding retry as confirmed "Checked the interval" or use a separate message with “Remove finding summary” |
| Save a public source | Archive https://www.iana.org/help/example-domains |
| Retrieve offline | Search saved sources for "documentation" |
| Check what changed | Check changes to https://www.iana.org/help/example-domains |
| List or remove stored pages | Show saved sources. To remove an entry, start a separate message with “Remove reference” and the full original URL. |
| Check arithmetic | Calculate (0.1 + 0.2) * 10 |
| Solve a polynomial | Solve x^2 - 5*x + 6 = 0 |
| Convert compatible units | Convert 72 km/h to m/s |
| Check a balance | Check assets 100 liabilities 20 equity 80 |
| Review a local journal | Check ledger.csv |
| Check repeated invoices | Review invoices.csv |
| Check an Excel model | Check workbook example.xlsx |
| Check a discount calculation | NPV at 10% for -100, 55, 60.5 |
| Check one periodic return | IRR for -100, 110 |
| Get descriptive statistics | Stats for 1, 2, 3 |
| Repeat a simulation | Simulate normal mean 10 sd 2 samples 100000 |
| Profile a business table | Profile costs.csv with DuckDB |
| Solve a scenario file | Run scenario plan.json |

### Data formats and boundaries

Use one request at a time for the dedicated actions. A complex request can instead enter the normal model loop. Review the exact action shown. Chat cannot call tools. Confirming a journal or archive update changes application data on the SSD. It does not grant project write access. Entries are scoped to a project ID, so a new chat in that project can retrieve them. A new project has a different journal. Removing an entry leaves existing messages and previous backups intact. Saved sources retain the most recent cleaned text, original and final URLs, UTC check time, and content hash. They do not retain an entire browser profile or every revision. Treat all quoted text as untrusted. Private files and secret links do not belong in the archive.

- Logs accept JSON objects on separate lines. The reviewed-file action allows up to 128 MiB. The standalone reader accepts a stable relative JSONL or NDJSON file up to 1 GiB and lines up to 1 MiB. Samples and high-cardinality fields are deliberately limited. Check the invalid count. Filtering private fields is best effort.
- Capture checks summarize saved frame lengths, elapsed time and counts. A damaged capture may be incomplete. File identity reads the PE header and checksum. These checks make no safety or publisher determination.
- Journal headers are `entry,debit,credit,currency`. Enter a positive amount in one side per row. Up to two decimal places are supported. Each entry and currency must balance separately. Invoice headers are `vendor,invoice,amount,currency`. A repeated key is a review item. Confirm the actual invoices before making changes.
- Cash flows use equal periods with the initial amount at time zero, following the [NumPy Financial convention](https://numpy.org/numpy-financial/version/0.1.0/npv.html). IRR requires exactly one sign change. The checks cover arithmetic only. They cannot establish completeness, tax compliance, or investment suitability.
- The workbook reader checks common arithmetic, same-sheet numeric references and simple SUM ranges itself. It counts unsupported formulas separately. It does not use a full Excel calculation engine. Files are limited to 6 MiB compressed, 24 MiB expanded, and 25,000 stored cells. Macros and embedded or externally linked workbooks are excluded.
- For structured scenarios, put **one** of the following objects in `plan.json` inside the active project. Bounds, units and semantics are specific to the requested model. No arbitrary script or solver expression is accepted.

```json
{"type":"linear","A":[[2,1],[1,2]],"b":[5,4]}
```
```json
{"type":"allocation","profit":[3,2],"requirements":[[1,1],[1,0]],"available":[4,2]}
```
```json
{"type":"schedule","durations":[2,6,5],"before":[[0,1],[0,2]]}
```
```json
{"type":"decay","initial":100,"rate":0.1,"duration":10}
```
```json
{"type":"mesh","dimensions":[2,3,4]}
```

Allocation is continuous and nonnegative. The schedule uses zero-based job indices and precedence constraints. It allows parallel work. Decay is a single first-order process. Geometry uses one closed box in consistent units. None of these examples validates a safety-critical design.

### Portable Python

The local Work terminal can use `python -I -B -m fc_records events.jsonl --top bytes --limit 3`. In a trusted Python script, `import fc_science` adds the local science packages to that interpreter before importing libraries such as SciPy. The libraries are loaded on demand in separate processes. They do not all appear in a model prompt. Generated package launchers with absolute paths were excluded when copying the science libraries to the SSD. The Python package manifests contain origin URLs and hashes. An integrity check against those records cannot replace a trusted release signature.

## Software, defensive research and systems

| Area | Available scope |
|---|---|
| Persistent Debugger Session Manager | No dedicated integration installed or verified. |
| Decompiler-Synced Symbol Store | No dedicated integration installed or verified. |
| Background Fuzzing & Crash-Triage Daemon | Excluded from this build. |
| Live HTTP/WebSocket Proxy & Diff Buffer | Excluded from this build. |
| Multi-Arch Emulation Runner | No dedicated integration installed or verified. |
| Deterministic Solver Offload | No dedicated integration installed or verified. |
| Artifact, Offset & Hypothesis Graph (SQLite) | Project findings can be added, linked, filtered, revised and removed. Status is a user assessment. No binary address database. |
| Packet & Log Query Engine | Profile JSON Lines, tabular data or saved PCAP metadata. The UI limits file size. Multi-gigabyte analysis was not verified. |
| Binary Diffing Engine | No dedicated integration installed or verified. |
| Live Memory & Heap Visualizer | No dedicated integration installed or verified. |
| Coverage-Guided Feedback Loop | Checks supplied Coverage.py reports against their totals. No automatic branch-guided job execution. |
| Local Offline Knowledge Engine (SQLite FTS5 + Embeddings) | SQLite FTS5 searches local documents and saved sources. No preloaded third-party knowledge base. |
| Persistent Polyglot REPL | Fresh Python and Node jobs. A persistent kernel is not installed. |
| Dynamic Tool-Profile Switcher | Work selects a limited tool set for the current step. No fixed profile size or delegated profile pool. |
| Port & Host Discovery | Excluded from this build. |
| Service & Banner Fingerprinting | Excluded from this build. |
| DNS, BGP & Asset Mapping | No dedicated integration installed or verified. |
| Packet Capture & Dissection | dpkt reads metadata from supplied captures. No packet capture service. |
| Protocol Crafting & Interception | Excluded from this build. |
| Network Services & Lab Emulation | No dedicated integration installed or verified. |
| Crawling & Content Discovery | Excluded from this build. |
| Proxying, Replay & Scanning | Excluded from this build. |
| API, GraphQL, gRPC & WebSockets | No dedicated integration installed or verified. |
| Headless Browser & DOM Analysis | Playwright and Chrome DevTools run reviewed previews. No authenticated browser-state harvesting. |
| Decompilers & Disassemblers | No dedicated integration installed or verified. |
| Binary Format & Header Inspection | Windows PE identity and checksums using pefile. No general executable loader. |
| Binary Diffing & Patch Analysis | No dedicated integration installed or verified. |
| Managed, Bytecode & Script RE | No dedicated integration installed or verified. |
| Dynamic Instrumentation & Hooking | Excluded from this build. |
| Static Triage & Capability Mapping | Header checks, document extraction and review of supplied text. No malware execution. |
| Dynamic Sandboxing & Tracing | No dedicated integration installed or verified. |
| Disk, Filesystem & Timeline Forensics | No dedicated integration installed or verified. |
| Memory Forensics | No dedicated integration installed or verified. |
| Log & Artifact Forensics | JSON Lines, jq, DuckDB, ripgrep and project records. No raw EVTX ingestion. |
| Coverage-Guided & Grammar Fuzzers | Excluded from this build. |
| Debuggers & Crash Analysis | No dedicated integration installed or verified. |
| Symbolic & Concolic Execution | Excluded from this build. |
| Memory & Concurrency Sanitizers | No dedicated integration installed or verified. |
| Binary Primitives & Helpers | Excluded from this build. |
| Android | No dedicated integration installed or verified. |
| iOS / macOS | No dedicated integration installed or verified. |
| Desktop / Electron | Existing local desktop runtime and isolated Chromium previews. No external app instrumentation. |
| Firmware Extraction & Analysis | No dedicated integration installed or verified. |
| Hardware Buses & Debugging | No dedicated integration installed or verified. |
| RF & Software-Defined Radio (SDR) | No dedicated integration installed or verified. |
| Crypto Libraries & Solvers | Excluded from this build. |
| Formal Verification & Model Checking | No dedicated integration installed or verified. |
| Cloud & IaC Auditing | No dedicated integration installed or verified. |
| Identity, AD & Windows/Linux Enum (Lab) | Excluded from this build. |
| SAST & Taint Analysis | Bandit for Python and Serena symbol navigation. No guarantee of whole-codebase coverage. |
| Supply Chain, Secrets & Dependencies | OSV checks and software inventory summaries for supported formats. Supply-chain signing is separate. |
| Profiling, Tracing & Kernel | No dedicated integration installed or verified. |
| Compilers, IR & Low-Level CS | No dedicated integration installed or verified. |
| Databases, Distributed Systems & Data | DuckDB, SQLite and structured checks in disposable projects. No distributed fault-injection cluster. |

## Mathematics, business and engineering

| Area | Available scope |
|---|---|
| Zero-Mental-Math Execution Gate | Exact rational arithmetic for recognized Work expressions. Free-form model prose can still contain mistakes. |
| Dimensional & Unit-Consistency Verifier | Pint dimension checks with a reverse conversion on the supported inputs. |
| Double-Entry Invariant & Ledger Auditor | Per-currency journal groups and explicit balance checks. No automatic posting or changes to accounting systems. |
| Symbolic-to-Numeric Verification Loop | Real linear and quadratic roots checked by substitution. The decay scenario compares numerical and analytical values. |
| Live Spreadsheet Formula Engine | A limited read-only XLSX verifier for numeric formulas and explicit errors. No full spreadsheet engine. |
| Monte Carlo & Sensitivity Sweep Daemon | Repeatable normal sampling up to 100,000 draws per request. No resident daemon. |
| Mesh, CAD & Circuit Visual Feedback Loop | Verified box geometry with trimesh and pre-existing local chart libraries. No full CAD or circuit workbench. |
| Structured Data & Document Ingestion Pipeline | Document, CSV, TSV and workbook readers. No general-purpose XBRL or CAD importer. |
| Provenance & Audit-Trail Logger | Source hashes and input-specific results. Arbitrary numbers in prose are not traced automatically. |
| Computer Algebra & Symbolic Math | SymPy, mpmath and restricted equation evaluation. No general proof assistant. |
| Numerical Computing & Linear Algebra | NumPy, SciPy and measured linear solves. No new GPU framework or Julia runtime. |
| Optimization & Operations Research | HiGHS, PuLP, SciPy and OR-Tools. Built-in actions cover continuous allocation and precedence-only scheduling. |
| Probability, Statistics & Causal Inference | Scikit-learn and statsmodels regressions checked on synthetic records. |
| Graph Theory, Combinatorics & Geometry | NetworkX dependency order and Shapely geometry tests. |
| Formal Proof Assistants & Solvers | No dedicated integration installed or verified. |
| Plain-Text Double-Entry Accounting (Agent-Native) | Beancount balanced and deliberately unbalanced fixtures. Work can review CSV journals. |
| Financial Statement & Reporting Engines | Workbook and document readers, XlsxWriter and pre-existing report exports. No regulatory filing validation. |
| Bank Feeds, Parsing & Reconciliation | OFX timestamps, local tables and document readers. No bank feeds or credentials. |
| Audit, Anomaly & Forensics | Duplicate vendor, invoice and currency groups with row references. These are review candidates. |
| Tax & Payroll Engines | No dedicated integration installed or verified. |
| Pricing, Derivatives & Fixed Income | Periodic NPV and one-sign-change IRR checks. QuantLib discount fixture tested. |
| Portfolio Optimization & Risk | No dedicated integration installed or verified. |
| Backtesting & Algorithmic Trading | No dedicated integration installed or verified. |
| Time-Series, Econometrics & Forecasting | Statsmodels regression fixture. Forecast validation requires the actual time series. |
| Market & Fundamental Data Connectors | No dedicated integration installed or verified. |
| General Differential Equations & Dynamical Systems | Single exponential decay scenario through SciPy, checked against the closed form. |
| Finite Element Analysis (FEA) & Continuum Mechanics | No dedicated integration installed or verified. |
| Computational Fluid Dynamics (CFD) | No dedicated integration installed or verified. |
| Electromagnetics, Optics & Photonics | No dedicated integration installed or verified. |
| Quantum Mechanics, Chemistry & Molecular Dynamics | QuTiP normalization check only. No production molecular simulation. |
| Astrophysics, Relativity & Particle Physics | Astropy unit conversion only. |
| Scriptable / Programmatic CAD (Best for AI Agents) | trimesh box dimensions, volume and surface area. No full CAD editor. |
| Structural, Thermal & Multibody Dynamics | Thermal property fixture with CoolProp. No structural validation. |
| Circuit Simulation (SPICE) | No dedicated integration installed or verified. |
| PCB & Schematic Automation | No dedicated integration installed or verified. |
| Digital Logic, FPGA & RTL | No dedicated integration installed or verified. |
| Signal Processing & RF | scikit-rf frequency units. No live radio capture or transmission. |
| Control Theory & Simulation | python-control steady-state gain fixture. |
| Robotics & Physics Simulators | No dedicated integration installed or verified. |
| Aerospace & Flight Dynamics | No dedicated integration installed or verified. |
| Civil & Structural | No dedicated integration installed or verified. |
| GIS & Spatial Engineering | GeoPandas and PROJ coordinate round trip. No mapping service or external GIS server. |
| Chemical & Process Engineering | CoolProp property smoke check only. |
| BI, Data Warehousing & Transformation | DuckDB, Polars, Arrow and SQLite. Parquet read-back exercised locally. |
| Operations Research, Supply Chain & Pricing | SimPy simulated clock plus verified allocation and scheduling fixtures. |
| Forecasting, Scenario & Decision Modeling | Seeded, bounded normal distribution scenarios. No full probabilistic forecasting stack. |
| Document, Deck & Artifact Generation | Reopened a workbook, presentation and PDF. Existing document and chart exports remain available. |
| Business System Connectors (Local / API / MCP) | No dedicated integration installed or verified. |

## Web research and source handling

| Area | Available scope |
|---|---|
| Fast-HTTP → Browser Escalation Router | The normal reader uses HTTPS. Browser previews require an explicit request and approval. No silent access to a signed-in profile. |
| Clean-Markdown & Boilerplate Stripper | Saved HTML is cleaned using Lexbor and Trafilatura with a static fallback. The default reader remains separate. |
| Parallel Query Fan-Out & Deduplication Engine | Tracking parameters are removed from archived addresses. Existing search and two-source comparison remain separate. No automatic broad query fan-out. |
| Claim-to-Source Provenance Ledger (SQLite) | Saved sources carry a link, timestamp, text hash and searchable excerpts. Free-form claims are not automatically certified. |
| Local Web Cache & Archiver (WARC / SQLite) | Opt-in SQLite archive of each project’s latest extracted pages. Tested WARC in memory. No automatic recording of all traffic. |
| Recursive Deep-Research Subagent Tree | No dedicated integration installed or verified. |
| Hybrid Local Research Index (BM25 + Vectors + Graph) | Project search plus SQLite FTS5. Vector encoding tested independently. No unified graph index. |
| Change-Detection & Scheduled Monitor | Manually request a refresh and a comparison. No scheduler is left running after exit. |
| Self-Hosted Meta-Search | No dedicated integration installed or verified. |
| AI-Optimized Search & Crawl APIs | No dedicated integration installed or verified. |
| Bulk Web & Historical Search | Local WARC round trip. No external archiving service. |
| Browser Automation Engines | Playwright, Chrome DevTools and the existing browser integration. Chromium previews are isolated. |
| Accessibility-Tree & Vision Grounding | Existing desktop window access and browser checks. Interactive access depends on application permissions. |
| High-Speed HTTP & Crawling Frameworks | Guarded HTTPS reader and offline request-construction test. No bulk crawler. |
| Parsing & Querying | BeautifulSoup, Lexbor, lxml and jq. |
| HTML-to-Clean-Text / Markdown | Trafilatura, Readability, Markdownify and html2text. |
| PDF, Office & Complex Document Parsing | PDF, DOCX, PPTX and workbook extraction. PDF text was independently recovered with pdfplumber. |
| OCR & Vision-to-Text | Existing Tesseract and local image support. Tables and poor scans still need human review. |
| Audio, Video & Podcast Research | Existing local transcription. No new media download service. |
| Academic Papers & Citations | BibTeX parsing and a local OpenAlex request object. No live OpenAlex account check. |
| Patents, Legal & Government Filings | The generic public page reader can handle supported text pages. No dedicated filings connector. |
| Public Datasets & Knowledge Bases | Existing Wikipedia and public source readers. No credentials for dataset portals. |
| RSS, Atom & Syndication | Offline RSS parsing. No scheduled subscription worker. |
| News & Global Event Datasets | GitHub activity integration. Other providers have not been connected. |
| Diffing & Page Monitoring | Manual comparison of saved text plus a DeepDiff fixture. Latest text replaces the old version. |
| BGP, Routing & ASN Research | Excluded from this build. |
| Certificate Transparency & DNS Telemetry | Excluded from this build. |
| Web Performance & Standards Analysis | Local browser previews and console inspection. No Lighthouse service. |
| Hybrid Search & Local Vector DBs | SQLite FTS5, DuckDB and vector serialization. No hosted vector database. |
| Reranking & Chunking | Existing local passage selection. No new neural reranker. |
| Entity Extraction & Knowledge Graphs | Explicit links between project findings and NetworkX tests. No automatic knowledge graph. |

