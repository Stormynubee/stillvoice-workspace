namespace StillVoice.SysBridge;

internal readonly record struct KeyDecision(bool Suppress, string? Intent = null);

internal sealed class ShortcutKeys
{
    private const int LeftWin = 0x5B, RightWin = 0x5C, Tab = 0x09, Escape = 0x1B, L = 0x4C;
    private readonly bool[] downKeys = new bool[256];
    private readonly bool[] swallowed = new bool[256];
    private bool winTap;

    internal KeyDecision Handle(int key, bool down)
    {
        if ((uint)key >= downKeys.Length) return default;
        var wasDown = downKeys[key];
        downKeys[key] = down;
        if (!down)
        {
            var suppress = swallowed[key];
            swallowed[key] = false;
            if (key is not (LeftWin or RightWin)) return new(suppress);
            var start = suppress && winTap && !Win;
            if (!Win) winTap = false;
            return new(suppress, start ? "open-start" : null);
        }

        if (wasDown) return new(swallowed[key]);
        if (key is LeftWin or RightWin)
        {
            winTap = !downKeys[key == LeftWin ? RightWin : LeftWin] && !Alt && !Control && !Shift;
            return Consume(key, null);
        }

        if (Win)
        {
            winTap = false;
            var intent = !Alt && !Control ? key switch
            {
                Tab => "open-window-switcher",
                L when !Shift => "show-lock-screen",
                _ => null
            } : null;
            // Leave Windows' secure attention and the independently registered recovery chords available.
            if (Control && Alt && (key == 0x2E || (Shift && key is 0x57 or 0x08))) return default;
            return Consume(key, intent);
        }

        if (key == Tab && Alt && !Control) return Consume(key, "open-window-switcher");
        if (key == Escape && Control && !Alt && !Shift) return Consume(key, null);
        return default;
    }

    internal void Reset()
    {
        Array.Clear(downKeys);
        Array.Clear(swallowed);
        winTap = false;
    }

    private bool Win => downKeys[LeftWin] || downKeys[RightWin];
    private bool Alt => downKeys[0x12] || downKeys[0xA4] || downKeys[0xA5];
    private bool Control => downKeys[0x11] || downKeys[0xA2] || downKeys[0xA3];
    private bool Shift => downKeys[0x10] || downKeys[0xA0] || downKeys[0xA1];

    private KeyDecision Consume(int key, string? intent)
    {
        swallowed[key] = true;
        return new(true, intent);
    }
}
