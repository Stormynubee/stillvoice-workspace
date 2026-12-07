using System.Diagnostics;
using System.Runtime.Versioning;
using System.Text.Json;

namespace StillVoice.SysBridge;

internal static class RecoveryWatchdog
{
    internal static async Task<string> WatchAsync(JsonLines input, TextWriter output, TimeSpan timeout, Task panic,
        Func<string, Task<bool>>? handleSwitch = null)
    {
        await JsonLines.WriteAsync(output, BridgeProtocol.Event("ready"));
        while (true)
        {
            var read = Task.Run(async () => await input.ReadAsync());
            var completed = await Task.WhenAny(read, panic, Task.Delay(timeout));
            if (completed == panic) return "panic";
            if (completed != read) return "lease-expired";
            var line = await read;
            if (line == null) return "owner-closed";
            var request = BridgeProtocol.Parse(line);
            if (request.Command == "release") return "released";
            var accepted = true;
            if (request.Command != "ping")
            {
                if (handleSwitch == null || request.Command is not ("enable-switch" or "disconnect")) return "invalid-lease";
                accepted = await handleSwitch(request.Command).WaitAsync(timeout);
            }
            var reply = accepted ? BridgeProtocol.Reply(request) : BridgeProtocol.Error("disconnect-failed", request.Id);
            await JsonLines.WriteAsync(output, reply).WaitAsync(timeout);
        }
    }

    [SupportedOSPlatform("windows")]
    internal static async Task<int> RunAsync(Process bridge, JsonLines input, TextWriter output)
    {
        var snapshotJson = await Task.Run(async () => await input.ReadAsync()).WaitAsync(TimeSpan.FromSeconds(3));
        var snapshot = snapshotJson == null ? null : JsonSerializer.Deserialize<DesktopSnapshot>(snapshotJson, BridgeProtocol.Json);
        if (snapshot?.Dock == null || snapshot.Dock.OwnerPid <= 0 || snapshot.Trays == null || snapshot.Dock.Monitor == null)
            throw new InvalidDataException("Missing desktop recovery state.");

        var panic = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        using var loop = new WinMessageLoop();
        var switchSession = new OverlaySession();
        long switchedAt = 0;

        // Both the global shortcut and the UI request run here on the guardian's native message thread.
        bool Disconnect()
        {
            if (!switchSession.Intercepting) return false;
            var now = Environment.TickCount64;
            if (switchedAt != 0 && now - switchedAt < 4000) return true;
            switchSession.DisconnectFailed();
            if (!SessionSwitch.Request(switchSession)) return false;
            switchedAt = now;
            return true;
        }

        loop.Message += (message, parameter) =>
        {
            if (message == Win32.WmHotkey && parameter == Hotkeys.PanicId)
            {
                switchSession.Disarm();
                panic.TrySetResult();
            }
            else if (message == Win32.WmHotkey && parameter == Hotkeys.DisconnectId)
                _ = Disconnect();
            else if (message == Win32.WmWtsSessionChange && parameter is 1 or 2 or 3 or 4 or 7 or 8)
            {
                switchSession.SetConnected(parameter is 1 or 3 or 8);
                switchedAt = 0;
            }
        };
        await loop.InvokeAsync(window =>
        {
            Hotkeys.Register(window, Hotkeys.PanicId, 0x08);
            Hotkeys.Register(window, Hotkeys.DisconnectId, 0x57);
            if (!Win32.WTSRegisterSessionNotification(window, 0))
                throw new System.ComponentModel.Win32Exception(System.Runtime.InteropServices.Marshal.GetLastWin32Error());
        });

        var reason = "watchdog-failure";
        try
        {
            reason = await WatchAsync(input, output, TimeSpan.FromSeconds(4), panic.Task, async command =>
            {
                var accepted = true;
                await loop.InvokeAsync(_ =>
                {
                    if (command == "enable-switch" && !panic.Task.IsCompleted) switchSession.Arm();
                    else accepted = Disconnect();
                });
                return accepted;
            });
        }
        finally
        {
            try
            {
                // Stop a failed bridge from applying any more state before the independent restore.
                if (reason != "released" && !bridge.HasExited)
                {
                    bridge.Kill();
                    await bridge.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(2));
                }
            }
            finally
            {
                try
                {
                    await loop.InvokeAsync(window =>
                    {
                        switchSession.Disarm();
                        _ = Win32.UnregisterHotKey(window, Hotkeys.DisconnectId);
                        _ = Win32.WTSUnRegisterSessionNotification(window);
                    });
                }
                finally { DesktopState.Restore(snapshot); }
            }
        }
        if (reason == "released")
            await JsonLines.WriteAsync(output, BridgeProtocol.Event("restored"));
        return 0;
    }
}

internal sealed class WatchdogClient : IAsyncDisposable
{
    private readonly Process process;
    private readonly JsonLines response;
    private bool leaseUsable = true;
    private WatchdogClient(Process process)
    {
        this.process = process;
        response = new JsonLines(process.StandardOutput.BaseStream);
    }

    internal static async Task<WatchdogClient> StartAsync(string sid, DesktopSnapshot snapshot)
    {
        var info = new ProcessStartInfo(Environment.ProcessPath!)
        {
            UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true, RedirectStandardOutput = true
        };
        foreach (var arg in new[] { "--watchdog", "--demo-sid", sid, "--owner-pid", Environment.ProcessId.ToString() })
            info.ArgumentList.Add(arg);
        var process = Process.Start(info) ?? throw new InvalidOperationException("Could not start recovery watchdog.");
        var client = new WatchdogClient(process);
        try
        {
            await JsonLines.WriteAsync(process.StandardInput, snapshot);
            await client.ExpectAsync("event", "ready");
            return client;
        }
        catch
        {
            // If startup failed, no desktop state has been applied.
            process.StandardInput.Close();
            process.Dispose();
            throw;
        }
    }

    internal async Task RenewAsync()
    {
        if (!await SendCommandAsync("ping")) throw new IOException("Watchdog lease renewal failed.");
    }

    internal async Task EnableSwitchAsync()
    {
        if (!await SendCommandAsync("enable-switch")) throw new IOException("The global account switch is unavailable.");
    }

    internal Task<bool> DisconnectAsync() => SendCommandAsync("disconnect");

    private async Task<bool> SendCommandAsync(string command)
    {
        try
        {
            await JsonLines.WriteAsync(process.StandardInput, new { v = 1, id = "lease", command })
                .WaitAsync(TimeSpan.FromSeconds(2));
            return await ExpectAsync("id", "lease");
        }
        catch
        {
            leaseUsable = false;
            throw;
        }
    }

    internal async Task<bool> ReleaseAsync()
    {
        if (!leaseUsable) return false;
        try
        {
            await JsonLines.WriteAsync(process.StandardInput, new { v = 1, id = "lease", command = "release" })
                .WaitAsync(TimeSpan.FromSeconds(2));
            await ExpectAsync("event", "restored");
            return true;
        }
        catch (Exception error) when (error is IOException or InvalidOperationException or TimeoutException or JsonException)
        {
            Console.Error.WriteLine("Watchdog restore acknowledgment unavailable.");
            return false;
        }
    }

    private async Task<bool> ExpectAsync(string field, string expected)
    {
        var line = await response.ReadAsync().AsTask().WaitAsync(TimeSpan.FromSeconds(2));
        if (line == null) throw new IOException("The watchdog closed its pipe.");
        using var reply = JsonDocument.Parse(line);
        if (!reply.RootElement.TryGetProperty(field, out var actual) || actual.GetString() != expected)
            throw new IOException("Unexpected watchdog response.");
        if (field != "id") return true;
        if (!reply.RootElement.TryGetProperty("ok", out var ok) || ok.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
            throw new IOException("Invalid watchdog acknowledgment.");
        return ok.GetBoolean();
    }

    public async ValueTask DisposeAsync()
    {
        try
        {
            process.StandardInput.Close();
            await process.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(2));
        }
        catch (Exception error) when (error is TimeoutException or IOException)
        {
            Console.Error.WriteLine("Watchdog process did not close promptly.");
        }
        finally { process.Dispose(); }
    }
}
