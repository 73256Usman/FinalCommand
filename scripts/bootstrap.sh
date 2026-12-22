#!/usr/bin/env bash
# FinalCommand Portable Auto-Bootstrapper for macOS (Apple Silicon Metal / Intel) and Linux.
# Keeps everything self-contained inside the repository folder (zero global PATH mutations).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OS="$(uname -s | tr '[:upper:]' '[:lower:]')"
ARCH="$(uname -m)"
case "$ARCH" in
  arm64|aarch64) ARCH="arm64" ;;
  x86_64|amd64)  ARCH="amd64" ;;
  *) echo "Unsupported arch: $ARCH"; exit 1 ;;
esac

echo "[FinalCommand] Detecting platform: os=$OS arch=$ARCH root=$ROOT"
mkdir -p "$ROOT/runtime/sec" "$ROOT/runtime/tools" "$ROOT/models" "$ROOT/data/cache" "$ROOT/workspace"

# 1. Detect GPU backend (Apple Metal on macOS arm64, CUDA/Vulkan/CPU on Linux)
if [[ "$OS" == "darwin" && "$ARCH" == "arm64" ]]; then
  BACKEND="metal"
  LLAMA_MATCH="macos-arm64\.tar\.gz$"
elif [[ "$OS" == "darwin" ]]; then
  BACKEND="cpu"
  LLAMA_MATCH="macos-x64\.tar\.gz$"
elif command -v nvidia-smi >/dev/null 2>&1; then
  BACKEND="cuda"
  LLAMA_MATCH="ubuntu-x64\.tar\.gz$"
else
  BACKEND="cpu"
  LLAMA_MATCH="ubuntu-x64\.tar\.gz$"
fi
mkdir -p "$ROOT/runtime/$BACKEND"
echo "[FinalCommand] Selected llama.cpp backend: $BACKEND"

# 2. Portable Python venv inside runtime/python (if not already present)
if [[ ! -x "$ROOT/runtime/python/bin/python3" ]]; then
  PY_SYS="$(command -v python3 || true)"
  if [[ -n "$PY_SYS" ]]; then
    echo "[FinalCommand] Creating isolated portable venv at runtime/python ..."
    "$PY_SYS" -m venv "$ROOT/runtime/python"
    "$ROOT/runtime/python/bin/pip" install --upgrade pip --quiet
    "$ROOT/runtime/python/bin/pip" install --quiet \
      numpy scipy sympy pandas duckdb openpyxl python-docx python-pptx \
      pypdf pdfplumber fpdf2 dpkt pefile ruff pytest beautifulsoup4 trafilatura
  else
    echo "[WARN] python3 not found; install Python 3.11+ and re-run."
  fi
fi

# 3. Fetch latest official llama-server binary for this OS/arch if missing
if [[ ! -x "$ROOT/runtime/$BACKEND/llama-server" ]]; then
  echo "[FinalCommand] Fetching llama.cpp ($LLAMA_MATCH) ..."
  URL="$(curl -fsSL -H 'User-Agent: FinalCommand-Bootstrap/1.0' https://api.github.com/repos/ggml-org/llama.cpp/releases/latest \
    | "$ROOT/runtime/python/bin/python3" -c "import sys,json,re; d=json.load(sys.stdin); m=[a['browser_download_url'] for a in d.get('assets',[]) if re.search(r'$LLAMA_MATCH', a['name'])]; print(m[0] if m else '')")"
  if [[ -n "$URL" ]]; then
    TMP="$(mktemp -d)"
    curl -fSL "$URL" -o "$TMP/llama.tar.gz"
    tar -xzf "$TMP/llama.tar.gz" -C "$TMP"
    find "$TMP" -type f \( -name 'llama-server' -o -name '*.dylib' -o -name '*.so*' -o -name '*.metal' \) -exec cp -f {} "$ROOT/runtime/$BACKEND/" \;
    chmod +x "$ROOT/runtime/$BACKEND/llama-server" 2>/dev/null || true
    rm -rf "$TMP"
    echo "[OK] Installed llama-server into runtime/$BACKEND/"
  else
    echo "[WARN] Could not auto-locate llama.cpp asset for $OS/$ARCH."
  fi
fi

# 4. Install portable cross-domain & security CLIs matching OS/arch
fetch_tool() {
  local name="$1" repo="$2" dest="$3" regex="$4" bin="$5"
  if [[ -x "$dest/$bin" ]]; then
    echo "  [SKIP] $bin already installed"
    return
  fi
  local url
  url="$(curl -fsSL -H 'User-Agent: FinalCommand-Bootstrap/1.0' "https://api.github.com/repos/$repo/releases/latest" \
    | "$ROOT/runtime/python/bin/python3" -c "import sys,json,re; d=json.load(sys.stdin); m=[a['browser_download_url'] for a in d.get('assets',[]) if re.search(r'$regex', a['name'], re.I) and not re.search(r'\.(sig|asc|sbom)$', a['name'])]; print(m[0] if m else '')" || true)"
  if [[ -z "$url" ]]; then
    echo "  [SKIP] $name (no release asset for $OS/$ARCH)"
    return
  fi
  local tmp; tmp="$(mktemp -d)"
  local fname="$tmp/$(basename "$url")"
  if curl -fSL --retry 2 "$url" -o "$fname"; then
    case "$fname" in
      *.tar.gz|*.tgz) tar -xzf "$fname" -C "$tmp" ;;
      *.zip) unzip -qo "$fname" -d "$tmp" ;;
      *) cp -f "$fname" "$dest/$bin" ;;
    esac
    local found; found="$(find "$tmp" -type f -name "$bin" | head -n 1 || true)"
    if [[ -n "$found" ]]; then
      cp -f "$found" "$dest/$bin"
      chmod +x "$dest/$bin"
      echo "  [OK] $bin"
    fi
  fi
  rm -rf "$tmp"
}

echo "[FinalCommand] Installing portable CLI tools for $OS/$ARCH ..."
if [[ "$OS" == "darwin" ]]; then
  fetch_tool "jq"       "jqlang/jq"             "$ROOT/runtime/sec"   "jq-macos-${ARCH}$"                  "jq"
  fetch_tool "yq"       "mikefarah/yq"          "$ROOT/runtime/sec"   "yq_darwin_${ARCH}$"                 "yq"
  fetch_tool "gitleaks" "gitleaks/gitleaks"     "$ROOT/runtime/sec"   "darwin_${ARCH/amd64/x64}\.tar\.gz$" "gitleaks"
  fetch_tool "syft"     "anchore/syft"          "$ROOT/runtime/sec"   "darwin_${ARCH}\.tar\.gz$"           "syft"
  fetch_tool "grype"    "anchore/grype"         "$ROOT/runtime/sec"   "darwin_${ARCH}\.tar\.gz$"           "grype"
  fetch_tool "nuclei"   "projectdiscovery/nuclei" "$ROOT/runtime/sec" "macOS_${ARCH}\.zip$"                "nuclei"
  fetch_tool "dnsx"     "projectdiscovery/dnsx" "$ROOT/runtime/sec"   "macOS_${ARCH}\.zip$"                "dnsx"
  fetch_tool "subfinder" "projectdiscovery/subfinder" "$ROOT/runtime/sec" "macOS_${ARCH}\.zip$"            "subfinder"
  fetch_tool "ffuf"     "ffuf/ffuf"             "$ROOT/runtime/sec"   "darwin_${ARCH}\.tar\.gz$"           "ffuf"
  fetch_tool "duckdb"   "duckdb/duckdb"         "$ROOT/runtime/tools" "duckdb_cli-osx-universal\.zip$"     "duckdb"
  fetch_tool "pandoc"   "jgm/pandoc"            "$ROOT/runtime/tools" "pandoc-.*-${ARCH}-macOS\.zip$"      "pandoc"
else
  fetch_tool "jq"       "jqlang/jq"             "$ROOT/runtime/sec"   "jq-linux-${ARCH}$"                  "jq"
  fetch_tool "yq"       "mikefarah/yq"          "$ROOT/runtime/sec"   "yq_linux_${ARCH}$"                  "yq"
  fetch_tool "gitleaks" "gitleaks/gitleaks"     "$ROOT/runtime/sec"   "linux_${ARCH/amd64/x64}\.tar\.gz$"  "gitleaks"
  fetch_tool "syft"     "anchore/syft"          "$ROOT/runtime/sec"   "linux_${ARCH}\.tar\.gz$"            "syft"
  fetch_tool "grype"    "anchore/grype"         "$ROOT/runtime/sec"   "linux_${ARCH}\.tar\.gz$"            "grype"
  fetch_tool "duckdb"   "duckdb/duckdb"         "$ROOT/runtime/tools" "duckdb_cli-linux-${ARCH}\.zip$"     "duckdb"
fi

echo ""
echo "[FinalCommand] Bootstrap complete!"
echo "  1. Drop any .gguf model(s) into: $ROOT/models/"
echo "  2. Engine auto-scales GPU/Metal/RAM/context/KV-cache automatically on first launch."
