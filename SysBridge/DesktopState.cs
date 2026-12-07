using System.ComponentModel;
using System.Globalization;
using System.Runtime.InteropServices;

namespace StillVoice.SysBridge;

internal record TrayState(long Hwnd, int Pid, string Class);
internal record DockPlacement(int OwnerPid, long Handle, MonitorState Monitor, Rect RequestedDock,
    Rect RequestedFrame, Rect DockBounds, Rect DockWindowBounds);
internal record DesktopSnapshot(long Workspace, DockPlacement Dock, Rect Reserved, TrayState[] Trays);

internal static class DesktopState
{
    private const uint Preserve = Win32.NoMove | Win32.NoSize | Win32.NoActivate | Win32.NoOwnerZOrder;
    private const uint PreserveZOrder = Preserve | Win32.NoZOrder;

    internal static DesktopSnapshot Capture(int owner, string workspaceId, string dockId)
    {
        var workspace = OwnedWindow(workspaceId, owner);
        var dock = CaptureDock(owner, dockId);
        if (workspace == (nint)dock.Handle)
            throw new InvalidDataException("The dock must be a separate native window.");
        var trays = ExistingTrays();
        if (!trays.Any(tray => tray.Class == "Shell_TrayWnd"))
            throw new InvalidOperationException("The Explorer taskbar is unavailable.");
        var monitor = dock.Monitor;
        return new(workspace, dock, DesktopGeometry.ReserveDock(monitor.Bounds, monitor.Work, dock.DockBounds), trays);
    }

    internal static DockPlacement CaptureDock(int owner, string dockId)
    {
        var dock = OwnedWindow(dockId, owner);
        if (!TryReadWindowFrame(dock, out var rect, out var frame))
            throw new InvalidDataException("The dock window rectangle is unavailable.");
        var monitor = ReadMonitor(Win32.MonitorFromWindow(dock, 0)) ??
            throw new InvalidDataException("The dock must overlap a monitor.");
        var dockBounds = DesktopGeometry.PlaceDock(monitor.Bounds, frame);
        var windowBounds = DesktopGeometry.WindowBoundsForFrame(dockBounds, rect, frame);
        return new(owner, dock, monitor, rect, frame, dockBounds, windowBounds);
    }

    internal static void Apply(DesktopSnapshot state)
    {
        if (!CurrentLayoutMatches(state))
            throw new InvalidOperationException("The overlay monitor changed before activation.");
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
            !Monitors().Any(monitor => monitor.Device == state.Dock.Monitor.Device && monitor.Work == state.Reserved))
            throw new InvalidOperationException("The display did not apply the dock reservation.");
        // Explorer and Chromium can adjust existing windows when the work area changes.
        // Place our own windows against the full monitor after reserving it for other apps.
        PositionWorkspace(state.Dock.OwnerPid, (nint)state.Workspace, state.Dock.Monitor.Bounds);
        PositionDock(state.Dock);
    }

    internal static void PositionDock(DockPlacement state)
    {
        var dock = (nint)state.Handle;
        if (!Win32.OwnedBy(dock, state.OwnerPid))
            throw new InvalidOperationException("The dock closed before placement.");
        PositionWindowFrame(dock, Win32.HwndTopmost, state.DockWindowBounds, state.DockBounds, "dock");
    }

    internal static bool AnchorDock(DockPlacement state)
    {
        var window = (nint)state.Handle;
        if (!Win32.OwnedBy(window, state.OwnerPid) || !Win32.IsWindowVisible(window) ||
            !TryReadWindowFrame(window, out var outer, out var frame) || frame == state.DockBounds)
            return false;

        // Later work-area notifications can still constrain the dock to the usable desktop.
        var bounds = DesktopGeometry.WindowBoundsForFrame(state.DockBounds, outer, frame);
        PositionWindowFrame(window, Win32.HwndTopmost, bounds, state.DockBounds, "dock");
        return true;
    }

    internal static void PositionWorkspace(int owner, nint workspace, Rect target)
    {
        if (!Win32.OwnedBy(workspace, owner) || !TryReadWindowFrame(workspace, out var outer, out var frame))
            throw new InvalidOperationException("The workspace window is unavailable.");
        PositionWindowFrame(workspace, Win32.HwndNotTopmost,
            DesktopGeometry.WindowBoundsForFrame(target, outer, frame), target, "workspace");
    }

    private static void PositionWindowFrame(nint window, nint order, Rect bounds, Rect target, string name)
    {
        // Snap programmatically without letting window size negotiation reapply stale DIP bounds.
        const uint flags = Win32.NoActivate | Win32.NoOwnerZOrder | Win32.AsyncWindowPos | Win32.NoSendChanging;
        if (!Win32.SetWindowPos(window, order, bounds.Left, bounds.Top, bounds.Right - bounds.Left,
                bounds.Bottom - bounds.Top, flags))
            throw new Win32Exception(Marshal.GetLastWin32Error(), $"Could not position the {name} in physical pixels.");
        if (!SpinWait.SpinUntil(() => TryReadWindowFrame(window, out _, out var visible) && visible == target,
                TimeSpan.FromMilliseconds(600)))
            throw new InvalidOperationException($"The visible {name} did not reach its physical bounds {Format(target)}.");
    }

    internal static bool TryReadWindowFrame(nint window, out Rect outer, out Rect visible)
    {
        visible = default;
        if (!Win32.GetWindowRect(window, out outer)) return false;
        // DWM reports physical visible edges. Validate them because hidden windows may return an empty frame.
        visible = Win32.DwmGetFrameBounds(window, Win32.DwmExtendedFrameBounds, out var frame, (uint)Marshal.SizeOf<Rect>()) == 0 &&
            outer.Contains(frame) ? frame : outer;
        return true;
    }

    internal static bool CurrentLayoutMatches(DesktopSnapshot state) =>
        Monitors().Any(monitor => monitor.Device == state.Dock.Monitor.Device && monitor.Bounds == state.Dock.Monitor.Bounds);

    internal static string DescribeDock(int owner, string dockId, DockPlacement? baseline)
    {
        Rect? current = null;
        Rect? frame = null;
        uint dpi = 0;
        if (long.TryParse(dockId, NumberStyles.None, CultureInfo.InvariantCulture, out var raw) &&
            Win32.OwnedBy((nint)raw, owner))
        {
            if (TryReadWindowFrame((nint)raw, out var outer, out var visible))
            {
                current = outer;
                frame = visible;
            }
            dpi = Win32.GetDpiForWindow((nint)raw);
        }
        var monitors = string.Join(", ", Monitors().Select(item => $"{item.Device}: {Format(item.Bounds)} (work {Format(item.Work)})"));
        return $"Requested dock (px): {Format(baseline?.RequestedDock ?? current)}; " +
            $"requested visible frame (px): {Format(baseline?.RequestedFrame ?? frame)}; " +
            $"current dock (px): {Format(current)}; current visible frame (px): {Format(frame)}; " +
            $"dock DPI: {(dpi == 0 ? "unavailable" : dpi.ToString(CultureInfo.InvariantCulture))}; " +
            $"monitor bounds (px): {(monitors.Length == 0 ? "unavailable" : monitors)}.";
    }

    private static string Format(Rect? rect) => rect is { } bounds
        ? $"[{bounds.Left},{bounds.Top} .. {bounds.Right},{bounds.Bottom}]"
        : "unavailable";

    internal static void Restore(DesktopSnapshot state)
    {
        var dock = state.Dock;
        var monitor = dock.Monitor;
        // Attempt each recovery action even when another window or monitor has already disappeared.
        try
        {
            if (Win32.OwnedBy((nint)dock.Handle, dock.OwnerPid))
                _ = Win32.SetWindowPos((nint)dock.Handle, Win32.HwndBottom, 0, 0, 0, 0,
                    Preserve | Win32.HideWindow | Win32.AsyncWindowPos);
            if (Win32.OwnedBy((nint)state.Workspace, dock.OwnerPid))
                _ = Win32.SetWindowPos((nint)state.Workspace, Win32.HwndBottom, 0, 0, 0, 0,
                    Preserve | Win32.AsyncWindowPos);
            var current = Monitors().FirstOrDefault(item => item.Device == monitor.Device);
            var trayStillHidden = state.Trays.Any(tray => StillSameTray(tray) && !Win32.IsWindowVisible((nint)tray.Hwnd));
            if (current != null && DesktopGeometry.ShouldRestore(monitor, current, state.Reserved, trayStillHidden))
                SetWorkArea(monitor.Work);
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
            if (ReadMonitor(monitor) is { } state) result.Add(state);
            return true;
        }, 0);
        return result;
    }

    private static MonitorState? ReadMonitor(nint monitor)
    {
        if (monitor == 0) return null;
        var info = new Win32.MonitorInfo { Size = Marshal.SizeOf<Win32.MonitorInfo>() };
        return Win32.GetMonitorInfo(monitor, ref info) ? new(info.Device, info.Bounds, info.Work) : null;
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
