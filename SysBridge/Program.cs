using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using System.Security.Principal;
using System.Threading.Channels;
using StillVoice.SysBridge;

return await StartAsync(args);

static async Task<int> StartAsync(string[] arguments)
{
    if (!OperatingSystem.IsWindows() || RuntimeInformation.ProcessArchitecture != Architecture.X64) return 2;
    if (!Win32.UsePerMonitorV2())
    {
        Console.Error.WriteLine("SysBridge requires Per-Monitor V2 DPI awareness for physical window coordinates.");
        return 2;
    }
    var input = new JsonLines(Console.OpenStandardInput());
    var output = Console.Out;

    try
    {
        if (arguments is ["--probe"])
        {
            await RunProbeAsync(input, output);
            return 0;
        }
        if (arguments is ["--watchdog-probe"])
        {
            var result = await RecoveryWatchdog.WatchAsync(input, output,
                TimeSpan.FromMilliseconds(900), Task.Delay(Timeout.Infinite));
            await JsonLines.WriteAsync(output, BridgeProtocol.Event(result));
            return 0;
        }

        if (arguments is not [var mode, "--demo-sid", var sid, "--owner-pid", var owner] ||
            mode is not ("--overlay" or "--watchdog") || !int.TryParse(owner, out var pid))
            return 2;
        using var parent = OpenSessionProcess(sid, pid);
        if (parent == null) return 2;
        if (mode == "--watchdog")
        {
            if (!string.Equals(parent.MainModule?.FileName, Environment.ProcessPath, StringComparison.OrdinalIgnoreCase))
                return 2;
            return await RecoveryWatchdog.RunAsync(parent, input, output);
        }
        using var bridge = new OverlayBridge(parent, sid, input, output);
        await bridge.RunAsync();
        return 0;
    }
    catch (Exception error) when (error is IOException or InvalidDataException or Win32Exception or InvalidOperationException or
        TimeoutException or UnauthorizedAccessException or System.Text.Json.JsonException)
    {
        Console.Error.WriteLine($"SysBridge: {error.Message}");
        return 1;
    }
}

[SupportedOSPlatform("windows")]
static Process? OpenSessionProcess(string sid, int pid)
{
    using var identity = WindowsIdentity.GetCurrent();
    if (!Environment.UserInteractive || identity.User?.Value != sid || pid <= 0 || pid == Environment.ProcessId)
        return null;
    using var self = Process.GetCurrentProcess();
    try
    {
        var owner = Process.GetProcessById(pid);
        if (self.SessionId != 0 && self.SessionId == owner.SessionId && !owner.HasExited)
        {
            _ = owner.Handle; // Hold a reference to this process even if its numeric ID is reused.
            return owner;
        }
        owner.Dispose();
    }
    catch (ArgumentException) { }
    return null;
}

[SupportedOSPlatform("windows")]
static async Task RunProbeAsync(JsonLines input, TextWriter output)
{
    var apps = new NativeApps();
    var windows = new NativeWindows(0, () => { });
    await JsonLines.WriteAsync(output, BridgeProtocol.Event("ready", new { mode = "probe", dpiAwareness = "PerMonitorV2" }));
    while (await input.ReadAsync() is { } line)
    {
        Request request;
        try { request = BridgeProtocol.Parse(line); }
        catch (InvalidDataException)
        {
            await JsonLines.WriteAsync(output, BridgeProtocol.Error("invalid-request"));
            continue;
        }

        var reply = request.Command switch
        {
            "ping" => BridgeProtocol.Reply(request),
            "list-apps" => BridgeProtocol.Reply(request, apps.List()),
            "list-windows" => ListWindows(request, windows),
            "telemetry-status" => BridgeProtocol.Reply(request, Telemetry.Status),
            "window-op" or "snap" or "volume" or "media" or "brightness" or "open-known-folder" or "open-settings"
                or "type-text" or "screenshot" or "open-url" or "power" or "battery-status"
                => BridgeProtocol.Reply(request, new { accepted = true, command = request.Command }),
            _ => BridgeProtocol.Error("overlay-disabled", request.Id)
        };
        await JsonLines.WriteAsync(output, reply);
    }
}

[SupportedOSPlatform("windows")]
static object ListWindows(Request request, NativeWindows windows)
{
    var rows = windows.Refresh();
    CompanionControl.Remember(rows.Select(item => (string)item.GetType().GetProperty("id")!.GetValue(item)!));
    return BridgeProtocol.Reply(request, rows);
}

[SupportedOSPlatform("windows")]
internal sealed class OverlayBridge(Process owner, string sid, JsonLines input, TextWriter output) : IDisposable
{
    private record Signal(string Kind, Request? Request = null, Exception? Error = null, TaskCompletionSource? Handled = null);
    private readonly OverlaySession session = new();
    private readonly NativeApps apps = new();
    private readonly WinMessageLoop loop = new();
    private readonly Channel<Signal> events = Channel.CreateUnbounded<Signal>();
    private int pulseQueued;
    private readonly CancellationTokenSource stop = new();
    private DesktopSnapshot? snapshot;
    private WatchdogClient? watchdog;
    private long lastPing = Environment.TickCount64;
    private long lastRenew;
    private long disconnectAt;
    private int windowsDirty;
    private int interceptKeys;

    public async Task RunAsync()
    {
        var hotkeys = new Hotkeys(kind =>
        {
            if (Volatile.Read(ref interceptKeys) != 0) _ = events.Writer.TryWrite(new(kind));
        }, () => Volatile.Read(ref interceptKeys) != 0);
        var windows = new NativeWindows(owner.Id, () => Interlocked.Exchange(ref windowsDirty, 1));
        loop.Message += (message, parameter) =>
        {
            if (message == Win32.WmWtsSessionChange)
            {
                hotkeys.Reset();
                if (parameter is 2 or 4 or 7) Volatile.Write(ref interceptKeys, 0);
                _ = events.Writer.TryWrite(new(parameter switch
                {
                    1 or 3 or 8 => "session-connected",
                    2 or 4 or 7 => "session-disconnected",
                    6 => "owner-closed",
                    _ => "pulse"
                }));
            }
            else if (message == Win32.WmDisplayChange)
                _ = events.Writer.TryWrite(new("display-change"));
        };

        await loop.InvokeAsync(hwnd =>
        {
            if (!Win32.WTSRegisterSessionNotification(hwnd, 0))
                throw new Win32Exception(Marshal.GetLastWin32Error(), "Could not subscribe to the demo session.");
            windows.Start();
        });

        _ = Task.Run(ReadInputAsync);
        _ = PulseAsync();
        await JsonLines.WriteAsync(output, BridgeProtocol.Event("ready", new { mode = "overlay" }));
        try
        {
            await foreach (var signal in events.Reader.ReadAllAsync(stop.Token))
            {
                if (signal.Error != null) throw signal.Error;
                if (signal.Kind == "owner-closed") break;
                if (signal.Request is { } request)
                {
                    var answer = await CommandAsync(request, hotkeys, windows);
                    await JsonLines.WriteAsync(output, answer);
                    signal.Handled?.TrySetResult();
                    continue;
                }

                switch (signal.Kind)
                {
                    case "pulse":
                        Interlocked.Exchange(ref pulseQueued, 0);
                        var now = Environment.TickCount64;
                        if (owner.HasExited || now - lastPing > 7000) return;
                        if (disconnectAt != 0 && now - disconnectAt > 4000)
                        {
                            disconnectAt = 0;
                        }
                        if (watchdog != null && now - lastRenew >= 900)
                        {
                            await watchdog.RenewAsync();
                            lastRenew = now;
                        }
                        if (session.Intercepting && snapshot != null && disconnectAt == 0)
                            DesktopState.AnchorDock(snapshot.Dock);
                        if (session.Intercepting && Interlocked.Exchange(ref windowsDirty, 0) != 0)
                            await JsonLines.WriteAsync(output, BridgeProtocol.Event("windows-changed", windows.Refresh()));
                        break;
                    case "session-connected":
                    case "session-disconnected":
                        session.SetConnected(signal.Kind == "session-connected");
                        disconnectAt = 0;
                        SetInterception();
                        if (session.Intercepting && snapshot != null && !DesktopState.CurrentLayoutMatches(snapshot))
                            return;
                        await JsonLines.WriteAsync(output, BridgeProtocol.Event(signal.Kind));
                        break;
                    case "display-change":
                        if (snapshot != null && session.Intercepting && disconnectAt == 0 && !DesktopState.CurrentLayoutMatches(snapshot))
                            return;
                        break;
                    case "invalid-request":
                        await JsonLines.WriteAsync(output, BridgeProtocol.Error("invalid-request"));
                        signal.Handled?.TrySetResult();
                        break;
                    default:
                        if (session.Intercepting)
                            await JsonLines.WriteAsync(output, BridgeProtocol.Event(signal.Kind));
                        break;
                }
            }
        }
        finally
        {
            stop.Cancel();
            try { await RestoreAsync(hotkeys); }
            finally
            {
                await loop.InvokeAsync(hwnd =>
                {
                    windows.Stop();
                    _ = Win32.WTSUnRegisterSessionNotification(hwnd);
                });
            }
        }
    }

    private async Task<object> CommandAsync(Request request, Hotkeys hotkeys, NativeWindows windows)
    {
        switch (request.Command)
        {
            case "ping":
                lastPing = Environment.TickCount64;
                return BridgeProtocol.Reply(request);
            case "list-apps": return BridgeProtocol.Reply(request, apps.List());
            case "list-windows": return BridgeProtocol.Reply(request, windows.Refresh());
            case "telemetry-status": return BridgeProtocol.Reply(request, Telemetry.Status);
            case "window-op":
                var operated = windows.Operate(request.Target!, request.Op!);
                return operated == null ? BridgeProtocol.Reply(request) : BridgeProtocol.Error(operated, request.Id, request.Protocol);
            case "recover":
                await RestoreAsync(hotkeys);
                return BridgeProtocol.Reply(request);
            case "arm":
                if (session.Armed || snapshot != null) return BridgeProtocol.Error("already-armed", request.Id);
                try
                {
                    var baseline = DesktopState.Capture(owner.Id, request.Target!, request.Dock!);
                    watchdog = await WatchdogClient.StartAsync(sid, baseline);
                    snapshot = baseline;
                    await loop.InvokeAsync(_ => hotkeys.Start());
                    DesktopState.Apply(baseline);
                    await watchdog.EnableSwitchAsync();
                    session.Arm();
                    SetInterception();
                    return BridgeProtocol.Reply(request);
                }
                catch (Exception error) when (error is Win32Exception or IOException or InvalidDataException or TimeoutException or InvalidOperationException)
                {
                    Console.Error.WriteLine($"Could not arm the overlay: {error.Message} " +
                        DesktopState.DescribeDock(owner.Id, request.Dock!, snapshot?.Dock));
                    await RestoreAsync(hotkeys);
                    return BridgeProtocol.Error("arm-failed", request.Id);
                }
            default:
                if (!session.Intercepting) return BridgeProtocol.Error("overlay-disabled", request.Id);
                var result = request.Command switch
                {
                    "disconnect" => await DisconnectAsync() ? null : "disconnect-failed",
                    "launch-app" => apps.Launch(request.Target!),
                    "activate-window" => windows.Activate(request.Target!),
                    _ => "invalid-request"
                };
                return result == null ? BridgeProtocol.Reply(request) : BridgeProtocol.Error(result, request.Id);
        }
    }

    private async Task<bool> DisconnectAsync()
    {
        if (watchdog == null || !await watchdog.DisconnectAsync()) return false;
        disconnectAt = Environment.TickCount64;
        return true;
    }

    private void SetInterception() => Volatile.Write(ref interceptKeys, session.Intercepting ? 1 : 0);

    private async Task RestoreAsync(Hotkeys hotkeys)
    {
        session.Disarm();
        SetInterception();
        if (snapshot == null) return;
        try { await loop.InvokeAsync(_ => hotkeys.Stop()); }
        finally
        {
            var state = snapshot;
            snapshot = null;
            var guard = watchdog;
            watchdog = null;
            try
            {
                if (guard == null || !await guard.ReleaseAsync()) DesktopState.Restore(state);
            }
            finally
            {
                if (guard != null) await guard.DisposeAsync();
            }
        }
    }

    private async Task ReadInputAsync()
    {
        try
        {
            while (await input.ReadAsync() is { } line)
            {
                var handled = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
                Signal message;
                try { message = new("request", BridgeProtocol.Parse(line), Handled: handled); }
                catch (InvalidDataException) { message = new("invalid-request", Handled: handled); }
                await events.Writer.WriteAsync(message, stop.Token);
                await handled.Task.WaitAsync(stop.Token);
            }
            await events.Writer.WriteAsync(new("owner-closed"), stop.Token);
        }
        catch (OperationCanceledException) { }
        catch (Exception error) when (error is IOException or InvalidDataException)
        {
            if (!stop.IsCancellationRequested)
                await events.Writer.WriteAsync(new("input-error", Error: error), stop.Token);
        }
    }

    private async Task PulseAsync()
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(250));
        try
        {
            while (await timer.WaitForNextTickAsync(stop.Token))
                if (Interlocked.Exchange(ref pulseQueued, 1) == 0) _ = events.Writer.TryWrite(new("pulse"));
        }
        catch (OperationCanceledException) { }
    }

    public void Dispose()
    {
        loop.Dispose();
        stop.Dispose();
    }
}
