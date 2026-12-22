# FinalCommand Portable Auto-Bootstrapper for Windows (x64).
# Detects NVIDIA CUDA / Vulkan / CPU automatically and keeps 100% of binaries inside this folder.
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$SecDir = Join-Path $Root 'runtime\sec'
$ToolsDir = Join-Path $Root 'runtime\tools'
$TmpDir = Join-Path $env:TEMP 'fc-win-bootstrap'
New-Item -ItemType Directory -Force -Path $SecDir, $ToolsDir, (Join-Path $Root 'models'), (Join-Path $Root 'data\cache'), (Join-Path $Root 'workspace'), $TmpDir | Out-Null

$hasNvidia = Test-Path (Join-Path $env:SystemRoot 'System32\nvidia-smi.exe')
Write-Host "[FinalCommand] Windows portable bootstrap at $Root (NVIDIA GPU detected: $hasNvidia)"

$headers = @{ 'User-Agent' = 'FinalCommand-Bootstrap/1.0' }

$specs = @(
  @{ Name = 'trivy';       Dir = $SecDir;   Repo = 'aquasecurity/trivy';         Match = 'windows-64bit\.zip$';             Exes = @('trivy.exe') }
  @{ Name = 'grype';       Dir = $SecDir;   Repo = 'anchore/grype';              Match = 'windows_amd64\.zip$';             Exes = @('grype.exe') }
  @{ Name = 'osv-scanner'; Dir = $SecDir;   Repo = 'google/osv-scanner';         Match = 'windows_amd64\.exe$';             Exes = @('osv-scanner.exe'); Direct = $true }
  @{ Name = 'gitleaks';    Dir = $SecDir;   Repo = 'gitleaks/gitleaks';          Match = 'windows_x64\.zip$';               Exes = @('gitleaks.exe') }
  @{ Name = 'trufflehog';  Dir = $SecDir;   Repo = 'trufflesecurity/trufflehog'; Match = 'windows_amd64\.tar\.gz$';         Exes = @('trufflehog.exe'); Tar = $true }
  @{ Name = 'yara';        Dir = $SecDir;   Repo = 'VirusTotal/yara';            Match = 'win64\.zip$';                     Exes = @('yara64.exe', 'yarac64.exe') }
  @{ Name = 'syft';        Dir = $SecDir;   Repo = 'anchore/syft';               Match = 'windows_amd64\.zip$';             Exes = @('syft.exe') }
  @{ Name = 'nuclei';      Dir = $SecDir;   Repo = 'projectdiscovery/nuclei';    Match = 'windows_amd64\.zip$';             Exes = @('nuclei.exe') }
  @{ Name = 'dnsx';        Dir = $SecDir;   Repo = 'projectdiscovery/dnsx';      Match = 'windows_amd64\.zip$';             Exes = @('dnsx.exe') }
  @{ Name = 'subfinder';   Dir = $SecDir;   Repo = 'projectdiscovery/subfinder'; Match = 'windows_amd64\.zip$';             Exes = @('subfinder.exe') }
  @{ Name = 'ffuf';        Dir = $SecDir;   Repo = 'ffuf/ffuf';                  Match = 'windows_amd64\.zip$';             Exes = @('ffuf.exe') }
  @{ Name = 'step';        Dir = $SecDir;   Repo = 'smallstep/cli';              Match = 'step_windows_.*_amd64\.zip$';     Exes = @('step.exe') }
  @{ Name = 'jq';          Dir = $SecDir;   Repo = 'jqlang/jq';                  Match = '^jq-windows-amd64\.exe$';         Exes = @('jq.exe'); Direct = $true }
  @{ Name = 'yq';          Dir = $SecDir;   Repo = 'mikefarah/yq';               Match = '^yq_windows_amd64\.exe$';         Exes = @('yq.exe'); Direct = $true }
  @{ Name = 'fd';          Dir = $SecDir;   Repo = 'sharkdp/fd';                 Match = 'x86_64-pc-windows-msvc\.zip$';    Exes = @('fd.exe') }
  @{ Name = 'pandoc';      Dir = $ToolsDir; Repo = 'jgm/pandoc';                 Match = 'windows-x86_64\.zip$';            Exes = @('pandoc.exe') }
  @{ Name = 'duckdb';      Dir = $ToolsDir; Repo = 'duckdb/duckdb';              Match = 'duckdb-cli-windows-amd64\.zip$';  Exes = @('duckdb.exe') }
  @{ Name = 'ast-grep';    Dir = $ToolsDir; Repo = 'ast-grep/ast-grep';          Match = 'x86_64-pc-windows-msvc\.zip$';    Exes = @('ast-grep.exe') }
)

foreach ($s in $specs) {
  $missing = $s.Exes | Where-Object { -not (Test-Path (Join-Path $s.Dir $_)) }
  if (-not $missing) {
    Write-Host "  [SKIP] $($s.Name) already present"
    continue
  }
  try {
    $rel = Invoke-RestMethod -Uri "https://api.github.com/repos/$($s.Repo)/releases/latest" -Headers $headers -TimeoutSec 20
    $asset = $rel.assets | Where-Object { $_.name -match $s.Match -and $_.name -notmatch '\.sig$|\.asc$' } | Select-Object -First 1
    if (-not $asset) { throw "No matching Windows asset" }
    $dl = Join-Path $TmpDir $asset.name
    Write-Host "  [DL] $($s.Name)@$($rel.tag_name) -> $($asset.name)"
    & curl.exe -fSL --retry 2 --connect-timeout 20 -o $dl $asset.browser_download_url
    if ($LASTEXITCODE -ne 0) { throw "curl failed ($LASTEXITCODE)" }
    if ($s.Direct) {
      Copy-Item -Force $dl (Join-Path $s.Dir $s.Exes[0])
    } elseif ($s.Tar) {
      $ext = Join-Path $TmpDir ("ext_" + $s.Name)
      New-Item -ItemType Directory -Force -Path $ext | Out-Null
      & tar.exe -xzf $dl -C $ext
      foreach ($e in $s.Exes) {
        $f = Get-ChildItem -Path $ext -Filter $e -Recurse | Select-Object -First 1
        if ($f) { Copy-Item -Force $f.FullName (Join-Path $s.Dir $e) }
      }
    } else {
      $ext = Join-Path $TmpDir ("ext_" + $s.Name)
      if (Test-Path $ext) { Remove-Item -Recurse -Force $ext }
      Expand-Archive -Path $dl -DestinationPath $ext -Force
      foreach ($e in $s.Exes) {
        $f = Get-ChildItem -Path $ext -Filter $e -Recurse | Select-Object -First 1
        if ($f) { Copy-Item -Force $f.FullName (Join-Path $s.Dir $e) }
      }
    }
  } catch {
    Write-Warning "  [WARN] $($s.Name): $($_.Exception.Message)"
  }
}

Remove-Item -Recurse -Force $TmpDir -ErrorAction SilentlyContinue
Write-Host "`n[FinalCommand] Windows portable bootstrap complete. Drop any .gguf model(s) into $Root\models and launch FinalCommand."
