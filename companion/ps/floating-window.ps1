# AELI floating companion window.
#
# A small, always-on-top, draggable and resizable window with a tray icon,
# restore/minimize controls and global shortcuts. It holds no AELI state:
# every button and shortcut sends an event to the local companion, which
# forwards it through the already-paired WebSocket to the core.
#
# Started by companion/index.ts. It is never started with Windows unless the
# owner turns on "Start the companion with Windows" in Settings.
param(
  [Parameter(Mandatory = $true)][string]$EventUrl,
  [int]$AlwaysOnTop = 1,
  [string]$Shortcuts = 'toggle=Ctrl+Shift+Space;listen=Ctrl+Shift+A;capture=Ctrl+Shift+S',
  [switch]$SelfTest
)
$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$native = @"
using System;
using System.Runtime.InteropServices;
using System.Windows.Forms;
public static class AeliWin {
  [DllImport("user32.dll")] public static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);
  [DllImport("user32.dll")] public static extern bool UnregisterHotKey(IntPtr hWnd, int id);
  [DllImport("user32.dll")] public static extern bool ReleaseCapture();
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);
  public const int WM_NCLBUTTONDOWN = 0xA1;
  public const int HTCAPTION = 0x2;
}
public class AeliHotkeyForm : Form {
  public event Action<int> Hotkey;
  protected override void WndProc(ref Message m) {
    if (m.Msg == 0x0312) { var h = Hotkey; if (h != null) h(m.WParam.ToInt32()); }
    base.WndProc(ref m);
  }
}
"@
Add-Type -TypeDefinition $native -ReferencedAssemblies System.Windows.Forms, System.Drawing

function Convert-Shortcut([string]$text) {
  if (-not $text) { return $null }
  $mods = 0
  $vk = 0
  foreach ($part in ($text -split '\+')) {
    $p = $part.Trim().ToLowerInvariant()
    if ($p -eq 'ctrl' -or $p -eq 'control') { $mods = $mods -bor 2 }
    elseif ($p -eq 'shift') { $mods = $mods -bor 4 }
    elseif ($p -eq 'alt') { $mods = $mods -bor 1 }
    elseif ($p -eq 'win' -or $p -eq 'windows') { $mods = $mods -bor 8 }
    elseif ($p -eq 'space') { $vk = 0x20 }
    elseif ($p.Length -eq 1 -and $p -match '^[a-z0-9]$') { $vk = [int][char]$p.ToUpperInvariant()[0] }
    elseif ($p -match '^f([1-9]|1[0-2])$') { $vk = 0x70 + [int]$Matches[1] - 1 }
    else { return $null }
  }
  if ($vk -eq 0 -or $mods -eq 0) { return $null }
  return @{ mods = $mods; vk = $vk }
}

$map = @{}
foreach ($pair in ($Shortcuts -split ';')) {
  $kv = $pair -split '=', 2
  if ($kv.Count -eq 2) { $map[$kv[0].Trim()] = $kv[1].Trim() }
}

$script:registered = @{}

function Send-Event([string]$name) {
  try {
    $null = Invoke-WebRequest -UseBasicParsing -Uri ($EventUrl + '&name=' + $name) -TimeoutSec 3
    return $true
  } catch {
    return $false
  }
}

$form = New-Object AeliHotkeyForm
$form.Text = 'AELI'
$form.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::Sizable
$form.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
$form.MinimumSize = New-Object System.Drawing.Size(300, 118)
$form.Size = New-Object System.Drawing.Size(360, 136)
$form.BackColor = [System.Drawing.Color]::FromArgb(9, 13, 18)
$form.ForeColor = [System.Drawing.Color]::FromArgb(235, 245, 255)
$form.TopMost = ($AlwaysOnTop -eq 1)
$form.ShowInTaskbar = (-not $SelfTest.IsPresent)
$wa = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$form.Location = New-Object System.Drawing.Point(
  ([Math]::Max($wa.Left, $wa.Right - $form.Width - 24)),
  ([Math]::Max($wa.Top, $wa.Bottom - $form.Height - 24))
)

$titleFont = New-Object System.Drawing.Font('Segoe UI Semibold', 10)
$textFont = New-Object System.Drawing.Font('Segoe UI', 9)

$top = New-Object System.Windows.Forms.FlowLayoutPanel
$top.Dock = [System.Windows.Forms.DockStyle]::Top
$top.Height = 34
$top.WrapContents = $false
$top.Padding = New-Object System.Windows.Forms.Padding(10, 4, 6, 2)
$top.BackColor = $form.BackColor

$title = New-Object System.Windows.Forms.Label
$title.Text = 'AELI'
$title.Font = $titleFont
$title.ForeColor = [System.Drawing.Color]::FromArgb(235, 245, 255)
$title.AutoSize = $true
$title.Margin = New-Object System.Windows.Forms.Padding(0, 4, 10, 0)

$status = New-Object System.Windows.Forms.Label
$status.Text = 'Ready'
$status.Font = $textFont
$status.ForeColor = [System.Drawing.Color]::FromArgb(140, 160, 180)
$status.AutoSize = $false
$status.Width = 190
$status.Height = 22
$status.TextAlign = [System.Drawing.ContentAlignment]::MiddleLeft
$status.Margin = New-Object System.Windows.Forms.Padding(0, 2, 0, 0)

$btnMin = New-Object System.Windows.Forms.Button
$btnMin.Text = [char]0x2013
$btnMin.Width = 30
$btnMin.Height = 24
$btnMin.FlatStyle = [System.Windows.Forms.FlatStyle]::Flat
$btnMin.FlatAppearance.BorderSize = 0
$btnMin.BackColor = $form.BackColor
$btnMin.ForeColor = $form.ForeColor
$btnMin.TabStop = $false
$btnMin.Margin = New-Object System.Windows.Forms.Padding(0, 1, 0, 0)

$top.Controls.AddRange(@($title, $status, $btnMin))

$bottom = New-Object System.Windows.Forms.FlowLayoutPanel
$bottom.Dock = [System.Windows.Forms.DockStyle]::Fill
$bottom.WrapContents = $false
$bottom.Padding = New-Object System.Windows.Forms.Padding(10, 4, 10, 8)
$bottom.BackColor = $form.BackColor

function New-AeliButton([string]$text) {
  $b = New-Object System.Windows.Forms.Button
  $b.Text = $text
  $b.Width = 78
  $b.Height = 30
  $b.FlatStyle = [System.Windows.Forms.FlatStyle]::Flat
  $b.FlatAppearance.BorderColor = [System.Drawing.Color]::FromArgb(45, 58, 72)
  $b.FlatAppearance.BorderSize = 1
  $b.BackColor = [System.Drawing.Color]::FromArgb(16, 22, 30)
  $b.ForeColor = [System.Drawing.Color]::FromArgb(225, 238, 250)
  $b.Font = $textFont
  $b.Margin = New-Object System.Windows.Forms.Padding(0, 0, 6, 0)
  return $b
}

$btnMic = New-AeliButton 'Mic'
$btnStop = New-AeliButton 'Stop'
$btnScreen = New-AeliButton 'Screen'
$btnHide = New-AeliButton 'Hide'
$bottom.Controls.AddRange(@($btnMic, $btnStop, $btnScreen, $btnHide))

$form.Controls.Add($bottom)
$form.Controls.Add($top)

$resetTimer = New-Object System.Windows.Forms.Timer
$resetTimer.Interval = 4500
$resetTimer.add_Tick({
  $status.Text = 'Ready'
  $resetTimer.Stop()
})

function Set-Status([string]$text, [bool]$sticky) {
  $status.Text = $text
  $resetTimer.Stop()
  if (-not $sticky) { $resetTimer.Start() }
}

function Start-Drag($sender, $e) {
  if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) {
    [AeliWin]::ReleaseCapture() | Out-Null
    [AeliWin]::SendMessage($form.Handle, 0xA1, [IntPtr]0x2, [IntPtr]0) | Out-Null
  }
}
$form.add_MouseDown(${function:Start-Drag})
$top.add_MouseDown(${function:Start-Drag})
$title.add_MouseDown(${function:Start-Drag})
$status.add_MouseDown(${function:Start-Drag})

$btnMin.add_Click({ $form.WindowState = [System.Windows.Forms.FormWindowState]::Minimized })

$btnMic.add_Click({
  if (Send-Event 'listen') { Set-Status 'Listening...' $false } else { Set-Status 'Core offline' $false }
})
$btnStop.add_Click({
  if (Send-Event 'stop') { Set-Status 'Stopped' $false } else { Set-Status 'Core offline' $false }
})
$btnScreen.add_Click({
  if (Send-Event 'capture') { Set-Status 'Looking at screen...' $true } else { Set-Status 'Core offline' $false }
})
$btnHide.add_Click({ $form.Hide() })

$script:tray = $null
function Show-AeliWindow {
  $form.Show()
  if ($form.WindowState -eq [System.Windows.Forms.FormWindowState]::Minimized) {
    $form.WindowState = [System.Windows.Forms.FormWindowState]::Normal
  }
  $form.Activate()
  $form.TopMost = ($AlwaysOnTop -eq 1)
}
function Toggle-AeliWindow {
  if ($form.Visible) { $form.Hide() } else { Show-AeliWindow }
}

if (-not $SelfTest.IsPresent) {
  $tray = New-Object System.Windows.Forms.NotifyIcon
  $tray.Icon = [System.Drawing.SystemIcons]::Application
  $tray.Text = 'AELI'
  $menu = New-Object System.Windows.Forms.ContextMenuStrip
  $itemShow = $menu.Items.Add('Show AELI')
  $itemHide = $menu.Items.Add('Hide AELI')
  $itemListen = $menu.Items.Add('Activate listening')
  $itemCapture = $menu.Items.Add('Capture screen')
  $null = $menu.Items.Add('-')
  $itemExit = $menu.Items.Add('Exit companion window')
  $tray.ContextMenuStrip = $menu
  $itemShow.add_Click({ Show-AeliWindow })
  $itemHide.add_Click({ $form.Hide() })
  $itemListen.add_Click({
    if (Send-Event 'listen') { Set-Status 'Listening...' $false }
    Show-AeliWindow
  })
  $itemCapture.add_Click({
    if (Send-Event 'capture') { Set-Status 'Looking at screen...' $true }
    Show-AeliWindow
  })
  $itemExit.add_Click({ $form.Close() })
  $tray.add_DoubleClick({ Toggle-AeliWindow })
  $tray.Visible = $true
}

function Register-Hotkeys {
  $ids = @{ toggle = 1; listen = 2; capture = 3 }
  foreach ($name in @('toggle', 'listen', 'capture')) {
    $sc = Convert-Shortcut ([string]$map[$name])
    if ($sc) {
      $ok = [AeliWin]::RegisterHotKey($form.Handle, $ids[$name], [uint32]$sc.mods, [uint32]$sc.vk)
      if ($ok) { $script:registered[$ids[$name]] = $name }
    }
  }
}

$form.add_Shown({ Register-Hotkeys })

$form.add_Hotkey({
  param($id)
  $name = $script:registered[$id]
  if ($name -eq 'toggle') { Toggle-AeliWindow }
  elseif ($name -eq 'listen') {
    if (Send-Event 'listen') { Set-Status 'Listening...' $false } else { Set-Status 'Core offline' $false }
  }
  elseif ($name -eq 'capture') {
    if (Send-Event 'capture') { Set-Status 'Looking at screen...' $true } else { Set-Status 'Core offline' $false }
  }
})

$form.add_FormClosed({
  foreach ($id in @($script:registered.Keys)) {
    [AeliWin]::UnregisterHotKey($form.Handle, [int]$id) | Out-Null
  }
  $script:registered = @{}
  if ($script:tray) {
    $script:tray.Visible = $false
    $script:tray.Dispose()
    $script:tray = $null
  }
})

if ($SelfTest.IsPresent) {
  # Force handle creation so hotkeys can be tested without showing the window.
  $null = $form.Handle
  Register-Hotkeys
  $names = @($script:registered.Values)
  @{
    ok = ($names.Count -gt 0)
    form = $form.Text
    alwaysOnTop = $form.TopMost
    hotkeys = $names
    shortcuts = $Shortcuts
  } | ConvertTo-Json -Compress
  $form.Close()
  if ($names.Count -lt 1) { exit 1 }
  exit 0
}

[void][System.Windows.Forms.Application]::Run($form)
