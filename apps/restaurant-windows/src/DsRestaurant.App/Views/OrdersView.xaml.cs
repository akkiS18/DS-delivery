using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using DsRestaurant.App.ViewModels;
using DsRestaurant.App.Views.Dialogs;

namespace DsRestaurant.App.Views;

public partial class OrdersView : UserControl
{
    public OrdersView()
    {
        InitializeComponent();
    }

    private void Tab_Click(object sender, RoutedEventArgs e)
    {
        if (sender is Button btn && btn.Tag is string tab && DataContext is OrdersViewModel vm)
        {
            vm.SelectTab(tab);
            if (vm.ShowHistoryPinGate)
            {
                Focus();
            }
        }
    }

    private void HistoryKeypadDigit_Click(object sender, RoutedEventArgs e)
    {
        if (sender is Button btn && btn.Content is string digit && DataContext is OrdersViewModel vm)
        {
            vm.AppendHistoryPinDigit(digit);
        }
    }

    private void OrdersView_KeyDown(object sender, KeyEventArgs e)
    {
        if (DataContext is not OrdersViewModel vm || !vm.ShowHistoryPinGate) return;

        char? digit = e.Key switch
        {
            Key.D0 or Key.NumPad0 => '0',
            Key.D1 or Key.NumPad1 => '1',
            Key.D2 or Key.NumPad2 => '2',
            Key.D3 or Key.NumPad3 => '3',
            Key.D4 or Key.NumPad4 => '4',
            Key.D5 or Key.NumPad5 => '5',
            Key.D6 or Key.NumPad6 => '6',
            Key.D7 or Key.NumPad7 => '7',
            Key.D8 or Key.NumPad8 => '8',
            Key.D9 or Key.NumPad9 => '9',
            _ => null
        };

        if (digit.HasValue)
        {
            vm.AppendHistoryPinDigit(digit.Value.ToString());
            e.Handled = true;
        }
        else if (e.Key == Key.Back)
        {
            vm.HistoryPinBackspace();
            e.Handled = true;
        }
        else if (e.Key == Key.Escape)
        {
            vm.ClearHistoryPin();
            e.Handled = true;
        }
    }

    private void OrderCard_Click(object sender, MouseButtonEventArgs e)
    {
        if (sender is FrameworkElement fe && fe.DataContext is OrderDetailViewModel order && DataContext is OrdersViewModel vm)
        {
            vm.SelectedOrder = order;
        }
    }

    private async void Accept_Click(object sender, RoutedEventArgs e)
    {
        if (DataContext is not OrdersViewModel vm || vm.SelectedOrder == null) return;

        // No preparation time is asked any more (owner decision 2026-10-27).
        await vm.AcceptOrderAsync(null);
    }

    private async void Reject_Click(object sender, RoutedEventArgs e)
    {
        if (DataContext is not OrdersViewModel vm || vm.SelectedOrder == null) return;

        var dlg = new ReasonDialog("Buyurtmani rad etish", "Rad etish sababini tanlang:", ReasonDialogMode.Reject)
        {
            Owner = Window.GetWindow(this)
        };
        if (dlg.ShowDialog() == true)
        {
            await vm.RejectOrderAsync(dlg.SelectedReason);
        }
    }

    private async void Preparing_Click(object sender, RoutedEventArgs e)
    {
        if (DataContext is not OrdersViewModel vm || vm.SelectedOrder == null) return;
        await vm.StartPreparingAsync(null);
    }

    private async void SetPrepTime_Click(object sender, RoutedEventArgs e)
    {
        if (DataContext is not OrdersViewModel vm || vm.SelectedOrder == null) return;

        // "Qabul qildim": a one-tap acknowledgement, no time is chosen.
        await vm.SetPrepTimeAsync(null);
    }

    private async void MarkReady_Click(object sender, RoutedEventArgs e)
    {
        if (DataContext is not OrdersViewModel vm || vm.SelectedOrder == null) return;

        if (vm.SelectedOrder.IsPickup)
        {
            var res = MessageBox.Show(
                Window.GetWindow(this),
                "Buyurtma tayyormi?\nMijozga «Olib ketishingiz mumkin» xabari yuboriladi.",
                "Buyurtma tayyor",
                MessageBoxButton.YesNo,
                MessageBoxImage.Question);

            if (res == MessageBoxResult.Yes)
            {
                await vm.MarkReadyAsync(false);
            }
            return;
        }

        bool isSelf = false;
        if (vm.SelectedOrder.Order.Delivery?.Preference == "WALK_OK")
        {
            var res = MessageBox.Show(
                Window.GetWindow(this),
                "Mijoz piyoda yetkazishga rozilik bergan.\nUshbu buyurtmani restoranning o‘zi yetkazib beradimi?",
                "Yetkazib berish usuli",
                MessageBoxButton.YesNoCancel,
                MessageBoxImage.Question);

            if (res == MessageBoxResult.Cancel) return;
            isSelf = res == MessageBoxResult.Yes;
        }

        await vm.MarkReadyAsync(isSelf);
    }

    private async void SelfDelivered_Click(object sender, RoutedEventArgs e)
    {
        if (DataContext is not OrdersViewModel vm || vm.SelectedOrder == null) return;

        var res = MessageBox.Show(
            Window.GetWindow(this),
            "Buyurtma mijozga topshirildimi?",
            "Yetkazildi deb belgilash",
            MessageBoxButton.YesNo,
            MessageBoxImage.Question);

        if (res == MessageBoxResult.Yes)
        {
            await vm.SetSelfDeliveredAsync();
        }
    }

    private async void PickedUp_Click(object sender, RoutedEventArgs e)
    {
        if (DataContext is not OrdersViewModel vm || vm.SelectedOrder == null) return;

        var res = MessageBox.Show(
            Window.GetWindow(this),
            "Buyurtma mijozga topshirildimi?",
            "Mijozga berildi",
            MessageBoxButton.YesNo,
            MessageBoxImage.Question);

        if (res == MessageBoxResult.Yes)
        {
            await vm.SetPickedUpAsync();
        }
    }

    private async void VerifyPayment_Click(object sender, RoutedEventArgs e)
    {
        if (DataContext is not OrdersViewModel vm || vm.SelectedOrder == null) return;

        var dlg = new VerifyPaymentDialog(vm.SelectedOrder.Order) { Owner = Window.GetWindow(this) };
        if (dlg.ShowDialog() == true)
        {
            await vm.VerifyPaymentAsync();
        }
    }

    private async void Cancel_Click(object sender, RoutedEventArgs e)
    {
        if (DataContext is not OrdersViewModel vm || vm.SelectedOrder == null) return;

        var dlg = new ReasonDialog("Buyurtmani bekor qilish", "Bekor qilish sababini tanlang:", ReasonDialogMode.Cancel)
        {
            Owner = Window.GetWindow(this)
        };
        if (dlg.ShowDialog() == true)
        {
            await vm.CancelOrderAsync(dlg.SelectedReason, dlg.CustomNote);
        }
    }

    private async void ApproveRefund_Click(object sender, RoutedEventArgs e)
    {
        if (DataContext is not OrdersViewModel vm || vm.SelectedOrder == null) return;

        var res = MessageBox.Show(
            Window.GetWindow(this),
            "Bekor qilish so‘rovini tasdiqlaysizmi?\nPulni mijozga administrator qaytaradi.",
            "Qaytarishni tasdiqlash",
            MessageBoxButton.YesNo,
            MessageBoxImage.Question);

        if (res == MessageBoxResult.Yes)
        {
            await vm.ApproveRefundAsync();
        }
    }

    private async void RejectRefund_Click(object sender, RoutedEventArgs e)
    {
        if (DataContext is not OrdersViewModel vm || vm.SelectedOrder == null) return;

        var dlg = new ReasonDialog("Qaytarishni rad etish", "Rad etish sababini tanlang:", ReasonDialogMode.RejectRefund)
        {
            Owner = Window.GetWindow(this)
        };
        if (dlg.ShowDialog() == true)
        {
            await vm.RejectRefundAsync(dlg.SelectedReason);
        }
    }
}
