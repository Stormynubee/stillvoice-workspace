namespace StillVoice.SysBridge;

internal sealed class OverlaySession
{
    private bool connected = true;
    private bool disconnectPending;
    internal bool Armed { get; private set; }
    internal bool Intercepting => Armed && connected;

    internal void Arm() => Armed = true;
    internal void Disarm() => Armed = disconnectPending = false;

    internal bool TryRequestDisconnect()
    {
        if (!Intercepting || disconnectPending) return false;
        disconnectPending = true;
        return true;
    }

    internal void SetConnected(bool value)
    {
        connected = value;
        disconnectPending = false;
    }

    internal void DisconnectFailed() => disconnectPending = false;
}
