package com.dsdelivery.courier.core

import android.os.SystemClock
import com.dsdelivery.courier.data.AddressPriceDto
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
    /** K8: why the system switched duty off (MISSED_OFFERS | SILENT | BLOCKED); null while on duty. */
    val dutyOffReason: String? = null,
    /** K8: ISO time the block ends (year 2100 = until an admin lifts it); null when not blocked. */
    val blockedUntil: String? = null,
    val activeStrikes: Int = 0,
    /** K8: the latest fix comes from a mock-location app. */
    val mockGps: Boolean = false,
    /** K8: route points still waiting on the phone for internet. */
    val trackPending: Int = 0,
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
    private val track: TrackBuffer,
    private val onSignedOut: () -> Unit,
    /** K8: the server switched duty off (missed offers, silence, block): stop the foreground service too. */
    private val onDutyForcedOff: () -> Unit = {},
) {
    private val offerTracker = OfferTracker()
    private val _state = MutableStateFlow(CourierUiState())
    val state: StateFlow<CourierUiState> = _state.asStateFlow()

    private var job: Job? = null
    private var failures = 0
    private var lastLocationPushAtMs = 0L
    private var latestOffer: OfferDto? = null
    @Volatile private var activeCount = if (session.hasActiveDelivery) 1 else 0
    private var lastTrackPushAtMs = 0L
    private var dutyChangedAtMs = 0L
    @Volatile private var lastQuickFixPushAtMs = 0L

    init {
        // K8: the route is recorded only while carrying an order (also without internet) and sent later.
        location.onLiveFix = { fix ->
            if (session.isLoggedIn && activeCount > 0) track.add(fix)
            if (session.isLoggedIn && session.duty.value && _state.value.serverOnline && !_state.value.effectiveOnline) {
                val now = SystemClock.elapsedRealtime()
                if (now - lastQuickFixPushAtMs >= 2_000L) {
                    lastQuickFixPushAtMs = now
                    scope.launch { maybePushLocation(force = true) }
                }
            }
        }
    }

    @Synchronized
    fun start() {
        if (job?.isActive == true || !session.isLoggedIn) return
        activeCount = if (session.hasActiveDelivery) maxOf(activeCount, 1) else 0
        location.setHighFrequency(activeCount > 0)
        if (session.duty.value) location.startUpdates()
        job = scope.launch {
            while (isActive) {
                pollOnce()
                maybePushLocation()
                maybePushTrack()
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
        lastTrackPushAtMs = 0L
        // Signed out: another courier may sign in on this phone, so the route never goes to the wrong account.
        if (!session.isLoggedIn) track.clear()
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
        val prevDuty = session.duty.value
        dutyChangedAtMs = SystemClock.elapsedRealtime()
        session.setDuty(online)
        if (online) location.startUpdates() else location.stopUpdates()
        val fix = if (online) location.freshFix(5_000L).first else null
        fun rollbackDuty() {
            session.setDuty(prevDuty)
            if (prevDuty) location.startUpdates() else {
                location.stopUpdates()
                onDutyForcedOff()
            }
            publish()
        }
        return when (val r = repo.duty(online, fix?.lat, fix?.lng)) {
            is ApiResult.Ok -> {
                if (online && fix != null) lastLocationPushAtMs = SystemClock.elapsedRealtime()
                _state.update { it.copy(serverOnline = r.data.online, effectiveOnline = r.data.effectiveOnline) }
                pollOnce()
                publish()
                null
            }
            is ApiResult.Unauthorized -> { signedOut(); "Sessiya tugagan. Qayta kiring." }
            is ApiResult.Offline -> { rollbackDuty(); "Internet yöq. Qayta urinib köring." }
            is ApiResult.Locked -> { rollbackDuty(); "Biroz kuting." }
            is ApiResult.Failed -> {
                if (online && r.error == "COURIER_BLOCKED") {
                    forceDutyOff()
                    _state.update { it.copy(dutyOffReason = "BLOCKED", blockedUntil = r.blockedUntil) }
                    formatError(r)
                } else {
                    rollbackDuty()
                    r.message ?: "Holatni özgartirib bölmadi."
                }
            }
        }
    }

    private fun forceDutyOff() {
        session.setDuty(false)
        location.stopUpdates()
        onDutyForcedOff()
        publish()
    }

    suspend fun acceptOffer(offerId: String): String? {
        val fix = location.latest.value
        return handleResult(repo.acceptOffer(offerId, fix?.lat, fix?.lng))
    }

    suspend fun declineOffer(offerId: String): String? = handleResult(repo.declineOffer(offerId))

    suspend fun pickedUp(deliveryId: String, code: String? = null): String? {
        val fix = location.latest.value
        return handleResult(repo.pickedUp(deliveryId, fix?.lat, fix?.lng, fix?.mock == true, code))
    }

    suspend fun arrived(deliveryId: String): String? {
        val (fix, err) = requireFix()
        if (fix == null) return err
        return handleResult(repo.arrived(deliveryId, fix.lat, fix.lng, fix.mock))
    }

    suspend fun delivered(deliveryId: String): String? {
        val (fix, err) = requireFix()
        if (fix == null) return err
        // Send the route first so the delivery summary (computed 2 min after closing) sees all of it.
        maybePushTrack(force = true)
        return handleResult(repo.delivered(deliveryId, fix.lat, fix.lng, fix.mock))
    }

    suspend fun noShow(deliveryId: String): String? {
        val (fix, err) = requireFix()
        if (fix == null) return err
        maybePushTrack(force = true)
        return handleResult(repo.noShow(deliveryId, fix.lat, fix.lng, fix.mock))
    }

    /** The server's price for a new address, or why there is none. */
    suspend fun previewAddress(deliveryId: String, lat: Double, lng: Double): Pair<AddressPriceDto?, String?> =
        when (val r = repo.previewAddress(deliveryId, lat, lng)) {
            is ApiResult.Ok -> r.data to null
            is ApiResult.Unauthorized -> { signedOut(); null to "Sessiya tugagan. Qayta kiring." }
            is ApiResult.Offline -> null to "Internet yöq. Qayta urinib köring."
            is ApiResult.Locked -> null to "Biroz kuting."
            is ApiResult.Failed -> null to formatError(r)
        }

    suspend fun changeAddress(deliveryId: String, lat: Double, lng: Double, expectedSom: Int, note: String): String? =
        handleResult(repo.changeAddress(deliveryId, lat, lng, expectedSom, note.trim().ifEmpty { null }))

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
        "COURIER_BLOCKED" -> blockedText(f.blockedUntil)
        "PICKUP_REQUIRED" -> "Avval «Taomni oldim»ni bosing."
        "HANDOVER_CODE_WRONG" -> "Kod töğri kelmadi. Buyurtma raqamini tekşirib, kodni restorandan qayta sörang."
        "ORDER_NOT_READY" -> "Taom hali tayyor emas. Restoran «Tayyor»ni belgilagandan keyin topşiring."
        "ORDER_CANCELLED" -> "Buyurtma bekor qilingan."
        "REFUND_OPEN" -> "Bu buyurtma böyiça pulni qaytariş jarayoni bor."
        "PAYMENT_NOT_CLEARED" -> "Buyurtma tölovi tasdiqlanmagan."
        "NOT_ARRIVED" -> "Avval mijoz manziliga yetib borib «Manzilga yetdim»ni bosing."
        "ADDRESS_LOCKED" -> "Bu buyurtmaning manzilini endi özgartirib bölmaydi."
        "FEE_ON_CARD" -> "Yöl haqi kartadan tölangan. Manzilni özgartiriş uçun admin bilan boğlaning."
        "NO_PRICE" -> "Bu joyga narx hisoblab bölmadi. Yölga yaqinroq belgilang yoki admin bilan boğlaning."
        "PRICE_CHANGED" -> "Narx özgardi. Yangi narxni mijozga ayting."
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

    private fun blockedText(untilIso: String?): String {
        val until = blockEnd(untilIso) ?: return "Siz vaqtinça bloklangansiz. Admin bilan boğlaning."
        if (until.year >= FOREVER_YEAR) return "Siz bloklangansiz. Admin bilan boğlaning."
        return "Siz ${until.format(BLOCK_FMT)} gaça bloklangansiz."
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
                session.setHasActiveDelivery(activeCount > 0)
                location.setHighFrequency(activeCount > 0)
                val duty = r.data.duty
                // K8 + split-brain sync: keep phone duty aligned with server `online` outside the toggle grace window.
                if (SystemClock.elapsedRealtime() - dutyChangedAtMs > DUTY_SYNC_GRACE_MS) {
                    if (!r.data.online && session.duty.value && activeCount == 0) {
                        forceDutyOff()
                    } else if (r.data.online && !session.duty.value) {
                        session.setDuty(true)
                        location.startUpdates()
                        publish()
                    }
                }
                if (r.data.online && !r.data.effectiveOnline && location.latest.value != null) {
                    lastLocationPushAtMs = 0L
                }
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
                        dutyOffReason = duty?.offReason,
                        blockedUntil = duty?.blockedUntil,
                        activeStrikes = duty?.activeStrikes ?: 0,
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
        when (val r = repo.location(fix.lat, fix.lng, fix.bearing, fix.mock)) {
            is ApiResult.Ok -> {
                lastLocationPushAtMs = SystemClock.elapsedRealtime()
                _state.update { it.copy(serverOnline = r.data.online, effectiveOnline = r.data.effectiveOnline) }
            }
            is ApiResult.Unauthorized -> signedOut()
            else -> {}
        }
    }

    /** K8: sends the buffered route (oldest first, 500 per request); keeps it on the phone while there is no internet. */
    private suspend fun maybePushTrack(force: Boolean = false) {
        if (!session.isLoggedIn) return
        val nowElapsed = SystemClock.elapsedRealtime()
        if (!force && nowElapsed - lastTrackPushAtMs < TRACK_PUSH_MS) return
        var rounds = 0
        while (rounds++ < 6) {
            val batch = track.peek(TrackBuffer.BATCH)
            if (batch.isEmpty()) break
            val lastAt = batch.maxOf { it.at }
            when (val r = repo.track(batch)) {
                is ApiResult.Ok -> track.removeUpTo(lastAt)
                is ApiResult.Unauthorized -> { signedOut(); return }
                // A request the server will never take (bad points): drop it instead of retrying forever.
                is ApiResult.Failed -> if (r.code in 400..499 && r.code != 408) track.removeUpTo(lastAt) else break
                else -> break
            }
            if (batch.size < TrackBuffer.BATCH) break
        }
        lastTrackPushAtMs = SystemClock.elapsedRealtime()
        _state.update { it.copy(trackPending = track.size()) }
    }

    private fun publish() {
        val onDuty = session.duty.value
        val shouldRing = offerTracker.update(latestOffer, SystemClock.elapsedRealtime())
        val ring = onDuty && shouldRing
        alarm.setRinging(ring)
        if (onDuty) notifier.alert(latestOffer, ring) else notifier.alert(null, false)
        if (onDuty) notifier.updateDuty(dutyText(activeCount, latestOffer != null))
        _state.update { it.copy(ringing = ring, mockGps = location.latest.value?.mock == true, trackPending = track.size()) }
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

    companion object {
        /** BLOCK_FOREVER on the server is 2100-01-01. */
        const val FOREVER_YEAR = 2099
        private val BLOCK_FMT = java.time.format.DateTimeFormatter.ofPattern("dd.MM HH:mm")

        fun blockEnd(iso: String?): java.time.LocalDateTime? = iso?.let {
            runCatching { java.time.LocalDateTime.ofInstant(java.time.Instant.parse(it), java.time.ZoneId.systemDefault()) }.getOrNull()
        }

        private const val TRACK_PUSH_MS = 15_000L
        private const val DUTY_SYNC_GRACE_MS = 15_000L
        private const val POLL_MS = 3_000L
        private const val FAST_MS = 2_000L
        private const val ACTIVE_LOCATION_PUSH_MS = 5_000L
        private const val LOCATION_PUSH_MS = 25_000L
        private const val OFFLINE_AFTER = 3
    }
}
