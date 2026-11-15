using System.Text;
using System.Text.Json;

namespace StillVoice.SysBridge;

internal sealed class JsonLines(Stream input, int max = 65_536)
{
    private static readonly UTF8Encoding Utf8 = new(false, true);
    private readonly byte[] chunk = new byte[4096];
    private readonly byte[] frame = new byte[max];
    private int offset;
    private int available;

    public async ValueTask<string?> ReadAsync()
    {
        var length = 0;
        while (true)
        {
            if (offset == available)
            {
                available = await input.ReadAsync(chunk);
                offset = 0;
                if (available == 0)
                {
                    if (length != 0) throw new InvalidDataException("Truncated IPC frame.");
                    return null;
                }
            }

            var value = chunk[offset++];
            if (value == '\n')
            {
                if (length != 0 && frame[length - 1] == '\r') length--;
                try { return Utf8.GetString(frame, 0, length); }
                catch (DecoderFallbackException error) { throw new InvalidDataException("Invalid UTF-8.", error); }
            }
            if (length == max) throw new InvalidDataException("IPC frame too large.");
            frame[length++] = value;
        }
    }

    internal static async Task WriteAsync(TextWriter output, object message)
    {
        await output.WriteLineAsync(JsonSerializer.Serialize(message, BridgeProtocol.Json));
        await output.FlushAsync();
    }
}

internal record Request(string Id, string Command, string? Target = null, string? Dock = null);

internal static class BridgeProtocol
{
    internal static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private static readonly HashSet<string> NoArguments = new(StringComparer.Ordinal)
    {
        "ping", "list-apps", "list-windows", "disconnect", "enable-switch", "recover", "release", "telemetry-status"
    };

    internal static Request Parse(string line)
    {
        try
        {
            using var document = JsonDocument.Parse(line, new JsonDocumentOptions { MaxDepth = 5 });
            var root = Fields(document.RootElement);
            var id = Value(root, "id", 64);
            var command = Value(root, "command", 32);
            if (!root.Remove("v", out var version) || version.ValueKind != JsonValueKind.Number ||
                !version.TryGetInt32(out var number) || number != 1)
                throw new InvalidDataException("Unsupported IPC version.");

            if (NoArguments.Contains(command) && root.Count == 0) return new(id, command);
            if (root.Count != 1 || !root.TryGetValue("args", out var arguments))
                throw new InvalidDataException("Unexpected request fields.");

            var fields = Fields(arguments);
            return command switch
            {
                "arm" when fields.Count == 2 => new(id, command,
                    Value(fields, "workspace", 20), Value(fields, "dock", 20)),
                "launch-app" or "activate-window" when fields.Count == 1 => new(id, command, Value(fields, "id", 64)),
                _ => throw new InvalidDataException("Unknown command or argument.")
            };
        }
        catch (JsonException error) { throw new InvalidDataException("Invalid JSON.", error); }
    }

    private static Dictionary<string, JsonElement> Fields(JsonElement value)
    {
        if (value.ValueKind != JsonValueKind.Object) throw new InvalidDataException("Expected an object.");
        var fields = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
        foreach (var field in value.EnumerateObject())
            if (!fields.TryAdd(field.Name, field.Value)) throw new InvalidDataException("Duplicate field.");
        return fields;
    }

    private static string Value(Dictionary<string, JsonElement> fields, string name, int maxLength)
    {
        if (!fields.Remove(name, out var field) || field.ValueKind != JsonValueKind.String)
            throw new InvalidDataException("Missing or invalid " + name + ".");
        var value = field.GetString()!;
        if (value.Length == 0 || value.Length > maxLength ||
            value.Any(c => !char.IsAsciiLetterOrDigit(c) && c is not '-' and not '_' and not ':'))
            throw new InvalidDataException("Invalid " + name + ".");
        return value;
    }

    internal static object Reply(Request request, object? data = null) => new { v = 1, id = request.Id, ok = true, data };
    internal static object Error(string error, string? id = null) => new { v = 1, id, ok = false, error };
    internal static object Event(string kind, object? data = null) => new { v = 1, @event = kind, data };
}
