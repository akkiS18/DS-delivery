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
const val ZONE_PRICE_MIN_SOM = 1_000L
const val ZONE_PRICE_MAX_SOM = 1_000_000L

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
    "NO_PRICE" -> "Bu ikki zona orasida narx yozilmagan."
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
    "PRICE_INVALID" -> "Narx ${somText(ZONE_PRICE_MIN_SOM)} dan ${somText(ZONE_PRICE_MAX_SOM)} gaça bölsin."
    "POINT_INVALID" -> "Nuqta notöğri."
    "SHARE_INVALID" -> "DS uluşi 0 dan $SHARE_PERCENT_MAX % gaça bölsin."
    "SETTING_INVALID" -> "Sozlama notöğri."
    "FORBIDDEN" -> "Bu amalga ruxsatingiz yöq."
    "AMOUNT_INVALID" -> "Summa notöğri."
    "AMOUNT_EXCEEDS_HELD" -> "Kuryer qölidagi puldan köp kiritildi. Röyxatni yangilang."
    "NOTHING_DUE" -> "Bu kuryerga ötkażiladigan pul yöq."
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
    else -> failText(f)
}

/** Like [unwrap], with the courier wording. */
fun <T> unwrapCourier(r: ApiResult<T>, say: (String) -> Unit): T? =
    if (r is ApiResult.Failed) { say(courierFailText(r)); null } else unwrap(r, say)
