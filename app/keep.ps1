# Commands of the assistant keep a copy of every file that they delete or replace, for workspace_undo.
$global:FcKept = $global:FcBytes = $global:FcMet = 0
$global:FcTold = @{}
# Every file counts once in a command, as it was before the command touched it.
$global:FcSeen = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
# Nobody can type into these commands. A password window would only wait, out of sight, until the time is up.
function global:Get-Credential { throw 'Nobody can type a password into this command, so nothing was done. Tell the person which sign-in is needed and let them do it.' }
function global:Out-GridView { throw 'No window can be shown from this command. Print the result as text.' }
# Models often type pwsh. Where only the PowerShell of Windows exists, that one is meant.
if (-not (Get-Command pwsh -CommandType Application -ErrorAction SilentlyContinue)) { function global:pwsh { & "$PSHOME\powershell.exe" -NoProfile @args } }
function global:Show-FcOnce([string]$About, [string]$Text) {
  if (-not $global:FcTold[$About]) { $global:FcTold[$About] = $true; Write-Warning $Text -WarningAction Continue }
}
function global:Save-FcFile([string[]]$Item) {
  foreach ($root in $Item) {
    foreach ($f in @(Get-ChildItem -LiteralPath $root -Recurse -File -Force -ErrorAction SilentlyContinue)) {
      $global:FcMet++
      if ($f.FullName -match '[\\/](node_modules|\.git|__pycache__|\.venv)[\\/]' -or $f.FullName.StartsWith($env:TEMP, 'OrdinalIgnoreCase') -or -not $global:FcSeen.Add($f.FullName)) { continue }
      if ($f.Length -gt 500MB) { Show-FcOnce 'large' "No copy was kept of $($f.Name), because it is larger than 500 MB. This change cannot be undone, and the same goes for other files of that size. Tell the person."; continue }
      if ($global:FcKept -ge 2000) { Show-FcOnce 'many' 'Copies were kept of the first 2000 files only. The change to all others cannot be undone. Tell the person.'; continue }
      try {
        [void][IO.Directory]::CreateDirectory($env:FC_KEEP)
        $copy = [IO.Path]::Combine($env:FC_KEEP, [guid]::NewGuid().ToString('N') + '.bak')
        [IO.File]::Copy($f.FullName, $copy)
        $line = @{ id = [guid]::NewGuid().ToString('N').Substring(0, 12); ts = [DateTime]::UtcNow.ToString('o'); tool = 'command'; file = $f.FullName; existed = $true; backupFile = $copy; cwd = [Environment]::CurrentDirectory; chat = "$env:FC_CHAT" } | ConvertTo-Json -Compress
        [IO.File]::AppendAllText([IO.Path]::Combine($env:FC_KEEP, 'list.jsonl'), $line + "`n")
        $global:FcKept++
        $global:FcBytes += $f.Length
        if ($global:FcBytes -gt 100MB) { Show-FcOnce 'space' "Copies of these files are kept for 7 days, so that the change can be undone. Their space on the drive is free only after that. They are in $env:FC_KEEP. Tell the person." }
      } catch { Show-FcOnce 'failed' "No copy could be kept of $($f.Name), so this change cannot be undone. Tell the person." }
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
# The files that a command writes into. One that is not there yet is its own, so later steps of the command keep no copy of it.
function global:Save-FcBound($Bound) {
  foreach ($k in 'Path', 'LiteralPath', 'FilePath') {
    foreach ($p in @($Bound[$k])) {
      if (-not $p) { continue }
      try {
        $all = if ($k -ne 'LiteralPath' -and [WildcardPattern]::ContainsWildcardCharacters($p)) { Convert-Path $p -ErrorAction SilentlyContinue } else { $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($p) }
        foreach ($f in $all) { if ([IO.File]::Exists($f)) { Save-FcFile $f } else { [void]$global:FcSeen.Add($f) } }
      } catch {}
    }
  }
}
foreach ($fcName in 'Set-Content', 'Add-Content', 'Clear-Content', 'Out-File', 'Export-Csv') {
  $fcCode = [Management.Automation.ProxyCommand]::Create([Management.Automation.CommandMetadata]::new((Get-Command $fcName -CommandType Cmdlet)))
  $fcCode = $fcCode.Replace('$steppablePipeline.Begin(', '$fcLate = -not ($PSBoundParameters.Keys -match ''Path$''); if (-not $fcLate -and -not $WhatIfPreference) { Save-FcBound $PSBoundParameters }; $steppablePipeline.Begin(')
  $fcCode = $fcCode.Replace('$steppablePipeline.Process(', 'if ($fcLate -and -not $WhatIfPreference) { Save-FcBound $PSBoundParameters }; $steppablePipeline.Process(')
  # A plain throw would end the whole command, where the real one only reports its error.
  Set-Item "function:global:$fcName" ([scriptblock]::Create(($fcCode -replace '(?m)^\s*throw\s*$', '$$PSCmdlet.ThrowTerminatingError($$_)')))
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
    if (-not $WhatIfPreference) {
      if ($Recurse -and ($Include -or $Exclude -or $Filter)) {
        # Get-Item uses these filters only at the top, Remove-Item in every folder below.
        $top = @{} + $given; 'Include', 'Exclude', 'Filter' | ForEach-Object { $top.Remove($_) }
        Save-FcFile @(Resolve-FcItem $top | ForEach-Object { Get-ChildItem -LiteralPath $_ -Recurse -File -Force -ErrorAction SilentlyContinue } | Where-Object { $n = $_.Name; (-not $Include -or @($Include | Where-Object { $n -like $_ })) -and -not @($Exclude | Where-Object { $_ -and $n -like $_ }) -and (-not $Filter -or $n -like $Filter) } | ForEach-Object { $_.FullName })
      }
      Save-FcFile @(Resolve-FcItem $given)
    }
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
    # When a move replaces a file, taking that back must not lose the moved one. Any other move is its own way back.
    if ($Force -and -not $WhatIfPreference) { $n = $global:FcMet; Save-FcTarget $given; if ($global:FcMet -gt $n) { Save-FcFile @(Resolve-FcItem $given) } }
    Microsoft.PowerShell.Management\Move-Item @given -ErrorAction SilentlyContinue -ErrorVariable fcErr
    foreach ($e in $fcErr) { $PSCmdlet.WriteError($e) }
  }
}
