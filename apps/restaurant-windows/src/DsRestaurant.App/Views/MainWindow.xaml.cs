using System.ComponentModel;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Threading;
using DsRestaurant.App.Native;
using DsRestaurant.App.ViewModels;
using DsRestaurant.Core.Common;
using Hardcodet.Wpf.TaskbarNotification;
using Microsoft.Win32;

namespace DsRestaurant.App.Views;

public partial class MainWindow : Window
{
    private const double DesiredWindowWidth = 1160;
    private const double DesiredWindowHeight = 720;
    private const double BaseMinWidth = 760;
    private const double BaseMinHeight = 520;
    private const double CompactRailBreakpoint = 960;

    private readonly MainViewModel _viewModel;
    private readonly DispatcherTimer _minimizeTimer;
    private bool _isExplicitExit;
    private bool _eventsCleanedUp;
    private bool _isCompactNav;

    public MainWindow(MainViewModel viewModel)
    {
        InitializeComponent();
        _viewModel = viewModel;
        DataContext = viewModel;

        _viewModel.OnAttentionRequired += HandleAttentionRequired;

        // Plan section 7 & 10: Auto-lock finance on Windows session lock
        SystemEvents.SessionSwitch += OnSessionSwitch;
        SystemEvents.DisplaySettingsChanged += OnDisplaySettingsChanged;

        // Plan section 7 & 10: Auto-lock finance if minimized > 2 minutes
        _minimizeTimer = new DispatcherTimer
        {
            Interval = TimeSpan.FromMinutes(2)
        };
        _minimizeTimer.Tick += (_, _) =>
        {
            _minimizeTimer.Stop();
            _viewModel.FinanceVm.LockCommand.Execute(null);
            _viewModel.OrdersVm.RelockHistory();
        };

        StateChanged += MainWindow_StateChanged;
        SizeChanged += MainWindow_SizeChanged;
        Activated += MainWindow_Activated;

        FitToCurrentWorkArea(useSavedBounds: true);
        UpdateCompactNavigation(Width);
    }

    protected override void OnSourceInitialized(EventArgs e)
    {
        base.OnSourceInitialized(e);
        TitleBar.Apply(this);
        FitToCurrentWorkArea(useSavedBounds: true);
    }

    private void MainWindow_Activated(object? sender, EventArgs e)
    {
        UpdateCompactNavigation(ActualWidth > 0 ? ActualWidth : Width);
    }

    private void MainWindow_SizeChanged(object sender, SizeChangedEventArgs e)
    {
        UpdateCompactNavigation(e.NewSize.Width);
    }

    private void UpdateCompactNavigation(double windowWidth)
    {
        bool compact = windowWidth > 0 && windowWidth < CompactRailBreakpoint;
        if (compact == _isCompactNav && NavColumn.Width.Value == (compact ? 68 : 204)) return;

        _isCompactNav = compact;
        NavColumn.Width = new GridLength(compact ? 68 : 204);

        var labelVis = compact ? Visibility.Collapsed : Visibility.Visible;
        BrandTextPanel.Visibility = labelVis;
        NavOrdersLabel.Visibility = labelVis;
        NavReservationsLabel.Visibility = labelVis;
        NavMenuLabel.Visibility = labelVis;
        NavFinanceLabel.Visibility = labelVis;
        NavSettingsLabel.Visibility = labelVis;
        ProfileTextPanel.Visibility = labelVis;
    }

    private void OnDisplaySettingsChanged(object? sender, EventArgs e)
    {
        Dispatcher.BeginInvoke(new Action(() =>
        {
            FitToCurrentWorkArea(useSavedBounds: false);
        }));
    }

    private void FitToCurrentWorkArea(bool useSavedBounds)
    {
        var work = SystemParameters.WorkArea;
        if (work.Width <= 0 || work.Height <= 0) return;

        double? savedLeft = useSavedBounds ? AppSettings.WindowLeft : Left;
        double? savedTop = useSavedBounds ? AppSettings.WindowTop : Top;
        double? savedWidth = useSavedBounds ? AppSettings.WindowWidth : Width;
        double? savedHeight = useSavedBounds ? AppSettings.WindowHeight : Height;

        var fit = WindowBoundsFit.Fit(
            DesiredWindowWidth,
            DesiredWindowHeight,
            BaseMinWidth,
            BaseMinHeight,
            work.Left,
            work.Top,
            work.Width,
            work.Height,
            savedLeft,
            savedTop,
            savedWidth,
            savedHeight);

        MinWidth = fit.EffectiveMinWidth;
        MinHeight = fit.EffectiveMinHeight;

        if (WindowState != WindowState.Maximized)
        {
            Width = fit.Width;
            Height = fit.Height;
            Left = fit.Left;
            Top = fit.Top;
        }

        if (useSavedBounds && (AppSettings.WindowMaximized == true || fit.ShouldMaximize))
        {
            WindowState = WindowState.Maximized;
        }
    }

    private void SaveCurrentBounds()
    {
        if (WindowState == WindowState.Minimized) return;

        bool maximized = WindowState == WindowState.Maximized;
        var rect = maximized ? RestoreBounds : new Rect(Left, Top, Width, Height);
        AppSettings.SaveWindowBounds(rect.Left, rect.Top, rect.Width, rect.Height, maximized);
    }

    private void MainWindow_StateChanged(object? sender, EventArgs e)
    {
        if (WindowState == WindowState.Minimized)
        {
            _minimizeTimer.Start();
        }
        else
        {
            _minimizeTimer.Stop();
            if (WindowState == WindowState.Normal)
            {
                FitToCurrentWorkArea(useSavedBounds: false);
            }
        }
    }

    private void OnSessionSwitch(object sender, SessionSwitchEventArgs e)
    {
        if (e.Reason == SessionSwitchReason.SessionLock)
        {
            Dispatcher.BeginInvoke(new Action(() =>
            {
                _viewModel.FinanceVm.LockCommand.Execute(null);
                _viewModel.OrdersVm.RelockHistory();
            }));
        }
    }

    private void HandleAttentionRequired()
    {
        // 1. Flash taskbar (Plan section 135)
        var handle = new WindowInteropHelper(this).Handle;
        if (handle != IntPtr.Zero)
        {
            WindowNativeMethods.FlashWindow(handle);
        }

        // 2. If window is not active or hidden in tray, notify
        if (!IsVisible || WindowState == WindowState.Minimized)
        {
            TrayIcon.ShowBalloonTip(
                "Yangi buyurtma!",
                "Oshxonaga yangi buyurtma keldi. Qabul qilish uchun bosing.",
                BalloonIcon.Info);
        }
    }

    public void PrepareForShutdown()
    {
        _isExplicitExit = true;
        CleanupResources();
    }

    private void CleanupResources()
    {
        if (_eventsCleanedUp) return;
        _eventsCleanedUp = true;

        _minimizeTimer.Stop();
        SystemEvents.SessionSwitch -= OnSessionSwitch;
        SystemEvents.DisplaySettingsChanged -= OnDisplaySettingsChanged;
        try
        {
            TrayIcon.Dispose();
        }
        catch
        {
            // Ignore tray cleanup failure during shutdown.
        }
    }

    protected override void OnClosing(CancelEventArgs e)
    {
        SaveCurrentBounds();

        if (_isExplicitExit)
        {
            CleanupResources();
            base.OnClosing(e);
            return;
        }

        // On Login screen (not authenticated), closing X exits the program immediately instead of hiding to tray.
        if (!_viewModel.IsAuthenticated)
        {
            _isExplicitExit = true;
            CleanupResources();
            base.OnClosing(e);
            return;
        }

        if (AppSettings.HideToTrayOnClose)
        {
            // Plan section 138: Closing the window (X) hides it to the tray; process keeps running.
            e.Cancel = true;
            Hide();
            TrayIcon.ShowBalloonTip(
                "DS Restaurant",
                "Dastur trayga yashirildi. Yangi buyurtmalar kelganda xabar beriladi.",
                BalloonIcon.Info);
            return;
        }

        // "hide to tray" is off: confirm before actually closing.
        var answer = MessageBox.Show(
            this,
            "Yangi buyurtmalar eshitilmaydi. Chiqilsinmi?",
            "DS Restaurant — Chiqish",
            MessageBoxButton.YesNo,
            MessageBoxImage.Question,
            MessageBoxResult.No);

        if (answer != MessageBoxResult.Yes)
        {
            e.Cancel = true;
            return;
        }

        _isExplicitExit = true;
        CleanupResources();
        base.OnClosing(e);
    }

    protected override void OnClosed(EventArgs e)
    {
        CleanupResources();
        base.OnClosed(e);
        if (_isExplicitExit)
        {
            Application.Current?.Shutdown();
        }
    }

    private void TrayOpen_Click(object sender, RoutedEventArgs e)
    {
        RestoreWindow();
    }

    private void TraySilence_Click(object sender, RoutedEventArgs e)
    {
        _viewModel.OrdersVm.Silence();
    }

    private void TrayIcon_DoubleClick(object sender, RoutedEventArgs e)
    {
        RestoreWindow();
    }

    private void RestoreWindow()
    {
        Show();
        if (WindowState == WindowState.Minimized)
        {
            WindowState = WindowState.Normal;
        }
        if (WindowState == WindowState.Normal)
        {
            FitToCurrentWorkArea(useSavedBounds: false);
        }
        Activate();
        Focus();
    }

    private void TrayExit_Click(object sender, RoutedEventArgs e) => ConfirmAndExitFromTray();

    private void ConfirmAndExitFromTray()
    {
        // Plan section 138: Exiting asks "Yangi buyurtmalar eshitilmaydi. Chiqilsinmi?"
        var answer = IsVisible
            ? MessageBox.Show(
                this,
                "Yangi buyurtmalar eshitilmaydi. Chiqilsinmi?",
                "DS Restaurant — Chiqish",
                MessageBoxButton.YesNo,
                MessageBoxImage.Question,
                MessageBoxResult.No)
            : MessageBox.Show(
                "Yangi buyurtmalar eshitilmaydi. Chiqilsinmi?",
                "DS Restaurant — Chiqish",
                MessageBoxButton.YesNo,
                MessageBoxImage.Question,
                MessageBoxResult.No);

        if (answer == MessageBoxResult.Yes)
        {
            _isExplicitExit = true;
            CleanupResources();
            Close();
        }
    }
}
