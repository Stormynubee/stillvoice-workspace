using System.Text;
using StillVoice.SysBridge;

if (args is ["--dock-smoke", var owner, var dock, var workspace] && int.TryParse(owner, out var pid) &&
    long.TryParse(workspace, out var workspaceHandle))
{
    // Exercise the same HWND placement as production on a disposable Electron window.
    // The isolated placement does not access Explorer or the monitor work area settings.
    if (!OperatingSystem.IsWindows() || !Win32.UsePerMonitorV2()) return 2;
    var state = DesktopState.CaptureDock(pid, dock);
    Check(((long)Win32.GetWindowLongPtr((nint)state.Handle, -16) & 0x00040000) == 0, "Dock retained WS_THICKFRAME.");
    try
    {
        DesktopState.PositionWorkspace(pid, (nint)workspaceHandle, state.Monitor.Bounds);
        DesktopState.PositionDock(state);
    }
    catch (InvalidOperationException error)
    {
        Console.Error.WriteLine($"{error.Message} {DesktopState.DescribeDock(pid, dock, state)}");
        return 1;
    }
    Check(DesktopState.TryReadWindowFrame((nint)workspaceHandle, out _, out var background) &&
        background == state.Monitor.Bounds, "Workspace did not cover the monitor.");
    Check(DesktopState.TryReadWindowFrame((nint)state.Handle, out var outer, out var visible));
    Check(visible == state.DockBounds && outer == visible, DesktopState.DescribeDock(pid, dock, state));
    Check(!DesktopState.AnchorDock(state), "An already aligned dock should be left alone.");

    // Model Windows shifting the dock upward by one work-area strip after layout changes.
    var dockHeight = visible.Bottom - visible.Top;
    var flags = Win32.NoSize | Win32.NoZOrder | Win32.NoActivate | Win32.NoSendChanging;
    Check(Win32.SetWindowPos((nint)state.Handle, 0, outer.Left, outer.Top - dockHeight, 0, 0, flags),
        "Could not simulate a work-area adjustment.");
    Check(SpinWait.SpinUntil(() => DesktopState.TryReadWindowFrame((nint)state.Handle, out _, out var shifted) &&
        shifted.Bottom == state.DockBounds.Top, TimeSpan.FromMilliseconds(600)), "The simulated dock did not move.");
    Check(DesktopState.AnchorDock(state), "The shifted dock should be put back at the edge.");
    Check(DesktopState.TryReadWindowFrame((nint)state.Handle, out _, out visible) && visible == state.DockBounds,
        "The shifted dock did not return to the screen edge.");
    Check(!DesktopState.AnchorDock(state), "Rechecking the corrected dock should leave it alone.");
    Console.WriteLine(DesktopState.DescribeDock(pid, dock, state));
    Console.WriteLine($"Workspace covers {background.Right - background.Left}x{background.Bottom - background.Top} physical pixels.");
    Console.WriteLine("A dock shifted to the work-area edge returned to the physical display edge.");
    return 0;
}

var tests = new (string Name, Action Run)[]
{
    ("Both Windows taps open Start once", () =>
    {
        foreach (var key in new[] { 0x5B, 0x5C })
        {
            var keys = new ShortcutKeys();
            Key(keys, key, true, true);
            Key(keys, key, true, true);
            Key(keys, key, false, true, "open-start");
        }
    }),
    ("Windows shell chords suppress both edges and do not open Start", () =>
    {
        foreach (var key in new[] { 0x44, 0x45, 0x52, 0x49, 0x53, 0x41, 0x4E })
        {
            var keys = new ShortcutKeys();
            Key(keys, 0x5B, true, true);
            Key(keys, key, true, true);
            Key(keys, 0x5B, false, true);
            Key(keys, key, false, true);
        }
    }),
    ("Win+Tab and Win+L open the corresponding UI", () =>
    {
        foreach (var (key, intent) in new[] { (0x09, "open-window-switcher"), (0x4C, "show-lock-screen") })
        {
            var keys = new ShortcutKeys();
            Key(keys, 0x5C, true, true);
            Key(keys, key, true, true, intent);
            Key(keys, key, true, true);
            Key(keys, key, false, true);
            Key(keys, 0x5C, false, true);
        }
    }),
    ("Alt+Tab and Ctrl+Esc are consumed without eating modifier releases", () =>
    {
        var keys = new ShortcutKeys();
        Key(keys, 0xA4, true, false);
        Key(keys, 0x09, true, true, "open-window-switcher");
        Key(keys, 0xA4, false, false);
        Key(keys, 0x09, false, true);
        Key(keys, 0xA2, true, false);
        Key(keys, 0x1B, true, true);
        Key(keys, 0x1B, false, true);
        Key(keys, 0xA2, false, false);
    }),
    ("SAS, account switching, panic and ordinary input pass through the hook", () =>
    {
        var keys = new ShortcutKeys();
        foreach (var key in new[] { 0xA2, 0xA4, 0xA0, 0x2E, 0x57, 0x08, 0x43 })
        {
            Key(keys, key, true, false);
        }
        foreach (var key in new[] { 0x43, 0x08, 0x57, 0x2E, 0xA0, 0xA4, 0xA2 })
        {
            Key(keys, key, false, false);
        }
    }),
    ("Entering overlay mid-keypress leaves the existing input alone", () =>
    {
        var keys = new ShortcutKeys();
        Key(keys, 0x5B, false, false);
        Key(keys, 0x09, false, false);
    }),
    ("Protocol validates version, shape, and command allowlist", () =>
    {
        Check(BridgeProtocol.Parse("""{"v":1,"id":"ok","command":"ping"}""").Command == "ping");
        foreach (var input in new[]
        {
            """{"v":2,"id":"x","command":"ping"}""",
            """{"v":1,"id":"x","command":"execute","args":"calc.exe"}""",
            """{"v":1,"id":"x","id":"z","command":"ping"}""",
            """{"v":1,"id":"x","command":"ping","args":{}}""",
            """{"v":1,"id":"x","command":"activate-window","args":{"id":"1","extra":2}}""",
            """{"v":1,"id":"x","command":"arm","args":{"workspace":"1","dock":17}}""",
            "[]", "{"
        })
        {
            Throws<InvalidDataException>(() => BridgeProtocol.Parse(input));
        }
    }),
    ("JSON lines reject oversized and truncated frames", () =>
    {
        using var stream = new MemoryStream(Encoding.UTF8.GetBytes("abc\r\nxy\n"));
        var lines = new JsonLines(stream, 4);
        Check(lines.ReadAsync().AsTask().GetAwaiter().GetResult() == "abc");
        Check(lines.ReadAsync().AsTask().GetAwaiter().GetResult() == "xy");
        Check(lines.ReadAsync().AsTask().GetAwaiter().GetResult() is null);
        foreach (var input in new[] { "abcde\n", "abc" })
        {
            using var invalid = new MemoryStream(Encoding.UTF8.GetBytes(input));
            Throws<InvalidDataException>(() => new JsonLines(invalid, 4).ReadAsync().AsTask().GetAwaiter().GetResult());
        }
    }),
    ("Dock keeps a bottom strip on its physical monitor and retains other edges", () =>
    {
        var bounds = new Rect(-1920, 0, 0, 1080);
        var work = new Rect(-1880, 0, 0, 1080);
        Check(DesktopGeometry.ReserveDock(bounds, work, new Rect(-1920, 1032, 0, 1080)) ==
            new Rect(-1880, 0, 0, 1032));
        Throws<InvalidDataException>(() => DesktopGeometry.ReserveDock(bounds, work, new Rect(0, 0, 900, 10)));
    }),
    ("125% DPI rounding is snapped to the physical monitor edges", () =>
    {
        var monitor = new Rect(0, 0, 1366, 768);
        var requested = new Rect(0, 694, 1367, 769);
        var dock = DesktopGeometry.PlaceDock(monitor, requested);
        Check(dock == new Rect(0, 693, 1366, 768));
        Check(DesktopGeometry.ReserveDock(monitor, monitor, dock) == new Rect(0, 0, 1366, 693));
    }),
    ("150% DPI rounding preserves the strip height on a negative-origin display", () =>
    {
        var monitor = new Rect(-1601, -30, 0, 871);
        var requested = new Rect(-1600, 780, 1, 870);
        var dock = DesktopGeometry.PlaceDock(monitor, requested);
        Check(dock == new Rect(-1601, 781, 0, 871));
        Check(DesktopGeometry.ReserveDock(monitor, monitor, dock) == new Rect(-1601, -30, 0, 781));
    }),
    ("Dock placement rejects an off-display or oversized request", () =>
    {
        var monitor = new Rect(0, 0, 1366, 768);
        Throws<InvalidDataException>(() => DesktopGeometry.PlaceDock(monitor, new Rect(0, 768, 1366, 843)));
        Throws<InvalidDataException>(() => DesktopGeometry.PlaceDock(monitor, new Rect(0, 400, 1366, 768)));
    }),
    ("Visible dock height and alignment exclude the reported invisible borders", () =>
    {
        var monitor = new Rect(0, 0, 1920, 1080);
        var outer = new Rect(-9, 1005, 1934, 1094);
        var visible = new Rect(0, 1005, 1920, 1080);
        var dock = DesktopGeometry.PlaceDock(monitor, visible);
        Check(dock == visible);
        Check(DesktopGeometry.WindowBoundsForFrame(dock, outer, visible) == outer);
        Check(DesktopGeometry.ReserveDock(monitor, new Rect(0, 0, 1920, 1020), dock).Bottom == 1005);
    }),
    ("Moving a visible frame compensates for asymmetric outer borders", () =>
    {
        var outer = new Rect(-11, 780, 1604, 893);
        var visible = new Rect(0, 784, 1600, 874);
        var target = new Rect(0, 810, 1600, 900);
        Check(DesktopGeometry.WindowBoundsForFrame(target, outer, visible) == new Rect(-11, 806, 1604, 919));
        Check(DesktopGeometry.WindowBoundsForFrame(target, visible, visible) == target);
    }),
    ("Watchdog recovery state round-trips with the dock placement", () =>
    {
        var monitor = new MonitorState("DISPLAY1", new Rect(0, 0, 1920, 1080), new Rect(0, 0, 1920, 1020));
        var frame = new Rect(0, 1005, 1920, 1080);
        var placement = new DockPlacement(7, 11, monitor, frame, frame, frame, frame);
        var original = new DesktopSnapshot(13, placement, new Rect(0, 0, 1920, 1005), [new(17, 19, "Shell_TrayWnd")]);
        var json = System.Text.Json.JsonSerializer.Serialize(original, BridgeProtocol.Json);
        var recovered = System.Text.Json.JsonSerializer.Deserialize<DesktopSnapshot>(json, BridgeProtocol.Json);
        Check(recovered is not null && recovered.Dock == original.Dock && recovered.Workspace == original.Workspace &&
            recovered.Reserved == original.Reserved && recovered.Trays.SequenceEqual(original.Trays));
    }),
    ("Restoring a work area needs the same display and the saved baseline or our reservation", () =>
    {
        var before = new MonitorState("DISPLAY1", new Rect(0, 0, 1920, 1080), new Rect(0, 0, 1920, 1040));
        var applied = new Rect(0, 0, 1920, 1010);
        Check(DesktopGeometry.ShouldRestore(before, before with { Work = applied }, applied));
        Check(!DesktopGeometry.ShouldRestore(before, before, applied));
        Check(DesktopGeometry.ShouldRestore(before, before with { Work = before.Bounds }, applied, trayStillHidden: true));
        Check(!DesktopGeometry.ShouldRestore(before, before with { Work = before.Bounds }, applied));
        Check(!DesktopGeometry.ShouldRestore(before, before with { Work = new Rect(0, 0, 1920, 980) }, applied));
        Check(!DesktopGeometry.ShouldRestore(before, before with { Device = "DISPLAY2", Work = applied }, applied));
        Check(!DesktopGeometry.ShouldRestore(before, before with { Bounds = new Rect(0, 0, 1920, 1200), Work = applied }, applied));
    }),
    ("Disconnect leaves the armed overlay intact; recovery disarms it", () =>
    {
        var session = new OverlaySession();
        Check(!session.TryRequestDisconnect());
        session.Arm();
        Check(session.TryRequestDisconnect());
        Check(!session.TryRequestDisconnect());
        session.SetConnected(false);
        Check(session.Armed && !session.Intercepting);
        session.SetConnected(true);
        Check(session.Armed && session.Intercepting && session.TryRequestDisconnect());
        session.DisconnectFailed();
        Check(session.TryRequestDisconnect());
        session.Disarm();
        Check(!session.Armed && !session.TryRequestDisconnect());
    }),
    ("Watchdog forwards arming and Quick Settings disconnect through its native switch handler", () =>
    {
        using var input = new MemoryStream(Encoding.UTF8.GetBytes(
            "{\"v\":1,\"id\":\"one\",\"command\":\"enable-switch\"}\n" +
            "{\"v\":1,\"id\":\"two\",\"command\":\"disconnect\"}\n" +
            "{\"v\":1,\"id\":\"three\",\"command\":\"release\"}\n"));
        using var output = new StringWriter();
        var calls = new List<string>();
        var result = RecoveryWatchdog.WatchAsync(new JsonLines(input), output, TimeSpan.FromSeconds(2),
            Task.Delay(Timeout.Infinite), command =>
            {
                calls.Add(command);
                return Task.FromResult(true);
            }).GetAwaiter().GetResult();
        Check(result == "released");
        Check(calls.SequenceEqual(["enable-switch", "disconnect"]));
        Check(output.ToString().Contains("\"id\":\"two\",\"ok\":true"));
    }),
    ("Shortcut scanner finds only local Start Menu link files and stable opaque IDs", () =>
    {
        var root = Directory.CreateTempSubdirectory("stillvoice-catalog-");
        try
        {
            var programs = root.CreateSubdirectory("Apps");
            var link = Path.Combine(programs.FullName, "Example.lnk");
            File.WriteAllText(link, "");
            File.WriteAllText(Path.Combine(programs.FullName, "Web.url"), "");
            File.WriteAllText(Path.Combine(programs.FullName, "Program.exe"), "");
            var files = NativeApps.ScanLinks(root.FullName).ToList();
            Check(files.SequenceEqual([link]));
            Check(NativeApps.LinkId(link) == NativeApps.LinkId(link.ToUpperInvariant()));
            Check(!NativeApps.LinkId(link).Contains("Example"));
        }
        finally
        {
            root.Delete(true);
        }
    })
};
var failed = 0;
foreach (var test in tests)
{
    try { test.Run(); Console.WriteLine($"PASS {test.Name}"); }
    catch (Exception exception) { failed++; Console.Error.WriteLine($"FAIL {test.Name}: {exception}"); }
}
Console.WriteLine($"{tests.Length - failed}/{tests.Length} passed");
return failed == 0 ? 0 : 1;

static void Key(ShortcutKeys keys, int key, bool down, bool swallow, string? intent = null)
{
    var result = keys.Handle(key, down);
    Check(result.Suppress == swallow && result.Intent == intent,
        $"Key 0x{key:X} down={down}: expected {swallow}/{intent}, got {result}");
}

static void Check(bool condition, string message = "Assertion failed")
{
    if (!condition) throw new InvalidOperationException(message);
}

static void Throws<T>(Action action) where T : Exception
{
    try { action(); }
    catch (T) { return; }
    throw new InvalidOperationException($"Expected {typeof(T).Name}");
}
