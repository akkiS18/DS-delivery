using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Threading;
using DsAdmin.Core;
using Hardcodet.Wpf.TaskbarNotification;
using Microsoft.Web.WebView2.Core;

namespace DsAdmin.App;

/// <summary>
/// The frame around the screens: window, clock icon, side notifications and the door to the server. Everything the administrator sees is the page
/// (apps/customer-miniapp/src/admin-desktop), bundled in the "web" folder beside the exe; the page has no access to the internet or the session.
/// </summary>
public partial class MainWindow : Window
{
    /// <summary>.example never exists on the internet, so there is no DNS question and no delay (Microsoft's advice for a mapped folder).</summary>
    private const string Host = "ds-admin.example";

    private readonly Prefs _prefs = Prefs.Load(AppPaths.Prefs);
    private readonly ApiDoor _door = new(ApiDoor.Handler(), new DpapiTokenStore(), AppPaths.Server, AppPaths.Version, $"Kompyuter ({Environment.MachineName})");
    private readonly DispatcherTimer _tick = new() { Interval = TimeSpan.FromSeconds(5) };
    private readonly ToastWindow _toasts = new();
    private readonly TaskbarIcon _tray;
    private readonly CancellationTokenSource _stop = new();
    private bool _quitting;

    public MainWindow()
    {
        InitializeComponent();
        // Never bigger than the screen: a laptop with large letters has less room than the window would like.
        var area = SystemParameters.WorkArea;
        (MinWidth, MinHeight) = (Math.Min(1180, area.Width), Math.Min(680, area.Height));
        (Width, Height) = (Math.Clamp(_prefs.Width, MinWidth, Math.Max(MinWidth, SystemParameters.VirtualScreenWidth)), Math.Clamp(_prefs.Height, MinHeight, Math.Max(MinHeight, SystemParameters.VirtualScreenHeight)));
        if (_prefs.Left == null) (Width, Height) = (Math.Min(Width, area.Width), Math.Min(Height, area.Height));
        if (_prefs.Fits(SystemParameters.VirtualScreenLeft, SystemParameters.VirtualScreenTop, SystemParameters.VirtualScreenWidth, SystemParameters.VirtualScreenHeight))
        {
            Left = _prefs.Left!.Value;
            Top = _prefs.Top!.Value;
        }
        else WindowStartupLocation = WindowStartupLocation.CenterScreen;

        var open = new MenuItem { Header = "Oçiş" };
        open.Click += (_, _) => ShowFront();
        var quit = new MenuItem { Header = "Dasturni butunlay yopiş" };
        quit.Click += (_, _) => Quit();
        _tray = new TaskbarIcon { ToolTipText = "DS Admin", IconSource = Icon, ContextMenu = new ContextMenu { Items = { open, quit } } };
        _tray.TrayLeftMouseUp += (_, _) => ShowFront();

        _toasts.Pressed += (key, action) => Tell(new { @event = "notice", key, action });
        _tick.Tick += (_, _) => Tell(new { @event = "tick" });
        Activated += (_, _) => Tell(new { @event = "active", active = true });
        Deactivated += (_, _) => Tell(new { @event = "active", active = false });
    }

    public async Task StartAsync(bool hidden)
    {
        if (hidden)
        {
            // The page needs a real window to start in; it is put away before anybody can see it.
            ShowActivated = false;
            ShowInTaskbar = false;
            WindowState = WindowState.Minimized;
        }
        else WindowState = _prefs.Maximized ? WindowState.Maximized : WindowState.Normal;
        Show();
        try
        {
            var options = new CoreWebView2EnvironmentOptions("--disable-background-timer-throttling --disable-renderer-backgrounding") { Language = "uz" };
            await Page.EnsureCoreWebView2Async(await CoreWebView2Environment.CreateAsync(null, Path.Combine(AppPaths.Data, "WebView"), options));
        }
        catch (Exception e)
        {
            AppPaths.Log("webview: " + e);
            MessageBox.Show(e is WebView2RuntimeNotFoundException ? "Windows ning Microsoft Edge WebView2 qismi topilmadi. Uni Microsoft saytidan örnatib, dasturni qayta oçing." : "Dastur oynasi oçilmadi. Kompyuterni qayta yoqib köring.", "DS Admin");
            Quit();
            return;
        }
        SetUpPage(Page.CoreWebView2);
        Page.CoreWebView2.Navigate($"https://{Host}/admin-desktop.html");
        if (hidden)
        {
            Hide();
            ShowActivated = true;
            ShowInTaskbar = true;
        }
        _tick.Start();
        // Each point is handed to the page at once; while the window is put away nobody looks at the map.
        var live = new LiveLine(_door, (id, lat, lng) => Dispatcher.BeginInvoke(() => { if (IsVisible) Tell(new { @event = "courier", id, lat, lng }); }));
        _ = Task.Run(() => live.RunAsync(_stop.Token));
    }

    private void SetUpPage(CoreWebView2 web)
    {
        var s = web.Settings;
        s.AreDefaultContextMenusEnabled = s.IsStatusBarEnabled = s.IsZoomControlEnabled = s.AreBrowserAcceleratorKeysEnabled = false;
        s.IsPasswordAutosaveEnabled = s.IsGeneralAutofillEnabled = s.IsSwipeNavigationEnabled = s.AreHostObjectsAllowed = false;
        s.IsNonClientRegionSupportEnabled = true; // the top bar of the page moves the window
#if DEBUG
        s.AreDevToolsEnabled = true;
#else
        s.AreDevToolsEnabled = false;
#endif
        web.SetVirtualHostNameToFolderMapping(Host, AppPaths.Web, CoreWebView2HostResourceAccessKind.DenyCors);
        web.NavigationStarting += (_, e) => e.Cancel = !IsOurs(e.Uri);
        web.NewWindowRequested += (_, e) =>
        {
            e.Handled = true;
            // The only links on the screens are the credits of the map.
            if (Uri.TryCreate(e.Uri, UriKind.Absolute, out var u) && u.Scheme == "https" && (u.Host == "openstreetmap.org" || u.Host.EndsWith(".openstreetmap.org") || u.Host == "maplibre.org"))
                Process.Start(new ProcessStartInfo(u.AbsoluteUri) { UseShellExecute = true });
        };
        web.PermissionRequested += (_, e) => e.State = CoreWebView2PermissionState.Deny;
        web.DownloadStarting += (_, e) => e.Cancel = true;
        web.WebMessageReceived += OnMessage;
        web.ProcessFailed += (_, e) =>
        {
            AppPaths.Log($"webview process: {e.ProcessFailedKind} {e.Reason}");
            if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited) Dispatcher.BeginInvoke(Restart);
            else if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited) Dispatcher.BeginInvoke(() => Page.CoreWebView2?.Reload());
        };
    }

    private static bool IsOurs(string? uri) => Uri.TryCreate(uri, UriKind.Absolute, out var u) && u.Scheme == "https" && u.Host == Host;

    /// <summary>async void: the page's question must never close the program, whatever is in it.</summary>
    private async void OnMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!IsOurs(e.Source) || PageMessage.Read(e.WebMessageAsJson) is not { } m) return;
        try
        {
            switch (m.Kind)
            {
                case "api":
                    Post(PageMessage.Answer(m.Id, await _door.CallAsync(m.Text("method") ?? "", m.Text("path") ?? "", m.Text("body"))));
                    break;
                case "upload":
                    Post(PageMessage.Answer(m.Id, await _door.UploadAsync(m.Text("path") ?? "", m.Text("type") ?? "", m.Text("data") ?? "")));
                    break;
                case "picture":
                    Post(PageMessage.Answer(m.Id, await _door.PictureAsync(m.Text("path") ?? "")));
                    break;
                case "info":
                    Post(PageMessage.Answer(m.Id, new { _door.SignedIn, AppPaths.Version, autostart = Autostart.IsOn(), _prefs.SeenNews, AppPaths.Server }));
                    Tell(new { @event = "active", active = IsActive });
                    break;
                case "autostart":
                    Autostart.Set(m.Flag("on"));
                    Post(PageMessage.Answer(m.Id, Autostart.IsOn()));
                    break;
                case "window":
                    if (m.Text("cmd") == "min") WindowState = WindowState.Minimized;
                    else if (m.Text("cmd") == "max") WindowState = WindowState == WindowState.Maximized ? WindowState.Normal : WindowState.Maximized;
                    else if (m.Text("cmd") == "close") Close();
                    else if (m.Text("cmd") == "show") ShowFront();
                    break;
                case "notices": _toasts.Update(m.Notices()); break;
                case "copy": Clipboard.SetDataObject(m.Text("text") ?? "", true); break;
                case "save":
                    await Dispatcher.Yield(DispatcherPriority.Background); // a dialog opened inside the page's own event would freeze the page
                    Post(PageMessage.Answer(m.Id, SaveTable(m.Text("name"), m.Text("text") ?? "")));
                    break;
                case "news": _prefs.SeenNews = m.Keys(); _prefs.Save(AppPaths.Prefs); break;
                case "signout": _door.SignOut(); _prefs.SeenNews = null; _prefs.Save(AppPaths.Prefs); break;
            }
        }
        catch (Exception x) { AppPaths.Log($"message {m.Kind}: {x}"); }
    }

    /// <summary>The page has no way to the disk: it hands over the text, and only the place chosen here is written.</summary>
    private string SaveTable(string? name, string text)
    {
        var ask = new Microsoft.Win32.SaveFileDialog { FileName = SaveName.Clean(name), DefaultExt = ".csv", AddExtension = true, Filter = "Excel jadvali (*.csv)|*.csv", OverwritePrompt = true };
        if (ask.ShowDialog(this) != true) return "cancelled";
        try { File.WriteAllText(ask.FileName, text, new System.Text.UTF8Encoding(false)); return "saved"; }
        catch (Exception x) when (x is IOException or UnauthorizedAccessException) { AppPaths.Log($"save: {x.Message}"); return "failed"; } // most often: the old file is open in Excel
    }

    private void Tell(object e) => Post(System.Text.Json.JsonSerializer.Serialize(e));
    private void Post(string json)
    {
        if (!_quitting) Page.CoreWebView2?.PostWebMessageAsJson(json);
    }

    public void ShowFront()
    {
        if (!IsVisible) Show();
        if (WindowState == WindowState.Minimized) WindowState = _prefs.Maximized ? WindowState.Maximized : WindowState.Normal;
        Activate();
        Page.Focus();
    }

    /// <summary>The cross only puts the window away: notifications keep coming. The clock icon's menu closes the program.</summary>
    protected override void OnClosing(CancelEventArgs e)
    {
        KeepPlace();
        if (!_quitting) { e.Cancel = true; Hide(); }
        base.OnClosing(e);
    }

    protected override void OnStateChanged(EventArgs e)
    {
        if (WindowState != WindowState.Minimized) _prefs.Maximized = WindowState == WindowState.Maximized;
        base.OnStateChanged(e);
    }

    private void KeepPlace()
    {
        var r = RestoreBounds;
        if (!r.IsEmpty) (_prefs.Left, _prefs.Top, _prefs.Width, _prefs.Height) = (r.Left, r.Top, r.Width, r.Height);
        _prefs.Save(AppPaths.Prefs);
    }

    public void Quit()
    {
        if (_quitting) return;
        KeepPlace();
        _quitting = true;
        _tick.Stop();
        _stop.Cancel();
        _tray.Dispose();
        _toasts.Close();
        Close();
        Application.Current.Shutdown();
    }

    /// <summary>The browser part died as a whole (an update of Edge, no memory): only a new start brings it back.</summary>
    private void Restart()
    {
        if (_quitting) return;
        Process.Start(new ProcessStartInfo("cmd.exe", $"/c timeout /t 2 /nobreak >nul & start \"\" \"{Environment.ProcessPath}\"{(IsVisible ? "" : " --minimized")}") { CreateNoWindow = true, UseShellExecute = false });
        Quit();
    }

    // ---- no title bar of Windows: the page draws its own top line. The side and bottom edges stay Windows' own, so the size can be pulled as usual.
    private const int WmNcCalcSize = 0x83, SmCySizeFrame = 33, SmCxPaddedBorder = 92;
    [StructLayout(LayoutKind.Sequential)] private struct Rect { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] private static extern IntPtr DefWindowProc(IntPtr h, int m, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
    [DllImport("user32.dll")] private static extern bool IsZoomed(IntPtr h);
    [DllImport("user32.dll")] private static extern uint GetDpiForWindow(IntPtr h);
    [DllImport("user32.dll")] private static extern int GetSystemMetricsForDpi(int i, uint dpi);

    protected override void OnSourceInitialized(EventArgs e)
    {
        base.OnSourceInitialized(e);
        var source = (HwndSource)PresentationSource.FromVisual(this)!;
        source.AddHook(Frame);
        SetWindowPos(source.Handle, IntPtr.Zero, 0, 0, 0, 0, 0x27); // same place and size, frame counted again
    }

    private static IntPtr Frame(IntPtr h, int msg, IntPtr w, IntPtr l, ref bool handled)
    {
        if (msg != WmNcCalcSize || w == IntPtr.Zero) return IntPtr.Zero;
        var top = Marshal.PtrToStructure<Rect>(l).Top;
        DefWindowProc(h, msg, w, l);
        var r = Marshal.PtrToStructure<Rect>(l);
        var dpi = GetDpiForWindow(h);
        // A maximized window hangs over the edge of the screen by the width of its frame.
        r.Top = top + (IsZoomed(h) ? GetSystemMetricsForDpi(SmCySizeFrame, dpi) + GetSystemMetricsForDpi(SmCxPaddedBorder, dpi) : 0);
        Marshal.StructureToPtr(r, l, false);
        handled = true;
        return IntPtr.Zero;
    }
}
