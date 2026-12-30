package com.dsdelivery.restaurant.data.model

import java.text.NumberFormat
import java.util.Locale

enum class OrderStatus(val title: String, val isActionable: Boolean = false) {
    WAITING_RESTAURANT("Yangi buyurtma", isActionable = true),
    WAITING_CUSTOMER_CONSENT("Mijoz roziligi kutilmoqda"),
    CUSTOMER_CANCELLED("Mijoz bekor qilgan"),
    RESTAURANT_REJECTED("Rad etilgan"),
    RESTAURANT_EXPIRED("Vaqti o‘tgan"),
    PAYMENT_PENDING("To‘lov kutilmoqda"),
    PAYMENT_EXPIRED("To‘lov muddati o‘tgan"),
    PAYMENT_MATCHED_UNVERIFIED("To‘lov keldi"),
    PAYMENT_CONFIRMED("To‘langan", isActionable = true),
    ACCEPTED("Qabul qilingan", isActionable = true),
    PREPARING("Tayyorlanmoqda", isActionable = true),
    READY("Tayyor"),
    TAXI_REQUESTED("Taksi chaqirilgan"),
    DRIVER_ASSIGNED("Haydovchi biriktirildi"),
    DELIVERY_ASSUMED("Yetkazildi deb hisoblangan"),
    COMPLETED("Yakunlangan"),
    CANCELLATION_REQUESTED("Bekor qilish so‘rovi"),
    CANCELLED("Bekor qilingan"),
    FAILED("Xatolik"),
    UNKNOWN("Noma‘lum");

    companion object {
        fun fromRaw(raw: String?): OrderStatus {
            if (raw == null) return UNKNOWN
            return entries.firstOrNull { it.name.equals(raw, ignoreCase = true) } ?: UNKNOWN
        }
    }
}

// Payment.status is a free String in Prisma (not an enum); these are the values the backend writes.
enum class PaymentStatus(val title: String) {
    QUEUED("Navbatda"),
    AWAITING("Kutilmoqda"),
    MATCHED_UNVERIFIED("Pul keldi"),
    CONFIRMED_MANUAL("To‘langan"),
    // Cash on delivery: the restaurant accepts the order instead of verifying a bank credit; the taxi driver pays it the food total at pickup.
    CASH_PENDING("Naqd • tasdiq kutilmoqda"),
    CASH_ACCEPTED("Naqd to‘lov"),
    EXPIRED("Muddati o‘tgan"),
    QUEUE_EXPIRED("Navbat muddati o‘tgan"),
    CANCELLED("Bekor qilingan"),
    UNKNOWN("Noma‘lum");

    companion object {
        fun fromRaw(raw: String?): PaymentStatus {
            if (raw == null) return UNKNOWN
            return entries.firstOrNull { it.name.equals(raw, ignoreCase = true) } ?: UNKNOWN
        }
    }
}

/** Progress of the latest taxi dispatch, driven by the taxi operator bot. Only DELIVERED means delivery. */
enum class TaxiStage {
    SCHEDULED, REQUESTED, ACCEPTED, DISPATCHED, DELIVERED, NEEDS_HELP, CANCELLED;

    companion object {
        fun fromRaw(raw: String?): TaxiStage? = entries.firstOrNull { it.name == raw }
    }
}

/** Progress of DS Kuryer dispatch. Only DELIVERED means delivery. */
enum class CourierDeliveryStatus {
    SEARCHING, OFFERED, ASSIGNED, PICKED_UP, DELIVERED, NO_SHOW, CANCELLED, FALLBACK_TAXI, LOST;

    companion object {
        fun fromRaw(raw: String?): CourierDeliveryStatus? = entries.firstOrNull { it.name == raw }
    }
}

data class CourierInfo(
    val status: CourierDeliveryStatus,
    val name: String? = null,
    val phone: String? = null,
    val assignedAt: String? = null,
    val pickedUpAt: String? = null,
    val deliveredAt: String? = null,
    /** Null when his place is not known right now. */
    val arrival: CourierArrival? = null,
    /** Three digits to tell him when handing the food over; null = none or already taken. */
    val handoverCode: String? = null
)

data class CourierArrival(val minutes: Int, val meters: Int, val progress: Float?) {
    val atDoor: Boolean get() = minutes == 0
    val distanceText: String get() = if (meters < 1000) "${(meters + 5) / 10 * 10} m qoldi" else "${String.format(java.util.Locale.US, "%.1f", meters / 1000f).replace('.', ',')} km qoldi"
}

/** Restaurant-side order actions exposed by the backend. The server decides which are currently allowed. */
enum class OrderAction {
    ACCEPT, REJECT, PROPOSE_PRICE, VERIFY_PAYMENT, START_PREPARING, SET_PREP_TIME, MARK_READY, CANCEL_ORDER, REFUND_APPROVE, REFUND_REJECT, REFUND_SENT, SELF_DELIVERED, PICKED_UP;

    companion object {
        fun fromRaw(raw: String?): OrderAction? = entries.firstOrNull { it.name == raw }
    }
}

/** One page of GET /orders plus the tab badge counters. */
data class OrdersPage(
    val orders: List<Order>,
    val nextCursor: String?,
    val incomingCount: Int,
    val inProgressCount: Int,
    val readyCount: Int,
    /** Orders that need a human decision (unverified payment, cancellation request, taxi trouble, refund to send). */
    val attentionCount: Int = 0,
    val newCount: Int = 0,
    val cookingCount: Int = 0,
    val waitingCount: Int = 0
)

/** Reasons the restaurant can give when it cancels an already paid order (the money must then be refunded). */
enum class CancelReason(val code: String, val title: String) {
    OUT_OF_STOCK("OUT_OF_STOCK", "Mahsulot tugagan"),
    CANNOT_FULFIL("CANNOT_FULFIL", "Bajara olmaymiz"),
    CLOSED("CLOSED", "Restoran yopiq"),
    OTHER("OTHER", "Boshqa sabab")
}

/** Reasons for rejecting a customer's cancellation / refund request. */
enum class RefundRejectReason(val code: String, val title: String) {
    MONEY_NOT_RECEIVED("MONEY_NOT_RECEIVED", "Pul kelmagan"),
    ALREADY_PREPARED("ALREADY_PREPARED", "Allaqachon tayyorlangan"),
    POLICY("POLICY", "Qoida bo‘yicha"),
    OTHER("OTHER", "Boshqa sabab")
}

/** What the restaurant checks before confirming real money. A mail signal is NOT proof of a bank credit. */
data class PaymentEvidence(
    val expectedAmountSom: Int,
    val status: String,
    val isTest: Boolean,
    val cardLast4: String?,
    val assignedAt: String?,
    val matchedAt: String?,
    val verifiedAt: String?,
    val signalSource: String?,
    val signalAmountSom: Int?,
    val signalAmountMatches: Boolean?,
    val signalOccurredAt: String?,
    val signalTrusted: Boolean?,
    val notBankProof: Boolean
)

/**
 * Preparation clock from the SERVER. [serverNowMillis] is the server time when the response was built and
 * [receivedAtElapsed] the device's monotonic clock at that moment, so remaining time never depends on the phone's wall clock.
 */
data class PrepInfo(
    val minutes: Int,
    val startedAtMillis: Long?,
    val estimatedReadyAtMillis: Long?,
    val serverNowMillis: Long,
    val receivedAtElapsed: Long,
    /** What the restaurant chose after the payment ("ready in N minutes"); null = not chosen yet, so the app asks. */
    val chosenMinutes: Int? = null
) {
    /** Seconds left (positive) or overdue (negative) at [nowElapsed]; null when no ready time is known. */
    fun remainingSeconds(nowElapsed: Long): Long? {
        val ready = estimatedReadyAtMillis ?: return null
        val serverNow = serverNowMillis + (nowElapsed - receivedAtElapsed)
        val diff = ready - serverNow
        // ceil for the positive side so "0:01" shows until it really expires
        return if (diff >= 0) (diff + 999) / 1000 else -((-diff) / 1000)
    }
}

data class RefundInfo(
    val id: String,
    val kind: String,
    val status: String,
    val reasonCode: String,
    val requestedBy: String,
    val paidAmountSom: Int,
    val approvedAmountSom: Int?,
    val bankReference: String?,
    /** The restaurant attached a photo of the bank receipt (the only proof asked for a sent refund). */
    val hasReceipt: Boolean,
    val rejectReason: String?
)

/** Reject reasons accepted by the backend (Telegram uses the same codes). */
enum class RejectReason(val code: String, val title: String) {
    UNAVAILABLE("UNAVAILABLE", "Mahsulot tugagan"),
    PRICE_CHANGED("PRICE_CHANGED", "Narx o‘zgargan"),
    CLOSED("CLOSED", "Restoran yopiq"),
    OTHER("OTHER", "Boshqa sabab")
}

private val WEIGHT_IN_NAME = Regex(", [\\d,]+ k?g( \\([^)]*\\))?$")

/** 500 -> "500 g", 1500 -> "1,5 kg". */
fun weightText(grams: Int): String =
    if (grams < 1000) "$grams g" else "${(grams / 1000.0).toBigDecimal().stripTrailingZeros().toPlainString().replace('.', ',')} kg"

data class OrderItem(
    val name: String,
    val unitSom: Int,
    val quantity: Int,
    val subtotalSom: Int,
    /** The order line: names it when the dish ran out. Null from an older server. */
    val id: String? = null,
    /** Packaging the server added, not a dish. */
    val packaging: Boolean = false,
    /** A piece of a good sold by weight: how much to weigh. Null = sold by the unit. */
    val grams: Int? = null,
    /** The sum the customer named ("10 000 so‘mlik"); null = picked by grams. */
    val askedSom: Int? = null
) {
    /** What stands in front of the name: "2×", or "500 g" for a weighed good. */
    val amount: String get() = grams?.let(::weightText) ?: "$quantity×"

    /** The server puts the weight into the name for older apps; next to [amount] it would be said twice. */
    val title: String get() = if (grams == null) name else name.replace(WEIGHT_IN_NAME, "")

    val formattedSubtotal: String
        get() {
            val fmt = NumberFormat.getNumberInstance(Locale("uz", "UZ"))
            return "${fmt.format(subtotalSom)} so‘m"
        }

    val formattedUnit: String
        get() {
            val fmt = NumberFormat.getNumberInstance(Locale("uz", "UZ"))
            return "${fmt.format(unitSom)} so‘m"
        }
}

data class Order(
    val id: String,
    /** The public order reference (short code). The platform's sequence number is never sent to a restaurant. */
    val code: String,
    val status: OrderStatus,
    val totalSom: Int,
    /** Platform service share inside totalSom (items are the restaurant's own prices; items + this = totalSom). */
    val serviceFeeSom: Int = 0,
    val createdAt: String,
    val estimatedPrepMinutes: Int? = null,
    val items: List<OrderItem> = emptyList(),
    val paymentStatus: PaymentStatus? = null,
    val customerPhone: String? = null,
    val customerName: String? = null,
    val rejectReason: String? = null,
    val addressText: String? = null,
    val isTest: Boolean = false,
    val paymentAmountSom: Int? = null,
    val paymentCardLast4: String? = null,
    /** "CASH" = cash on delivery (null/"CARD" = bank card). */
    val paymentMethod: String? = null,
    /** Cash orders: what the driver pays the restaurant at pickup (the food total). */
    val cashDueSom: Int? = null,
    val taxiCompanyName: String? = null,
    val taxiStatus: String? = null,
    val taxiStage: TaxiStage? = null,
    val taxiAcceptedAt: String? = null,
    val taxiDispatchedAt: String? = null,
    val taxiDeliveredAt: String? = null,
    /** DS Kuryer delivery mode and assigned courier progress (null on taxi/self/pickup or older servers). */
    val isCourier: Boolean = false,
    val courier: CourierInfo? = null,
    /** Walking delivery: the customer allowed the restaurant to bring the order on foot. The restaurant still decides at "Tayyor". */
    val walkOk: Boolean = false,
    /** The restaurant chose to deliver this order itself (no taxi); it reports "Yetkazildi" when it is done. */
    val selfDelivery: Boolean = false,
    /** "O‘zim olib ketaman": the customer collects the order at the restaurant (no taxi); the restaurant taps "Mijozga berildi". */
    val pickup: Boolean = false,
    /** The customer's map point; the server shares it only for a walking-delivery order. */
    val deliveryLat: Double? = null,
    val deliveryLng: Double? = null,
    val restaurantDeadlineAt: String? = null,
    /** Server-decided; the app only shows buttons for actions listed here. */
    val allowedActions: Set<OrderAction> = emptySet(),
    /** The restaurant staff has not yet confirmed the bank credit (done here, in the app). */
    val awaitingPaymentVerification: Boolean = false,
    /** Restaurant default preparation time; pre-selected so the question is never asked twice. */
    val defaultPrepMinutes: Int? = null,
    val paymentEvidence: PaymentEvidence? = null,
    val prep: PrepInfo? = null,
    /** Server time at the moment of the response (for ages / timestamps); see ServerClock. */
    val clock: ServerClock? = null,
    val createdAtMillis: Long? = null,
    val verifiedAtMillis: Long? = null,
    val readyAtMillis: Long? = null,
    val menuProblems: List<String> = emptyList(),
    val refund: RefundInfo? = null,
    /** Exception states that need a human: VERIFY_PAYMENT, PRICE_CHANGED, AUTO_START_FAILED, TAXI_NEEDS_HELP, ... */
    val attention: List<String> = emptyList(),
    /** "Bitta taom tugagan": the newest question to the customer and the answer; null = never asked. */
    val shortage: Shortage? = null,
    /** The server lets the kitchen ask about a dish now. */
    val canAskShortage: Boolean = false
) {
    /** The customer is still choosing (or paying the difference): nothing to accept or cook yet. */
    val waitsForCustomer: Boolean get() = shortage?.open == true

    val formattedTotal: String
        get() {
            val fmt = NumberFormat.getNumberInstance(Locale("uz", "UZ"))
            return "${fmt.format(totalSom)} so‘m"
        }

    val formattedServiceFee: String
        get() {
            val fmt = NumberFormat.getNumberInstance(Locale("uz", "UZ"))
            return "${fmt.format(serviceFeeSom)} so‘m"
        }

    val orderNumberDisplay: String
        get() = "#$code"

    /** The order is being cooked and the restaurant has not yet said in how many minutes it will be ready: the app asks. */
    val needsPrepChoice: Boolean
        get() = status == OrderStatus.PREPARING && OrderAction.SET_PREP_TIME in allowedActions && prep?.chosenMinutes == null

    val itemsCount: Int
        get() = items.sumOf { it.quantity }

    /** A link that opens the customer's point in any maps app or the browser; null when no point is shared. */
    val mapUrl: String?
        get() = if (deliveryLat != null && deliveryLng != null) "https://www.google.com/maps/search/?api=1&query=$deliveryLat,$deliveryLng" else null
}
