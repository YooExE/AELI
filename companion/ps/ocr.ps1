# Windows built-in OCR (Windows.Media.Ocr). Reads the text from one image file.
# Output: one JSON line { ok, text, error }.
param([Parameter(Mandatory = $true)][string]$Path)

function Out-Json($obj) { $obj | ConvertTo-Json -Compress -Depth 4; exit 0 }

try {
  if (-not (Test-Path -LiteralPath $Path)) { Out-Json @{ ok = $false; text = ''; error = 'The image file was not found.' } }

  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
  $null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]
  $null = [Windows.Storage.StorageFile, Windows.Foundation, ContentType = WindowsRuntime]
  $null = [Windows.Storage.Streams.IRandomAccessStream, Windows.Foundation, ContentType = WindowsRuntime]

  $asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  } | Select-Object -First 1
  if (-not $asTask) { Out-Json @{ ok = $false; text = ''; error = 'This Windows version cannot run the OCR helper.' } }

  function Await($op, [Type]$type) {
    $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
    if (-not $task.Wait(15000)) { throw 'OCR timed out.' }
    $task.Result
  }

  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
  if (-not $engine) { Out-Json @{ ok = $false; text = ''; error = 'No OCR language is installed in Windows.' } }

  # WinRT needs a full Windows path with backslashes.
  $full = (Resolve-Path -LiteralPath $Path).Path
  $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($full)) ([Windows.Storage.StorageFile])
  $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])

  # Join the OCR lines into readable plain text.
  $lines = @()
  foreach ($line in $result.Lines) {
    $words = @()
    foreach ($w in $line.Words) { $words += $w.Text }
    $lines += ($words -join ' ')
  }
  $text = ($lines -join "`n").Trim()
  $stream.Dispose()
  Out-Json @{ ok = $true; text = $text; lines = $lines.Count }
} catch {
  Out-Json @{ ok = $false; text = ''; error = $_.Exception.Message }
}
