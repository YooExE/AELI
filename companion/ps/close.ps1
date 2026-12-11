param([Parameter(Mandatory = $true)][string]$Target)
$ErrorActionPreference = 'SilentlyContinue'
$q = $Target.Trim()
$key = $q.ToLower() -replace '[\s_-]', ''

$procs = Get-Process | Where-Object {
  $_.Id -ne $PID -and $_.ProcessName -notin @('explorer', 'winlogon', 'csrss', 'services', 'lsass', 'dwm') -and
  (($_.ProcessName.ToLower() -replace '[\s_-]', '') -like "*$key*") -or
  ($_.MainWindowTitle -ne '' -and $_.MainWindowTitle.ToLower() -like "*$q*")
} | Select-Object -First 3

if (-not $procs) {
  @{ ok = $false; summary = "No running application matches '$Target'." } | ConvertTo-Json -Compress
  exit 1
}

$names = @()
foreach ($p in $procs) {
  $names += $p.ProcessName
  $p.CloseMainWindow() | Out-Null
}

@{ ok = $true; summary = "Asked $($names -join ', ') to close."; data = @{ closed = $names } } | ConvertTo-Json -Compress
