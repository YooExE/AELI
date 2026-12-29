# Show one Windows notification from AELI.
# Output: one JSON line { ok, summary }.
param(
  [string]$Title = 'AELI',
  [Parameter(Mandatory = $true)][string]$Message
)
$ErrorActionPreference = 'Stop'
function Out-Json($obj) { $obj | ConvertTo-Json -Compress; exit 0 }
try {
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing
  $text = ($Message -replace '\s+', ' ').Trim()
  if ($text.Length -gt 200) { $text = $text.Substring(0, 200) }
  if (-not $text) { Out-Json @{ ok = $false; summary = 'The notification text is empty.' } }
  $icon = New-Object System.Windows.Forms.NotifyIcon
  $icon.Icon = [System.Drawing.SystemIcons]::Information
  $icon.Visible = $true
  $icon.BalloonTipTitle = $Title
  $icon.BalloonTipText = $text
  $icon.BalloonTipIcon = [System.Windows.Forms.ToolTipIcon]::Info
  $icon.ShowBalloonTip(5000)
  Start-Sleep -Milliseconds 6500
  $icon.Visible = $false
  $icon.Dispose()
  Out-Json @{ ok = $true; summary = ('Notification shown: ' + $Title + ' - ' + $text) }
} catch {
  Out-Json @{ ok = $false; summary = ('The notification could not be shown: ' + $_.Exception.Message) }
}
