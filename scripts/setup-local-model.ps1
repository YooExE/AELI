# AELI - fast local model setup
#
# Installs Ollama, downloads the Qwen3.5 model that fits this computer
# (the same choice OpenJarvis makes), and points AELI at it.
# After this, AELI answers on this computer and needs no cloud model.
#
# Run from the project folder:  powershell -NoProfile -ExecutionPolicy Bypass -File scripts/setup-local-model.ps1
# Or double-click "Setup Local Model.cmd" in the release folder.

$ErrorActionPreference = "Stop"

function Say($text) { Write-Host $text }

# --- Find the folder that holds .env -----------------------------------------
$root = $PSScriptRoot
if (Test-Path (Join-Path $root "..\server\config.ts")) {
  $root = (Resolve-Path (Join-Path $root "..")).Path
}
$envPath = Join-Path $root ".env"
Say "AELI folder: $root"

# --- Pick the model for this computer ----------------------------------------
# OpenJarvis rule: usable memory = (RAM - 4 GB) x 0.8, then the first tier that fits.
$ramGb = [math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB)
$usable = ($ramGb - 4) * 0.8
if ($usable -le 0) {
  Say "This computer has $ramGb GB of RAM. A local model needs more than 4 GB."
  Say "Keep the cloud model in .env instead."
  exit 1
}
$model = "qwen3.5:27b"; $size = "about 15 GB"
if ($usable -le 8)  { $model = "qwen3.5:2b";  $size = "about 1.1 GB" }
elseif ($usable -le 16) { $model = "qwen3.5:4b";  $size = "about 2.2 GB" }
elseif ($usable -le 32) { $model = "qwen3.5:9b";  $size = "about 5.0 GB" }

Say ""
Say "This computer: $ramGb GB RAM."
Say "Model to install: $model ($size download)."
Say ""

# --- Install Ollama if it is missing -----------------------------------------
function Test-Ollama {
  try {
    Invoke-RestMethod -Uri "http://127.0.0.1:11434/api/tags" -TimeoutSec 3 | Out-Null
    return $true
  } catch { return $false }
}

# Use the engine on the PATH, or the copy this script installs for this user.
$ollamaExe = $null
$cmd = Get-Command ollama -ErrorAction SilentlyContinue
if ($cmd) { $ollamaExe = $cmd.Source }
if (-not $ollamaExe) {
  $candidate = Join-Path $env:LOCALAPPDATA "Programs\Ollama\ollama.exe"
  if (Test-Path $candidate) { $ollamaExe = $candidate }
}

if (-not $ollamaExe) {
  Say "Ollama is not installed. Installing it for this user from ollama.com ..."
  Say "(This runs the official installer: irm https://ollama.com/install.ps1 | iex)"
  irm https://ollama.com/install.ps1 | iex
  $env:Path = [System.Environment]::GetEnvironmentVariable("Path", "User") + ";" +
              [System.Environment]::GetEnvironmentVariable("Path", "Machine")
  $cmd = Get-Command ollama -ErrorAction SilentlyContinue
  if ($cmd) { $ollamaExe = $cmd.Source }
  if (-not $ollamaExe) {
    $candidate = Join-Path $env:LOCALAPPDATA "Programs\Ollama\ollama.exe"
    if (Test-Path $candidate) { $ollamaExe = $candidate }
  }
  if (-not $ollamaExe) {
    Say "Ollama is still not on the PATH. Close this window, open a new one, and run this script again."
    exit 1
  }
}

# --- Start the Ollama server if it is not running ----------------------------
if (-not (Test-Ollama)) {
  Say "Starting the Ollama server ..."
  Start-Process -FilePath $ollamaExe -ArgumentList "serve" -WindowStyle Hidden | Out-Null
  $up = $false
  for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Seconds 2
    if (Test-Ollama) { $up = $true; break }
  }
  if (-not $up) {
    Say "The Ollama server did not start. Open the Ollama app, then run this script again."
    exit 1
  }
}
Say "Ollama is running on http://127.0.0.1:11434"

# --- Download the model ------------------------------------------------------
Say ""
Say "Downloading $model. This can take a few minutes."
& $ollamaExe pull $model
if ($LASTEXITCODE -ne 0) {
  Say "The model download failed. Check your connection, then run this script again."
  exit 1
}

# --- AELI needs a bigger context window than Ollama's default ----------------
# The OpenAI-compatible endpoint cannot set the context per request, so make
# one named copy of the model with the context fixed at 16384 tokens.
$alias = "aeli-" + ($model -replace ":", "-")
$modelfile = Join-Path $env:TEMP "aeli-modelfile.txt"
@"
FROM $model
PARAMETER num_ctx 16384
"@ | Set-Content -Path $modelfile -Encoding ASCII
Say ""
Say "Preparing $alias with a 16384-token context ..."
& $ollamaExe create $alias -f $modelfile
Remove-Item $modelfile -ErrorAction SilentlyContinue
if ($LASTEXITCODE -ne 0) {
  Say "Could not prepare $alias. AELI will use $model with the default context."
  $alias = $model
}

# --- Point AELI at the local model ------------------------------------------
$lines = @()
if (Test-Path $envPath) { $lines = Get-Content $envPath }
function Set-EnvLine($name, $value) {
  $found = $false
  for ($i = 0; $i -lt $lines.Count; $i++) {
    if ($lines[$i] -match "^\s*$([regex]::Escape($name))=") {
      $lines[$i] = "$name=$value"
      $found = $true
      break
    }
  }
  if (-not $found) { $lines += "$name=$value" }
}
Set-EnvLine "AELI_LLM_PROVIDER" "openjarvis"
Set-EnvLine "AELI_LLM_MODEL" $alias
Set-EnvLine "AELI_LLM_BASE_URL" "http://127.0.0.1:11434/v1"
Set-EnvLine "AELI_LLM_FALLBACK" "kilo"
Set-Content -Path $envPath -Value $lines -Encoding UTF8
Say "Saved .env: provider openjarvis, model $alias, fallback kilo."

# --- Check it with a real answer --------------------------------------------
Say ""
Say "Asking the local model one test question ..."
$body = @{
  model = $alias
  messages = @(
    @{ role = "system"; content = "Answer in one short sentence." },
    @{ role = "user"; content = "Say hello as AELI." }
  )
  stream = $false
} | ConvertTo-Json -Depth 6
$started = Get-Date
try {
  $res = Invoke-RestMethod -Uri "http://127.0.0.1:11434/v1/chat/completions" -Method Post `
    -ContentType "application/json" -Body $body -TimeoutSec 300
  $seconds = [math]::Round(((Get-Date) - $started).TotalSeconds, 1)
  $text = $res.choices[0].message.content
  Say "Answer in $seconds s: $text"
  Say ""
  Say "Done. Restart AELI, then ask a question. The answer now runs on this computer."
  exit 0
} catch {
  Say "The test question failed: $($_.Exception.Message)"
  Say "AELI still works: it falls back to the cloud model in .env."
  exit 1
}
