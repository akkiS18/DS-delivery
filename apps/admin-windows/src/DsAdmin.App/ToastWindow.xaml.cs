using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Media;
using DsAdmin.Core;

namespace DsAdmin.App;

/// <summary>Our own cards at the bottom right while another program is in front: no sound (owner decision 2026-12-30), and typing elsewhere is never interrupted.</summary>
public partial class ToastWindow : Window
{
    public sealed record Card(string Key, bool Red, string Title, string Detail, string Open, string Later, Geometry Picture);
    public event Action<string, string>? Pressed;
    private List<NoticeCard> _shown = [];

    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] private static extern IntPtr GetWindowLongPtr(IntPtr h, int i);
    [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")] private static extern IntPtr SetWindowLongPtr(IntPtr h, int i, IntPtr v);

    public ToastWindow()
    {
        InitializeComponent();
        SourceInitialized += (_, _) =>
        {
            var h = new WindowInteropHelper(this).Handle;
            SetWindowLongPtr(h, -20, GetWindowLongPtr(h, -20) | 0x08000000 | 0x80); // no activation, not in Alt+Tab
        };
        SizeChanged += (_, _) => Place();
    }

    public void Update(List<NoticeCard> list)
    {
        if (list.SequenceEqual(_shown)) return;
        _shown = list;
        Cards.ItemsSource = list.Select(n => new Card(n.Key, n.Red, n.Title, n.Detail, n.Chat != null ? "Çatni oçiş" : n.OrderCode != null ? "Buyurtmani oçiş" : "Köriş", n.Red ? "Kördim" : "Keyin", Geometry.Parse(Pictures.GetValueOrDefault(n.Icon, Pictures["bell"])))).ToList();
        if (list.Count == 0) { Hide(); return; }
        Place();
        if (!IsVisible) Show();
    }

    private void Place()
    {
        var a = SystemParameters.WorkArea;
        Left = a.Right - Width;
        Top = a.Bottom - ActualHeight;
    }

    private void OnPress(object sender, RoutedEventArgs e)
    {
        if (sender is Button { Tag: string action, DataContext: Card c }) Pressed?.Invoke(c.Key, action);
    }

    private static readonly Dictionary<string, string> Pictures = new()
    {
        ["bell"] = "M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4",
        ["warn"] = "M12 4 21 20H3zM12 10v4M12 17v.1",
        ["chat"] = "M4 5h16v11H10l-4 4v-4H4z",
        ["phone"] = "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2",
        ["x"] = "M6 6 18 18M18 6 6 18",
    };
}
