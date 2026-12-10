using System.Net;
using System.Text.Json;

namespace StillVoice.SysBridge;

internal static class CompanionControl
{
    private static readonly HashSet<string> Windows = new(StringComparer.Ordinal);
    internal static readonly string[] Folders = ["documents", "desktop", "downloads", "pictures"];
    internal static readonly string[] Settings =
    [
        "ms-settings:network-wifi", "ms-settings:bluetooth", "ms-settings:display", "ms-settings:sound",
        "ms-settings:easeofaccess", "ms-settings:mousetouchpad", "ms-settings:keyboard",
        "ms-settings:notifications", "ms-settings:nightlight", "ms-settings:batterysaver"
    ];

    internal static void Remember(IEnumerable<string> ids)
    {
        Windows.Clear();
        foreach (var id in ids) Windows.Add(id);
    }

    internal static bool Known(string? id) => id != null && Windows.Contains(id);

    internal static string? TypingBlock(bool isPassword, bool elevated, string? text)
    {
        if (isPassword) return "password-field";
        if (elevated) return "elevated-window";
        if (string.IsNullOrEmpty(text) || text.Length > 2000 || text.Any(char.IsControl)) return "invalid-text";
        return null;
    }

    internal static bool UrlAllowed(string? value)
    {
        if (string.IsNullOrEmpty(value) || value.Length > 300 || !Uri.TryCreate(value, UriKind.Absolute, out var uri))
            return false;
        if (uri.Scheme != Uri.UriSchemeHttps || !string.IsNullOrEmpty(uri.UserInfo)) return false;
        if (IPAddress.TryParse(uri.IdnHost, out _) || uri.IdnHost.Contains(':')) return false;
        return uri.IdnHost.Length > 0 && !uri.IdnHost.Equals("localhost", StringComparison.OrdinalIgnoreCase);
    }

    internal static Request Parse(string id, string command, Dictionary<string, JsonElement> fields)
    {
        string Need(string name)
        {
            if (!fields.Remove(name, out var field) || field.ValueKind != JsonValueKind.String)
                throw new InvalidDataException("Missing or invalid " + name + ".");
            return field.GetString() ?? "";
        }
        Request Done(string? hwnd = null, string? op = null, string? text = null)
        {
            if (fields.Count != 0) throw new InvalidDataException("Unexpected request fields.");
            return new Request(id, command, hwnd, null, 2, op, null, text);
        }
        return command switch
        {
            "window-op" => CheckWindow(Need("hwnd"), Need("op"), ["minimize", "maximize", "restore", "close"], Done),
            "snap" => CheckWindow(Need("hwnd"), Need("side"), ["left", "right", "top"], Done),
            "volume" => Volume(id, fields),
            "media" => EnumOp(id, "media", Need("op"), ["play", "pause", "next", "previous"], fields),
            "brightness" => EnumOp(id, "brightness", Need("op"), ["up", "down"], fields),
            "open-known-folder" => Folder(id, Need("name"), fields),
            "open-settings" => Setting(id, Need("uri"), fields),
            "type-text" => Text(id, fields),
            "screenshot" when fields.Count == 0 => new Request(id, command, Protocol: 2),
            "open-url" => Url(id, Need("url"), fields),
            "power" => EnumOp(id, "power", Need("op"), ["lock", "sleep", "sign-out", "restart", "shutdown"], fields),
            "battery-status" when fields.Count == 0 => new Request(id, command, Protocol: 2),
            _ => throw new InvalidDataException("Unknown command or argument.")
        };
    }

    private static Request CheckWindow(string hwnd, string op, string[] allowed, Func<string?, string?, string?, Request> done)
    {
        if (!Known(hwnd)) throw new InvalidDataException("stale-hwnd");
        if (!allowed.Contains(op)) throw new InvalidDataException("Unknown command or argument.");
        return done(hwnd, op, null);
    }

    private static Request Volume(string id, Dictionary<string, JsonElement> fields)
    {
        var op = fields.Remove("op", out var raw) && raw.ValueKind == JsonValueKind.String ? raw.GetString() : null;
        int? number = null;
        if (fields.Remove("value", out var value))
        {
            if (value.ValueKind != JsonValueKind.Number || !value.TryGetInt32(out var parsed) || parsed < 0 || parsed > 100)
                throw new InvalidDataException("Missing or invalid value.");
            number = parsed;
        }
        if (fields.Count != 0 || op is not ("up" or "down" or "set" or "mute"))
            throw new InvalidDataException("Unknown command or argument.");
        if (op == "set" && number == null) throw new InvalidDataException("Missing or invalid value.");
        if (op != "set" && number != null) throw new InvalidDataException("Unexpected request fields.");
        return new Request(id, "volume", Protocol: 2, Op: op, Number: number);
    }

    private static Request EnumOp(string id, string command, string op, string[] allowed, Dictionary<string, JsonElement> fields)
    {
        if (fields.Count != 0 || !allowed.Contains(op)) throw new InvalidDataException("Unknown command or argument.");
        return new Request(id, command, Protocol: 2, Op: op);
    }

    private static Request Folder(string id, string name, Dictionary<string, JsonElement> fields)
    {
        if (fields.Count != 0 || !Folders.Contains(name)) throw new InvalidDataException("Unknown command or argument.");
        return new Request(id, "open-known-folder", name, Protocol: 2);
    }

    private static Request Setting(string id, string uri, Dictionary<string, JsonElement> fields)
    {
        if (fields.Count != 0 || !Settings.Contains(uri)) throw new InvalidDataException("Unknown command or argument.");
        return new Request(id, "open-settings", uri, Protocol: 2);
    }

    private static Request Text(string id, Dictionary<string, JsonElement> fields)
    {
        if (!fields.Remove("text", out var text) || text.ValueKind != JsonValueKind.String || fields.Count != 0)
            throw new InvalidDataException("Missing or invalid text.");
        var value = text.GetString() ?? "";
        if (TypingBlock(false, false, value) != null) throw new InvalidDataException("invalid-text");
        return new Request(id, "type-text", Protocol: 2, Text: value);
    }

    private static Request Url(string id, string url, Dictionary<string, JsonElement> fields)
    {
        if (fields.Count != 0 || !UrlAllowed(url)) throw new InvalidDataException("invalid-url");
        return new Request(id, "open-url", Protocol: 2, Text: url);
    }
}
