package com.dsdelivery.restaurant.ui.screens.orders

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.dsdelivery.restaurant.data.model.Order
import com.dsdelivery.restaurant.data.model.Resource
import com.dsdelivery.restaurant.data.model.isFinanceLocked
import com.dsdelivery.restaurant.data.notify.AppForeground
import com.dsdelivery.restaurant.data.repository.RestaurantRepository
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import retrofit2.HttpException

class OrdersViewModel(
    private val repository: RestaurantRepository,
    /** Sends one event each time the internet comes back. */
    private val reconnected: Flow<Unit> = emptyFlow()
) : ViewModel() {

    private val _uiState = MutableStateFlow(OrdersUiState())
    val uiState: StateFlow<OrdersUiState> = _uiState.asStateFlow()

    /** Orders that appeared since the last poll. Emitted once per order id for the lifetime of this ViewModel. */
    private val _newOrders = MutableSharedFlow<List<Order>>(extraBufferCapacity = 8)
    val newOrders: SharedFlow<List<Order>> = _newOrders.asSharedFlow()

    private var loadJob: Job? = null
    private var pollJob: Job? = null
    private val knownIncoming = LinkedHashSet<String>()
    private var baselineDone = false
    /** Background loads of the tabs next to the visible one, one per tab. */
    private val prefetchJobs = HashMap<OrderFilter, Job>()
    /** This restaurant has a finance code: the server refused Tarix once with 423. Leaving Tarix then closes it again. */
    private var historyNeedsCode = false

    init {
        loadOrders(isRefresh = false)
        prefetchNeighbours(OrderFilter.NEW)
        observeForeground()
        observeReconnect()
    }

    /** Foreground polling only: it stops with the UI and when the session is gone. Background push is NOT implemented. */
    private fun observeForeground() {
        viewModelScope.launch {
            AppForeground.isForeground.collect { foreground ->
                if (foreground) startPolling() else stopPolling()
            }
        }
    }

    /** The internet came back while the screen is open: poll now instead of waiting for the old request to time out. */
    private fun observeReconnect() {
        viewModelScope.launch {
            reconnected.collect {
                if (AppForeground.isForeground.value) { stopPolling(); startPolling() }
            }
        }
    }

    private fun startPolling() {
        if (pollJob?.isActive == true) return
        pollJob = viewModelScope.launch {
            while (isActive) {
                if (!pollOnce()) break
                delay(POLL_INTERVAL_MS)
            }
        }
    }

    private fun stopPolling() {
        pollJob?.cancel()
        pollJob = null
    }

    /** @return false when polling must stop (expired session: the app navigates to login by itself). */
    private suspend fun pollOnce(): Boolean {
        val result = repository.getOrders("toCook", null)
        currentCoroutineContext().ensureActive() // a cancelled request is not an error
        when (result) {
            is Resource.Success -> {
                val page = result.data
                val fresh = if (baselineDone) page.orders.filter { it.id !in knownIncoming } else emptyList()
                knownIncoming.addAll(page.orders.map { it.id })
                while (knownIncoming.size > MAX_KNOWN) knownIncoming.remove(knownIncoming.first())
                baselineDone = true
                _uiState.update {
                    it.copy(
                        newOrdersCount = page.newCount,
                        cookingOrdersCount = page.cookingCount,
                        readyOrdersCount = page.readyCount,
                        waitingOrdersCount = page.waitingCount,
                        attentionOrdersCount = page.attentionCount,
                        pollFailed = false,
                        lastUpdatedAtMillis = System.currentTimeMillis()
                    )
                }
                if (fresh.isNotEmpty()) _newOrders.tryEmit(fresh)
                // Keep the visible list current (no spinner) so status changes made elsewhere show up.
                loadOrders(isRefresh = true, silent = true)
                // The first page also shows what is cooking and what is ready, so those lists are kept fresh with it.
                if (_uiState.value.selectedFilter == OrderFilter.NEW) prefetchNeighbours(OrderFilter.NEW)
            }
            is Resource.Error -> {
                if ((result.cause as? HttpException)?.code() == 401) return false
                _uiState.update { it.copy(pollFailed = true) }
            }
            Resource.Loading -> {}
        }
        return true
    }

    /** Reloads the first page of the selected filter. A newer call cancels an older one so results never interleave. */
    fun loadOrders(isRefresh: Boolean = false, silent: Boolean = false) {
        loadJob?.cancel()
        val filter = _uiState.value.selectedFilter
        // A closed Tarix is not even asked for: the code screen is shown, and entering the code calls onHistoryUnlocked().
        if (filter == OrderFilter.HISTORY && _uiState.value.historyLocked) {
            _uiState.update { it.copy(isLoading = false, isRefreshing = false) }
            return
        }
        loadJob = viewModelScope.launch {
            // Silent refreshes (resume, pull) keep the current list visible instead of flashing a spinner.
            if (!silent) {
                _uiState.update {
                    if (isRefresh || it.orders.isNotEmpty()) it.copy(isRefreshing = true, errorMessage = null)
                    else it.copy(isLoading = true, errorMessage = null)
                }
            }

            val result = repository.getOrders(filter.apiValue, null)
            // A newer load (the first poll starts right after init) cancels this one; the repository turns that cancellation into
            // Resource.Error, which used to flash "Xatolik yuz berdi" until the newer load finished. Cancelled = not an error.
            ensureActive()
            when (result) {
                is Resource.Success -> {
                    val page = result.data
                    _uiState.update {
                        if (it.selectedFilter != filter) return@update it.copy(ordersByFilter = it.ordersByFilter + (filter to page.orders))
                        it.copy(
                            isLoading = false,
                            isRefreshing = false,
                            orders = page.orders,
                            nextCursor = page.nextCursor,
                            ordersByFilter = it.ordersByFilter + (filter to page.orders),
                            historyLocked = if (filter == OrderFilter.HISTORY) false else it.historyLocked,
                            newOrdersCount = page.newCount,
                            cookingOrdersCount = page.cookingCount,
                            readyOrdersCount = page.readyCount,
                            waitingOrdersCount = page.waitingCount,
                            attentionOrdersCount = page.attentionCount,
                            errorMessage = null,
                            backendNotice = null,
                            lastUpdatedAtMillis = System.currentTimeMillis()
                        )
                    }
                }
                is Resource.Error -> {
                    if (filter == OrderFilter.HISTORY && isFinanceLocked(result)) {
                        // Tarix needs the finance code (owner 2026-11-24): not an error, the code screen takes the page.
                        historyNeedsCode = true
                        _uiState.update {
                            it.copy(
                                isLoading = false, isRefreshing = false, historyLocked = true, errorMessage = null,
                                orders = if (it.selectedFilter == OrderFilter.HISTORY) emptyList() else it.orders,
                                nextCursor = if (it.selectedFilter == OrderFilter.HISTORY) null else it.nextCursor,
                                ordersByFilter = it.ordersByFilter - OrderFilter.HISTORY
                            )
                        }
                        return@launch
                    }
                    // Never fall back to sample data: a failed request keeps whatever real orders were loaded.
                    _uiState.update {
                        it.copy(isLoading = false, isRefreshing = false, errorMessage = if (silent) it.errorMessage else result.message)
                    }
                }
                Resource.Loading -> {}
            }
        }
    }

    fun loadMore() {
        val state = _uiState.value
        val cursor = state.nextCursor ?: return
        if (state.isLoadingMore || state.isLoading || state.isRefreshing) return

        viewModelScope.launch {
            _uiState.update { it.copy(isLoadingMore = true) }
            val filter = state.selectedFilter
            when (val result = repository.getOrders(filter.apiValue, cursor)) {
                is Resource.Success -> {
                    _uiState.update {
                        // The user may have switched tabs while this page was in flight.
                        if (it.selectedFilter != filter) it.copy(isLoadingMore = false)
                        else {
                            val known = it.orders.map { o -> o.id }.toSet()
                            it.copy(
                                isLoadingMore = false,
                                orders = it.orders + result.data.orders.filter { o -> o.id !in known },
                                nextCursor = result.data.nextCursor
                            )
                        }
                    }
                }
                is Resource.Error -> {
                    _uiState.update { it.copy(isLoadingMore = false, errorMessage = result.message) }
                }
                Resource.Loading -> {}
            }
        }
    }

    /** "Qabul qildim" straight from the list. The server answers with the updated order, which replaces the row. */
    fun acknowledgeOrder(orderId: String) {
        if (_uiState.value.prepBusyId != null) return
        _uiState.update { it.copy(prepBusyId = orderId) }
        viewModelScope.launch {
            when (val result = repository.setPrepTime(orderId, null, "PREPARING")) {
                is Resource.Success -> {
                    _uiState.update { s ->
                        s.copy(prepBusyId = null, orders = s.orders.map { o -> if (o.id == orderId) result.data else o }, errorMessage = null)
                    }
                    loadOrders(isRefresh = true, silent = true) // acknowledged: the order leaves "Yangi" for "Tayyorlanmoqda"
                    prefetchNeighbours(_uiState.value.selectedFilter, restart = true) // ... so the next tab already shows it after a swipe
                }
                is Resource.Error -> {
                    _uiState.update { it.copy(prepBusyId = null, errorMessage = result.message) }
                    loadOrders(isRefresh = true, silent = true) // the order may have moved on (e.g. already marked ready)
                }
                Resource.Loading -> {}
            }
        }
    }

    /** "Bitta taom tugagan": the customer is asked; the card then says what they were asked. */
    fun askShortage(orderId: String, itemIds: List<String>, menu: String) = shortageCall(orderId) { repository.askShortage(orderId, itemIds, menu) }
    fun withdrawShortage(orderId: String) = shortageCall(orderId) { repository.withdrawShortage(orderId) }

    private fun shortageCall(orderId: String, call: suspend () -> Resource<Order>) {
        if (_uiState.value.prepBusyId != null) return
        _uiState.update { it.copy(prepBusyId = orderId) }
        viewModelScope.launch {
            when (val r = call()) {
                is Resource.Success -> _uiState.update { s -> s.copy(prepBusyId = null, errorMessage = null, orders = s.orders.map { o -> if (o.id == orderId) r.data else o }) }
                is Resource.Error -> _uiState.update { it.copy(prepBusyId = null, errorMessage = r.message) }
                Resource.Loading -> {}
            }
            loadOrders(isRefresh = true, silent = true)
            prefetchNeighbours(_uiState.value.selectedFilter, restart = true)
        }
    }

    /** "Tayyor" straight from the list (the card asks for confirmation first; the customer is told and the taxi is called). */
    fun markReady(orderId: String, selfDelivery: Boolean = false) {
        if (_uiState.value.readyBusyId != null) return
        _uiState.update { it.copy(readyBusyId = orderId) }
        viewModelScope.launch {
            when (val result = repository.setOrderReady(orderId, "PREPARING", selfDelivery)) {
                is Resource.Success -> _uiState.update { it.copy(readyBusyId = null, errorMessage = null) }
                is Resource.Error -> _uiState.update { it.copy(readyBusyId = null, errorMessage = result.message) }
                Resource.Loading -> {}
            }
            loadOrders(isRefresh = true, silent = true) // success: the order moves to "Tayyor"; failure: it may have changed elsewhere
            prefetchNeighbours(_uiState.value.selectedFilter, restart = true)
        }
    }

    /**
     * Walking delivery: "Yetkazildi"; pickup: "Mijozga berildi" (the card asks for confirmation first). Only the restaurant can complete
     * these orders.
     */
    fun markSelfDelivered(orderId: String) {
        if (_uiState.value.readyBusyId != null) return
        val pickup = _uiState.value.findOrder(orderId)?.pickup == true
        _uiState.update { it.copy(readyBusyId = orderId) }
        viewModelScope.launch {
            val call = if (pickup) repository.setPickedUp(orderId, "READY") else repository.setSelfDelivered(orderId, "READY")
            when (val result = call) {
                is Resource.Success -> _uiState.update { it.copy(readyBusyId = null, errorMessage = null) }
                is Resource.Error -> _uiState.update { it.copy(readyBusyId = null, errorMessage = result.message) }
                Resource.Loading -> {}
            }
            loadOrders(isRefresh = true, silent = true)
            prefetchNeighbours(_uiState.value.selectedFilter, restart = true)
        }
    }

    fun onSearchQueryChange(query: String) {
        _uiState.update { it.copy(searchQuery = query) }
    }

    fun onManualOrderIdChange(id: String) {
        _uiState.update { it.copy(manualOrderIdInput = id) }
    }

    fun searchOrderById(onFound: (Order) -> Unit) {
        val orderId = _uiState.value.manualOrderIdInput.trim()
        if (orderId.isBlank() || _uiState.value.isLoadingManualOrder) return

        viewModelScope.launch {
            _uiState.update { it.copy(isLoadingManualOrder = true, errorMessage = null) }
            when (val result = repository.getOrder(orderId)) {
                is Resource.Success -> {
                    _uiState.update { it.copy(isLoadingManualOrder = false, manualOrderIdInput = "") }
                    onFound(result.data)
                }
                is Resource.Error -> {
                    _uiState.update { it.copy(isLoadingManualOrder = false, errorMessage = result.message) }
                }
                Resource.Loading -> {}
            }
        }
    }

    /**
     * A swipe settled on [filter] or its chip was tapped. The tab's last page shows at once and is refreshed silently; leaving Tarix closes it
     * again when the restaurant has a finance code.
     */
    fun selectFilter(filter: OrderFilter) {
        val s = _uiState.value
        if (filter == s.selectedFilter) return
        val leavingHistory = s.selectedFilter == OrderFilter.HISTORY
        val cache = if (leavingHistory && historyNeedsCode) s.ordersByFilter - OrderFilter.HISTORY else s.ordersByFilter
        val cached = cache[filter]
        _uiState.update {
            it.copy(
                selectedFilter = filter,
                orders = cached ?: emptyList(),
                nextCursor = null,
                isLoading = false,
                isRefreshing = false,
                isLoadingMore = false,
                errorMessage = null,
                ordersByFilter = cache,
                historyLocked = if (leavingHistory && historyNeedsCode) true else it.historyLocked
            )
        }
        loadOrders(isRefresh = false, silent = cached != null)
        prefetchNeighbours(filter)
    }

    /**
     * Loads the tabs left and right of [filter] in the background, so a swipe lands on a filled list (Yangi also shows Pishmoqda and Tayyor
     * under its own orders). Tarix is never fetched ahead. [restart] = something just changed, an answer already on its way is too old.
     */
    private fun prefetchNeighbours(filter: OrderFilter, restart: Boolean = false) {
        val i = SWIPE_TABS.indexOf(filter)
        if (i < 0) return
        val tabs = if (filter == OrderFilter.NEW) listOf(OrderFilter.COOKING, OrderFilter.READY) else listOfNotNull(SWIPE_TABS.getOrNull(i - 1), SWIPE_TABS.getOrNull(i + 1))
        if (restart) tabs.forEach { prefetchJobs[it]?.cancel() }
        tabs
            .filter { it != OrderFilter.HISTORY && prefetchJobs[it]?.isActive != true }
            .forEach { tab ->
                prefetchJobs[tab] = viewModelScope.launch {
                    val result = repository.getOrders(tab.apiValue, null)
                    ensureActive()
                    if (result is Resource.Success) {
                        _uiState.update {
                            // The visible tab is owned by loadOrders (it also keeps the cursor); only the cache is touched here.
                            if (it.selectedFilter == tab) it else it.copy(ordersByFilter = it.ordersByFilter + (tab to result.data.orders))
                        }
                    }
                }
            }
    }

    /** The finance code was entered on the Tarix page: show the history now. */
    fun onHistoryUnlocked() {
        if (!_uiState.value.historyLocked) return
        _uiState.update { it.copy(historyLocked = false) }
        if (_uiState.value.selectedFilter == OrderFilter.HISTORY) loadOrders(isRefresh = false)
    }

    /** The Orders tab was left or the app went to the background: an open Tarix is hidden and asks for the code again. */
    fun relockHistory() {
        if (!historyNeedsCode) return
        if (_uiState.value.selectedFilter == OrderFilter.HISTORY) loadJob?.cancel()
        _uiState.update {
            val onHistory = it.selectedFilter == OrderFilter.HISTORY
            it.copy(
                historyLocked = true,
                ordersByFilter = it.ordersByFilter - OrderFilter.HISTORY,
                orders = if (onHistory) emptyList() else it.orders,
                nextCursor = if (onHistory) null else it.nextCursor,
                isLoading = if (onHistory) false else it.isLoading,
                isRefreshing = if (onHistory) false else it.isRefreshing
            )
        }
    }

    fun dismissNotice() {
        _uiState.update { it.copy(backendNotice = null) }
    }

    fun dismissError() {
        _uiState.update { it.copy(errorMessage = null) }
    }

    private companion object {
        const val POLL_INTERVAL_MS = 15_000L
        const val MAX_KNOWN = 500
    }
}
