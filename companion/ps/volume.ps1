param(
  [int]$Level = -1,
  [int]$Mute = -1
)
$ErrorActionPreference = 'Stop'

$code = @'
using System;
using System.Runtime.InteropServices;

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumeratorComObject { }

[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  void RegisterControlChangeNotify(IntPtr notify);
  void UnregisterControlChangeNotify(IntPtr notify);
  uint GetChannelCount();
  void SetMasterVolumeLevel(float level, ref Guid ctx);
  void SetMasterVolumeLevelScalar(float level, ref Guid ctx);
  float GetMasterVolumeLevel();
  float GetMasterVolumeLevelScalar();
  void SetChannelVolumeLevel(uint channel, float level, ref Guid ctx);
  void SetChannelVolumeLevelScalar(uint channel, float level, ref Guid ctx);
  float GetChannelVolumeLevel(uint channel);
  float GetChannelVolumeLevelScalar(uint channel);
  void SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
  [return: MarshalAs(UnmanagedType.Bool)]
  bool GetMute();
}

[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
  void Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.Interface)] out IAudioEndpointVolume vol);
  void OpenPropertyStore(int access, out IntPtr props);
  void GetId(out IntPtr id);
  uint GetState();
}

[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
  void EnumAudioEndpoints(int flow, int state, out IntPtr devices);
  void GetDefaultAudioEndpoint(int flow, int role, [MarshalAs(UnmanagedType.Interface)] out IMMDevice device);
}

public static class Vol {
  static IAudioEndpointVolume Endpoint() {
    var enumerator = (IMMDeviceEnumerator)(object)new MMDeviceEnumeratorComObject();
    IMMDevice device;
    enumerator.GetDefaultAudioEndpoint(0, 1, out device);
    Guid iid = typeof(IAudioEndpointVolume).GUID;
    IAudioEndpointVolume volume;
    device.Activate(ref iid, 23, IntPtr.Zero, out volume);
    return volume;
  }
  public static int GetLevel() {
    return (int)Math.Round(Endpoint().GetMasterVolumeLevelScalar() * 100f);
  }
  public static bool GetMute() { return Endpoint().GetMute(); }
  public static void SetLevel(int percent) {
    Guid g = Guid.Empty;
    Endpoint().SetMasterVolumeLevelScalar(Math.Max(0, Math.Min(100, percent)) / 100f, ref g);
  }
  public static void SetMute(bool mute) { Guid g = Guid.Empty; Endpoint().SetMute(mute, ref g); }
}
'@

try {
  if (-not ('Vol' -as [type])) { Add-Type -TypeDefinition $code -Language CSharp -ErrorAction Stop | Out-Null }
} catch {
  @{ ok = $false; summary = "The Windows audio interface is not available: $($_.Exception.Message)" } | ConvertTo-Json -Compress
  exit 1
}

try {
  if ($Level -ge 0) { [Vol]::SetLevel($Level) }
  if ($Mute -ge 0) { [Vol]::SetMute([bool]$Mute) }
  $current = [Vol]::GetLevel()
  $isMuted = [Vol]::GetMute()
  @{ ok = $true; level = $current; muted = $isMuted } | ConvertTo-Json -Compress
} catch {
  @{ ok = $false; summary = "Windows did not allow the volume change: $($_.Exception.Message)" } | ConvertTo-Json -Compress
  exit 1
}
