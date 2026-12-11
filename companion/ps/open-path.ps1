param([Parameter(Mandatory = $true)][string]$Path)
$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $Path)) {
  @{ ok = $false; summary = "That path does not exist on this laptop: $Path" } | ConvertTo-Json -Compress
  exit 1
}
Start-Process -FilePath $Path
@{ ok = $true; summary = "Opened $Path."; path = $Path } | ConvertTo-Json -Compress
