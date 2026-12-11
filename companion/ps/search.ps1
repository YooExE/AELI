param(
  [Parameter(Mandatory = $true)][string]$Query,
  [int]$Limit = 10,
  [string]$Roots = ''
)
$ErrorActionPreference = 'SilentlyContinue'
$q = $Query.Trim()
if ($q.Length -lt 2) { @{ ok = $false; summary = 'The search text is too short.' } | ConvertTo-Json -Compress; exit 1 }
if ($Limit -le 0 -or $Limit -gt 50) { $Limit = 10 }

if ($Roots) {
  $searchRoots = $Roots.Split(';') | Where-Object { $_ -and (Test-Path -LiteralPath $_) }
} else {
  $searchRoots = @()
  $searchRoots += [Environment]::GetFolderPath('Desktop')
  $searchRoots += [Environment]::GetFolderPath('MyDocuments')
  $searchRoots += [Environment]::GetFolderPath('MyPictures')
  try {
    $downloads = (New-Object -ComObject Shell.Application).NameSpace('shell:Downloads').Self.Path
    if ($downloads) { $searchRoots += $downloads }
  } catch { }
  $searchRoots += (Join-Path $env:USERPROFILE 'Downloads')
  $searchRoots += (Join-Path $env:USERPROFILE 'Projects')
  $searchRoots += (Join-Path $env:USERPROFILE 'Desktop')
  $searchRoots = $searchRoots | Select-Object -Unique
  $searchRoots = $searchRoots | Where-Object { Test-Path -LiteralPath $_ }
}

$pattern = "*$q*"
$found = @()
foreach ($root in $searchRoots) {
  $items = Get-ChildItem -LiteralPath $root -Recurse -Filter $pattern -File -ErrorAction SilentlyContinue |
    Where-Object { $_.FullName -notmatch '\\node_modules\\|\\\.git\\|\\AppData\\' } |
    Sort-Object LastWriteTime -Descending | Select-Object -First $Limit
  foreach ($i in $items) {
    $found += [ordered]@{
      name     = $i.Name
      path     = $i.FullName
      sizeKB   = [math]::Round($i.Length / 1KB, 1)
      modified = $i.LastWriteTime.ToString('yyyy-MM-dd HH:mm')
      folder   = $i.DirectoryName
    }
  }
  if ($found.Count -ge $Limit) { break }
}

$result = @{ ok = $true; found = $found.Count; results = @($found | Select-Object -First $Limit); roots = @($searchRoots) }
if ($found.Count -eq 0) { $result = @{ ok = $true; found = 0; results = @(); roots = @($searchRoots) } }
$result | ConvertTo-Json -Depth 5 -Compress
