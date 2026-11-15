using System.Text.Json;
using System.Runtime.InteropServices;
var gate = new object();
void Write(object message) { lock (gate) Console.WriteLine(JsonSerializer.Serialize(message)); }
void Later(string kind) => _ = Task.Run(async () => { await Task.Delay(300); Write(new { v = 1, @event = kind }); });
Write(new { v = 1, @event = "ready", data = new { mode = "overlay" } });
while (Console.ReadLine() is { } line)
{
    using var input = JsonDocument.Parse(line);
    var id = input.RootElement.GetProperty("id").GetString();
    var command = input.RootElement.GetProperty("command").GetString();
    if (command == "arm")
    {
        var handle = (nint)long.Parse(input.RootElement.GetProperty("args").GetProperty("dock").GetString()!);
        if (!IsWindowVisible(handle))
        {
            Write(new { v = 1, id, ok = false, error = "dock-hidden-before-arm" });
            continue;
        }
    }
    object data = command switch
    {
        "list-apps" => new[] { new { id = "notepad", name = "Notepad" } },
        "list-windows" => new[] { new { id = "window-1", title = "Demo native window", minimized = false, active = true } },
        _ => null
    };
    Write(new { v = 1, id, ok = true, data });
    if (command == "launch-app") Later("open-window-switcher");
    if (command == "activate-window") Later("show-lock-screen");
    if (command == "disconnect") _ = Task.Run(async () =>
    {
        Write(new { v = 1, @event = "session-disconnected" });
        await Task.Delay(2300);
        Environment.Exit(5);
    });
}

[DllImport("user32")] static extern bool IsWindowVisible(nint hwnd);
