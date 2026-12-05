package com.dsdelivery.courier.core

import android.os.SystemClock
import com.dsdelivery.courier.data.ApiResult
import com.dsdelivery.courier.data.BalanceDto
import com.dsdelivery.courier.data.DeliveryDto
import com.dsdelivery.courier.data.OfferDto
import com.dsdelivery.courier.data.Repository
import com.dsdelivery.courier.data.SessionStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

data class CourierUiState(
    val loaded: Boolean = false,
    val offline: Boolean = false,
    val serverOnline: Boolean = false,
    val effectiveOnline: Boolean = false,
    val ringing: Boolean = false,
    val offer: OfferDto? = null,
    val activeDeliveries: List<DeliveryDto> = emptyList(),
    val history: List<DeliveryDto> = emptyList(),
    val balance: BalanceDto? = null,
    val clockOffsetMs: Long = 0L,
)

/**
 * Heart of the DS Kuryer app: polls /api/v1/courier/state, sends location pings while "Işdaman" is on,
 * drives the loud offer alarm, and runs GPS-checked delivery actions.
 */
class CourierEngine(
    private val scope: CoroutineScope,
    private val repo: Repository,
    private val session: SessionStore,
    private val location: LocationTracker,
    private val alarm: AlarmPlayer,
    private val notifier: Notifier,
    private val onSignedOut: () -> Unit,
) {
    private val offerTracker = OfferTracker()
    private val _state = MutableStateFlow(CourierUiState())
    val state: StateFlow<CourierUiState> = _state.asStateFlow()

    private var job: Job? = null
    private var failures = 0
    private var lastLocationPushAtMs = 0L
    private var latestOffer: OfferDto? = null
    private var activeCount = 0

    @Synchronized
    fun start() {
        if (job?.isActive == true || !session.isLoggedIn) return
        if (session.duty.value) location.startUpdates()
        job = scope.launch {
            while (isActive) {
                pollOnce()
                maybePushLocation()
                if (!session.isLoggedIn) break
                delay(if (_state.value.ringing) FAST_MS else POLL_MS)
            }
        }
    }

    @Synchronized
    fun stop() {
        job?.cancel()
        job = null
        location.stopUpdates()
        alarm.setRinging(false)
        notifier.alert(null, false)
        failures = 0
        lastLocationPushAtMs = 0L
        latestOffer = null
        activeCount = 0
        _state.value = CourierUiState()
    }

    fun refreshNow() {
        scope.launch {
            pollOnce()
            maybePushLocation(force = true)
        }
    }

    fun silence() {
        offerTracker.silence(SystemClock.elapsedRealtime())
        publish()
    }

    suspend fun setDuty(online: Boolean): String? {
        session.setDuty(online)
        if (online) location.startUpdates() else location.stopUpdates()
        val fix = if (online) location.freshFix(5_000L).first else null
        return when (val r = repo.duty(online, fix?.lat, fix?.lng)) {
            is ApiResult.Ok -> {
                if (online && fix != null) lastLocationPushAtMs = SystemClock.elapsedRealtime()
                pollOnce()
                publish()
                null
            }
            is ApiResult.Unauthorized -> { signedOut(); "Sessiya tugagan. Qayta kiring." }
            is ApiResult.Offline -> "Internet yöq. Qayta urinib köring."
            is ApiResult.Locked -> "Biroz kuting."
            is ApiResult.Failed -> r.message ?: "Holatni özgartirib bölmadi."
        }
    }

    suspend fun acceptOffer(offerId: String): String? {
        val fix = location.latest.value
        return handleResult(repo.acceptOffer(offerId, fix?.lat, fix?.lng))
    }

    suspend fun declineOffer(offerId: String): String? = handleResult(repo.declineOffer(offerId))

    suspend fun pickedUp(deliveryId: String): String? {
        val fix = location.latest.value
        return handleResult(repo.pickedUp(deliveryId, fix?.lat, fix?.lng))
    }

    suspend fun arrived(deliveryId: String): String? {
        val (fix, err) = requireFix()
        if (fix == null) return err
        return handleResult(repo.arrived(deliveryId, fix.lat, fix.lng))
    }

    suspend fun delivered(deliveryId: String): String? {
        val (fix, err) = requireFix()
        if (fix == null) return err
        return handleResult(repo.delivered(deliveryId, fix.lat, fix.lng))
    }

    suspend fun noShow(deliveryId: String): String? {
        val (fix, err) = requireFix()
        if (fix == null) return err
        return handleResult(repo.noShow(deliveryId, fix.lat, fix.lng))
    }

    private suspend fun requireFix(): Pair<GeoFix?, String?> {
        val (fix, problem) = location.freshFix()
        if (fix != null) return fix to null
        val msg = when (problem) {
            LocationProblem.NO_PERMISSION -> "GPS joylaşuviga ruxsat berilmagan."
            LocationProblem.NO_PROVIDER -> "Telefonda GPS öçiq. Joylaşuvni yoqing."
            else -> "GPS joylaşuv aniqlanmadi. Oçiq joyda qayta urining."
        }
        return null to msg
    }

    private suspend fun handleResult(r: ApiResult<Unit>): String? = when (r) {
        is ApiResult.Ok -> { pollOnce(); null }
        is ApiResult.Unauthorized -> { signedOut(); "Sessiya tugagan. Qayta kiring." }
        is ApiResult.Offline -> "Internet yöq. Qayta urinib köring."
        is ApiResult.Locked -> "Biroz kuting."
        is ApiResult.Failed -> {
            pollOnce()
            formatError(r)
        }
    }

    private fun formatError(f: ApiResult.Failed): String = when (f.error) {
        "POINT_INVALID" -> "GPS joylaşuv aniqlanmadi. Joylaşuvni yoqing."
        "OFFER_STALE" -> "Taklif muddati tugagan yoki allaqaçon yopilgan."
        "DELIVERY_STALE" -> "Buyurtma holati özgargan. Röyxatni yangilang."
        "BATCH_LIMIT_EXCEEDED" -> "Bir vaqtda faqat bitta restorandan 2 tagaça buyurtma oliş mumkin."
        "CASH_LIMIT_EXCEEDED" -> "Qölingizdagi naqd pul limitdan oşgan. Avval adminga topşiring."
        "PICKUP_REQUIRED" -> "Avval «Taomni oldim»ni bosing."
        "ORDER_NOT_READY" -> "Taom hali tayyor emas. Restoran «Tayyor»ni belgilagandan keyin topşiring."
        "ORDER_CANCELLED" -> "Buyurtma bekor qilingan."
        "REFUND_OPEN" -> "Bu buyurtma böyiça pulni qaytariş jarayoni bor."
        "PAYMENT_NOT_CLEARED" -> "Buyurtma tölovi tasdiqlanmagan."
        "NOT_ARRIVED" -> "Avval mijoz manziliga yetib borib «Manzilga yetdim»ni bosing."
        "WAIT_NOT_OVER" -> {
            val sec = f.remainingSeconds ?: 600
            val min = (sec + 59) / 60
            "Mijozni yana $min daqiqa kutiş kerak."
        }
        "TOO_FAR" -> {
            val m = f.distanceM
            if (m != null) "Siz manzildan $m metr uzoqdasiz (300 m içida böliş kerak)."
            else "Siz mijoz manzilidan 300 metrdan uzoqdasiz."
        }
        else -> "Amal bajarilmadi."
    }

    private suspend fun pollOnce() {
        if (!session.isLoggedIn) return
        when (val r = repo.state()) {
            is ApiResult.Ok -> {
                failures = 0
                val now = System.currentTimeMillis()
                val server = runCatching { java.time.Instant.parse(r.data.serverNow).toEpochMilli() }.getOrDefault(now)
                latestOffer = r.data.offer
                activeCount = r.data.activeDeliveries.size
                location.setHighFrequency(activeCount > 0)
                _state.update {
                    it.copy(
                        loaded = true,
                        offline = false,
                        serverOnline = r.data.online,
                        effectiveOnline = r.data.effectiveOnline,
                        offer = r.data.offer,
                        activeDeliveries = r.data.activeDeliveries,
                        history = r.data.history,
                        balance = r.data.balance,
                        clockOffsetMs = server - now,
                    )
                }
                publish()
            }
            is ApiResult.Unauthorized -> signedOut()
            else -> {
                failures++
                if (failures >= OFFLINE_AFTER) _state.update { it.copy(offline = true) }
            }
        }
    }

    private suspend fun maybePushLocation(force: Boolean = false) {
        if (!session.isLoggedIn || !session.duty.value) return
        val nowElapsed = SystemClock.elapsedRealtime()
        val intervalMs = if (activeCount > 0) ACTIVE_LOCATION_PUSH_MS else LOCATION_PUSH_MS
        if (!force && nowElapsed - lastLocationPushAtMs < intervalMs) return
        val fix = location.latest.value ?: location.freshFix(5_000L).first ?: return
        when (repo.location(fix.lat, fix.lng, fix.bearing)) {
            is ApiResult.Ok -> lastLocationPushAtMs = SystemClock.elapsedRealtime()
            is ApiResult.Unauthorized -> signedOut()
            else -> {}
        }
    }

    private fun publish() {
        val onDuty = session.duty.value
        val shouldRing = offerTracker.update(latestOffer, SystemClock.elapsedRealtime())
        val ring = onDuty && shouldRing
        alarm.setRinging(ring)
        if (onDuty) notifier.alert(latestOffer, ring) else notifier.alert(null, false)
        if (onDuty) notifier.updateDuty(dutyText(activeCount, latestOffer != null))
        _state.update { it.copy(ringing = ring) }
    }

    fun dutyChanged() = publish()

    private fun dutyText(active: Int, hasOffer: Boolean): String = when {
        hasOffer -> "Yangi taklif javob kutmoqda"
        active > 0 -> "$active ta faol yetkaziş"
        else -> "Yangi buyurtmalarni kutyapman"
    }

    private fun signedOut() {
        session.clear()
        stop()
        onSignedOut()
    }

    private companion object {
        const val POLL_MS = 3_000L
        const val FAST_MS = 2_000L
        const val ACTIVE_LOCATION_PUSH_MS = 5_000L
        const val LOCATION_PUSH_MS = 25_000L
        const val OFFLINE_AFTER = 3
    }
}
