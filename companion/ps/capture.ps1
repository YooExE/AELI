# Save one screen image as a scaled PNG for screen awareness.
param(
  [Parameter(Mandatory = $true)][string]$OutDir,
  [int]$MaxWidth = 1280
)
$ErrorActionPreference = 'Stop'
function Out-Json($obj) { $obj | ConvertTo-Json -Compress; exit 0 }
try {
  if (-not (Test-Path -LiteralPath $OutDir)) { New-Item -ItemType Directory -Path $OutDir -Force | Out-Null }
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing

  $bounds = [System.Windows.Forms.SystemInformation]::VirtualScreen
  if ($bounds.Width -lt 1 -or $bounds.Height -lt 1) { Out-Json @{ ok = $false; summary = 'No screen is available.' } }

  $bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
  $gfx = [System.Drawing.Graphics]::FromImage($bmp)
  $gfx.CopyFromScreen($bounds.X, $bounds.Y, 0, 0, $bmp.Size)
  $gfx.Dispose()

  $scale = [Math]::Min(1.0, $MaxWidth / [double]$bounds.Width)
  $w = [Math]::Max(1, [int][Math]::Round($bounds.Width * $scale))
  $h = [Math]::Max(1, [int][Math]::Round($bounds.Height * $scale))
  $out = New-Object System.Drawing.Bitmap $w, $h
  $g2 = [System.Drawing.Graphics]::FromImage($out)
  $g2.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g2.DrawImage($bmp, 0, 0, $w, $h)
  $g2.Dispose()
  $bmp.Dispose()

  $name = 'screen-' + (Get-Date).ToString('yyyyMMdd-HHmmss') + '-' + (Get-Random) + '.png'
  $path = Join-Path $OutDir $name
  $out.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  $out.Dispose()

  Out-Json @{ ok = $true; path = $path; width = $w; height = $h; summary = "Captured $w by $h pixels." }
} catch {
  Out-Json @{ ok = $false; summary = ('Screen capture failed: ' + $_.Exception.Message) }
}
