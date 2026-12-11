param(
  [string]$Phone,
  [string]$Message
)

# Open a WhatsApp chat with the message ready, then press Enter only when the
# WhatsApp window is really in front. Nothing is claimed unless Enter was sent.

$digits = ($Phone -replace '[^0-9]', '')
if ($digits.Length -lt 8) {
  @{ ok = $false; summary = "The phone number needs a country code." } | ConvertTo-Json -Compress
  exit 0
}
if ([string]::IsNullOrWhiteSpace($Message)) {
  @{ ok = $false; summary = "The message is empty." } | ConvertTo-Json -Compress
  exit 0
}

Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class Win {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
}
"@

$uri = "whatsapp://send?phone=$digits&text=" + [uri]::EscapeDataString($Message)
try {
  Start-Process $uri | Out-Null
} catch {
  @{ ok = $false; summary = "WhatsApp Desktop is not installed or did not open." } | ConvertTo-Json -Compress
  exit 0
}

Start-Sleep -Seconds 7

$sb = New-Object System.Text.StringBuilder 512
[void][Win]::GetWindowText([Win]::GetForegroundWindow(), $sb, 512)
$title = $sb.ToString()

if ($title -notmatch 'WhatsApp') {
  @{
    ok = $false
    summary = "WhatsApp opened with the message ready, but its window was not in front, so I did not press Enter. Check the window and press Enter yourself."
    title = $title
  } | ConvertTo-Json -Compress
  exit 0
}

[System.Windows.Forms.SendKeys]::SendWait("{ENTER}")
Start-Sleep -Milliseconds 400
@{ ok = $true; summary = "Pressed Enter in the WhatsApp chat for $digits. Check the chat to confirm it was sent." } | ConvertTo-Json -Compress
