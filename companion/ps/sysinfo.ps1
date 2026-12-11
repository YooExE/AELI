$ErrorActionPreference = 'SilentlyContinue'
$os = Get-CimInstance Win32_OperatingSystem
$cs = Get-CimInstance Win32_ComputerSystem
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
$battery = Get-CimInstance Win32_Battery | Select-Object -First 1
$disk = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='C:'" | Select-Object -First 1
$uptime = (Get-Date) - $os.LastBootUpTime

$result = [ordered]@{
  os           = "$($os.Caption) $($os.Version)"
  architecture = $os.OSArchitecture
  machine      = $cs.Manufacturer + ' ' + $cs.Model
  cpu          = $cpu.Name
  cores        = $cpu.NumberOfCores
  memoryGB     = [math]::Round($cs.TotalPhysicalMemory / 1GB, 1)
  freeMemoryGB = [math]::Round($os.FreePhysicalMemory / 1MB, 1)
  diskFreeGB   = [math]::Round($disk.FreeSpace / 1GB, 1)
  diskTotalGB  = [math]::Round($disk.Size / 1GB, 1)
  batteryPercent = if ($battery.EstimatedChargeRemaining -ne $null) { $battery.EstimatedChargeRemaining } else { $null }
  batteryStatus  = if ($battery.BatteryStatus -ne $null) { [string]$battery.BatteryStatus } else { 'desktop' }
  uptimeHours  = [math]::Round($uptime.TotalHours, 1)
  user         = $env:USERNAME
}
$result | ConvertTo-Json -Compress
