package com.dsdelivery.admin.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.data.AdminActRequest
import com.dsdelivery.admin.data.CompanyRowDto
import com.dsdelivery.admin.data.CourierRowDto
import com.dsdelivery.admin.data.TodayOrderDto
import com.dsdelivery.admin.ui.kit.ActionSheet
import com.dsdelivery.admin.ui.kit.FormField
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.PickOption
import com.dsdelivery.admin.ui.kit.SecondaryButton
import kotlinx.coroutines.launch

/** What one "Boşqariş" button says (owner decision 2026-12-16). Pure, so it is unit-tested. */
data class ManageText(val label: String, val confirm: String, val effect: String, val final: Boolean = false)

object ManageTexts {
    private val texts = mapOf(
        "ACCEPT" to ManageText("Restoran örniga qabul qiliş", "Ha, qabul qilaman", "Buyurtma restoran nomidan qabul qilinadi. Restoran ilovasida körinadi, mijozga xabar boradi."),
        "REJECT" to ManageText("Restoran örniga rad etiş", "Ha, rad etaman", "Buyurtma rad etiladi, mijozga sababi bilan xabar boradi.", final = true),
        "VERIFY_PAYMENT" to ManageText("Pulni tasdiqlaş", "Ha, pul keldi", "Bank xabari şu buyurtmaga mos kelgan. Tasdiqlasangiz, taom tayyorlaş boşlanadi."),
        "START_PREPARING" to ManageText("Tayyorlaşni boşlaş", "Ha, boşlansin", "Restoran taom tayyorlayotgani belgilanadi."),
        "MARK_READY" to ManageText("Tayyor", "Ha, tayyor", "Taom tayyor deb belgilanadi. Taksi yoki kuryer şunga qarab yuriladi."),
        "SELF_DELIVERED" to ManageText("Restoran özi yetkazdi", "Ha, yetkazildi", "Buyurtma yopiladi.", final = true),
        "PICKED_UP" to ManageText("Mijoz olib ketdi", "Ha, olib ketdi", "Buyurtma yopiladi.", final = true),
        "TAXI_ACCEPT" to ManageText("Taksi qabul qildi", "Ha, qabul qildi", "Taksi kompaniyasi söravni olgani belgilanadi."),
        "TAXI_SENT" to ManageText("Haydovçi yuborildi", "Ha, yuborildi", "Haydovçi yölda deb belgilanadi, mijozga xabar boradi."),
        "TAXI_DELIVERED" to ManageText("Yetkazildi", "Ha, yetkazildi", "Buyurtma yopiladi va taksi örniga siz tasdiqlaganingiz yozib qöyiladi.", final = true),
        "COURIER_PICKED_UP" to ManageText("Kuryer taomni oldi", "Ha, taomni oldi", "Kuryer taomni restorandan olgani belgilanadi."),
        "COURIER_DELIVERED" to ManageText("Kuryer yetkazdi", "Ha, yetkazildi", "Buyurtma yopiladi va kuryer hisob-kitobiga yoziladi.", final = true),
        "ASSIGN_COURIER" to ManageText("Kuryerga biriktiriş", "Ha, kuryerga ötkazaman", "Buyurtma tanlangan kuryerning ilovasiga tuşadi. Eski taksi sörovi bölsa bekor qilinadi."),
        "SWITCH_TO_TAXI" to ManageText("Taksiga ötkaziş", "Ha, taksiga ötkazaman", "Buyurtma tanlangan taksi kompaniyasiga yuboriladi. Eski kuryer yetkazişi bölsa yopiladi."),
        "BACK_TO_PREPARING" to ManageText("Tayyorlanmoqda holatiga qaytariş", "Ha, qaytarsin", "Buyurtma «Tayyor» dan «Tayyorlanmoqda» holatiga qaytariladi."),
        "SHORTAGE_KEEP" to ManageText("Mijoz qolganini oladi", "Ha, qolganini oladi", "Tugagan taom buyurtmadan olinadi. Karta bilan tölangan bölsa, farqi Pul bölimida qaytariş uçun turadi. Restoranga xabar boradi."),
        "SHORTAGE_CANCEL" to ManageText("Mijoz bekor qildi", "Ha, bekor qilaman", "Taom tugagani uçun butun buyurtma bekor qilinadi. Tölangan pul Pul bölimida qaytariş uçun turadi.", final = true),
        "SHORTAGE_PAID" to ManageText("Farq puli keldi", "Ha, pul keldi", "Mijoz qöşgan taom uçun ötkazgan qöşimça pul kartaga tuşganini tasdiqlaysiz. Buyurtma yangilanadi."),
        "REOPEN_ORDER" to ManageText("Buyurtmani qayta oçiş", "Ha, qayta oçaman", "Yakunlangan buyurtma «Tayyor» holatiga qaytadi. Şundan söng kuryer, taksi yoki holatni özgartiriş mumkin."),
    )
    /** Unknown codes from a newer server are hidden rather than shown raw. */
    fun of(action: String): ManageText? = texts[action]

    val reasons = listOf(
        "APP_DOWN" to "Ilovasi işlamayapti",
        "PHONE_CONFIRMED" to "Telefonda gaplaşdim",
        "TAXI_SAID" to "Taksi aytdi",
        "CUSTOMER_SAID" to "Mijoz aytdi",
        "OTHER" to "Boşqa sabab",
    )
    val rejectReasons = listOf(
        "UNAVAILABLE" to "Taom qolmagan",
        "CLOSED" to "Restoran yopiq",
        "OTHER" to "Boşqa sabab",
    )
}

/**
 * "Boşqariş" on an opened order card: when the restaurant's or the taxi company's app is down, the administrator presses their
 * button. One sheet: what to do, why (required, kept in the audit), an optional note. The server re-checks everything; a refusal
 * (someone pressed first) is shown inside the sheet and the list is reloaded.
 */
@Composable
fun ManageOrder(o: TodayOrderDto, onChanged: () -> Unit) {
    val actions = o.adminActions.orEmpty().filter { ManageTexts.of(it) != null }
    val canMove = o.delivery.canChangeAddress == true
    if (actions.isEmpty() && !canMove) return
    var open by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth().padding(start = 14.dp, end = 14.dp, bottom = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (canMove) ChangeAddress(o, onChanged)
        if (actions.isNotEmpty()) SecondaryButton("Boşqariş", onClick = { open = true }, icon = Icons.Filled.Tune)
    }
    if (open) ManageSheet(o, actions, onClose = { open = false }, onChanged = onChanged)
}

@Composable
private fun ManageSheet(o: TodayOrderDto, actions: List<String>, onClose: () -> Unit, onChanged: () -> Unit) {
    val scope = rememberCoroutineScope()
    var action by remember { mutableStateOf(actions.singleOrNull()) }
    var reason by remember { mutableStateOf<String?>(null) }
    var rejectReason by remember { mutableStateOf<String?>(null) }
    var courierId by remember { mutableStateOf<String?>(null) }
    var taxiCompanyId by remember { mutableStateOf<String?>(null) }
    var feeText by remember { mutableStateOf("") }
    var couriers by remember { mutableStateOf<List<CourierRowDto>?>(AdminApp.instance.cache.couriers?.couriers) }
    var companies by remember { mutableStateOf<List<CompanyRowDto>?>(AdminApp.instance.cache.taxiCompanies) }
    var loadingChoices by remember { mutableStateOf(false) }
    var note by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(action) {
        if (action == "ASSIGN_COURIER" && couriers == null) {
            loadingChoices = true
            unwrap(AdminApp.instance.repository.couriers()) { error = it }?.let {
                AdminApp.instance.cache.couriers = it
                couriers = it.couriers
            }
            loadingChoices = false
        } else if (action == "SWITCH_TO_TAXI" && companies == null) {
            loadingChoices = true
            unwrap(AdminApp.instance.repository.taxiCompanies()) { error = it }?.let {
                AdminApp.instance.cache.taxiCompanies = it.companies
                companies = it.companies
            }
            loadingChoices = false
        }
    }

    val text = action?.let { ManageTexts.of(it) }
    val feeInt = feeText.trim().takeIf { it.isNotEmpty() }?.toIntOrNull()
    val feeError = if (action == "ASSIGN_COURIER" && o.delivery.mode != "COURIER" && feeText.isNotEmpty() && (feeInt == null || feeInt < 0 || feeInt > 500_000)) {
        "0 dan 500 000 sömgaça bölsin"
    } else null
    val ready = action != null && reason != null &&
        (action != "REJECT" || rejectReason != null) &&
        (action != "ASSIGN_COURIER" || (courierId != null && feeError == null)) &&
        (action != "SWITCH_TO_TAXI" || taxiCompanyId != null) &&
        note.length <= 300
    ActionSheet(
        title = "#${o.code} · boşqariş",
        subtitle = "Restoran, taksi yoki kuryer örniga boşqarasiz. Hamma amallar auditga yoziladi.",
        confirmText = text?.confirm ?: "Tanlang",
        enabled = ready && !busy, busy = busy, error = error,
        onDismiss = onClose,
        onConfirm = {
            val a = action ?: return@ActionSheet
            val r = reason ?: return@ActionSheet
            busy = true; error = null
            scope.launch {
                val res = unwrap(AdminApp.instance.repository.adminOrderAct(o.code, AdminActRequest(
                    action = a, expectedStatus = o.status, reason = r, note = note.trim().ifEmpty { null },
                    rejectReason = if (a == "REJECT") rejectReason else null,
                    courierId = if (a == "ASSIGN_COURIER") courierId else null,
                    taxiCompanyId = if (a == "SWITCH_TO_TAXI") taxiCompanyId else null,
                    deliveryFeeSom = if (a == "ASSIGN_COURIER" && o.delivery.mode != "COURIER") feeInt else null,
                ))) { error = it }
                busy = false
                onChanged() // done or refused: either way the card is stale now
                if (res != null) onClose()
            }
        },
    ) {
        if (actions.size > 1) {
            Text("Nima qilinsin", style = MaterialTheme.typography.labelLarge)
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                actions.forEach { a -> PickOption(ManageTexts.of(a)!!.label, action == a, { action = a; error = null }, enabled = !busy) }
            }
        }
        if (text != null) Notice(text.effect + if (text.final) " Bu qaytarilmaydi." else "", if (text.final) Tone.WARN else Tone.INFO)
        if (action == "REJECT") {
            Text("Rad etiş sababi (mijoz köradi)", style = MaterialTheme.typography.labelLarge)
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                ManageTexts.rejectReasons.forEach { (code, label) -> PickOption(label, rejectReason == code, { rejectReason = code }, enabled = !busy) }
            }
        }
        if (action == "ASSIGN_COURIER") {
            Text("Qaysi kuryer", style = MaterialTheme.typography.labelLarge)
            val eligible = couriers.orEmpty().filter { it.isActive && it.blockedUntil == null }.sortedByDescending { it.isOnline }
            if (loadingChoices && couriers == null) {
                Notice("Kuryerlar yuklanmoqda…", Tone.INFO)
            } else if (eligible.isEmpty()) {
                Notice("Faol kuryer topilmadi. Avval Kuryerlar bölimida kuryer qöşing.", Tone.WARN)
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    eligible.forEach { c ->
                        PickOption("${c.name} · ${if (c.isOnline) "Onlayn" else "Oflayn"}", courierId == c.id, { courierId = c.id; error = null }, enabled = !busy)
                    }
                }
            }
            if (o.delivery.mode != "COURIER") {
                FormField(
                    feeText,
                    { feeText = it.filter { ch -> ch.isDigit() }.take(7) },
                    label = "Yetkaziş haqi (ixtiyoriy, söm)",
                    hint = "Böş qoldirsangiz, zona narxi yoki 0 olinadi",
                    error = feeError,
                    keyboardType = KeyboardType.Number,
                    enabled = !busy,
                )
            }
        }
        if (action == "SWITCH_TO_TAXI") {
            Text("Qaysi taksi kompaniyasi", style = MaterialTheme.typography.labelLarge)
            val eligible = companies.orEmpty().filter { it.isActive && it.reachable }
            if (loadingChoices && companies == null) {
                Notice("Taksi kompaniyalari yuklanmoqda…", Tone.INFO)
            } else if (eligible.isEmpty()) {
                Notice("Faol taksi kompaniyasi topilmadi.", Tone.WARN)
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    eligible.forEach { c ->
                        PickOption(c.name, taxiCompanyId == c.id, { taxiCompanyId = c.id; error = null }, enabled = !busy)
                    }
                }
            }
        }
        Text("Nega siz bosyapsiz", style = MaterialTheme.typography.labelLarge)
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            ManageTexts.reasons.forEach { (code, label) -> PickOption(label, reason == code, { reason = code }, enabled = !busy) }
        }
        FormField(note, { if (it.length <= 300) note = it }, label = "Izoh (ixtiyoriy)", hint = "Masalan: restoran telefonda «tayyor» dedi", enabled = !busy)
    }
}
