# Installs, repairs or updates FinalCommand. No administrator rights are needed.
#   irm https://raw.githubusercontent.com/73256Usman/FinalCommand/release/setup/install.ps1 | iex
# It opens a window that shows every step. Set $env:FC_PLAIN = 1 first for text only.
& {
$ErrorActionPreference = 'Stop'
$repo = '73256Usman/FinalCommand'; $branch = if ($env:FC_BRANCH -in 'testing', 'main') { 'testing' } else { 'release' }
$nodeUrl = 'https://nodejs.org/dist/v24.24.0/win-x64/node.exe'
$nodeSum = '48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e'

# ---- What runs behind the window ----
$work = {
  param($c)
  $ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
  function Say($o) { $c.queue.Enqueue([pscustomobject]$o) }
  function Stop-Here($why, $help) { throw [InvalidOperationException]::new("$why|$help") }
  # One file, with as many tries as it takes. What is already here is kept.
  function Get-Piece($url, $file, $label, $sum) {
    $name = $url.Split('/')[-1]; $site = ([Uri]$url).Host
    if ($sum -and (Test-Path -LiteralPath $file) -and (Get-FileHash -LiteralPath $file).Hash -eq $sum) { return }
    Say @{ e = 'step'; text = $label }
    $from = if ($c.mirror) { $c.mirror + '/' + [Uri]::EscapeDataString($url) } else { $url }
    $part = "$file.part"; $fails = 0; $wrong = 0
    while ($true) {
      $answer = $null; $out = $null
      try {
        $at = if ($sum -and (Test-Path -LiteralPath $part)) { (Get-Item -LiteralPath $part).Length } else { 0 }
        $q = [Net.Http.HttpRequestMessage]::new('GET', $from)
        if ($at) { $q.Headers.Range = [Net.Http.Headers.RangeHeaderValue]::new($at, $null) }
        $t = $web.SendAsync($q, [Net.Http.HttpCompletionOption]::ResponseHeadersRead)
        if (!$t.Wait(45000)) { throw 'silent' }
        $answer = $t.Result; $code = [int]$answer.StatusCode
        if ($code -eq 407) { Stop-Here 'This network wants a sign-in before downloads.' 'Sign in to the network in your browser, or use another network, then try again.' }
        if ($code -in 401, 403, 404, 410 -and ++$fails -gt 3) { Stop-Here "$site does not hand out FinalCommand right now." 'Your network may block it. Try another network, or try again later.' }
        if ($code -eq 416) { Remove-Item -LiteralPath $part -Force; throw 'again' }
        if ($code -ne 200 -and $code -ne 206) { throw "answer $code" }
        if ($code -eq 200) { $at = 0 }
        $length = [long]$answer.Content.Headers.ContentLength; $total = if ($length) { $at + $length } else { 0 }
        $in = $answer.Content.ReadAsStreamAsync().Result
        $out = [IO.File]::Open($part, $(if ($at) { 'Append' } else { 'Create' }))
        $b = [byte[]]::new(1048576); $clock = [Diagnostics.Stopwatch]::StartNew(); $begun = $at; $told = 0
        while ($true) {
          $r = $in.ReadAsync($b, 0, $b.Length)
          if (!$r.Wait(45000)) { throw 'silent' }
          if (!$r.Result) { break }
          $out.Write($b, 0, $r.Result); $at += $r.Result
          if ($c.stop) { return }
          if ($clock.ElapsedMilliseconds - $told -gt 150) { $told = $clock.ElapsedMilliseconds; Say @{ e = 'early'; got = $at; total = $total; speed = ($at - $begun) * 1000 / [Math]::Max(1, $told) } }
        }
        $out.Close(); $out = $null
        if ($total -and $at -lt $total) { throw 'ended early' }
        if ($sum -and (Get-FileHash -LiteralPath $part).Hash -ne $sum) {
          Remove-Item -LiteralPath $part -Force
          if (++$wrong -gt 2) { Stop-Here "$name arrived damaged three times." "Something between this PC and $site changes the file, often an antivirus program or a company network. Try another network." }
          continue
        }
        Move-Item -LiteralPath $part -Destination $file -Force
        Say @{ e = 'file'; part = 'Setup'; name = $(if ($sum) { $name } else { 'FinalCommand' }); host = $site; size = $at; note = $(if ($sum) { 'checked' } else { 'secure connection' }) }
        return
      } catch {
        $x = $_.Exception; while ($x.InnerException) { $x = $x.InnerException }
        if ($x -is [InvalidOperationException] -and $x.Message.Contains('|')) { throw $x }
        if ($x -is [IO.IOException] -and $x.HResult -in -2147024784, -2147024857) { Stop-Here 'The drive is full.' 'Please free up some space, then try again.' }
        if ($x -is [UnauthorizedAccessException]) { Stop-Here 'Windows does not allow writing to this folder.' 'Choose another place, or allow it in your antivirus program, then try again.' }
        if ($x -is [Security.Authentication.AuthenticationException]) { Stop-Here "The connection to $site could not be made secure." 'Check the date and time of this PC. An antivirus program that reads secure connections can also cause this.' }
        if (++$fails -gt 90) { Stop-Here 'This PC has no internet connection right now.' 'Try again when the connection is back. The setup goes on where it stopped.' }
        if ($fails -gt 1) { Say @{ e = 'offline' } }
        for ($i = 0; $i -lt [Math]::Min(80, 3 * $fails) -and !$c.stop; $i++) { Start-Sleep -Milliseconds 250 }
        if ($c.stop) { return }
      } finally { if ($out) { $out.Close() }; if ($answer) { $answer.Dispose() } }
    }
  }
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor 3072
    Add-Type -AssemblyName System.Net.Http, System.IO.Compression.FileSystem
    $hand = [Net.Http.HttpClientHandler]::new(); $hand.UseDefaultCredentials = $true
    $web = [Net.Http.HttpClient]::new($hand); $web.Timeout = [Threading.Timeout]::InfiniteTimeSpan
    [void]$web.DefaultRequestHeaders.TryAddWithoutValidation('User-Agent', 'app-setup')
    $root = $c.root; $tmp = Join-Path $root '.setup'; $src = Join-Path $tmp 'source'
    [void][IO.Directory]::CreateDirectory($tmp)
    (Get-Item -LiteralPath $tmp -Force).Attributes = 'Directory, Hidden'
    # One setup at a time in a folder. The program that moves the files inherits this lock, and Windows opens it when both have ended.
    for ($i = 0; !$lock; $i++) {
      try { $lock = [IO.FileStream]::new((Join-Path $tmp 'lock'), 'OpenOrCreate', 'ReadWrite', 'Inheritable', 8, 'DeleteOnClose') }
      catch {
        $x = $_.Exception; while ($x.InnerException) { $x = $x.InnerException }
        if ($x.HResult -ne -2147024864) { throw }
        if ($i -eq 4) { Say @{ e = 'step'; text = 'Waiting for another setup to finish' } }
        if ($i -ge 100) { Stop-Here 'FinalCommand is already being set up in another window.' 'Please wait until that one is done.' }
        Start-Sleep -Milliseconds 250
        if ($c.stop) { return }
      }
    }
    # An update that was cut off is taken back while its own tools are still here.
    if ((Test-Path -LiteralPath (Join-Path $tmp 'swap.json')) -and (Test-Path -LiteralPath (Join-Path $tmp 'node.exe')) -and (Test-Path -LiteralPath (Join-Path $src 'setup\install.cjs'))) {
      Say @{ e = 'step'; text = 'Putting the version from before back' }
      $i = [Diagnostics.ProcessStartInfo]::new((Join-Path $tmp 'node.exe'), '"' + (Join-Path $src 'setup\install.cjs') + '"')
      $i.UseShellExecute = $false; $i.CreateNoWindow = $true; $i.WorkingDirectory = $tmp
      $i.EnvironmentVariables.Remove('NODE_OPTIONS'); $i.EnvironmentVariables['FC_SETUP'] = (@{ undo = $true; root = $root } | ConvertTo-Json -Compress)
      $p = [Diagnostics.Process]::Start($i); $p.WaitForExit()
    }
    # The app itself always comes fresh, so the same line also brings updates.
    foreach ($d in $src, "$src.zip", (Join-Path $tmp 'open')) { if (Test-Path -LiteralPath $d) { Remove-Item -LiteralPath $d -Recurse -Force } }
    Get-Piece "https://codeload.github.com/$($c.repo)/zip/refs/heads/$($c.branch)" "$src.zip" 'Getting the app' ''
    if ($c.stop) { return }
    # The package ends with the number of the change on GitHub that it was made from.
    $z = [IO.File]::OpenRead("$src.zip"); try { $b = [byte[]]::new(40); [void]$z.Seek(-40, 'End'); [void]$z.Read($b, 0, 40) } finally { $z.Close() }
    $commit = [Text.Encoding]::ASCII.GetString($b)
    [IO.Compression.ZipFile]::ExtractToDirectory("$src.zip", (Join-Path $tmp 'open'))
    Move-Item -LiteralPath (Get-ChildItem -LiteralPath (Join-Path $tmp 'open') -Directory)[0].FullName -Destination $src
    Get-Piece $c.nodeUrl (Join-Path $tmp 'node.exe') 'Getting the setup tools' $c.nodeSum
    if ($c.stop) { return }

    $i = [Diagnostics.ProcessStartInfo]::new((Join-Path $tmp 'node.exe'), '--use-system-ca "' + (Join-Path $src 'setup\install.cjs') + '"')
    $i.UseShellExecute = $false; $i.CreateNoWindow = $true; $i.WorkingDirectory = $tmp
    $i.RedirectStandardOutput = $i.RedirectStandardInput = $i.RedirectStandardError = $true
    $i.StandardOutputEncoding = $i.StandardErrorEncoding = [Text.UTF8Encoding]::new($false)
    $i.EnvironmentVariables.Remove('NODE_OPTIONS'); $i.EnvironmentVariables.Remove('ELECTRON_RUN_AS_NODE')
    $gate = [Net.WebRequest]::GetSystemWebProxy().GetProxy('https://github.com/')
    $proxy = $gate -and $gate.Host -ne 'github.com'
    if ($proxy) { $i.EnvironmentVariables['NODE_USE_ENV_PROXY'] = '1'; $i.EnvironmentVariables['HTTPS_PROXY'] = $gate.AbsoluteUri; $i.EnvironmentVariables['NO_PROXY'] = 'localhost,127.0.0.1' }
    $i.EnvironmentVariables['FC_SETUP'] = (@{ root = $root; cards = $c.cards; mirror = $c.mirror; proxy = [bool]$proxy; update = $c.update; branch = $c.branch; commit = $commit } | ConvertTo-Json -Compress)
    $p = $c.process = [Diagnostics.Process]::Start($i)
    $err = $p.StandardError.ReadToEndAsync(); $told = $false; $missed = @()
    while ($null -ne ($line = $p.StandardOutput.ReadLine())) {
      try { $o = $line | ConvertFrom-Json } catch { continue }
      if ($o.e -eq 'problem') { $told = $true; $c.last = $false }
      if ($o.e -eq 'last') { $c.last = $true }
      if ($o.e -eq 'done') { $missed = @($o.missed) } else { $c.queue.Enqueue($o) }
    }
    $p.WaitForExit()
    $c.last = $false
    if ($c.stop) { return }
    if ($p.ExitCode) {
      if (!$told) { Say @{ e = 'problem'; why = 'The setup was stopped from outside.'; help = 'An antivirus program may have done that. Allow the FinalCommand folder there, then try again.'; detail = $err.Result } }
      return
    }
    # A shortcut in the start menu and on the desktop, and an entry under "Installed apps".
    $exe = Join-Path $root 'FinalCommand.exe'
    if ($c.links) {
      $sh = New-Object -ComObject WScript.Shell
      foreach ($d in [Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Desktop')) {
        try {
          # A shortcut that the person removed stays away.
          if ($c.update -and !(Test-Path -LiteralPath (Join-Path $d 'FinalCommand.lnk'))) { continue }
          $l = $sh.CreateShortcut((Join-Path $d 'FinalCommand.lnk'))
          $l.TargetPath = $exe; $l.WorkingDirectory = $root; $l.IconLocation = (Join-Path $root 'app\mark.ico'); $l.Description = 'AI on your own PC'; $l.Save()
        } catch { Say @{ e = 'file'; part = 'Setup'; name = 'Shortcut'; host = ''; size = 0; note = 'not made: ' + $_.Exception.Message } }
      }
      $k = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\FinalCommand'
      [void](New-Item -Path $k -Force)
      $set = @{ DisplayName = 'FinalCommand'; DisplayIcon = (Join-Path $root 'app\mark.ico'); InstallLocation = $root; Publisher = 'FinalCommand'; DisplayVersion = $(try { (Get-Content -Raw -LiteralPath (Join-Path $root 'app\version.json') | ConvertFrom-Json).version } catch { '1' })
        UninstallString = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + (Join-Path $root 'setup\uninstall.ps1') + '"' }
      foreach ($n in $set.Keys) { [void](New-ItemProperty -Path $k -Name $n -Value $set[$n] -Force) }
      foreach ($n in 'NoModify', 'NoRepair') { [void](New-ItemProperty -Path $k -Name $n -Value 1 -PropertyType DWord -Force) }
    }
    $lock.Close()
    Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
    Say @{ e = 'done'; missed = ($missed -join ' and ') }
  } catch {
    $x = $_.Exception; while ($x.InnerException) { $x = $x.InnerException }
    $w = $x.Message.Split('|')
    if ($w.Count -eq 2) { Say @{ e = 'problem'; why = $w[0]; help = $w[1]; detail = '' } }
    else { Say @{ e = 'problem'; why = 'Something unexpected stopped the setup.'; help = 'Please try again. It goes on where it stopped.'; detail = "$($x.Message) $($_.InvocationInfo.PositionMessage)" } }
  } finally { if ($lock) { $lock.Dispose() } }
}

# ---- Where it can go ----
function Get-Size($n) { if ($n -ge 1e12) { '{0:0.0} TB' -f ($n / 1e12) } elseif ($n -ge 995e6) { '{0:0.0} GB' -f ($n / 1e9) } else { '{0} MB' -f [Math]::Max(1, [Math]::Round($n / 1e6)) } }
# What a problem report says. Folders and names are taken out, and the person sees the text before it is sent.
function Get-Report($detail) {
  # A name can hold an apostrophe, so a path in quotes goes as a whole first, up to the quote that ends it.
  $t = "$detail" -replace '(?i)file:/+', '' -replace '(?im)(["''])(?:[a-z]:[\\/]|\\\\)[^\r\n]*?\1(?=\s+->|[ ,.;:)]*\r?$)', '$1<path>$1' -replace '(?i)(?:\b[a-z]:[\\/]|\\\\[\w?.])(?:[^\r\n"''<>|]|(?<=\w)''(?=\w))*?(?=(?::\d+){1,2}\)?(?:\s|$)|["<>|\r\n]|(?<!\w)''|''(?!\w)|$)', '<path>' -replace '\?[\w%.~-]+=[^\s"'']+', ''
  foreach ($n in (@($env:USERNAME, $env:COMPUTERNAME, (Split-Path "$env:USERPROFILE" -Leaf)) | Where-Object { "$_".Length -gt 2 } | Select-Object -Unique)) { $t = $t -replace ('(?i)(?<!\w)' + [regex]::Escape($n) + '(?!\w)'), '<name>' }
  $t = $t.Substring(0, [Math]::Min(3000, $t.Length)).Trim()
  "What happened:`n`n`nWindows: $([Environment]::OSVersion.Version)`nPowerShell: $($PSVersionTable.PSVersion)`nMode: $(if ($env:FC_UPDATE) { 'update' } else { 'setup' })`n`n$t"
}
function Get-Time($s) { if ($s -lt 50) { 'less than a minute left' } elseif ($s -lt 5400) { $m = [Math]::Max(1, [Math]::Round($s / 60)); "about $m minute$(if ($m -ne 1) { 's' }) left" } else { "about $([Math]::Round($s / 3600)) hours left" } }
# A setup that did not finish, or what a person kept when the app was removed: chats, or only the projects.
function Test-Begun($d) {
  (Test-Path -LiteralPath (Join-Path $d '.setup')) -or (Test-Path -LiteralPath (Join-Path $d 'data\harness\storages')) -or
    ((Test-Path -LiteralPath (Join-Path $d 'workspace\Projects')) -and !(Get-ChildItem -LiteralPath $d -Force | Where-Object Name -notin 'workspace', 'backups'))
}
# A folder that belongs to something else is never touched.
function Find-Place($base) {
  $all = @($base) + @(2..49 | ForEach-Object { "$base $_" })
  # Where the app is right now comes before a folder with data of an earlier one.
  foreach ($d in $all) { if ((Test-Path -LiteralPath (Join-Path $d 'setup\installed.json')) -and !(Test-Path -LiteralPath (Join-Path $d '.git'))) { return $d } }
  foreach ($d in $all) {
    if (!(Test-Path -LiteralPath $d)) { return $d }
    if (Test-Path -LiteralPath (Join-Path $d '.git')) { continue }
    if ((Test-Begun $d) -or !(Get-ChildItem -LiteralPath $d -Force | Select-Object -First 1)) { return $d }
  }
}
$home1 = $env:SystemDrive + '\'
$places = @([IO.DriveInfo]::GetDrives() | Where-Object { $_.IsReady -and $_.DriveType -in 'Fixed', 'Removable' } | ForEach-Object {
  $own = $_.Name -eq $home1
  $dir = Find-Place $(if ($own) { Join-Path $env:LOCALAPPDATA 'FinalCommand' } else { $_.Name + 'FinalCommand' })
  $label = if ($own) { 'This PC' } elseif ($_.VolumeLabel) { $_.VolumeLabel } else { 'Drive' }
  [pscustomobject]@{ dir = $dir; name = "$label ($($_.Name.Substring(0, 2)))"; free = $_.AvailableFreeSpace; own = $own; here = (Test-Path -LiteralPath (Join-Path $dir 'setup\installed.json')); begun = (Test-Begun $dir) }
})
if ($env:FC_FOLDER) { $places = @([pscustomobject]@{ dir = $env:FC_FOLDER; name = 'Your folder'; free = ([IO.DriveInfo]::new([IO.Path]::GetPathRoot($env:FC_FOLDER))).AvailableFreeSpace; own = ([IO.Path]::GetPathRoot($env:FC_FOLDER) -eq $home1); here = (Test-Path -LiteralPath (Join-Path $env:FC_FOLDER 'setup\installed.json')); begun = $false }) }
$pick = @($places | Where-Object here) + @($places | Where-Object begun) + @($places | Where-Object { $_.own -and $_.free -gt 9.5e9 }) + @($places | Sort-Object free -Descending) | Select-Object -First 1
$dot = '  ' + [char]0xB7 + '  '
$nvidia = [bool](Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | Where-Object Name -Match 'NVIDIA')
function New-Work($place) {
  # A drive that travels between PCs gets every engine, so it works on all of them.
  $c = [hashtable]::Synchronized(@{ root = $place.dir; repo = $repo; branch = $branch; nodeUrl = $nodeUrl; nodeSum = $nodeSum; mirror = $env:FC_MIRROR; links = !$env:FC_NOLINKS; update = [bool]$env:FC_UPDATE; stop = $false; last = $false; process = $null
    cards = $(if (!$place.own) { 'all' } elseif ($nvidia) { 'nvidia' } else { 'none' }); queue = [Collections.Concurrent.ConcurrentQueue[object]]::new() })
  $r = [runspacefactory]::CreateRunspace(); $r.ApartmentState = 'STA'; $r.Open()
  $c.shell = [powershell]::Create(); $c.shell.Runspace = $r
  [void]$c.shell.AddScript($work.ToString()).AddArgument($c)
  $c.run = $c.shell.BeginInvoke()
  $c
}
# The last few seconds of an update are always finished.
function Stop-Work($c) { if ($c -and !$c.last) { $c.stop = $true; if ($c.process -and !$c.process.HasExited) { try { $c.process.StandardInput.Close(); if (!$c.process.WaitForExit(1500)) { $c.process.Kill() } } catch {} } } }

if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') { Write-Host 'The rules of this PC do not allow setups from PowerShell. Ask the person who manages it. Nothing was changed.' -ForegroundColor Red; return }
if (![Environment]::Is64BitOperatingSystem -or [Environment]::OSVersion.Version.Build -lt 17763) { Write-Host 'FinalCommand needs 64 bit Windows 10 (version 1809) or newer. Nothing was changed.' -ForegroundColor Red; return }

# ---- Text only, for PCs that allow no window ----
function Start-Plain {
  Write-Host "`n  FinalCommand is being installed to $($pick.dir)`n"
  $c = New-Work $pick; $o = $null; $line = ''
  try {
    while ($true) {
      if (!$c.queue.TryDequeue([ref]$o)) { if ($c.run.IsCompleted -and $c.queue.IsEmpty) { return }; Start-Sleep -Milliseconds 80; continue }
      switch ($o.e) {
        'step' { Write-Host ("`r" + ' ' * 78 + "`r  " + $o.text) }
        'tick' { $n = "  {0,3:0}%  {1} of {2}  {3}/s" -f ($o.share * 100), (Get-Size $o.got), (Get-Size $o.total), (Get-Size $o.speed); if ($n -ne $line) { $line = $n; Write-Host ("`r" + $n.PadRight(78)) -NoNewline } }
        'problem' { Write-Host "`n`n  $($o.why)" -ForegroundColor Red; Write-Host "  $($o.help)"; if ($o.detail) { Write-Host "  $($o.detail)" -ForegroundColor DarkGray }; return }
        'done' { Write-Host "`n`n  FinalCommand is ready. You find it in the start menu.`n"; if ($o.missed) { Write-Host "  $($o.missed) could not be added because this PC or network blocks them. Everything else works.`n" }; return }
      }
    }
  } finally { Stop-Work $c }
}

# ---- The window ----
$xaml = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
  Title="FinalCommand setup" Width="780" Height="620" WindowStyle="None" AllowsTransparency="True" Background="Transparent" ResizeMode="CanMinimize"
  WindowStartupLocation="CenterScreen" FontFamily="Segoe UI Variable Text, Segoe UI" FontSize="13.5" Foreground="#ECECEE" UseLayoutRounding="True" TextOptions.TextFormattingMode="Display">
  <Window.Resources>
    <Style x:Key="plain" TargetType="Button">
      <Setter Property="Foreground" Value="#A9A9AE"/><Setter Property="Cursor" Value="Hand"/><Setter Property="Padding" Value="14,8"/><Setter Property="Background" Value="#00FFFFFF"/>
      <Setter Property="FocusVisualStyle" Value="{x:Null}"/>
      <Setter Property="Template"><Setter.Value><ControlTemplate TargetType="Button">
        <Border x:Name="b" CornerRadius="9" Background="{TemplateBinding Background}" BorderBrush="#00FFFFFF" BorderThickness="1"><Grid>
          <Border x:Name="h" CornerRadius="8" Background="#FFFFFF" Opacity="0"/><ContentPresenter Margin="{TemplateBinding Padding}" HorizontalAlignment="Center" VerticalAlignment="Center"/></Grid></Border>
        <ControlTemplate.Triggers>
          <Trigger Property="IsKeyboardFocused" Value="True"><Setter TargetName="b" Property="BorderBrush" Value="#80FFFFFF"/></Trigger>
          <Trigger Property="IsMouseOver" Value="True">
            <Trigger.EnterActions><BeginStoryboard><Storyboard><DoubleAnimation Storyboard.TargetName="h" Storyboard.TargetProperty="Opacity" To="0.09" Duration="0:0:0.16"/></Storyboard></BeginStoryboard></Trigger.EnterActions>
            <Trigger.ExitActions><BeginStoryboard><Storyboard><DoubleAnimation Storyboard.TargetName="h" Storyboard.TargetProperty="Opacity" To="0" Duration="0:0:0.24"/></Storyboard></BeginStoryboard></Trigger.ExitActions>
          </Trigger>
        </ControlTemplate.Triggers>
      </ControlTemplate></Setter.Value></Setter>
    </Style>
    <Style x:Key="main" TargetType="Button" BasedOn="{StaticResource plain}">
      <Setter Property="Background" Value="#F2F2F4"/><Setter Property="Foreground" Value="#161617"/><Setter Property="FontWeight" Value="SemiBold"/><Setter Property="Padding" Value="26,10"/>
      <Setter Property="Effect"><Setter.Value><DropShadowEffect Color="White" ShadowDepth="0" BlurRadius="22" Opacity="0.22"/></Setter.Value></Setter>
    </Style>
    <Style TargetType="ScrollBar"><Setter Property="Width" Value="6"/><Setter Property="MinWidth" Value="6"/><Setter Property="Template"><Setter.Value><ControlTemplate TargetType="ScrollBar">
      <Track x:Name="PART_Track" IsDirectionReversed="True"><Track.Thumb><Thumb><Thumb.Template><ControlTemplate TargetType="Thumb"><Border CornerRadius="3" Background="#3A3A3D"/></ControlTemplate></Thumb.Template></Thumb></Track.Thumb></Track>
    </ControlTemplate></Setter.Value></Setter></Style>
  </Window.Resources>
  <Border x:Name="frame" Margin="26" CornerRadius="16" Background="#161617" BorderBrush="#2C2C2F" BorderThickness="1">
    <Border.Effect><DropShadowEffect Color="Black" ShadowDepth="6" BlurRadius="26" Opacity="0.55"/></Border.Effect>
    <Grid ClipToBounds="True">
      <Ellipse x:Name="aura" Width="620" Height="620" Margin="0,-250,0,0" VerticalAlignment="Top" IsHitTestVisible="False" Opacity="0">
        <Ellipse.Fill><RadialGradientBrush><GradientStop Color="#1EFFFFFF" Offset="0"/><GradientStop Color="#0EFFFFFF" Offset="0.4"/><GradientStop Color="#00FFFFFF" Offset="1"/></RadialGradientBrush></Ellipse.Fill>
      </Ellipse>
      <StackPanel Orientation="Horizontal" HorizontalAlignment="Right" VerticalAlignment="Top" Margin="0,10,10,0">
        <Button x:Name="small" Style="{StaticResource plain}" Padding="11,9" AutomationProperties.Name="Minimize"><Path Data="M0,5 H10" Stroke="#A9A9AE" StrokeThickness="1.2" Width="10" Height="10"/></Button>
        <Button x:Name="close" Style="{StaticResource plain}" Padding="11,9" AutomationProperties.Name="Close"><Path Data="M0,0 L10,10 M10,0 L0,10" Stroke="#A9A9AE" StrokeThickness="1.2" Width="10" Height="10"/></Button>
      </StackPanel>
      <Grid Margin="44,42,44,26">
        <Grid.RowDefinitions><RowDefinition Height="Auto"/><RowDefinition Height="*"/></Grid.RowDefinitions>
        <StackPanel HorizontalAlignment="Center">
          <Viewbox Width="56" Height="56"><Canvas Width="512" Height="512">
            <Canvas x:Name="fill" Opacity="0">
              <Path Fill="#C9C9CC" Data="M56,44 H470 L390,155 H188 V228 H360 L275,339 H188 V470 H56 Z"/><Path Fill="#C9C9CC" Data="M464,222 V470 H268 Z"/><Path Fill="White" Data="M56,44 H232 L56,128 Z"/>
            </Canvas>
            <Path x:Name="line1" Stroke="#F2F2F4" StrokeThickness="9" StrokeDashArray="230" StrokeDashOffset="230" Data="M56,470 V44 H470 L390,155 H188 V228 H360 L275,339 H188 V470 Z"/>
            <Path x:Name="line2" Stroke="#F2F2F4" StrokeThickness="9" StrokeDashArray="90" StrokeDashOffset="90" Data="M268,470 L464,222 V470 Z"/>
          </Canvas></Viewbox>
          <TextBlock x:Name="title" Text="FinalCommand" FontSize="24" FontWeight="SemiBold" HorizontalAlignment="Center" Margin="0,16,0,0" Opacity="0" TextAlignment="Center"/>
          <TextBlock x:Name="under" Text="AI that runs on your own PC. Your chats stay here." Foreground="#97979C" HorizontalAlignment="Center" Margin="0,6,0,0" Opacity="0" TextAlignment="Center" TextWrapping="Wrap" MaxWidth="540" LineHeight="21"/>
        </StackPanel>

        <Grid x:Name="choose" Grid.Row="1" Margin="0,30,0,0" Opacity="0">
          <StackPanel>
            <TextBlock Text="Where should it go?" Foreground="#97979C" HorizontalAlignment="Center" Margin="0,0,0,12"/>
            <ScrollViewer MaxHeight="196" Width="452" VerticalScrollBarVisibility="Auto"><StackPanel x:Name="drives" Width="430" HorizontalAlignment="Center"/></ScrollViewer>
          </StackPanel>
          <StackPanel VerticalAlignment="Bottom" HorizontalAlignment="Center">
            <Button x:Name="go" Style="{StaticResource main}" Content="Install" MinWidth="170" IsDefault="True"/>
            <TextBlock x:Name="fine" Foreground="#77777C" FontSize="12" HorizontalAlignment="Center" Margin="0,13,0,0"/>
          </StackPanel>
        </Grid>

        <Grid x:Name="busy" Grid.Row="1" Margin="0,24,0,0" Opacity="0" Visibility="Collapsed">
          <Grid.RowDefinitions><RowDefinition x:Name="gap" Height="0.7*"/><RowDefinition Height="Auto"/><RowDefinition Height="Auto"/><RowDefinition Height="Auto"/><RowDefinition Height="*"/><RowDefinition Height="Auto"/></Grid.RowDefinitions>
          <Grid Grid.Row="1"><TextBlock x:Name="step" Text="Getting ready" FontSize="14.5" TextTrimming="CharacterEllipsis" Margin="0,0,60,0"/><TextBlock x:Name="percent" Text="" FontSize="14.5" FontWeight="SemiBold" HorizontalAlignment="Right"/></Grid>
          <Grid x:Name="track" Grid.Row="2" Height="4" Margin="0,12,0,11">
            <Border CornerRadius="2" Background="#2A2A2D"/>
            <Border x:Name="bar" CornerRadius="2" HorizontalAlignment="Left" Width="4">
              <Border.Background><LinearGradientBrush x:Name="shine" StartPoint="0,0" EndPoint="1,0"><GradientStop Color="#BDBDC2" Offset="0"/><GradientStop Color="#FFFFFF" Offset="1"/></LinearGradientBrush></Border.Background>
              <Border.Effect><DropShadowEffect x:Name="glow" Color="White" ShadowDepth="0" BlurRadius="14" Opacity="0.7"/></Border.Effect>
            </Border>
          </Grid>
          <Grid Grid.Row="3"><TextBlock x:Name="amount" Foreground="#97979C" FontSize="12.5" Visibility="Hidden"/><TextBlock x:Name="left" Foreground="#97979C" FontSize="12.5" HorizontalAlignment="Right"/></Grid>
          <Grid Grid.Row="4" Margin="0,16,0,8">
            <Border x:Name="log" CornerRadius="10" Background="#111112" BorderBrush="#262629" BorderThickness="1" Opacity="0" Visibility="Collapsed" Padding="4,6">
              <ListBox x:Name="rows" Background="Transparent" BorderThickness="0" FontFamily="Cascadia Mono, Consolas" FontSize="11.5" Foreground="#A9A9AE" ScrollViewer.HorizontalScrollBarVisibility="Disabled" VirtualizingPanel.IsVirtualizing="True" Focusable="False">
                <ListBox.ItemContainerStyle><Style TargetType="ListBoxItem"><Setter Property="Focusable" Value="False"/><Setter Property="HorizontalContentAlignment" Value="Stretch"/><Setter Property="Template"><Setter.Value><ControlTemplate TargetType="ListBoxItem"><ContentPresenter Margin="8,2"/></ControlTemplate></Setter.Value></Setter></Style></ListBox.ItemContainerStyle>
                <ListBox.ItemTemplate><DataTemplate><Grid><Grid.ColumnDefinitions><ColumnDefinition Width="*"/><ColumnDefinition Width="168"/><ColumnDefinition Width="66"/><ColumnDefinition Width="152"/></Grid.ColumnDefinitions>
                  <TextBlock Text="{Binding name}" Foreground="#DCDCE0" TextTrimming="CharacterEllipsis" Margin="0,0,10,0" ToolTip="{Binding name}"/><TextBlock Grid.Column="1" Text="{Binding site}" TextTrimming="CharacterEllipsis"/><TextBlock Grid.Column="2" Text="{Binding size}" TextAlignment="Right" Margin="0,0,14,0"/><TextBlock Grid.Column="3" Text="{Binding note}" Foreground="{Binding tone}" TextTrimming="CharacterEllipsis" ToolTip="{Binding note}"/></Grid></DataTemplate></ListBox.ItemTemplate>
              </ListBox>
            </Border>
          </Grid>
          <Grid Grid.Row="5"><Button x:Name="more" Style="{StaticResource plain}" Content="Show details" HorizontalAlignment="Left" Margin="-14,0,0,0"/><Button x:Name="stop" Style="{StaticResource plain}" Foreground="#E8646A" Content="Stop" HorizontalAlignment="Right" Margin="0,0,-14,0"/></Grid>
        </Grid>

        <StackPanel x:Name="end" Grid.Row="1" VerticalAlignment="Center" Margin="0,0,0,40" HorizontalAlignment="Center" Opacity="0" Visibility="Collapsed">
          <Button x:Name="open" Style="{StaticResource main}" MinWidth="190" Content="Open FinalCommand"/>
          <TextBlock x:Name="hint" Text="It is also in the start menu and on your desktop." Foreground="#77777C" FontSize="12" HorizontalAlignment="Center" Margin="0,13,0,0"/>
        </StackPanel>

        <Grid x:Name="bad" Grid.Row="1" Margin="0,24,0,0" Opacity="0" Visibility="Collapsed">
          <Grid.RowDefinitions><RowDefinition Height="Auto"/><RowDefinition Height="*"/><RowDefinition Height="Auto"/></Grid.RowDefinitions>
          <StackPanel><TextBlock x:Name="why" Foreground="#E8646A" FontSize="16" FontWeight="SemiBold" TextWrapping="Wrap" TextAlignment="Center"/><TextBlock x:Name="help" Foreground="#C6C6CA" TextWrapping="Wrap" TextAlignment="Center" Margin="0,10,0,0" LineHeight="21"/></StackPanel>
          <StackPanel Grid.Row="1" VerticalAlignment="Center"><Button x:Name="again" Style="{StaticResource main}" Content="Try again" MinWidth="170" HorizontalAlignment="Center"/><Button x:Name="quit" Style="{StaticResource plain}" Content="Close" HorizontalAlignment="Center" Margin="0,8,0,0"/></StackPanel>
          <Button x:Name="exact" Grid.Row="2" Style="{StaticResource plain}" Foreground="#77777C" FontSize="12" Content="Report this problem" HorizontalAlignment="Center" Visibility="Collapsed"/>
        </Grid>
      </Grid>
    </Grid>
  </Border>
</Window>
'@
function Start-Window {
  Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase, System.Windows.Forms
  $w = [Windows.Markup.XamlReader]::Parse($xaml)
  $s = @{ w = $w; c = $null; page = 'choose'; rows = [Collections.ObjectModel.ObservableCollection[object]]::new(); pick = $pick; share = 0.0; glow = 0 }
  foreach ($n in [regex]::Matches($xaml, 'x:Name="(\w+)"')) { $s[$n.Groups[1].Value + '_'] = $w.FindName($n.Groups[1].Value) }
  $brush = { param($h) $b = [Windows.Media.BrushConverter]::new().ConvertFromString($h); $b.Freeze(); $b }
  $dim = & $brush '#6E6E73'; $mid = & $brush '#A9A9AE'; $good = & $brush '#8FD6A8'; $red = & $brush '#E8646A'
  $calm = ![Windows.SystemParameters]::ClientAreaAnimation
  $ease = [Windows.Media.Animation.CubicEase]::new(); $ease.EasingMode = 'EaseOut'
  function Move-It($o, $what, $to, $ms, $wait = 0, $from = $null) {
    $a = [Windows.Media.Animation.DoubleAnimation]::new(); $a.To = $to; if ($null -ne $from) { $a.From = $from }
    $a.Duration = [TimeSpan]::FromMilliseconds($(if ($calm) { 1 } else { $ms })); $a.BeginTime = [TimeSpan]::FromMilliseconds($(if ($calm) { 0 } else { $wait })); $a.EasingFunction = $ease
    $o.BeginAnimation($what, $a)
  }
  $fade = [Windows.UIElement]::OpacityProperty
  function Show-Page($name) {
    foreach ($p in 'choose', 'busy', 'end', 'bad') {
      $e = $s[$p + '_']
      if ($p -eq $name) {
        $e.Visibility = 'Visible'; Move-It $e $fade 1 420 90 0
        $e.RenderTransform = [Windows.Media.TranslateTransform]::new(); Move-It $e.RenderTransform ([Windows.Media.TranslateTransform]::YProperty) 0 520 90 14
      } elseif ($e.Visibility -eq 'Visible') { $e.Visibility = 'Collapsed' }
    }
    $s.page = $name
  }
  function Set-Share($x) {
    if ($x -lt $s.share) { return }
    $s.share = $x; Move-It $s.bar_ ([Windows.FrameworkElement]::WidthProperty) ([Math]::Max(4, $s.track_.ActualWidth * $x)) 420
    $s.percent_.Text = '{0:0}%' -f [Math]::Floor($x * 100)
  }
  function Add-Drive($p) {
    $b = [Windows.Controls.Border]::new(); $b.CornerRadius = 10; $b.Padding = '16,11'; $b.Margin = '0,0,0,8'; $b.BorderThickness = 1; $b.Cursor = 'Hand'; $b.Tag = $p
    $g = [Windows.Controls.Grid]::new()
    $t = [Windows.Controls.TextBlock]::new(); $t.Text = $p.name; $f = [Windows.Controls.TextBlock]::new(); $f.HorizontalAlignment = 'Right'; $f.FontSize = 12.5
    $short = !$p.here -and $p.free -lt 8.5e9
    $f.Text = if ($p.here) { 'Installed here' } elseif ($p.begun) { 'Goes on here' } elseif ($short) { "$(Get-Size $p.free) free, too little" } else { "$(Get-Size $p.free) free" }
    $f.Foreground = if ($short) { $red } else { $mid }; if ($short) { $t.Foreground = $dim; $b.Cursor = 'Arrow' }
    [void]$g.Children.Add($t); [void]$g.Children.Add($f); $b.Child = $g; $b.ToolTip = $p.dir
    if (!$short) { $b.Add_MouseLeftButtonUp({ $s.pick = $this.Tag; Set-Pick }) }
    [void]$s.drives_.Children.Add($b)
  }
  function Set-Pick {
    foreach ($b in $s.drives_.Children) {
      $on = $b.Tag -eq $s.pick
      $b.Background = & $brush $(if ($on) { '#232326' } else { '#1B1B1D' }); $b.BorderBrush = & $brush $(if ($on) { '#8A8A90' } else { '#2A2A2D' })
      if ($on) { $e = [Windows.Media.Effects.DropShadowEffect]::new(); $e.Color = 'White'; $e.ShadowDepth = 0; $e.BlurRadius = 16; $e.Opacity = 0; $b.Effect = $e; Move-It $e ([Windows.Media.Effects.DropShadowEffect]::OpacityProperty) 0.22 300 } else { $b.Effect = $null }
    }
    $s.go_.Content = if ($s.pick.here) { 'Update or repair' } elseif ($s.pick.begun) { 'Continue' } else { 'Install' }
    $all = !$s.pick.own -or $nvidia
    $s.fine_.Text = if ($s.pick.here) { 'Your chats, projects and models stay as they are.' } else { "$(if ($all) { '2.8' } else { '2.0' }) GB to download." }
  }
  function Start-It {
    $s.share = 0; $s.bar_.BeginAnimation([Windows.FrameworkElement]::WidthProperty, $null); $s.bar_.Width = 4; $s.percent_.Text = ''; $s.amount_.Text = ''; $s.left_.Text = ''; $s.step_.Text = 'Getting ready'
    $s.title_.Text = 'FinalCommand'; $s.under_.Text = if ($env:FC_UPDATE) { 'You can keep working. FinalCommand restarts for a moment at the end.' } else { 'You can keep using your PC. The setup goes on in this window.' }
    $s.stop_.Visibility = 'Visible'
    Show-Page 'busy'; $s.c = New-Work $s.pick
  }
  function Read-News($o) {
    switch ($o.e) {
      'step' { $s.step_.Text = $o.text; Move-It $s.step_ $fade 1 260 0 0.25 }
      'early' { $s.amount_.Text = "$(Get-Size $o.got)$(if ($o.total) { " of $(Get-Size $o.total)" })$dot$(Get-Size $o.speed)/s" }
      'last' { $s.stop_.Visibility = 'Hidden'; $s.left_.Text = '' }
      'offline' { $s.step_.Text = 'Waiting for the internet connection'; $s.left_.Text = 'It goes on by itself' }
      'plan' { $s.amount_.Text = '' }
      'tick' {
        Set-Share ([double]$o.share)
        $s.amount_.Text = "$(Get-Size $o.got) of $(Get-Size $o.total)" + $(if ($o.speed -gt 1e4) { "$dot$(Get-Size $o.speed)/s" })
        $s.left_.Text = if ($o.offline) { 'Waiting for the internet connection. It goes on by itself.' } elseif ($o.left -gt 0) { Get-Time $o.left } else { '' }
        $s.w.TaskbarItemInfo.ProgressValue = [double]$o.share
      }
      'file' {
        $s.rows.Add([pscustomobject]@{ name = $o.name; site = $o.host; size = $(if ($o.size) { Get-Size $o.size }); note = $o.note; tone = $(if ($o.note -match '^(?:failed|not made)') { $red } else { $good }) })
        $s.scroll = $true
      }
      'problem' {
        $s.title_.Text = if ($o.back) { 'Your version is still here' } elseif ($env:FC_UPDATE) { 'The update could not finish' } else { 'The setup could not finish' }
        $s.under_.Text = if ($o.back) { 'Nothing was changed. Your chats, projects and models are as they were.' } else { 'What is already here is kept.' }
        $s.back = [bool]$o.back; $s.again_.Content, $s.quit_.Content = if ($o.back) { 'Open FinalCommand', 'Try again' } else { 'Try again', 'Close' }; $s.why_.Text = $o.why; $s.help_.Text = $o.help
        $s.detail = "$($o.why)`r`n$($o.detail)"; $s.exact_.Content = 'Report this problem'; $s.exact_.Visibility = 'Visible'; $s.w.TaskbarItemInfo.ProgressState = 'Error'; Show-Page 'bad'
      }
      'done' {
        Set-Share 1; $s.title_.Text = 'FinalCommand is ready'; $s.under_.Text = if ($o.missed) { "$($o.missed) could not be added because this PC or network blocks them. Everything else works." } else { 'It helps you choose a model for this PC when it opens.' }; $s.w.TaskbarItemInfo.ProgressState = 'None'
        if ($env:FC_NOLINKS -or $env:FC_UPDATE) { $s.hint_.Text = '' }
        if ($env:FC_UPDATE) { $s.title_.Text = 'FinalCommand is up to date'; if (!$o.missed) { $s.under_.Text = 'It opens by itself.' }; $s.leave = [DateTime]::Now.AddSeconds(1.8) }
        Show-Page 'end'; Move-It $s.aura_ $fade 1 900; [void]$s.w.Activate()
      }
    }
  }
  $s.rows_.ItemsSource = $s.rows
  $w.TaskbarItemInfo = [Windows.Shell.TaskbarItemInfo]::new()
  foreach ($p in $places) { Add-Drive $p }
  Set-Pick
  $s.frame_.Add_MouseLeftButtonDown({ if ($_.OriginalSource -isnot [Windows.Controls.TextBlock] -or $_.GetPosition($s.frame_).Y -lt 60) { try { $s.w.DragMove() } catch {} } })
  $s.small_.Add_Click({ $s.w.WindowState = 'Minimized' })
  $s.close_.Add_Click({ $s.w.Close() }); $s.quit_.Add_Click({ if ($s.back) { & $s.retry } else { $s.w.Close() } })
  $s.go_.Add_Click({ $s.w.TaskbarItemInfo.ProgressState = 'Normal'; Start-It })
  $s.retry = { Stop-Work $s.c; $s.w.TaskbarItemInfo.ProgressState = 'Normal'; Start-It }
  $s.again_.Add_Click({ if ($s.back) { & $s.start } else { & $s.retry } })
  $s.exact_.Add_Click({
    $text = Get-Report $s.detail
    try { [Windows.Clipboard]::SetText($text) } catch {}
    $s.exact_.Content = 'The details are copied'
    if (!$env:FC_NOLINKS) { try { Start-Process ('https://github.com/' + $repo + '/issues/new?title=' + [Uri]::EscapeDataString($s.title_.Text) + '&body=' + [Uri]::EscapeDataString($text)); $s.exact_.Content = 'Opened in your browser' } catch {} }
  })
  $s.stop_.Add_Click({ Stop-Work $s.c; $s.w.Close() })
  $s.start = { foreach ($n in 'FC_UPDATE', 'FC_FOLDER', 'FC_BRANCH') { Remove-Item "env:$n" -ErrorAction SilentlyContinue }; Start-Process -FilePath (Join-Path $s.pick.dir 'FinalCommand.exe') -WorkingDirectory $s.pick.dir; $s.w.Close() }
  $s.open_.Add_Click({ & $s.start })
  $s.more_.Add_Click({
    $on = $s.log_.Visibility -ne 'Visible'
    $s.amount_.Visibility = if ($on) { 'Visible' } else { 'Hidden' }
    $s.gap_.Height = if ($on) { [Windows.GridLength]::new(0) } else { [Windows.GridLength]::new(0.7, 'Star') }
    $s.log_.Visibility = if ($on) { 'Visible' } else { 'Collapsed' }; if ($on) { Move-It $s.log_ $fade 1 320 0 0 }; $s.more_.Content = if ($on) { 'Hide details' } else { 'Show details' }; $s.scroll = $true
  })
  $w.Add_Loaded({
    $d = [Windows.Shapes.Shape]::StrokeDashOffsetProperty
    Move-It $s.line1_ $d 0 900; Move-It $s.line2_ $d 0 620 240; Move-It $s.fill_ $fade 1 560 620; Move-It $s.line1_ $fade 0 460 900; Move-It $s.line2_ $fade 0 460 900
    Move-It $s.aura_ $fade 0.85 1400 200; Move-It $s.title_ $fade 1 520 520; Move-It $s.under_ $fade 1 520 640
    $s.choose_.RenderTransform = [Windows.Media.TranslateTransform]::new(0, 16); Move-It $s.choose_ $fade 1 560 760; Move-It $s.choose_.RenderTransform ([Windows.Media.TranslateTransform]::YProperty) 0 640 760
    [void]$s.go_.Focus()
    if ($env:FC_UPDATE) { $s.w.TaskbarItemInfo.ProgressState = 'Normal'; Start-It }
  })
  $w.Add_Closing({ Stop-Work $s.c })
  $t = [Windows.Threading.DispatcherTimer]::new(); $t.Interval = [TimeSpan]::FromMilliseconds(60)
  $t.Add_Tick({
    try {
      $o = $null
      if ($s.c) {
        for ($i = 0; $i -lt 60 -and $s.c.queue.TryDequeue([ref]$o); $i++) { Read-News $o }
        if ($s.scroll -and $s.rows.Count -and $s.log_.Visibility -eq 'Visible') { $s.scroll = $false; $s.rows_.ScrollIntoView($s.rows[$s.rows.Count - 1]) }
      }
      if ($s.leave -and [DateTime]::Now -gt $s.leave) { $s.leave = $null; & $s.start }
      #hook
    } catch { $s.oops = $_ }
  })
  $t.Start()
  Write-Host 'The setup window is open. You can leave this one in the background.'
  [void]$w.ShowDialog()
  $t.Stop(); Stop-Work $s.c
}
if ($env:FC_PLAIN) { Start-Plain; return }
try { Start-Window } catch {
  Write-Host 'This PC does not show the setup window, so it goes on here.' -ForegroundColor DarkGray
  Start-Plain
}
}
