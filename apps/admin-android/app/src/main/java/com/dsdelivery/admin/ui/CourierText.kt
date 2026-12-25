package com.dsdelivery.admin.ui

import com.dsdelivery.admin.data.ApiResult
import java.time.Duration
import java.time.Instant

// DS Kuryer K1: pure helpers of the Kuryerlar screens (no Compose), so they are unit-tested on the JVM.

/** The courier transports the server accepts, with their labels. */
val TRANSPORTS: List<Pair<String, String>> = listOf("FOOT" to "Piyoda", "BIKE" to "Velosiped", "MOTO" to "Moto", "CAR" to "Maşina")
fun transportLabel(code: String): String = TRANSPORTS.firstOrNull { it.first == code }?.second ?: code

const val SHARE_PERCENT_MAX = 50
const val CASH_LIMIT_MAX_SOM = 10_000_000L

// The delivery price by kilometres: the same limits and the same integer math as src/modules/courier/km-tariff.ts (the server is the one that counts).
val KM_RATE_RANGE = 500L..50_000L
val KM_MIN_RANGE = 0L..100_000L

/** Metres of road x söm per km, to the nearest 500 (half up), never below the minimum; without the surcharge. */
fun kmFareSom(roadM: Int, perKmSom: Long, minSom: Long): Long = maxOf(minSom, (roadM * perKmSom + 250_000) / 500_000 * 500)

/** The distance field: "" -> 0 (no limit), "6" or "6,5" -> metres, anything else or outside 0,5..100 km -> null. */
fun parseKm(text: String): Int? {
    val t = text.trim().replace(',', '.')
    if (t.isEmpty()) return 0
    if (!t.matches(Regex("\\d{1,3}(\\.\\d{1,2})?"))) return null
    val m = Math.round(t.toDouble() * 1000).toInt()
    return if (m in 500..100_000) m else null
}
fun kmFieldText(metres: Int): String = (metres / 1000.0).toBigDecimal().stripTrailingZeros().toPlainString().replace('.', ',')

/** "Yöl 4,2 km, markaz içida. " before the price, or nothing when the server did not measure. */
fun fareWayText(roadM: Int?, inside: Boolean?): String =
    if (roadM == null || inside == null) "" else "Yöl ${kmFieldText((roadM + 50) / 100 * 100)} km, ${if (inside) "markaz içida" else "markazdan taşqarida"}. "

/**
 * DS share of a courier price: price x percent, rounded to the NEAREST 1 000 (500 rounds up), never above the price. The same integer math as
 * src/modules/courier/pricing.ts dsShareSom; the server is the one that counts, this only shows the example on the settings screen.
 */
fun dsShareSom(priceSom: Long, percent: Int): Long = minOf(priceSom, ((priceSom * percent + 50_000) / 100_000) * 1000)

/** "+998 90 123 45 67", "90 123 45 67", "998901234567" -> "+998901234567"; null when it is not an Uzbek mobile number of 9 digits. */
fun normalizeUzPhone(text: String): String? {
    val digits = text.filter { it.isDigit() }
    val local = when {
        digits.length == 12 && digits.startsWith("998") -> digits.substring(3)
        digits.length == 9 -> digits
        else -> return null
    }
    return "+998$local"
}

/** "+998901234567" -> "+998 90 123 45 67" (other text unchanged). */
fun phoneText(phone: String): String =
    if (phone.length == 13 && phone.startsWith("+998")) "+998 ${phone.substring(4, 6)} ${phone.substring(6, 9)} ${phone.substring(9, 11)} ${phone.substring(11)}" else phone

/** A typed söm amount ("300 000", "300000") -> 300000; "" -> null; anything else -> -1 (shown as an error). */
fun parseSom(text: String): Long? {
    val t = text.filter { !it.isWhitespace() }
    if (t.isEmpty()) return null
    if (t.length > 10 || !t.all { it.isDigit() }) return -1
    return t.toLong()
}

/** "Hozir ilovada" for a call within 5 minutes, else how long ago; null = never signed in. */
fun lastSeenText(iso: String?, now: Instant = Instant.now()): Pair<String, Boolean>? {
    val at = iso?.let { runCatching { Instant.parse(it) }.getOrNull() } ?: return null
    val mins = Duration.between(at, now).toMinutes().coerceAtLeast(0)
    return when {
        mins < 5 -> "Hozir ilovada" to true
        mins < 60 -> "$mins daqiqa oldin körilgan" to false
        mins < 24 * 60 -> "${mins / 60} soat oldin körilgan" to false
        else -> "${mins / (24 * 60)} kun oldin körilgan" to false
    }
}

/** Why the server gave no courier price for a point (the "Narxni tekşiriş" card). */
fun quoteReasonText(reason: String?): String = when (reason) {
    "RESTAURANT_NO_POINT" -> "Restoranning xaritadagi nuqtasi belgilanmagan."
    "RESTAURANT_OUTSIDE" -> "Restoran heç qaysi faol zonada emas."
    "RESTAURANT_AMBIGUOUS" -> "Restoran ikki zonaning ustma-ust joyida."
    "CUSTOMER_OUTSIDE" -> "Mijoz nuqtasi heç qaysi faol zonada emas."
    "CUSTOMER_AMBIGUOUS" -> "Mijoz nuqtasi ikki zonaning ustma-ust joyida."
    "NO_PRICE" -> "Km böyiça narx öçirilgan."
    "NO_ROAD" -> "Bu manzilga maşina yöli topilmadi."
    "TOO_FAR" -> "Kuryer uçun juda uzoq: taksi boradi."
    else -> "Narx çiqmadi."
}

private fun zoneShapeText(reason: String?): String = when (reason) {
    "POINTS_COUNT" -> "Zona 3 tadan 300 tagaça burçakdan iborat bölsin."
    "DUPLICATE_POINT" -> "Ikki burçak bir joyda. Birini öçiring."
    "SELF_INTERSECTING" -> "Zona çiziqlari kesişib qolgan."
    "TOO_SMALL" -> "Zona juda kiçik."
    else -> "Zona şakli notöğri."
}

/** Refusals of the courier endpoints (their own wording); anything else goes through the shared [failText]. */
fun courierFailText(f: ApiResult.Failed): String = when (f.error) {
    "NAME_INVALID" -> "Nom juda qisqa yoki juda uzun."
    "PHONE_INVALID" -> "Telefon raqami notöğri: +998 va 9 raqam, masalan +998 90 123 45 67."
    "TRANSPORT_INVALID" -> "Transport turini tanlang."
    "CASH_LIMIT_INVALID" -> "Naqd limiti 0 dan ${somText(CASH_LIMIT_MAX_SOM)} gaça bölsin."
    "COURIER_EXISTS" -> "Bu telefon raqamli kuryer allaqaçon bor."
    "ZONE_SHAPE_INVALID" -> zoneShapeText(f.detail)
    "ZONE_OVERLAP" -> "«${f.detail ?: "boşqa"}» zonasi bilan ustma-ust tuşadi. Umumiy çegarada uning burçaklariga yopiştiring."
    "ZONE_NAME_EXISTS" -> "Bunday nomli zona allaqaçon bor."
    "ZONE_NOT_FOUND" -> "Zona topilmadi. Röyxatni yangilang."
    "PRICES_INVALID" -> "Narxlar röyxati notöğri. Ekranni yangilang."
    "PRICE_DUPLICATE" -> "Bitta yönaliş ikki marta yozilgan."
    "PRICE_INVALID" -> "Narx yoki masofa ruxsat etilgan oraliqda emas."
    "NO_CENTRE" -> "Avval «Zonalar» böliminda markazni çizing."
    "POINT_INVALID" -> "Nuqta notöğri."
    "SHARE_INVALID" -> "DS uluşi 0 dan $SHARE_PERCENT_MAX % gaça bölsin."
    "SETTING_INVALID" -> "Sozlama notöğri."
    "FORBIDDEN" -> "Bu amalga ruxsatingiz yöq."
    "AMOUNT_INVALID" -> "Summa notöğri."
    "AMOUNT_EXCEEDS_HELD" -> "Kuryer qölidagi puldan köp kiritildi. Röyxatni yangilang."
    "NOTHING_DUE" -> "Bu kuryerga ötkaziladigan pul yöq."
    "AMOUNT_CHANGED" -> "Summa özgarib qoldi. Ekranni yangilab qayta urining."
    "NO_POOL_CARD" -> "Avval Pul bölimida faol platforma kartasini qöşing."
    "FALLBACK_NOT_FOUND" -> "Taksi xarajati topilmadi."
    "PRODUCTION_FORBIDDEN" -> "Sinov buyurtma faqat test (staging) serverida işlaydi."
    "RESTAURANT_NOT_FOUND" -> "Faol restoran topilmadi."
    "DELIVERY_NOT_FOUND" -> "Yetkaziş topilmadi."
    "COURIER_NOT_FOUND" -> "Kuryer topilmadi."
    "COURIER_INACTIVE" -> "Bu kuryer öçirilgan."
    "CANNOT_REASSIGN" -> "Bu buyurtmada kuryerni almaştirib bölmaydi."
    "VEHICLE_INFO_INVALID" -> "Transport modeli, rangi yoki raqami juda uzun."
    "IMAGE_INVALID" -> "Rasm formati notöğri yoki juda katta."
    "COURIER_BLOCKED" -> "Bu kuryer bloklangan. Avval blokni oçing."
    "CANNOT_MARK_LOST" -> "Bu buyurtmani «Kuryer yöqoldi» deb belgilab bölmaydi (kuryer biriktirilmagan yoki yetkaziş yopilgan)."
    "DELIVERY_STALE" -> "Buyurtma holati özgargan. Röyxatni yangilang."
    "STRIKE_KIND_INVALID" -> "Ogohlantiriş turini tanlang."
    "STRIKE_NOT_FOUND" -> "Ogohlantiriş topilmadi. Röyxatni yangilang."
    else -> failText(f)
}

// ---------------------------------------------------------------- K8: warnings, blocks, lost courier, route statistics

/** Strike kinds with their labels; the last five can be written by an admin by hand. */
val STRIKE_KINDS: List<Pair<String, String>> = listOf(
    "SILENT_ABANDON" to "Buyurtmani olib, jim qolib ketdi",
    "LOST_WITH_ORDER" to "Taom bilan yöqoldi",
    "LATE" to "Keçikdi",
    "SUSPICIOUS_DELIVERY" to "Şubhali yetkaziş",
    "CUSTOMER_COMPLAINT" to "Mijoz şikoyati",
    "MOCK_GPS" to "Soxta GPS",
    "OTHER" to "Boşqa",
)
val MANUAL_STRIKE_KINDS: List<Pair<String, String>> = STRIKE_KINDS.drop(2)
fun strikeKindLabel(kind: String): String = STRIKE_KINDS.firstOrNull { it.first == kind }?.second ?: kind

/** BLOCK_FOREVER on the server is 2100-01-01. */
private const val FOREVER_YEAR = 2099
private val BLOCK_FMT = java.time.format.DateTimeFormatter.ofPattern("dd.MM HH:mm")
internal val SHARED_GSON = com.google.gson.Gson()

/** "Bloklangan: 06.12 14:05 gaça", "Bloklangan (admin oçgunça)"; null = not blocked. */
fun blockText(iso: String?, zone: java.time.ZoneId = java.time.ZoneId.systemDefault()): String? {
    val at = iso?.let { runCatching { Instant.parse(it).atZone(zone) }.getOrNull() } ?: return null
    if (at.year >= FOREVER_YEAR) return "Bloklangan (admin oçgunça)"
    return "Bloklangan: ${BLOCK_FMT.format(at)} gaça"
}

/** Why the system switched a courier's duty off. */
fun dutyOffText(reason: String?): String? = when (reason) {
    "MISSED_OFFERS" -> "3 taklifni ötkazib yubordi — işdan çiqarildi"
    "SILENT" -> "Aloqasiz qoldi — işdan çiqarildi"
    "BLOCKED" -> "Blok sababli işdan çiqarildi"
    else -> null
}

/** The debt offered in the "Kuryer yöqoldi" dialog: a card order's food is lost money; on cash the courier paid the restaurant himself. */
fun defaultLostDebtSom(paymentMethod: String, foodTotalSom: Long): Long = if (paymentMethod == "CASH") 0 else foodTotalSom

/** 754 s -> "13 daq"; 3 700 s -> "1 soat 2 daq". */
fun minutesText(sec: Int?): String? {
    if (sec == null || sec < 0) return null
    val m = (sec + 30) / 60
    return if (m < 60) "$m daq" else "${m / 60} soat ${m % 60} daq"
}

/** 2 450 m -> "2,5 km"; 640 m -> "640 m". */
fun distanceText(m: Int?): String? {
    if (m == null || m < 0) return null
    if (m < 1000) return "$m m"
    val tenths = (m + 50) / 100
    return "${tenths / 10},${tenths % 10} km"
}

/** One line of the route summary of a closed delivery. */
fun routeSummaryText(s: com.dsdelivery.admin.data.CourierDeliveryStatsDto): String {
    val leg1 = listOfNotNull(minutesText(s.toRestaurantSec), distanceText(s.toRestaurantDistanceM)).joinToString(", ")
    val leg2 = listOfNotNull(minutesText(s.toCustomerSec), distanceText(s.toCustomerDistanceM)).joinToString(", ")
    return listOfNotNull(
        leg1.ifEmpty { null }?.let { "Restoranga: $it" },
        leg2.ifEmpty { null }?.let { "Mijozga: $it" },
        s.avgSpeedKmh?.let { "ört. ${it.toInt()} km/soat" },
        s.maxGapSec?.takeIf { it >= 60 }?.let { "uziliş ${minutesText(it)}" },
    ).joinToString(" • ")
}

/** K8 couriers map: state of a courier on the board. */
fun boardStateLabel(state: String): Pair<String, Tone> = when (state) {
    "DELIVERING" -> "Yetkazmoqda" to Tone.INFO
    "ONLINE" -> "Böş, işda" to Tone.OK
    "GPS_STALE" -> "Işda, GPS eski" to Tone.WARN
    "BLOCKED" -> "Bloklangan" to Tone.URGENT
    else -> "Işda emas" to Tone.NEUTRAL
}

/** "GPS hozir", "GPS 2 daq oldin". */
fun gpsAgeText(ageSec: Long): String = when {
    ageSec < 30 -> "GPS hozir"
    ageSec < 3600 -> "GPS ${(ageSec + 30) / 60} daq oldin"
    else -> "GPS ${ageSec / 3600} soat oldin"
}

/** What the map page reads (apps/customer-miniapp/src/courier-map/board.ts parseBoard): only couriers with a position. */
fun courierMapPayload(b: com.dsdelivery.admin.data.CourierBoardResponse): String {
    val couriers = b.couriers.mapNotNull { c ->
        val p = c.position ?: return@mapNotNull null
        mapOf("id" to c.id, "name" to c.name, "state" to c.state, "lat" to p.lat, "lng" to p.lng, "ageSec" to p.ageSec, "orders" to c.activeCount)
    }
    val zones = b.zones.map { z -> mapOf("name" to z.name, "polygon" to z.polygon) }
    return SHARED_GSON.toJson(mapOf("couriers" to couriers, "zones" to zones))
}

/** Like [unwrap], with the courier wording. */
fun <T> unwrapCourier(r: ApiResult<T>, say: (String) -> Unit): T? =
    if (r is ApiResult.Failed) { say(courierFailText(r)); null } else unwrap(r, say)
