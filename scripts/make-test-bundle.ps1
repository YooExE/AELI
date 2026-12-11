# Build a clean zip of AELI for another tester.
# Excludes node_modules, the live database, secrets and tool metadata.
$ErrorActionPreference = "Stop"

$root = Resolve-Path (Join-Path $PSScriptRoot "..")
$zipPath = Join-Path $root "AELI-test-bundle.zip"
$stage = Join-Path $env:TEMP ("aeli-bundle-" + [guid]::NewGuid().ToString("N"))
$excludeDirs = @("node_modules", "data", ".cloud-attachments", ".freebuff", ".git")
$excludeFiles = @(".env", "AELI-test-bundle.zip")

New-Item -ItemType Directory -Path $stage -Force | Out-Null

$files = Get-ChildItem -Path $root -Recurse -File -Force | Where-Object {
  $rel = $_.FullName.Substring($root.Path.Length).TrimStart("\", "/")
  $parts = $rel -split "[\\/]"
  $skip = $false
  foreach ($dir in $excludeDirs) { if ($parts -contains $dir) { $skip = $true } }
  if ($excludeFiles -contains $parts[-1]) { $skip = $true }
  if ($_.Extension -eq ".log") { $skip = $true }
  -not $skip
}

foreach ($file in $files) {
  $rel = $file.FullName.Substring($root.Path.Length).TrimStart("\", "/")
  $dest = Join-Path $stage $rel
  New-Item -ItemType Directory -Path (Split-Path $dest -Parent) -Force | Out-Null
  Copy-Item -LiteralPath $file.FullName -Destination $dest -Force
}

# Safe default environment: keyless provider, no secrets.
$envText = @"
# AELI configuration for the test bundle. See .env.example for all options.
AELI_LLM_PROVIDER=kilo
AELI_LLM_API_KEY=
AELI_LLM_MODEL=kilo-auto/free
AELI_PORT=8787
HOST=127.0.0.1
"@
Set-Content -LiteralPath (Join-Path $stage ".env") -Value $envText -Encoding ASCII
New-Item -ItemType Directory -Path (Join-Path $stage "data") -Force | Out-Null
Set-Content -LiteralPath (Join-Path $stage "data/.gitkeep") -Value "" -Encoding ASCII

if (Test-Path $zipPath) { Remove-Item -LiteralPath $zipPath -Force }
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory(
  $stage, $zipPath, [System.IO.Compression.CompressionLevel]::Optimal, $false
)

Remove-Item -LiteralPath $stage -Recurse -Force
$size = [math]::Round((Get-Item $zipPath).Length / 1MB, 1)
Write-Output "Created $zipPath ($size MB, $($files.Count) source files)"
