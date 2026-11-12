using System.Collections.Concurrent;
using System.ComponentModel;
using System.Runtime.InteropServices;

namespace StillVoice.SysBridge;

internal sealed class WinMessageLoop : IDisposable
{
    private const uint WorkMessage = Win32.WmApp + 1, StopMessage = Win32.WmApp + 2;
    private readonly Win32.WindowProc procedure;
    private readonly ConcurrentQueue<Action> pending = new();
    private readonly TaskCompletionSource started = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly Thread thread;
    private nint hwnd;
    internal event Action<uint, nuint>? Message;

    internal WinMessageLoop()
    {
        procedure = Procedure;
        thread = new Thread(Run) { IsBackground = true, Name = "SysBridge Win32 messages" };
        thread.Start();
        started.Task.GetAwaiter().GetResult();
    }

    internal Task InvokeAsync(Action<nint> action)
    {
        var done = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        pending.Enqueue(() =>
        {
            try { action(hwnd); done.TrySetResult(); }
            catch (Exception error) { done.TrySetException(error); }
        });
        if (!Win32.PostMessage(hwnd, WorkMessage, 0, 0))
            done.TrySetException(new Win32Exception(Marshal.GetLastWin32Error()));
        return done.Task.WaitAsync(TimeSpan.FromSeconds(2));
    }

    private void Run()
    {
        try
        {
            var instance = Win32.GetModuleHandle(null);
            var type = new Win32.WindowClass { Instance = instance, Name = "StillVoice.SysBridge.Messages", Proc = procedure };
            if (Win32.RegisterClass(ref type) == 0) throw new Win32Exception(Marshal.GetLastWin32Error());
            hwnd = Win32.CreateWindowEx(0x08000080, type.Name, "", 0x80000000, 0, 0, 0, 0, 0, 0, instance, 0);
            if (hwnd == 0) throw new Win32Exception(Marshal.GetLastWin32Error());
            started.SetResult();
            while (Win32.GetMessage(out var message, 0, 0, 0) > 0)
                _ = Win32.DispatchMessage(ref message);
        }
        catch (Exception error) { started.TrySetException(error); }
        finally
        {
            if (hwnd != 0) Win32.DestroyWindow(hwnd);
            hwnd = 0;
        }
    }

    private nint Procedure(nint window, uint message, nuint wparam, nint lparam)
    {
        switch (message)
        {
            case WorkMessage:
                while (pending.TryDequeue(out var action)) action();
                return 0;
            case StopMessage:
                Win32.PostQuitMessage(0);
                return 0;
            case Win32.WmHotkey:
            case Win32.WmWtsSessionChange:
            case Win32.WmDisplayChange:
                Message?.Invoke(message, wparam);
                break;
        }
        return Win32.DefWindowProc(window, message, wparam, lparam);
    }

    public void Dispose()
    {
        if (hwnd != 0) _ = Win32.PostMessage(hwnd, StopMessage, 0, 0);
        _ = thread.Join(TimeSpan.FromSeconds(2));
    }
}
