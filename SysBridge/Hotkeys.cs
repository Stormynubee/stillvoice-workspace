using System.ComponentModel;
using System.Runtime.InteropServices;

namespace StillVoice.SysBridge;

internal sealed class Hotkeys(Action<string> intent, Func<bool> enabled)
{
    internal const int DisconnectId = 1, PanicId = 2;
    private const uint CtrlAltShiftNoRepeat = 0x4007;
    private readonly ShortcutKeys keys = new();
    private nint hook;
    private Win32.KeyboardProc? procedure;
    private uint registration;

    internal static void Register(nint hwnd, int id, uint key)
    {
        if (!Win32.RegisterHotKey(hwnd, id, CtrlAltShiftNoRepeat, key))
            throw new Win32Exception(Marshal.GetLastWin32Error(), "The required StillVoice shortcut is unavailable.");
    }

    internal void Start(nint hwnd)
    {
        Register(hwnd, DisconnectId, 0x57);
        registration = 1;
        try
        {
            procedure = OnKey;
            hook = Win32.SetWindowsHookEx(13, procedure, Win32.GetModuleHandle(null), 0);
            if (hook == 0) throw new Win32Exception(Marshal.GetLastWin32Error());
        }
        catch
        {
            Stop(hwnd);
            throw;
        }
    }

    internal void Stop(nint hwnd)
    {
        if (hook != 0) _ = Win32.UnhookWindowsHookEx(hook);
        if (registration != 0) _ = Win32.UnregisterHotKey(hwnd, DisconnectId);
        hook = 0;
        registration = 0;
        keys.Reset();
        GC.KeepAlive(procedure);
    }

    internal void Reset() => keys.Reset();

    private nint OnKey(int code, nuint message, nint data)
    {
        if (code == 0 && enabled() && message is 0x0100 or 0x0101 or 0x0104 or 0x0105)
        {
            var result = keys.Handle(Marshal.ReadInt32(data), message is 0x0100 or 0x0104);
            if (result.Intent != null) intent(result.Intent);
            if (result.Suppress) return 1;
        }
        return Win32.CallNextHookEx(hook, code, message, data);
    }
}
