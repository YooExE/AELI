param(
  [Parameter(Mandatory = $true)][string]$Target,
  [switch]$Focus
)
$ErrorActionPreference = 'SilentlyContinue'
$q = $Target.Trim()
$key = $q.ToLower() -replace '[\s_-]', ''

function Out-Result($obj) { $obj | ConvertTo-Json -Compress; exit 0 }
function Out-Fail($msg) { @{ ok = $false; summary = $msg } | ConvertTo-Json -Compress; exit 1 }

# 1) Bring a running window to the front if the process is already open.
$running = Get-Process | Where-Object {
  $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -ne '' -and
  ((($_.ProcessName.ToLower() -replace '[\s_-]', '') -like "*$key*") -or
   ($_.MainWindowTitle.ToLower() -like "*$q*"))
} | Select-Object -First 1

if ($running) {
  if ($Focus) {
    $sig = '[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);'
    try {
      $t = Add-Type -MemberDefinition $sig -Name 'FocusHelper' -Namespace 'Aeli' -PassThru -ErrorAction Stop
      [void]$t::SetForegroundWindow($running.MainWindowHandle)
    } catch {
      $ws = New-Object -ComObject WScript.Shell
      [void]$ws.AppActivate($running.Id)
    }
    Out-Result @{ ok = $true; summary = "Brought $($running.ProcessName) to the front."; data = @{ process = $running.ProcessName } }
  } else {
    Out-Result @{ ok = $true; summary = "$($running.ProcessName) is already open."; data = @{ pid = $running.Id; process = $running.ProcessName; alreadyOpen = $true } }
  }
}

if ($Focus) { Out-Fail "No running window matches '$Target'." }

# 2) Known application aliases.
$aliases = @{
  'vscode' = 'code'; 'vscodeinsiders' = 'code-insiders'; 'chrome' = 'chrome';
  'googlechrome' = 'chrome'; 'edge' = 'msedge'; 'microsoftedge' = 'msedge';
  'firefox' = 'firefox'; 'opera' = 'opera'; 'operagx' = 'opera';
  'notepad' = 'notepad'; 'calculator' = 'calc'; 'paint' = 'mspaint';
  'cmd' = 'cmd'; 'terminal' = 'wt'; 'windowsterminal' = 'wt';
  'powershell' = 'powershell'; 'explorer' = 'explorer'; 'files' = 'explorer';
  'spotify' = 'spotify'; 'discord' = 'discord'; 'whatsapp' = 'whatsapp';
  'telegram' = 'telegram'; 'slack' = 'slack'; 'obs' = 'obs64';
  'word' = 'winword'; 'excel' = 'excel'; 'powerpoint' = 'powerpnt';
  'settings' = 'ms-settings:'; 'store' = 'ms-windows-store:';
  'taskmanager' = 'taskmgr'; 'snipping' = 'ms-screenclip:';
  'controlpanel' = 'control'; 'androidstudio' = 'studio64'; 'pycharm' = 'pycharm64';
  'intellij' = 'idea64'; 'gitbash' = 'git-bash'; 'wsl' = 'wsl'
}
$alias = $aliases[$key]

# 3) Start Menu shortcuts (classic Win32 and UWP).
$roots = @(
  "$env:ProgramData\Microsoft\Windows\Start Menu\Programs",
  "$env:APPDATA\Microsoft\Windows\Start Menu\Programs"
)
$shortcut = Get-ChildItem -Path $roots -Recurse -Include '*.lnk' -ErrorAction SilentlyContinue |
  Where-Object { (($_.BaseName.ToLower() -replace '[\s_-]', '') -like "*$key*") } |
  Sort-Object { $_.BaseName.Length } | Select-Object -First 1

if ($shortcut) {
  Start-Process -FilePath $shortcut.FullName
  Out-Result @{ ok = $true; summary = "Opened $($shortcut.BaseName)."; data = @{ shortcut = $shortcut.FullName } }
}

$uwp = Get-StartApps | Where-Object { (($_.Name.ToLower() -replace '[\s_-]', '') -like "*$key*") } | Select-Object -First 1
if ($uwp) {
  Start-Process "shell:AppsFolder\$($uwp.AppID)"
  Out-Result @{ ok = $true; summary = "Opened $($uwp.Name)."; data = @{ appId = $uwp.AppID } }
}

# 4) Command on PATH, then the alias.
$cmd = Get-Command -Name ($(if ($alias) { $alias } else { $q })) -ErrorAction SilentlyContinue
if ($cmd) {
  if ($cmd.CommandType -eq 'Application') {
    Start-Process -FilePath $cmd.Source
    Out-Result @{ ok = $true; summary = "Started $($cmd.Name)."; data = @{ path = $cmd.Source } }
  }
}
if ($alias -and $alias.EndsWith(':') -and -not $shortcut -and -not $uwp) {
  Start-Process $alias
  Out-Result @{ ok = $true; summary = "Opened $alias"; data = @{ uri = $alias } }
}

# 5) Direct path on disk.
if (Test-Path -LiteralPath $q) { Start-Process -FilePath $q; Out-Result @{ ok = $true; summary = "Opened $q."; data = @{ path = $q } } }

Out-Fail "I could not find an application called '$Target' on this laptop."
