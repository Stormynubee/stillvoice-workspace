using System.ComponentModel;
using System.Globalization;
using System.Runtime.InteropServices;

namespace StillVoice.SysBridge;

internal record TrayState(long Hwnd, int Pid, string Class);
internal record DesktopSnapshot(int OwnerPid, long Workspace, long Dock, MonitorState Monitor, Rect Reserved, TrayState[] Trays);

internal static class DesktopState
{
    private const uint Preserve = Win32.NoMove | Win32.NoSize | Win32.NoActivate | Win32.NoOwnerZOrder;
    private const uint PreserveZOrder = Preserve | Win32.NoZOrder;

    internal static DesktopSnapshot Capture(int owner, string workspaceId, string dockId)
    {
        var workspace = OwnedWindow(workspaceId, owner);
        var dock = OwnedWindow(dockId, owner);
        if (workspace == dock || !Win32.GetWindowRect(dock, out var rect))
            throw new InvalidDataException("The dock must be a separate native window.");
        var monitor = Monitors().SingleOrDefault(item => item.Bounds.Contains(rect)) ??
            throw new InvalidDataException("The dock must fit a single monitor.");
        var trays = ExistingTrays();
        if (!trays.Any(tray => tray.Class == "Shell_TrayWnd"))
            throw new InvalidOperationException("The Explorer taskbar is unavailable.");
        return new(owner, workspace, dock, monitor, DesktopGeometry.ReserveDock(monitor.Bounds, monitor.Work, rect), trays);
    }

    internal static void Apply(DesktopSnapshot state)
    {
        if (!Win32.OwnedBy((nint)state.Dock, state.OwnerPid) || !Win32.OwnedBy((nint)state.Workspace, state.OwnerPid))
            throw new InvalidOperationException("The StillVoice windows closed before activation.");
        Position((nint)state.Workspace, -2, Preserve | Win32.AsyncWindowPos);
        Position((nint)state.Dock, Win32.HwndTopmost, Preserve | Win32.ShowWindow | Win32.AsyncWindowPos);
        foreach (var tray in state.Trays)
        {
            if (StillSameTray(tray))
                Position((nint)tray.Hwnd, 0, PreserveZOrder | Win32.HideWindow | Win32.AsyncWindowPos);
        }
        if (!SpinWait.SpinUntil(() => state.Trays.All(tray => !StillSameTray(tray) ||
                !Win32.IsWindowVisible((nint)tray.Hwnd)), TimeSpan.FromMilliseconds(600)))
            throw new InvalidOperationException("Explorer did not acknowledge taskbar hiding.");
        SetWorkArea(state.Reserved);
        if (!CurrentLayoutMatches(state) ||
            !Monitors().Any(monitor => monitor.Device == state.Monitor.Device && monitor.Work == state.Reserved))
            throw new InvalidOperationException("The display did not apply the dock reservation.");
    }

    internal static bool CurrentLayoutMatches(DesktopSnapshot state) =>
        Monitors().Any(monitor => monitor.Device == state.Monitor.Device && monitor.Bounds == state.Monitor.Bounds);

    internal static void Restore(DesktopSnapshot state)
    {
        // Attempt each recovery action even when another window or monitor has already disappeared.
        try
        {
            if (Win32.OwnedBy((nint)state.Dock, state.OwnerPid))
                _ = Win32.SetWindowPos((nint)state.Dock, Win32.HwndBottom, 0, 0, 0, 0,
                    Preserve | Win32.HideWindow | Win32.AsyncWindowPos);
            if (Win32.OwnedBy((nint)state.Workspace, state.OwnerPid))
                _ = Win32.SetWindowPos((nint)state.Workspace, Win32.HwndBottom, 0, 0, 0, 0,
                    Preserve | Win32.AsyncWindowPos);
            var current = Monitors().FirstOrDefault(monitor => monitor.Device == state.Monitor.Device);
            var trayStillHidden = state.Trays.Any(tray => StillSameTray(tray) && !Win32.IsWindowVisible((nint)tray.Hwnd));
            if (current != null && DesktopGeometry.ShouldRestore(state.Monitor, current, state.Reserved, trayStillHidden))
                SetWorkArea(state.Monitor.Work);
        }
        finally
        {
            foreach (var tray in state.Trays)
            {
                if (StillSameTray(tray))
                    _ = Win32.SetWindowPos((nint)tray.Hwnd, 0, 0, 0, 0, 0,
                        PreserveZOrder | Win32.ShowWindow | Win32.AsyncWindowPos);
            }
        }
    }

    private static TrayState[] ExistingTrays()
    {
        var result = new List<TrayState>();
        _ = Win32.EnumWindows((hwnd, parameter) =>
        {
            var type = Win32.WindowClassName(hwnd);
            if (type is not ("Shell_TrayWnd" or "Shell_SecondaryTrayWnd") || !Win32.IsWindowVisible(hwnd))
                return true;

            _ = Win32.GetWindowThreadProcessId(hwnd, out var pid);
            result.Add(new(hwnd, pid, type));
            return true;
        }, 0);
        return [.. result];
    }

    private static bool StillSameTray(TrayState tray) =>
        Win32.OwnedBy((nint)tray.Hwnd, tray.Pid) && Win32.WindowClassName((nint)tray.Hwnd) == tray.Class;

    private static nint OwnedWindow(string value, int pid)
    {
        if (!long.TryParse(value, NumberStyles.None, CultureInfo.InvariantCulture, out var raw) || raw <= 0 ||
            !Win32.OwnedBy((nint)raw, pid) || Win32.GetAncestor((nint)raw, 2) != (nint)raw)
            throw new InvalidDataException("Expected an owned top-level window.");
        return (nint)raw;
    }

    private static List<MonitorState> Monitors()
    {
        var result = new List<MonitorState>();
        _ = Win32.EnumDisplayMonitors(0, 0, (monitor, _, _, _) =>
        {
            var info = new Win32.MonitorInfo { Size = Marshal.SizeOf<Win32.MonitorInfo>() };
            if (Win32.GetMonitorInfo(monitor, ref info)) result.Add(new(info.Device, info.Bounds, info.Work));
            return true;
        }, 0);
        return result;
    }

    private static void Position(nint window, nint insertAfter, uint flags)
    {
        if (!Win32.SetWindowPos(window, insertAfter, 0, 0, 0, 0, flags))
            throw new Win32Exception(Marshal.GetLastWin32Error());
    }

    private static void SetWorkArea(Rect area)
    {
        // Keep the work area session-scoped and avoid blocking on a hung application.
        if (!Win32.SystemParametersInfo(0x002F, 0, ref area, 0))
            throw new Win32Exception(Marshal.GetLastWin32Error());
        _ = Win32.SendNotifyMessage(0xFFFF, 0x001A, 0x002F, 0);
    }
}
