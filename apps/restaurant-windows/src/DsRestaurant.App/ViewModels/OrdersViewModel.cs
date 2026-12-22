using System.Collections.ObjectModel;
using System.Windows;
using System.Windows.Threading;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using DsRestaurant.Core.Api;
using DsRestaurant.Core.Api.Dtos;
using DsRestaurant.Core.Common;
using DsRestaurant.Core.Finance;
using DsRestaurant.Core.Orders;

namespace DsRestaurant.App.ViewModels;

public partial class OrdersViewModel : ViewModelBase
{
    private readonly OrdersService _ordersService;
    private readonly FinanceService _financeService;
    private readonly DispatcherTimer _clockTimer;
    private bool _historyNeedsCode;

    [ObservableProperty]
    private string _selectedTab = "new"; // new | cooking | ready | waiting | history

    [ObservableProperty]
    private int _newCount = 0;

    [ObservableProperty]
    private int _cookingCount = 0;

    [ObservableProperty]
    private int _readyCount = 0;

    [ObservableProperty]
    private int _waitingCount = 0;

    [ObservableProperty]
    private int _historyCount = 0;

    [ObservableProperty]
    private bool _isRinging = false;

    [ObservableProperty]
    private bool _isLoading = false;

    [ObservableProperty]
    private bool _isLoadingMore = false;

    [ObservableProperty]
    private string? _actionErrorMessage;

    [ObservableProperty]
    private bool _isRestaurantPaused;

    [ObservableProperty]
    private OrderDetailViewModel? _selectedOrder;

    [ObservableProperty]
    private string? _nextCursor;

    // --- Tarix Finance PIN Gate ---
    [ObservableProperty]
    private bool _isHistoryLocked;

    [ObservableProperty]
    private bool _historyNoPin;

    [ObservableProperty]
    private string _historyPin = "";

    [ObservableProperty]
    private bool _historyPinBusy;

    [ObservableProperty]
    private string? _historyPinError;

    public bool HistoryDot1Filled => HistoryPin.Length >= 1;
    public bool HistoryDot2Filled => HistoryPin.Length >= 2;
    public bool HistoryDot3Filled => HistoryPin.Length >= 3;
    public bool HistoryDot4Filled => HistoryPin.Length >= 4;

    public bool ShowHistoryPinGate => SelectedTab == "history" && IsHistoryLocked;
    public bool HasMore => !string.IsNullOrEmpty(NextCursor);

    partial void OnSelectedTabChanged(string value)
    {
        OnPropertyChanged(nameof(ShowHistoryPinGate));
    }

    partial void OnIsHistoryLockedChanged(bool value)
    {
        OnPropertyChanged(nameof(ShowHistoryPinGate));
    }

    partial void OnSelectedOrderChanged(OrderDetailViewModel? oldValue, OrderDetailViewModel? newValue)
    {
        if (oldValue != null) oldValue.IsSelected = false;
        if (newValue != null) newValue.IsSelected = true;
    }

    public ObservableCollection<OrderDetailViewModel> Orders { get; } = new();

    public OrdersViewModel(OrdersService ordersService, FinanceService financeService)
    {
        _ordersService = ordersService;
        _financeService = financeService;

        _ordersService.Poller.OnOrdersUpdated += HandlePollerUpdated;
        _ordersService.Poller.OnRingingStateChanged += ringing =>
        {
            Application.Current?.Dispatcher.Invoke(() => IsRinging = ringing);
        };
        _ordersService.OnOrdersListInvalidated += HandleListInvalidated;
        _financeService.OnFinanceLocked += () =>
        {
            Application.Current?.Dispatcher.Invoke(RelockHistory);
        };

        // UI timer to tick remaining seconds and age every second
        _clockTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(1) };
        _clockTimer.Tick += (_, _) => TickTimers();
        _clockTimer.Start();
    }

    private void TickTimers()
    {
        long now = Environment.TickCount64;
        foreach (var item in Orders)
        {
            item.UpdateTimer(now);
        }
        SelectedOrder?.UpdateTimer(now);
    }

    private void HandlePollerUpdated()
    {
        Application.Current?.Dispatcher.Invoke(() =>
        {
            var counts = _ordersService.Poller.LatestCounts;
            NewCount = counts.New;
            CookingCount = counts.Cooking;
            ReadyCount = counts.Ready;
            WaitingCount = counts.Waiting;
            IsRinging = _ordersService.Poller.IsRinging;

            // If user is currently looking at "new" tab, update list directly from poller
            if (SelectedTab == "new")
            {
                PopulateOrders(_ordersService.Poller.LatestNewOrders, _ordersService.Poller.LatestServerClock);
            }
        });
    }

    private void HandleListInvalidated()
    {
        Application.Current?.Dispatcher.Invoke(() =>
        {
            _ = LoadCurrentTabOrdersAsync();
        });
    }

    [RelayCommand]
    public void DismissError()
    {
        ActionErrorMessage = null;
    }

    [RelayCommand]
    public void SelectTab(string tab)
    {
        if (SelectedTab == tab) return;

        bool leavingHistory = SelectedTab == "history";
        if (leavingHistory && _historyNeedsCode)
        {
            IsHistoryLocked = true;
            HistoryPin = "";
            HistoryPinError = null;
            NotifyHistoryDotsChanged();
            Orders.Clear();
            SelectedOrder = null;
            NextCursor = null;
            OnPropertyChanged(nameof(HasMore));
            _ = _financeService.LockAsync();
        }

        SelectedTab = tab;
        _ = LoadCurrentTabOrdersAsync();
    }

    [RelayCommand]
    public async Task RefreshAsync()
    {
        await LoadCurrentTabOrdersAsync();
    }

    [RelayCommand]
    public void Silence()
    {
        _ordersService.Poller.Silence();
        IsRinging = _ordersService.Poller.IsRinging;
    }

    public async Task LoadCurrentTabOrdersAsync()
    {
        string requestedTab = SelectedTab;

        if (requestedTab == "history" && IsHistoryLocked)
        {
            Orders.Clear();
            SelectedOrder = null;
            NextCursor = null;
            OnPropertyChanged(nameof(HasMore));
            IsLoading = false;
            return;
        }

        try
        {
            IsLoading = true;
            ActionErrorMessage = null;
            NextCursor = null;
            OnPropertyChanged(nameof(HasMore));

            if (requestedTab == "new" && _ordersService.Poller.LatestNewOrders.Count > 0)
            {
                PopulateOrders(_ordersService.Poller.LatestNewOrders, _ordersService.Poller.LatestServerClock);
                IsLoading = false;
                return;
            }

            var result = await _ordersService.GetOrdersAsync(requestedTab);
            if (SelectedTab != requestedTab) return;

            if (result.IsSuccess && result.Value != null)
            {
                var response = result.Value;
                if (requestedTab == "history")
                {
                    IsHistoryLocked = false;
                    HistoryNoPin = false;
                }

                NextCursor = response.NextCursor;
                OnPropertyChanged(nameof(HasMore));

                long nowElapsed = Environment.TickCount64;
                long serverNow = ServerClockHelper.ParseIsoMillis(response.Orders?.FirstOrDefault()?.ServerNow)
                                 ?? DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                var clock = new ServerClock(serverNow, nowElapsed);

                PopulateOrders(response.Orders ?? [], clock);
            }
            else if (requestedTab == "history" && (result.StatusCode == 423 || result.ErrorCode == "FINANCE_LOCKED"))
            {
                _historyNeedsCode = true;
                IsHistoryLocked = true;
                HistoryNoPin = false;
                HistoryPin = "";
                HistoryPinError = null;
                NotifyHistoryDotsChanged();
                ActionErrorMessage = null;
                Orders.Clear();
                SelectedOrder = null;
                NextCursor = null;
                OnPropertyChanged(nameof(HasMore));
            }
            else
            {
                ActionErrorMessage = result.ErrorMessage;
            }
        }
        catch (Exception ex)
        {
            ActionErrorMessage = ApiError.MapExceptionToUzbek(ex);
        }
        finally
        {
            IsLoading = false;
        }
    }

    [RelayCommand]
    public async Task LoadMoreAsync()
    {
        if (string.IsNullOrEmpty(NextCursor) || IsLoadingMore) return;
        if (SelectedTab == "history" && IsHistoryLocked) return;

        string requestedTab = SelectedTab;
        try
        {
            IsLoadingMore = true;
            var result = await _ordersService.GetOrdersAsync(requestedTab, cursor: NextCursor);
            if (SelectedTab != requestedTab) return;

            if (result.IsSuccess && result.Value != null)
            {
                var response = result.Value;
                NextCursor = response.NextCursor;
                OnPropertyChanged(nameof(HasMore));

                long nowElapsed = Environment.TickCount64;
                long serverNow = ServerClockHelper.ParseIsoMillis(response.Orders?.FirstOrDefault()?.ServerNow)
                                 ?? DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                var clock = new ServerClock(serverNow, nowElapsed);

                foreach (var o in response.Orders ?? [])
                {
                    Orders.Add(new OrderDetailViewModel(o, clock, nowElapsed));
                }
            }
            else if (requestedTab == "history" && (result.StatusCode == 423 || result.ErrorCode == "FINANCE_LOCKED"))
            {
                RelockHistory();
            }
            else
            {
                ActionErrorMessage = result.ErrorMessage;
            }
        }
        catch (Exception ex)
        {
            ActionErrorMessage = ApiError.MapExceptionToUzbek(ex);
        }
        finally
        {
            IsLoadingMore = false;
        }
    }

    // --- Tarix PIN Pad Commands ---

    private void NotifyHistoryDotsChanged()
    {
        OnPropertyChanged(nameof(HistoryDot1Filled));
        OnPropertyChanged(nameof(HistoryDot2Filled));
        OnPropertyChanged(nameof(HistoryDot3Filled));
        OnPropertyChanged(nameof(HistoryDot4Filled));
    }

    [RelayCommand]
    public void AppendHistoryPinDigit(string digit)
    {
        if (HistoryPinBusy || !ShowHistoryPinGate || HistoryPin.Length >= 4) return;
        if (string.IsNullOrEmpty(digit) || !char.IsDigit(digit[0])) return;

        HistoryPin += digit[0];
        HistoryPinError = null;
        NotifyHistoryDotsChanged();

        if (HistoryPin.Length == 4)
        {
            _ = SubmitHistoryPinAsync(HistoryPin);
        }
    }

    [RelayCommand]
    public void HistoryPinBackspace()
    {
        if (HistoryPinBusy || HistoryPin.Length == 0) return;
        HistoryPin = HistoryPin[..^1];
        HistoryPinError = null;
        NotifyHistoryDotsChanged();
    }

    [RelayCommand]
    public void ClearHistoryPin()
    {
        if (HistoryPinBusy) return;
        HistoryPin = "";
        HistoryPinError = null;
        NotifyHistoryDotsChanged();
    }

    private async Task SubmitHistoryPinAsync(string pinToSubmit)
    {
        HistoryPinBusy = true;
        HistoryPinError = null;
        try
        {
            var result = await _financeService.UnlockAsync(pinToSubmit);
            switch (result)
            {
                case UnlockResult.Success:
                    HistoryPin = "";
                    HistoryPinBusy = false;
                    HistoryNoPin = false;
                    IsHistoryLocked = false;
                    await LoadCurrentTabOrdersAsync();
                    break;
                case UnlockResult.WrongPin wrong:
                    HistoryPin = "";
                    HistoryPinBusy = false;
                    HistoryPinError = wrong.AttemptsLeft.HasValue
                        ? $"Kod noto‘g‘ri. Yana {wrong.AttemptsLeft.Value} marta urinish mumkin."
                        : "Kod noto‘g‘ri. Qaytadan urinib ko‘ring.";
                    break;
                case UnlockResult.Blocked blocked:
                    HistoryPin = "";
                    HistoryPinBusy = false;
                    int mins = (blocked.RetryAfterSeconds + 59) / 60;
                    HistoryPinError = $"Juda ko‘p xato kiritildi. {mins} daqiqadan keyin urinib ko‘ring.";
                    break;
                case UnlockResult.NoPin:
                    HistoryPin = "";
                    HistoryPinBusy = false;
                    HistoryNoPin = true;
                    HistoryPinError = "Moliya kodi berilmagan. 4 xonali kodni administratordan oling.";
                    break;
                case UnlockResult.Failed failed:
                    HistoryPin = "";
                    HistoryPinBusy = false;
                    HistoryPinError = failed.Message;
                    break;
            }
        }
        catch (Exception ex)
        {
            HistoryPin = "";
            HistoryPinBusy = false;
            HistoryPinError = ex.Message;
        }
        finally
        {
            NotifyHistoryDotsChanged();
        }
    }

    /// <summary>Re-locks the Tarix tab when leaving Orders, minimizing, or locking Windows.</summary>
    public void RelockHistory()
    {
        if (!_historyNeedsCode) return;

        IsHistoryLocked = true;
        HistoryPin = "";
        HistoryPinError = null;
        NotifyHistoryDotsChanged();

        if (SelectedTab == "history")
        {
            Orders.Clear();
            SelectedOrder = null;
            NextCursor = null;
            OnPropertyChanged(nameof(HasMore));
        }

        _ = _financeService.LockAsync();
    }

    private void PopulateOrders(IEnumerable<OrderDto> dtos, ServerClock? clock)
    {
        string? previouslySelectedId = SelectedOrder?.Id;
        long now = Environment.TickCount64;

        Orders.Clear();
        foreach (var dto in dtos)
        {
            Orders.Add(new OrderDetailViewModel(dto, clock, now));
        }

        if (!string.IsNullOrEmpty(previouslySelectedId))
        {
            SelectedOrder = Orders.FirstOrDefault(o => o.Id == previouslySelectedId) ?? Orders.FirstOrDefault();
        }
        else
        {
            SelectedOrder = Orders.FirstOrDefault();
        }
    }

    // --- Order Action Handlers ---

    public async Task<bool> AcceptOrderAsync(int? prepMinutes)
    {
        if (SelectedOrder == null) return false;
        var res = await _ordersService.AcceptOrderAsync(SelectedOrder.Id, prepMinutes, SelectedOrder.Status);
        return HandleActionResult(res);
    }

    public async Task<bool> RejectOrderAsync(string reason)
    {
        if (SelectedOrder == null) return false;
        var res = await _ordersService.RejectOrderAsync(SelectedOrder.Id, reason, SelectedOrder.Status);
        return HandleActionResult(res);
    }

    public async Task<bool> StartPreparingAsync(int? prepMinutes)
    {
        if (SelectedOrder == null) return false;
        var res = await _ordersService.SetOrderPreparingAsync(SelectedOrder.Id, prepMinutes, SelectedOrder.Status);
        return HandleActionResult(res);
    }

    /// <summary>"Qabul qildim": the kitchen has seen the paid order (no preparation time is asked any more).</summary>
    public async Task<bool> SetPrepTimeAsync(int? minutes = null)
    {
        if (SelectedOrder == null) return false;
        var res = await _ordersService.SetPrepTimeAsync(SelectedOrder.Id, minutes, SelectedOrder.Status);
        return HandleActionResult(res);
    }

    public async Task<bool> MarkReadyAsync(bool isSelfDelivery)
    {
        if (SelectedOrder == null) return false;
        string? delivery = isSelfDelivery ? "SELF" : null;
        var res = await _ordersService.SetOrderReadyAsync(SelectedOrder.Id, delivery, SelectedOrder.Status);
        return HandleActionResult(res);
    }

    public async Task<bool> SetSelfDeliveredAsync()
    {
        if (SelectedOrder == null) return false;
        var res = await _ordersService.SetSelfDeliveredAsync(SelectedOrder.Id, SelectedOrder.Status);
        return HandleActionResult(res);
    }

    public async Task<bool> SetPickedUpAsync()
    {
        if (SelectedOrder == null) return false;
        var res = await _ordersService.SetPickedUpAsync(SelectedOrder.Id, SelectedOrder.Status);
        return HandleActionResult(res);
    }

    public async Task<bool> VerifyPaymentAsync()
    {
        if (SelectedOrder == null) return false;
        var res = await _ordersService.VerifyPaymentAsync(SelectedOrder.Id, confirmReceived: true, SelectedOrder.Status);
        return HandleActionResult(res);
    }

    public async Task<bool> CancelOrderAsync(string reason, string? note = null)
    {
        if (SelectedOrder == null) return false;
        var res = await _ordersService.CancelOrderAsync(SelectedOrder.Id, reason, SelectedOrder.Status, note);
        return HandleActionResult(res);
    }

    public async Task<bool> ApproveRefundAsync()
    {
        if (SelectedOrder == null) return false;
        var res = await _ordersService.ApproveRefundAsync(SelectedOrder.Id, SelectedOrder.Status);
        return HandleActionResult(res);
    }

    public async Task<bool> RejectRefundAsync(string reason)
    {
        if (SelectedOrder == null) return false;
        var res = await _ordersService.RejectRefundAsync(SelectedOrder.Id, reason, SelectedOrder.Status);
        return HandleActionResult(res);
    }

    private bool HandleActionResult(Result result)
    {
        if (!result.IsSuccess)
        {
            ActionErrorMessage = result.ErrorMessage;
            return false;
        }
        ActionErrorMessage = null;
        return true;
    }
}
