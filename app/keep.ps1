# Commands of the assistant keep a copy of every file that they delete or replace, for workspace_undo.
$global:FcKept = 0
# Nobody can type into these commands. A password window would only wait, out of sight, until the time is up.
function global:Get-Credential { throw 'Nobody can type a password into this command, so nothing was done. Tell the person which sign-in is needed and let them do it.' }
function global:Out-GridView { throw 'No window can be shown from this command. Print the result as text.' }
# Models often type pwsh. Where only the PowerShell of Windows exists, that one is meant.
if (-not (Get-Command pwsh -CommandType Application -ErrorAction SilentlyContinue)) { function global:pwsh { & "$PSHOME\powershell.exe" -NoProfile @args } }
function global:Save-FcFile([string[]]$Item) {
  foreach ($root in $Item) {
    foreach ($f in @(Get-ChildItem -LiteralPath $root -Recurse -File -Force -ErrorAction SilentlyContinue)) {
      if ($global:FcKept -ge 2000 -or $f.Length -gt 500MB) { continue }
      if ($f.FullName -match '[\\/](node_modules|\.git|__pycache__|\.venv)[\\/]' -or $f.FullName.StartsWith($env:TEMP, 'OrdinalIgnoreCase')) { continue }
      try {
        [void][IO.Directory]::CreateDirectory($env:FC_KEEP)
        $copy = [IO.Path]::Combine($env:FC_KEEP, [guid]::NewGuid().ToString('N') + '.bak')
        [IO.File]::Copy($f.FullName, $copy)
        $line = @{ id = [guid]::NewGuid().ToString('N').Substring(0, 12); ts = [DateTime]::UtcNow.ToString('o'); tool = 'command'; file = $f.FullName; existed = $true; backupFile = $copy; cwd = [Environment]::CurrentDirectory } | ConvertTo-Json -Compress
        [IO.File]::AppendAllText([IO.Path]::Combine($env:FC_KEEP, 'list.jsonl'), $line + "`n")
        $global:FcKept++
      } catch {}
    }
  }
}
function global:Resolve-FcItem($Bound) {
  try {
    if ($Bound.ContainsKey('LiteralPath')) { Convert-Path -LiteralPath $Bound.LiteralPath -ErrorAction SilentlyContinue }
    else {
      $few = @{}
      foreach ($k in 'Path', 'Filter', 'Include', 'Exclude') { if ($Bound.ContainsKey($k)) { $few[$k] = $Bound[$k] } }
      Get-Item @few -Force -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName }
    }
  } catch {}
}
# The files that a copy or move would replace.
function global:Save-FcTarget($Bound) {
  if (-not $Bound.ContainsKey('Destination')) { return }
  $to = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Bound.Destination)
  if ([IO.File]::Exists($to)) { Save-FcFile $to; return }
  if (-not [IO.Directory]::Exists($to)) { return }
  foreach ($from in @(Resolve-FcItem $Bound)) {
    $at = [IO.Path]::Combine($to, [IO.Path]::GetFileName($from))
    if ([IO.File]::Exists($at)) { Save-FcFile $at }
    elseif ([IO.Directory]::Exists($at) -and [IO.Directory]::Exists($from)) {
      foreach ($f in @(Get-ChildItem -LiteralPath $from -Recurse -File -Force -ErrorAction SilentlyContinue)) {
        $old = $at + $f.FullName.Substring($from.TrimEnd('\').Length)
        if ([IO.File]::Exists($old)) { Save-FcFile $old }
      }
    }
  }
}
function global:Remove-Item {
  [CmdletBinding(DefaultParameterSetName = 'Path', SupportsShouldProcess = $true)]
  param(
    [Parameter(ParameterSetName = 'Path', Mandatory = $true, Position = 0, ValueFromPipeline = $true, ValueFromPipelineByPropertyName = $true)][string[]]$Path,
    [Parameter(ParameterSetName = 'LiteralPath', Mandatory = $true, ValueFromPipelineByPropertyName = $true)][Alias('PSPath', 'LP')][string[]]$LiteralPath,
    [string]$Filter, [string[]]$Include, [string[]]$Exclude, [switch]$Recurse, [switch]$Force, [pscredential]$Credential)
  process {
    $given = @{} + $PSBoundParameters; $given.Remove('ErrorAction'); $given.Remove('ErrorVariable')
    if (-not $WhatIfPreference) { Save-FcFile @(Resolve-FcItem $given) }
    Microsoft.PowerShell.Management\Remove-Item @given -ErrorAction SilentlyContinue -ErrorVariable fcErr
    foreach ($e in $fcErr) { $PSCmdlet.WriteError($e) }
  }
}
function global:Copy-Item {
  [CmdletBinding(DefaultParameterSetName = 'Path', SupportsShouldProcess = $true)]
  param(
    [Parameter(ParameterSetName = 'Path', Mandatory = $true, Position = 0, ValueFromPipeline = $true, ValueFromPipelineByPropertyName = $true)][string[]]$Path,
    [Parameter(ParameterSetName = 'LiteralPath', Mandatory = $true, ValueFromPipelineByPropertyName = $true)][Alias('PSPath', 'LP')][string[]]$LiteralPath,
    [Parameter(Position = 1, ValueFromPipelineByPropertyName = $true)][string]$Destination,
    [switch]$Container = $true, [string]$Filter, [string[]]$Include, [string[]]$Exclude, [switch]$Recurse, [switch]$PassThru, [switch]$Force, [pscredential]$Credential)
  process {
    $given = @{} + $PSBoundParameters; $given.Remove('ErrorAction'); $given.Remove('ErrorVariable')
    if (-not $WhatIfPreference) { Save-FcTarget $given }
    Microsoft.PowerShell.Management\Copy-Item @given -ErrorAction SilentlyContinue -ErrorVariable fcErr
    foreach ($e in $fcErr) { $PSCmdlet.WriteError($e) }
  }
}
function global:Move-Item {
  [CmdletBinding(DefaultParameterSetName = 'Path', SupportsShouldProcess = $true)]
  param(
    [Parameter(ParameterSetName = 'Path', Mandatory = $true, Position = 0, ValueFromPipeline = $true, ValueFromPipelineByPropertyName = $true)][string[]]$Path,
    [Parameter(ParameterSetName = 'LiteralPath', Mandatory = $true, ValueFromPipelineByPropertyName = $true)][Alias('PSPath', 'LP')][string[]]$LiteralPath,
    [Parameter(Position = 1, ValueFromPipelineByPropertyName = $true)][string]$Destination,
    [switch]$Force, [string]$Filter, [string[]]$Include, [string[]]$Exclude, [switch]$PassThru, [pscredential]$Credential)
  process {
    $given = @{} + $PSBoundParameters; $given.Remove('ErrorAction'); $given.Remove('ErrorVariable')
    if ($Force -and -not $WhatIfPreference) { Save-FcTarget $given }
    Microsoft.PowerShell.Management\Move-Item @given -ErrorAction SilentlyContinue -ErrorVariable fcErr
    foreach ($e in $fcErr) { $PSCmdlet.WriteError($e) }
  }
}
