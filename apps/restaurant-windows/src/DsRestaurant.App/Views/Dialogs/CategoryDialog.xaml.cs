using System.Windows;
using DsRestaurant.App.Native;

namespace DsRestaurant.App.Views.Dialogs;

public partial class CategoryDialog : Window
{
    public string CategoryName => NameInput.Text.Trim();

    public CategoryDialog()
    {
        InitializeComponent();
        MaxHeight = Math.Max(220, SystemParameters.WorkArea.Height - 48);
    }

    protected override void OnSourceInitialized(EventArgs e)
    {
        base.OnSourceInitialized(e);
        TitleBar.Apply(this);
    }

    private void Save_Click(object sender, RoutedEventArgs e)
    {
        if (string.IsNullOrWhiteSpace(CategoryName))
        {
            MessageBox.Show(this, "Toifa nomini kiriting.", "Xatolik", MessageBoxButton.OK, MessageBoxImage.Warning);
            return;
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
