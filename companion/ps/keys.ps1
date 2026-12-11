param(
  [string]$Text = "",
  [string]$Keys = ""
)

# Type text into the window that currently has focus, then optionally press keys.
# The caller decides what is in front. Nothing here can focus a window by itself.

Add-Type -AssemblyName System.Windows.Forms

try {
  if ($Text.Length -gt 0) {
    # Escape SendKeys special characters so they are typed literally.
    $escaped = [regex]::Replace($Text, '([+\^%~\(\)\{\}\[\]])', '{$1}')
    [System.Windows.Forms.SendKeys]::SendWait($escaped)
    Start-Sleep -Milliseconds 120
  }
  if ($Keys.Length -gt 0) {
    [System.Windows.Forms.SendKeys]::SendWait($Keys)
  }
  $summary = @()
  if ($Text.Length -gt 0) { $summary += "typed $($Text.Length) characters" }
  if ($Keys.Length -gt 0) { $summary += "pressed $Keys" }
  @{ ok = $true; summary = "Sent to the front window: $($summary -join ', ')." } | ConvertTo-Json -Compress
} catch {
  @{ ok = $false; summary = "The keyboard action failed: $($_.Exception.Message)" } | ConvertTo-Json -Compress
}
