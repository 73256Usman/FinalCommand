FinalCommand Drop-In Portable Security Binaries Directory
=========================================================

Place portable Windows security & diagnostic CLI binaries in this folder
(or in one-level subdirectories here), and FinalCommand's `sec_cli` tool
will automatically discover and expose them with scope.json enforcement,
timeout caps, and spill-to-disk output handling.

Supported / recognized portable tools (examples):
  - nmap.exe          (Network & service discovery)
  - ffuf.exe          (Web fuzzing / content discovery)
  - nuclei.exe        (Template-based vulnerability scanning)
  - tshark.exe        (Packet capture deep inspection)
  - yara64.exe        (YARA malware & binary signature scanning)
  - trivy.exe         (Container / filesystem / SBOM vulnerability scan)
  - subfinder.exe     (Passive subdomain discovery)
  - httpx.exe         (Fast HTTP probing)
  - gobuster.exe      (Directory & DNS brute-forcing)
  - radare2.exe / r2  (Binary reverse engineering)
  - strings64.exe     (Sysinternals binary string extractor)

Everything remains 100% self-contained on your portable SSD with zero
global PATH or registry modifications.
