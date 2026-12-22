using System.Windows;
using DsRestaurant.App.Native;

namespace DsRestaurant.App.Views.Dialogs;

public enum ReasonDialogMode
{
    Reject,
    Cancel,
    RejectRefund
}

public partial class ReasonDialog : Window
{
    private readonly ReasonDialogMode _mode;

    public string SelectedReason { get; private set; } = "OTHER";
    public string? CustomNote { get; private set; }

    public ReasonDialog(
        string title = "Sababni tanlang",
        string subtitle = "Iltimos, sababni tanlang:",
        ReasonDialogMode mode = ReasonDialogMode.Cancel)
    {
        InitializeComponent();
        _mode = mode;

        MaxHeight = Math.Max(300, SystemParameters.WorkArea.Height - 48);

        Title = title;
        TitleText.Text = title;
        SubtitleText.Text = subtitle;

        switch (mode)
        {
            case ReasonDialogMode.Reject:
                Opt1.Content = "Taom mavjud emas";
                Opt1.Tag = "UNAVAILABLE";
                Opt2.Content = "Narx o‘zgargan";
                Opt2.Tag = "PRICE_CHANGED";
                Opt3.Content = "Restoran yopiq";
                Opt3.Tag = "CLOSED";
                Opt4.Content = "Boshqa sabab";
                Opt4.Tag = "OTHER";
                NotePanel.Visibility = Visibility.Collapsed;
                break;

            case ReasonDialogMode.RejectRefund:
                Opt1.Content = "Pul kelmagan";
                Opt1.Tag = "MONEY_NOT_RECEIVED";
                Opt2.Content = "Taom tayyorlab bo‘lingan";
                Opt2.Tag = "ALREADY_PREPARED";
                Opt3.Content = "Qoidaga zid";
                Opt3.Tag = "POLICY";
                Opt4.Content = "Boshqa sabab";
                Opt4.Tag = "OTHER";
                NotePanel.Visibility = Visibility.Collapsed;
                break;

            default: // Cancel
                Opt1.Content = "Mahsulot tugagan";
                Opt1.Tag = "OUT_OF_STOCK";
                Opt2.Content = "Bajara olmaymiz";
                Opt2.Tag = "CANNOT_FULFIL";
                Opt3.Content = "Restoran yopiq";
                Opt3.Tag = "CLOSED";
                Opt4.Content = "Boshqa sabab";
                Opt4.Tag = "OTHER";
                NotePanel.Visibility = Visibility.Visible;
                break;
        }
    }

    protected override void OnSourceInitialized(EventArgs e)
    {
        base.OnSourceInitialized(e);
        TitleBar.Apply(this);
    }

    private void Confirm_Click(object sender, RoutedEventArgs e)
    {
        if (Opt1.IsChecked == true) SelectedReason = Opt1.Tag as string ?? "OTHER";
        else if (Opt2.IsChecked == true) SelectedReason = Opt2.Tag as string ?? "OTHER";
        else if (Opt3.IsChecked == true) SelectedReason = Opt3.Tag as string ?? "OTHER";
        else SelectedReason = Opt4.Tag as string ?? "OTHER";

        if (_mode == ReasonDialogMode.Cancel)
        {
            var note = ReasonInput.Text.Trim();
            CustomNote = string.IsNullOrEmpty(note) ? null : note;
        }
        else
        {
            CustomNote = null;
        }

        DialogResult = true;
        Close();
    }

    private void Cancel_Click(object sender, RoutedEventArgs e)
    {
        DialogResult = false;
        Close();
    }
}
