# Removes FinalCommand from this PC. Chats, backups, settings and models stay unless the person asks to remove them too.
# Folders with own projects (workspace) are never removed.
param([string]$root = (Split-Path $PSScriptRoot -Parent), [string]$answer = '')
$ErrorActionPreference = 'Stop'
# A question or a message in the look of the app. The answer is the number of the button, 0 is the first one or a closed window.
function Ask($title, $text, $buttons = @('OK'), [switch]$red) {
  Add-Type -AssemblyName PresentationFramework
  $w = [Windows.Markup.XamlReader]::Parse(@'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" Title="FinalCommand" Width="520" SizeToContent="Height"
  WindowStyle="None" AllowsTransparency="True" Background="Transparent" ResizeMode="NoResize" WindowStartupLocation="CenterScreen" Topmost="True" FontFamily="Segoe UI Variable Text, Segoe UI" FontSize="14" Foreground="#F1F1F3" UseLayoutRounding="True">
  <Window.Resources><Style TargetType="Button"><Setter Property="Cursor" Value="Hand"/><Setter Property="Margin" Value="8,0,0,0"/><Setter Property="FontSize" Value="13"/><Setter Property="Background" Value="#303031"/><Setter Property="Foreground" Value="#F1F1F3"/>
    <Setter Property="FocusVisualStyle" Value="{x:Null}"/><Setter Property="Template"><Setter.Value><ControlTemplate TargetType="Button"><Border x:Name="b" CornerRadius="11" Padding="16,9" Background="{TemplateBinding Background}" BorderThickness="1" BorderBrush="#00FFFFFF"><ContentPresenter/></Border>
    <ControlTemplate.Triggers><Trigger Property="IsMouseOver" Value="True"><Setter TargetName="b" Property="Opacity" Value="0.86"/></Trigger><Trigger Property="IsKeyboardFocused" Value="True"><Setter TargetName="b" Property="BorderBrush" Value="#80FFFFFF"/></Trigger></ControlTemplate.Triggers></ControlTemplate></Setter.Value></Setter></Style></Window.Resources>
  <Border Margin="24" CornerRadius="16" Background="#161617" BorderBrush="#2F2F30" BorderThickness="1"><Border.Effect><DropShadowEffect Color="Black" ShadowDepth="4" BlurRadius="24" Opacity="0.5"/></Border.Effect>
    <StackPanel Margin="25,22,25,20"><TextBlock x:Name="head" FontSize="18" FontWeight="SemiBold" TextWrapping="Wrap"/><TextBlock x:Name="body" Foreground="#BBBBBB" TextWrapping="Wrap" LineHeight="22" Margin="0,9,0,20"/><StackPanel x:Name="row" Orientation="Horizontal" HorizontalAlignment="Right"/></StackPanel>
  </Border>
</Window>
'@)
  $w.FindName('head').Text = $title; $w.FindName('body').Text = $text; $w.Tag = 0
  for ($i = 0; $i -lt $buttons.Count; $i++) {
    $b = [Windows.Controls.Button]::new(); $b.Content = $buttons[$i]; $b.Tag = $i
    $last = $i -eq $buttons.Count - 1
    if ($last -and $red) { $b.Background = '#33E8646A'; $b.Foreground = '#F08A8F' } elseif ($last) { $b.Background = '#F1F1F3'; $b.Foreground = '#161617' }
    if ($i -eq 0) { $b.IsCancel = $true; $b.IsDefault = $true; [void]$b.Focus() }
    $b.Add_Click({ $o = [Windows.Window]::GetWindow($this); $o.Tag = $this.Tag; $o.Close() })
    [void]$w.FindName('row').Children.Add($b)
  }
  $w.Add_MouseLeftButtonDown({ try { $this.DragMove() } catch {} })
  [void]$w.ShowDialog()
  [int]$w.Tag
}
$root = [IO.Path]::GetFullPath($root).TrimEnd('\')
# Only a folder that the setup made is touched, and never a copy that someone works on.
if (!(Test-Path -LiteralPath "$root\setup\installed.json") -or (Test-Path -LiteralPath "$root\.git") -or $root.Length -lt 6) {
  if (!$answer) { [void](Ask 'Nothing was removed' 'This folder was not made by the setup.') }
  return
}
if (!$answer -and !(Ask 'Remove FinalCommand from this PC?' 'Your projects stay where they are.' 'Cancel', 'Remove' -red)) { return }
$all = if ($answer) { $answer } elseif (Ask 'Also remove your chats, backups, settings and models?' 'This cannot be undone. Keep them if you may use FinalCommand again.' 'Keep them', 'Remove them too' -red) { 'Yes' } else { 'No' }
# A running copy would hold its own files.
$busy = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith("$root\", 'OrdinalIgnoreCase') })
if ($busy -and !$answer -and !(Ask 'FinalCommand is still open' 'Close it first, then go on. If you see no window of it, right-click its sign near the clock, often behind the small arrow, and choose "Quit FinalCommand".' 'Cancel', 'Go on')) { return }
$gone = @('app', 'docs', 'runtime', 'scripts', '.setup', 'FinalCommand.exe', 'START HERE.txt', 'README.md', 'LICENSE', '.gitignore', '.gitattributes')
# START HERE.txt lets people keep an earlier data folder as "data old" when they bring a backup back.
if ($all -eq 'Yes') { $gone += @('data', 'backups', 'models', 'logs') + @(Get-ChildItem -LiteralPath $root -Directory -Filter 'data old*' | ForEach-Object Name) }
$left = @()
foreach ($n in $gone + 'setup') {
  # Windows starts this script from 'setup', so it stays for a second try as long as something is left.
  if ($n -eq 'setup' -and $left) { continue }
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
  $k = 'HKCU:\Software\Classes\AppUserModelId\FinalCommand.Portable.Desktop'
  if ((Test-Path $k) -and (Get-ItemProperty $k).IconUri -eq "$root\app\mark.png") { Remove-Item $k -Recurse -Force }
  # Windows starts it after the sign-in when the person has asked for that. Another copy of the app may stand there instead.
  $k = 'HKCU:\Software\Microsoft\Windows\CurrentVersion'; $n = 'FinalCommand.Portable.Desktop'
  $entry = (Get-ItemProperty "$k\Run" -ErrorAction SilentlyContinue).$n
  if ($entry -and $entry.IndexOf("$root\FinalCommand.exe", [StringComparison]::OrdinalIgnoreCase) -ge 0) {
    foreach ($x in 'Run', 'Explorer\StartupApproved\Run') { Remove-ItemProperty -Path "$k\$x" -Name $n -ErrorAction SilentlyContinue }
  }
  if (!(Get-ChildItem -LiteralPath $root -Force)) { Remove-Item -LiteralPath $root -Force }
}
if ($answer) { "left: $($left -join ', ')" }
elseif ($left) { [void](Ask 'Some files are still in use' 'Restart the PC, then remove FinalCommand again.') }
else { [void](Ask 'FinalCommand was removed' 'Thank you for trying it.') }
