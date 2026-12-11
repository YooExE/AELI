param([Parameter(Mandatory = $true)][ValidateSet('play_pause', 'next', 'previous', 'stop', 'copy')][string]$Action)
$ErrorActionPreference = 'Stop'

$map = @{ play_pause = 0xB3; next = 0xB0; previous = 0xB1; stop = 0xB2; copy = 0x42 }
$vk = $map[$Action]

$code = @'
using System;
using System.Runtime.InteropServices;
public static class Keys {
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  public static void Press(byte vk) {
    keybd_event(vk, 0, 0, UIntPtr.Zero);
    keybd_event(vk, 0, 2, UIntPtr.Zero);
  }
}
'@
if (-not ('Keys' -as [type])) { Add-Type -TypeDefinition $code -Language CSharp }
[Keys]::Press([byte]$vk)

$label = @{ play_pause = 'Play or pause sent'; next = 'Next track sent'; previous = 'Previous track sent'; stop = 'Stop sent'; copy = 'Copy sent' }[$Action]
@{ ok = $true; summary = $label } | ConvertTo-Json -Compress
