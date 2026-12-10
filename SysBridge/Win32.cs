using System.Runtime.InteropServices;

namespace StillVoice.SysBridge;

internal static class Win32
{
    internal const uint ShowWindow = 0x0040, HideWindow = 0x0080, NoMove = 0x0002, NoSize = 0x0001;
    internal const uint NoActivate = 0x0010, NoOwnerZOrder = 0x0200, AsyncWindowPos = 0x4000, NoZOrder = 0x0004;
    internal const uint NoSendChanging = 0x0400;
    internal const int WmHotkey = 0x0312, WmWtsSessionChange = 0x02B1, WmDisplayChange = 0x007E;
    internal const int WmApp = 0x8000;
    internal const uint DwmExtendedFrameBounds = 9;
    internal static readonly nint HwndTopmost = -1, HwndNotTopmost = -2, HwndBottom = 1;
    internal static readonly nint DpiPerMonitorV2 = -4;

    internal delegate nint WindowProc(nint hwnd, uint message, nuint wparam, nint lparam);
    internal delegate nint KeyboardProc(int code, nuint wparam, nint lparam);
    internal delegate bool EnumWindowProc(nint hwnd, nint parameter);
    internal delegate bool EnumMonitorProc(nint monitor, nint dc, nint rect, nint parameter);
    internal delegate void WinEventProc(nint hook, uint kind, nint hwnd, int obj, int child, uint thread, uint time);

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    internal struct WindowClass
    {
        internal uint Style;
        internal WindowProc Proc;
        internal int ClassExtra, WindowExtra;
        internal nint Instance, Icon, Cursor, Background;
        internal string? Menu;
        internal string Name;
    }

    [StructLayout(LayoutKind.Sequential)]
    internal struct Message
    {
        internal nint Hwnd;
        internal uint Kind;
        internal nuint WParam;
        internal nint LParam;
        internal uint Time;
        internal int X, Y;
        internal uint Private;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    internal struct MonitorInfo
    {
        internal int Size;
        internal Rect Bounds, Work;
        internal uint Flags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] internal string Device;
    }

    [DllImport("kernel32", CharSet = CharSet.Unicode)] internal static extern nint GetModuleHandle(string? module);
    [DllImport("user32", SetLastError = true)] internal static extern bool SetProcessDpiAwarenessContext(nint context);
    [DllImport("user32")] internal static extern nint GetThreadDpiAwarenessContext();
    [DllImport("user32")] internal static extern bool AreDpiAwarenessContextsEqual(nint first, nint second);
    [DllImport("user32")] internal static extern uint GetDpiForWindow(nint hwnd);
    [DllImport("user32", CharSet = CharSet.Unicode, SetLastError = true)] internal static extern ushort RegisterClass(ref WindowClass windowClass);
    [DllImport("user32", CharSet = CharSet.Unicode, SetLastError = true)]
    internal static extern nint CreateWindowEx(uint styleEx, string className, string title, uint style, int x, int y,
        int width, int height, nint parent, nint menu, nint instance, nint parameter);

    [DllImport("user32", CharSet = CharSet.Unicode)] internal static extern nint DefWindowProc(nint hwnd, uint message, nuint wparam, nint lparam);
    [DllImport("user32", CharSet = CharSet.Unicode, SetLastError = true)] internal static extern int GetMessage(out Message message, nint hwnd, uint min, uint max);
    [DllImport("user32", CharSet = CharSet.Unicode)] internal static extern nint DispatchMessage(ref Message message);
    [DllImport("user32", CharSet = CharSet.Unicode, SetLastError = true)] internal static extern bool PostMessage(nint hwnd, uint message, nuint wparam, nint lparam);
    [DllImport("user32")] internal static extern void PostQuitMessage(int code);
    [DllImport("user32")] internal static extern bool DestroyWindow(nint hwnd);
    [DllImport("user32", SetLastError = true)] internal static extern bool RegisterHotKey(nint hwnd, int id, uint modifiers, uint key);
    [DllImport("user32")] internal static extern bool UnregisterHotKey(nint hwnd, int id);
    [DllImport("user32", CharSet = CharSet.Unicode, SetLastError = true)]
    internal static extern nint SetWindowsHookEx(int kind, KeyboardProc proc, nint module, uint thread);
    [DllImport("user32")] internal static extern nint CallNextHookEx(nint hook, int code, nuint wparam, nint lparam);
    [DllImport("user32")] internal static extern bool UnhookWindowsHookEx(nint hook);
    [DllImport("user32", CharSet = CharSet.Unicode)]
    internal static extern bool SendNotifyMessage(nint hwnd, uint message, nuint wparam, nint lparam);
    [DllImport("wtsapi32", SetLastError = true)] internal static extern bool WTSRegisterSessionNotification(nint hwnd, int flags);
    [DllImport("wtsapi32")] internal static extern bool WTSUnRegisterSessionNotification(nint hwnd);
    [DllImport("wtsapi32", SetLastError = true)] internal static extern bool WTSDisconnectSession(nint server, uint session, bool wait);

    [DllImport("user32")] internal static extern bool EnumWindows(EnumWindowProc proc, nint parameter);
    [DllImport("user32")] internal static extern bool EnumDisplayMonitors(nint dc, nint rect, EnumMonitorProc proc, nint parameter);
    [DllImport("user32", CharSet = CharSet.Unicode)] internal static extern bool GetMonitorInfo(nint monitor, ref MonitorInfo info);
    [DllImport("user32")] internal static extern nint MonitorFromWindow(nint hwnd, uint flags);
    [DllImport("user32")] internal static extern bool GetWindowRect(nint hwnd, out Rect rect);
    [DllImport("user32", SetLastError = true)]
    internal static extern bool SetWindowPos(nint hwnd, nint after, int x, int y, int width, int height, uint flags);
    [DllImport("user32", CharSet = CharSet.Unicode, SetLastError = true)]
    internal static extern bool SystemParametersInfo(uint action, uint parameter, ref Rect rect, uint flags);

    [DllImport("user32")] internal static extern bool IsWindowVisible(nint hwnd);
    [DllImport("user32")] internal static extern bool IsIconic(nint hwnd);
    [DllImport("user32")] internal static extern nint GetAncestor(nint hwnd, uint kind);
    [DllImport("user32")] internal static extern nint GetWindow(nint hwnd, uint command);
    [DllImport("user32")] internal static extern nint GetForegroundWindow();
    [DllImport("user32", EntryPoint = "GetWindowLongPtrW")] internal static extern nint GetWindowLongPtr(nint hwnd, int index);
    [DllImport("user32", CharSet = CharSet.Unicode)] internal static extern int GetClassName(nint hwnd, [Out] char[] name, int capacity);
    [DllImport("user32", CharSet = CharSet.Unicode)] internal static extern int GetWindowText(nint hwnd, [Out] char[] name, int capacity);
    [DllImport("user32")] internal static extern uint GetWindowThreadProcessId(nint hwnd, out int pid);
    [DllImport("user32")] internal static extern bool ShowWindowAsync(nint hwnd, int command);
    [DllImport("user32")] internal static extern bool PostMessage(nint hwnd, uint message, nint wparam, nint lparam);
    [DllImport("user32")] internal static extern bool SetForegroundWindow(nint hwnd);
    [DllImport("user32")] internal static extern nint SetWinEventHook(uint min, uint max, nint module, WinEventProc proc,
        uint pid, uint thread, uint flags);
    [DllImport("user32")] internal static extern bool UnhookWinEvent(nint hook);
    [DllImport("dwmapi")] internal static extern int DwmGetWindowAttribute(nint hwnd, uint attribute, out uint value, uint size);
    [DllImport("dwmapi", EntryPoint = "DwmGetWindowAttribute")]
    internal static extern int DwmGetFrameBounds(nint hwnd, uint attribute, out Rect value, uint size);

    internal static bool UsePerMonitorV2()
    {
        if (!AreDpiAwarenessContextsEqual(GetThreadDpiAwarenessContext(), DpiPerMonitorV2))
            _ = SetProcessDpiAwarenessContext(DpiPerMonitorV2);
        return AreDpiAwarenessContextsEqual(GetThreadDpiAwarenessContext(), DpiPerMonitorV2);
    }

    internal static string WindowClassName(nint hwnd)
    {
        var buffer = new char[128];
        return new string(buffer, 0, GetClassName(hwnd, buffer, buffer.Length));
    }

    internal static bool OwnedBy(nint hwnd, int pid) =>
        hwnd != 0 && GetWindowThreadProcessId(hwnd, out var owner) != 0 && owner == pid;
}
