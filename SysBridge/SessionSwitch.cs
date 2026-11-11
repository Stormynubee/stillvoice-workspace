using System.Runtime.InteropServices;

namespace StillVoice.SysBridge;

internal static class SessionSwitch
{
    internal static bool Request(OverlaySession overlay)
    {
        if (!overlay.TryRequestDisconnect()) return false;
        if (Win32.WTSDisconnectSession(0, uint.MaxValue, false)) return true;
        var error = Marshal.GetLastWin32Error();
        overlay.DisconnectFailed();
        Console.Error.WriteLine($"WTSDisconnectSession failed ({error}).");
        return false;
    }
}
