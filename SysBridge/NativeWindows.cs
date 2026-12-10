using System.Collections.Concurrent;

namespace StillVoice.SysBridge;

internal sealed class NativeWindows(int ownerPid, Action changed)
{
    private record Window(nint Hwnd, int Pid, uint Thread, string Class, string Title, bool Minimized, bool Active);
    private record Tracked(string Id, Window Window);
    private readonly ConcurrentDictionary<nint, byte> destroyed = new();
    private Dictionary<nint, Tracked> byHandle = new();
    private readonly List<nint> hooks = new();
    private Win32.WinEventProc? callback;
    private long generation;

    internal void Start()
    {
        callback = Notify;
        foreach (var (first, last) in new (uint, uint)[] { (3, 3), (0x16, 0x17), (0x8000, 0x8003), (0x800C, 0x800C), (0x8017, 0x8018) })
        {
            var hook = Win32.SetWinEventHook(first, last, 0, callback, 0, 0, 0x0002);
            if (hook != 0) hooks.Add(hook);
        }
    }

    internal void Stop()
    {
        foreach (var hook in hooks) _ = Win32.UnhookWinEvent(hook);
        hooks.Clear();
        GC.KeepAlive(callback);
    }

    internal object[] Refresh()
    {
        foreach (var hwnd in destroyed.Keys)
            if (destroyed.TryRemove(hwnd, out _)) byHandle.Remove(hwnd);

        var next = new Dictionary<nint, Tracked>();
        var active = Win32.GetForegroundWindow();
        _ = Win32.EnumWindows((hwnd, _) =>
        {
            if (Read(hwnd, active) is not { } window) return true;
            var id = byHandle.TryGetValue(hwnd, out var previous) && Same(previous.Window, window)
                ? previous.Id
                : $"window-{++generation}";
            next[hwnd] = new(id, window);
            return next.Count < 160;
        }, 0);
        byHandle = next;
        return next.Values.Select(item => (object)new
        {
            id = item.Id, title = item.Window.Title, minimized = item.Window.Minimized, active = item.Window.Active
        }).ToArray();
    }

    internal string? Activate(string id)
    {
        var tracked = byHandle.Values.FirstOrDefault(item => item.Id == id);
        if (tracked == null || destroyed.ContainsKey(tracked.Window.Hwnd) ||
            Read(tracked.Window.Hwnd, Win32.GetForegroundWindow()) is not { } current || !Same(tracked.Window, current))
            return "window-unavailable";
        if (current.Minimized) _ = Win32.ShowWindowAsync(current.Hwnd, 9);
        return Win32.SetForegroundWindow(current.Hwnd) ? null : "foreground-denied";
    }

    internal string? Operate(string id, string op)
    {
        var tracked = byHandle.Values.FirstOrDefault(item => item.Id == id);
        if (tracked == null) return "stale-hwnd";
        if (op == "close")
        {
            return Win32.PostMessage(tracked.Window.Hwnd, 0x0010, 0, 0) ? null : "window-unavailable";
        }
        var command = op switch { "minimize" => 6, "maximize" => 3, "restore" => 9, _ => -1 };
        if (command < 0) return "invalid-request";
        return Win32.ShowWindowAsync(tracked.Window.Hwnd, command) ? null : "window-unavailable";
    }

    private void Notify(nint hook, uint kind, nint hwnd, int obj, int child, uint thread, uint time)
    {
        if (hwnd == 0 || obj != 0 || child != 0) return;
        if (kind == 0x8001) destroyed.TryAdd(hwnd, 0);
        changed();
    }

    private Window? Read(nint hwnd, nint active)
    {
        if (!Win32.IsWindowVisible(hwnd)) return null;
        var thread = Win32.GetWindowThreadProcessId(hwnd, out var pid);
        if (thread == 0 || pid == ownerPid || pid == Environment.ProcessId) return null;
        var style = (long)Win32.GetWindowLongPtr(hwnd, -20);
        if ((style & (0x80 | 0x08000000)) != 0 || (Win32.GetWindow(hwnd, 4) != 0 && (style & 0x40000) == 0))
            return null;
        if (Win32.DwmGetWindowAttribute(hwnd, 14, out var cloaked, sizeof(uint)) != 0 || cloaked != 0)
            return null;
        var type = Win32.WindowClassName(hwnd);
        if (type is "Shell_TrayWnd" or "Shell_SecondaryTrayWnd" or "Progman" or "WorkerW") return null;
        var buffer = new char[193];
        var title = new string(buffer, 0, Win32.GetWindowText(hwnd, buffer, buffer.Length)).Trim();
        return title.Length == 0 ? null : new(hwnd, pid, thread, type, title, Win32.IsIconic(hwnd), active == hwnd);
    }

    private static bool Same(Window left, Window right) =>
        left.Hwnd == right.Hwnd && left.Pid == right.Pid && left.Thread == right.Thread && left.Class == right.Class;
}
