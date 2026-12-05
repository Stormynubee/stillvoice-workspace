using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using System.Security.Cryptography;
using System.Text;

namespace StillVoice.SysBridge;

internal sealed class NativeApps
{
    private record App(string Id, string Name, string Path, bool Shortcut);
    private Dictionary<string, App> catalog = new(StringComparer.Ordinal);

    [SupportedOSPlatform("windows")]
    internal object[] List()
    {
        var system = Environment.SystemDirectory;
        var apps = new List<App>
        {
            new("notepad", "Notepad", Path.Combine(system, "notepad.exe"), false),
            new("calculator", "Calculator", Path.Combine(system, "calc.exe"), false),
            new("explorer", "File Explorer", Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe"), false)
        };

        var terminalAlias = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "Microsoft", "WindowsApps", "wt.exe");
        if (File.Exists(terminalAlias)) apps.Add(new("terminal", "Windows Terminal", terminalAlias, false));

        var roots = new[] { Environment.GetFolderPath(Environment.SpecialFolder.Programs),
            Environment.GetFolderPath(Environment.SpecialFolder.CommonPrograms) };
        var shellType = Type.GetTypeFromProgID("WScript.Shell");
        if (shellType != null && Activator.CreateInstance(shellType) is { } shell)
        {
            try
            {
                var seen = new HashSet<string>(apps.Select(app => app.Path), StringComparer.OrdinalIgnoreCase);
                foreach (var link in roots.SelectMany(ScanLinks).Take(800))
                {
                    var target = LocalExecutable(shell, link);
                    if (target != null && seen.Add(target))
                        apps.Add(new(LinkId(link), Path.GetFileNameWithoutExtension(link), link, true));
                    if (apps.Count >= 256) break;
                }
            }
            finally { _ = Marshal.FinalReleaseComObject(shell); }
        }

        catalog = apps.ToDictionary(app => app.Id, StringComparer.Ordinal);
        return apps.OrderBy(app => app.Name, StringComparer.CurrentCultureIgnoreCase)
            .Select(app => (object)new { id = app.Id, name = app.Name }).ToArray();
    }

    [SupportedOSPlatform("windows")]
    internal string? Launch(string id)
    {
        if (!catalog.TryGetValue(id, out var app)) return "app-unavailable";
        try
        {
            if (!File.Exists(app.Path)) return "app-unavailable";
            if (app.Shortcut)
            {
                var shellType = Type.GetTypeFromProgID("WScript.Shell");
                if (shellType == null || Activator.CreateInstance(shellType) is not { } shell)
                    return "app-unavailable";
                try { if (LocalExecutable(shell, app.Path) == null) return "app-unavailable"; }
                finally { _ = Marshal.FinalReleaseComObject(shell); }
            }

            using var process = Process.Start(new ProcessStartInfo(app.Path) { UseShellExecute = true });
            return null;
        }
        catch (Exception error) when (error is Win32Exception or InvalidOperationException or COMException)
        {
            return "launch-failed";
        }
    }

    internal static IEnumerable<string> ScanLinks(string root)
    {
        if (root.Length == 0 || !FixedLocalPath(root) || !Directory.Exists(root) ||
            File.GetAttributes(root).HasFlag(FileAttributes.ReparsePoint)) return [];
        try
        {
            return Directory.GetFiles(root, "*.lnk", new EnumerationOptions
            {
                RecurseSubdirectories = true, IgnoreInaccessible = true, MaxRecursionDepth = 8,
                AttributesToSkip = FileAttributes.ReparsePoint
            }).Order(StringComparer.OrdinalIgnoreCase);
        }
        catch (IOException) { return []; }
        catch (UnauthorizedAccessException) { return []; }
    }

    internal static string LinkId(string path)
    {
        var digest = SHA256.HashData(Encoding.UTF8.GetBytes(Path.GetFullPath(path).ToUpperInvariant()));
        return "link-" + Convert.ToHexString(digest.AsSpan(0, 12)).ToLowerInvariant();
    }

    [SupportedOSPlatform("windows")]
    private static string? LocalExecutable(object shell, string link)
    {
        object? shortcut = null;
        try
        {
            shortcut = ((dynamic)shell).CreateShortcut(link);
            string target = ((dynamic)shortcut!).TargetPath;
            return Path.GetExtension(target).Equals(".exe", StringComparison.OrdinalIgnoreCase) &&
                FixedLocalPath(target) && File.Exists(target) ? target : null;
        }
        catch (COMException) { return null; }
        finally { if (shortcut != null && Marshal.IsComObject(shortcut)) _ = Marshal.FinalReleaseComObject(shortcut); }
    }

    private static bool FixedLocalPath(string path) =>
        Path.IsPathFullyQualified(path) && Path.GetPathRoot(path) is { Length: 3 } root &&
        root[1] == ':' && new DriveInfo(root).DriveType == DriveType.Fixed;
}
