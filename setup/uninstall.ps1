# Removes FinalCommand from this PC. Chats, projects and models stay unless the person asks to remove them too.
# Folders with own projects (workspace) are never removed.
param([string]$root = (Split-Path $PSScriptRoot -Parent), [string]$answer = '')
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
function Ask($text, $buttons, $icon, $first) { [Windows.Forms.MessageBox]::Show($text, 'FinalCommand', $buttons, $icon, $first).ToString() }
$root = [IO.Path]::GetFullPath($root).TrimEnd('\')
# Only a folder that the setup made is touched, and never a copy that someone works on.
if (!(Test-Path -LiteralPath "$root\setup\installed.json") -or (Test-Path -LiteralPath "$root\.git") -or $root.Length -lt 6) {
  if (!$answer) { [void](Ask 'This folder was not made by the setup, so nothing was removed.' 'OK' 'Information' 'Button1') }
  return
}
$go = if ($answer) { 'Yes' } else { Ask "Remove FinalCommand from this PC?`n`nYour projects stay where they are." 'YesNo' 'Question' 'Button2' }
if ($go -ne 'Yes') { return }
$all = if ($answer) { $answer } else { Ask "Also remove your chats, settings and downloaded models?`n`nThis cannot be undone. Choose No to keep them for later." 'YesNo' 'Warning' 'Button2' }
# A running copy would hold its own files.
$busy = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith("$root\", 'OrdinalIgnoreCase') })
if ($busy -and !$answer -and (Ask 'FinalCommand is still open. Close it, then press OK.' 'OKCancel' 'Information' 'Button1') -ne 'OK') { return }
$gone = @('app', 'docs', 'runtime', 'scripts', '.setup', 'FinalCommand.exe', 'START HERE.txt', 'README.md', 'LICENSE', '.gitignore', '.gitattributes')
if ($all -eq 'Yes') { $gone += 'data', 'models', 'logs' }
$left = @()
foreach ($n in $gone + 'setup') {
  $p = Join-Path $root $n
  if (!(Test-Path -LiteralPath $p)) { continue }
  # Very long names need the long form of the path.
  try { if (Test-Path -LiteralPath $p -PathType Container) { [IO.Directory]::Delete("\\?\$p", $true) } else { [IO.File]::Delete($p) } } catch { $left += $n }
}
if (!$left) {
  foreach ($d in [Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Desktop')) {
    $l = Join-Path $d 'FinalCommand.lnk'
    if ((Test-Path -LiteralPath $l) -and (New-Object -ComObject WScript.Shell).CreateShortcut($l).TargetPath -eq "$root\FinalCommand.exe") { Remove-Item -LiteralPath $l -Force }
  }
  $k = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\FinalCommand'
  if ((Test-Path $k) -and (Get-ItemProperty $k).InstallLocation -eq $root) { Remove-Item $k -Recurse -Force }
  if (!(Get-ChildItem -LiteralPath $root -Force)) { Remove-Item -LiteralPath $root -Force }
}
if ($answer) { "left: $($left -join ', ')" }
elseif ($left) { [void](Ask 'Some files are still in use. Restart the PC, then remove FinalCommand again.' 'OK' 'Warning' 'Button1') }
else { [void](Ask 'FinalCommand was removed.' 'OK' 'Information' 'Button1') }
