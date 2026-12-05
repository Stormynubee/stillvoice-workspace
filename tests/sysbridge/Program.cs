using System.Text;
using StillVoice.SysBridge;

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
