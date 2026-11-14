using System.Runtime.InteropServices;

namespace StillVoice.SysBridge;

[StructLayout(LayoutKind.Sequential)]
internal readonly record struct Rect(int Left, int Top, int Right, int Bottom)
{
    public bool Contains(Rect other) => other.Left >= Left && other.Top >= Top &&
        other.Right <= Right && other.Bottom <= Bottom && other.Right > other.Left && other.Bottom > other.Top;
}

internal sealed record MonitorState(string Device, Rect Bounds, Rect Work);

internal static class DesktopGeometry
{
    internal static Rect PlaceDock(Rect monitor, Rect requested)
    {
        var height = requested.Bottom - requested.Top;
        if (height <= 0 || height > (monitor.Bottom - monitor.Top) / 4 ||
            Math.Max(monitor.Left, requested.Left) >= Math.Min(monitor.Right, requested.Right) ||
            Math.Max(monitor.Top, requested.Top) >= Math.Min(monitor.Bottom, requested.Bottom))
            throw new InvalidDataException("The dock must overlap its monitor and be a thin strip.");

        // Electron starts the window in DIPs. Preserve its measured physical height and take
        // both horizontal edges and the bottom edge directly from the Win32 monitor.
        return new Rect(monitor.Left, monitor.Bottom - height, monitor.Right, monitor.Bottom);
    }

    internal static Rect WindowBoundsForFrame(Rect targetFrame, Rect measuredWindow, Rect measuredFrame) => new(
        targetFrame.Left - (measuredFrame.Left - measuredWindow.Left),
        targetFrame.Top - (measuredFrame.Top - measuredWindow.Top),
        targetFrame.Right + (measuredWindow.Right - measuredFrame.Right),
        targetFrame.Bottom + (measuredWindow.Bottom - measuredFrame.Bottom));

    internal static Rect ReserveDock(Rect bounds, Rect work, Rect dock)
    {
        if (!bounds.Contains(work) || !bounds.Contains(dock) || dock.Left != bounds.Left ||
            dock.Right != bounds.Right || dock.Bottom != bounds.Bottom ||
            dock.Bottom - dock.Top > (bounds.Bottom - bounds.Top) / 4)
            throw new InvalidDataException("Dock must be a thin strip on the bottom edge of one monitor.");

        var result = work with { Bottom = Math.Min(work.Bottom, dock.Top) };
        if (!bounds.Contains(result)) throw new InvalidDataException("The dock leaves no work area.");
        return result;
    }

    internal static bool ShouldRestore(MonitorState baseline, MonitorState current, Rect applied, bool trayStillHidden = false) =>
        current.Device == baseline.Device && current.Bounds == baseline.Bounds && current.Work != baseline.Work &&
        (current.Work == applied || (trayStillHidden && current.Work == current.Bounds));
}
