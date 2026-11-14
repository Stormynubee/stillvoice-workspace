namespace StillVoice.SysBridge;

internal static class Telemetry
{
    internal static object Status => new { connected = false, state = "device-contract-required" };
}
