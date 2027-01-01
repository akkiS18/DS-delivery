using System.Runtime.InteropServices;
using System.Windows;

namespace DsAdmin.App;

public partial class App : Application
{
    private Mutex? _mutex;
    private EventWaitHandle? _wake;

    [DllImport("user32.dll")] private static extern bool AllowSetForegroundWindow(int processId);

    protected override async void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);
        DispatcherUnhandledException += (_, a) => { AppPaths.Log("ui: " + a.Exception); a.Handled = true; };
        AppDomain.CurrentDomain.UnhandledException += (_, a) => AppPaths.Log("fatal: " + a.ExceptionObject);
        TaskScheduler.UnobservedTaskException += (_, a) => { AppPaths.Log("task: " + a.Exception); a.SetObserved(); };

        var name = "DsAdmin_" + (AppPaths.TestFolder == null ? "main" : "test");
        _wake = new EventWaitHandle(false, EventResetMode.AutoReset, name + "_wake");
        _mutex = new Mutex(true, name, out var first);
        if (!first)
        {
            // Already running, maybe only by the clock: that one comes to the front instead of a second program.
            AllowSetForegroundWindow(-1);
            _wake.Set();
            Shutdown();
            return;
        }

        var window = new MainWindow();
        SessionEnding += (_, _) => window.Quit();
        ThreadPool.RegisterWaitForSingleObject(_wake, (_, _) => Dispatcher.BeginInvoke(window.ShowFront), null, Timeout.Infinite, executeOnlyOnce: false);
        await window.StartAsync(hidden: e.Args.Contains("--minimized", StringComparer.OrdinalIgnoreCase));
    }
}
