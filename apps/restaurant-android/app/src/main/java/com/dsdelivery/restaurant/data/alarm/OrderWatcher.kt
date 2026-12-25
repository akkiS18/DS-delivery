package com.dsdelivery.restaurant.data.alarm

import android.content.Context
import android.os.SystemClock
import android.util.Log
import com.dsdelivery.restaurant.RestaurantApp
import com.dsdelivery.restaurant.data.model.Order
import com.dsdelivery.restaurant.data.model.OrdersPage
import com.dsdelivery.restaurant.data.model.Reservation
import com.dsdelivery.restaurant.data.model.Resource
import com.dsdelivery.restaurant.data.model.ShortageAnswer
import com.dsdelivery.restaurant.data.repository.RestaurantRepository
import com.dsdelivery.restaurant.widget.OrdersWidget
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import retrofit2.HttpException

/**
 * Watches the server's `new` bucket every few seconds and rings the kitchen bell while an order waits for the kitchen. It lives in the
 * application process (started by [AlarmController]); the foreground service only keeps that process alive with the screen off.
 * Silence uses the monotonic clock, so a wrong phone clock cannot keep the bell quiet for hours.
 */
class OrderWatcher(
    private val context: Context,
    private val repository: RestaurantRepository,
    /** The switch "Suhbat paytida jiringlamasin". */
    private val quietInCall: StateFlow<Boolean>
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val attention = NewOrderAttention()
    private val callQuiet = CallQuiet()
    private val notifier = AlarmNotifier(context)
    val player = AlarmPlayer(context)
    private var job: Job? = null
    private var lastOrders: List<Order> = emptyList()
    private var notifiedReservations: Set<String> = emptySet()
    /** A push said "new order" but the list could not be loaded: it rings (or is held by a call) until a poll succeeds. */
    private var pushFallback: PushFallback? = null

    private val _ringing = MutableStateFlow(false)
    /** True while the bell is sounding (the Orders screen shows a "mute" strip). */
    val ringing: StateFlow<Boolean> = _ringing

    private val _heldByCall = MutableStateFlow(false)
    /** True while orders wait silently because somebody is talking on this phone (the Orders screen says so). */
    val heldByCall: StateFlow<Boolean> = _heldByCall

    private val _waiting = MutableStateFlow<List<Order>>(emptyList())
    /** Orders the kitchen has to answer now, the oldest first (ringing or silenced); the full-screen page goes through them one by one. */
    val waiting: StateFlow<List<Order>> = _waiting

    @Synchronized
    fun start() {
        if (job?.isActive == true) return
        job = scope.launch {
            launch { watchCalls() }
            var tick = 0
            while (isActive) {
                // A surprise in the sound or notification code must not end the watch: the next round tries again.
                try { pollOnceNow() } catch (e: CancellationException) { throw e } catch (e: Exception) { Log.w(TAG, "poll round failed", e) }
                // A 401 stopped the watcher, or restartNow() replaced this loop with a new one.
                if (!isActive) return@launch
                // Reservations change rarely: look every third round (about every 15 s), with the same sign-out rule.
                if (tick++ % RESERVATION_EVERY == 0) {
                    when (val result = repository.getReservations()) {
                        is Resource.Success -> onReservations(result.data.upcoming)
                        is Resource.Error -> if ((result.cause as? HttpException)?.code() == 401) { stop(); return@launch }
                        Resource.Loading -> {}
                    }
                }
                // An unread message from DS or a customer: a short notice, never the bell.
                if (tick % CHAT_EVERY == 0) (context.applicationContext as RestaurantApp).chats.refresh()
                // The home-screen widget also shows the "cooking" list: load both lists again about every 30 s.
                if (tick % WIDGET_EVERY == 0) OrdersWidget.refresh(context)
                delay(POLL_MS)
            }
        }
    }

    /**
     * Starts a new poll loop at once (the internet just came back). The old loop may still be waiting for an answer on a dead connection.
     * Unlike [stop] it keeps the ringing and the silenced orders as they are.
     */
    @Synchronized
    fun restartNow() {
        if (job == null) return
        job?.cancel()
        job = null
        start()
    }

    /** Polls the `new` bucket once right now (used by the loop, WatchdogReceiver, and FCM push wakes). */
    suspend fun pollOnceNow(): Boolean {
        return when (val result = repository.getOrders("new", null)) {
            is Resource.Success -> { onOrders(result.data.orders); onWidget(result.data); refreshAnswers(); true }
            is Resource.Error -> {
                if ((result.cause as? HttpException)?.code() == 401) stop()
                false
            }
            Resource.Loading -> false
        }
    }

    private val _answers = MutableStateFlow<List<ShortageAnswer>>(emptyList())
    /** What customers answered about a dish that ran out, until somebody taps "Tushundim". */
    val answers: StateFlow<List<ShortageAnswer>> = _answers

    suspend fun refreshAnswers() {
        val r = repository.getShortageAnswers() as? Resource.Success ?: return // an older server has no such page: nothing to show
        val known = _answers.value.map { it.key }.toSet()
        _answers.value = r.data
        notifier.shortageAlert(r.data, soundAgain = r.data.any { it.key !in known })
    }

    /** "Tushundim": gone from the screen at once; if the server did not hear it, the next round brings it back. */
    fun markAnswerSeen(orderId: String) {
        _answers.value = _answers.value.filter { it.orderId != orderId }
        notifier.shortageAlert(_answers.value, soundAgain = false)
        scope.launch { repository.seeShortage(orderId) }
    }

    /** Last-resort fallback if an FCM push woke the device while the network poll failed transiently. */
    @Synchronized
    fun triggerPushFallback(orderCode: String?, totalSom: String?) {
        pushFallback = PushFallback(orderCode, totalSom)
        render()
    }

    @Synchronized
    fun stop() {
        job?.cancel()
        job = null
        attention.update(emptyList(), SystemClock.elapsedRealtime())
        lastOrders = emptyList()
        pushFallback = null
        callQuiet.decide(emptySet(), false, SystemClock.elapsedRealtime())
        player.setRinging(false)
        notifier.clearAlert()
        notifier.clearReservationAlert()
        notifiedReservations = emptySet()
        _answers.value = emptyList()
        notifier.shortageAlert(emptyList(), false)
        _ringing.value = false
        _heldByCall.value = false
        _waiting.value = emptyList()
    }

    /** Mutes the orders waiting now for 30 s (the bell comes back if they are still unanswered). */
    @Synchronized
    fun silence() {
        attention.silence(SystemClock.elapsedRealtime())
        pushFallback = null
        render()
    }

    @Synchronized
    private fun onOrders(orders: List<Order>) {
        lastOrders = orders
        pushFallback = null
        // The customer is still choosing about a dish that ran out: the kitchen has nothing to accept, so the bell waits for the answer.
        attention.update(orders.filter { !it.waitsForCustomer }.map { it.id }, SystemClock.elapsedRealtime())
        render()
    }

    /** The kitchen accepted this order a moment ago: the bell stops for it now, not after the next poll. */
    @Synchronized
    fun answered(orderId: String) = onOrders(lastOrders.filter { it.id != orderId })

    /** Gives the widget the fresh "new" list (no extra request); a failure here must never stop the bell. */
    private fun onWidget(page: OrdersPage) {
        try { OrdersWidget.onNewOrders(context, page) } catch (_: Exception) {}
    }

    /** Reservations that are paid (or need the payment confirmed) and that nobody has opened yet. Sound only for ones not announced before. */
    @Synchronized
    private fun onReservations(upcoming: List<Reservation>) {
        val waiting = upcoming.filter { !it.cancelled && (!it.seen || it.awaitingConfirm) }
        val ids = waiting.map { it.id }.toSet()
        val soundAgain = !notifiedReservations.containsAll(ids)
        notifiedReservations = ids
        notifier.reservationAlert(waiting, soundAgain)
    }

    /** A call starts or ends between two polls: the bell must stop, or start, within a second. Looks at the phone only while something waits. */
    private suspend fun watchCalls() {
        while (true) {
            delay(CALL_CHECK_MS)
            try { onCallTick() } catch (e: Exception) { Log.w(TAG, "call check failed", e) }
        }
    }

    @Synchronized
    private fun onCallTick() {
        if (attention.pending().isEmpty() && pushFallback == null) return
        val ringBefore = _ringing.value
        val heldBefore = _heldByCall.value
        applyBell()
        if (_ringing.value != ringBefore || _heldByCall.value != heldBefore) showAlert(callEnded = heldBefore && _ringing.value)
    }

    @Synchronized
    private fun render() {
        val heldBefore = _heldByCall.value
        applyBell()
        showAlert(callEnded = heldBefore && _ringing.value)
    }

    /** The bell itself: rings, is held by a phone call, or is quiet. */
    private fun applyBell() {
        val now = SystemClock.elapsedRealtime()
        val due = attention.ringing(now) + if (pushFallback != null) setOf(PUSH_FALLBACK_ID) else emptySet()
        val bell = callQuiet.decide(due, inCall = due.isNotEmpty() && quietInCall.value && player.inCall, now = now)
        player.setRinging(bell.ring)
        _ringing.value = bell.ring
        _heldByCall.value = bell.held
        if (bell.buzz) player.buzzOnce()
    }

    /** [callEnded]: the notification is posted anew, so the lock-screen alert opens as it does for an order that has just arrived. */
    private fun showAlert(callEnded: Boolean) {
        _waiting.value = lastOrders.filter { it.id in attention.pending() }.sortedBy { it.createdAtMillis ?: Long.MAX_VALUE }
        if (callEnded) notifier.clearAlert()
        val held = _heldByCall.value
        val push = pushFallback
        if (push != null) notifier.pushFallbackAlert(push.orderCode, push.totalSom, held)
        else notifier.alert(lastOrders.filter { it.id in attention.pending() }, _ringing.value, held)
    }

    private class PushFallback(val orderCode: String?, val totalSom: String?)

    private companion object {
        const val TAG = "OrderWatcher"
        const val PUSH_FALLBACK_ID = "push-fallback"
        const val CALL_CHECK_MS = 1_000L
        const val POLL_MS = 5_000L
        const val RESERVATION_EVERY = 3
        const val WIDGET_EVERY = 6
        const val CHAT_EVERY = 6
    }
}
