package com.dsdelivery.admin.ui

import com.dsdelivery.admin.ui.kit.AdminCard
import com.dsdelivery.admin.ui.kit.AddPhoneAction
import com.dsdelivery.admin.ui.kit.DotsMenu
import com.dsdelivery.admin.ui.kit.DsIcons
import com.dsdelivery.admin.ui.kit.IconAction
import com.dsdelivery.admin.ui.kit.MenuAction
import com.dsdelivery.admin.ui.kit.ConfirmDialog
import com.dsdelivery.admin.ui.kit.EmptyState
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.PrimaryButton as KitPrimaryButton
import com.dsdelivery.admin.ui.kit.SecondaryButton
import com.dsdelivery.admin.ui.kit.StatusChip
import com.dsdelivery.admin.ui.kit.SearchField
import com.dsdelivery.admin.ui.kit.ListPlaceholder
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.data.AdminRestaurantDto
import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.data.CredentialResponse
import com.dsdelivery.admin.data.FinancePinResponse
import com.dsdelivery.admin.data.RemovalPlanDto
import com.dsdelivery.admin.data.RestaurantPauseRequest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Who is on the platform: add a restaurant, suspend or resume it, hand out a new password, link its Telegram staff account, set its photo,
 * delete or archive it. Everything that changes something asks first; the server audits it and tells the administrators on Telegram.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun RestaurantsPane(onChat: (id: String, name: String) -> Unit, onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var rows by remember { mutableStateOf(app.cache.restaurants) }
    val gate = remember { LoadGate() }
    var offline by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    var filter by rememberSaveable { mutableStateOf("") }
    var saving by remember { mutableStateOf(false) }

    var target by remember { mutableStateOf<Pair<AdminRestaurantDto, Boolean>?>(null) }
    var pauseFor by remember { mutableStateOf<AdminRestaurantDto?>(null) }
    var pauseError by remember { mutableStateOf<String?>(null) }
    var openFor by remember { mutableStateOf<AdminRestaurantDto?>(null) }
    var newOpen by remember { mutableStateOf(false) }
    var secret by remember { mutableStateOf<CredentialResponse?>(null) }
    var resetFor by remember { mutableStateOf<AdminRestaurantDto?>(null) }
    var linkFor by remember { mutableStateOf<AdminRestaurantDto?>(null) }
    var contactFor by remember { mutableStateOf<AdminRestaurantDto?>(null) }
    var pinFor by remember { mutableStateOf<AdminRestaurantDto?>(null) }
    var pinShown by remember { mutableStateOf<FinancePinResponse?>(null) }
    var removal by remember { mutableStateOf<Pair<AdminRestaurantDto, RemovalPlanDto>?>(null) }
    var photoForId by rememberSaveable { mutableStateOf<String?>(null) }

    suspend fun load(force: Boolean = false) {
        gate.run(force) {
            when (val r = app.repository.restaurants()) {
                is ApiResult.Ok -> { rows = r.data.restaurants; app.cache.restaurants = r.data.restaurants; offline = false }
                is ApiResult.Unauthorized -> app.watcher.signOutLocally()
                else -> offline = true
            }
        }
    }

    LifecyclePollEffect(intervalMs = 30_000) { load() }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        val id = photoForId
        photoForId = null
        if (uri == null || id == null || saving) return@rememberLauncherForActivityResult
        val name = rows?.firstOrNull { it.id == id }?.name ?: "Restoran"
        saving = true
        scope.launch {
            val jpeg = withContext(Dispatchers.IO) { ImagePrep.prepare(context, uri) }
            if (jpeg == null) {
                onMessage("Rasmni öqib bölmadi. Boşqa rasm tanlang.")
            } else {
                val res = unwrap(app.repository.setRestaurantImage(id, jpeg), onMessage)
                if (res != null) onMessage("$name: rasm saqlandi.")
            }
            saving = false
        }
    }

    val filtered = remember(rows, filter) {
        val list = rows ?: return@remember emptyList()
        val q = filter.trim()
        if (q.isEmpty()) list else list.filter { it.name.contains(q, ignoreCase = true) || it.slug.contains(q, ignoreCase = true) || (typedPhone(q) ?: q).let { p -> p.length >= 3 && (it.phone?.contains(p) == true || it.phone2?.contains(p) == true) } }
    }

    PullRefresh(
        onRefresh = {
            if (!refreshing) {
                refreshing = true
                scope.launch { try { load(force = true) } finally { refreshing = false } }
            }
        },
        refreshing = refreshing,
        modifier = Modifier.fillMaxSize(),
    ) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (offline) item(contentType = "notice") { Notice("Ulaniş yöq — röyxat eskirgan bölişi mumkin", Tone.URGENT) }
            val list = rows
            item(contentType = "search") {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    SearchField(value = filter, onValueChange = { filter = it }, modifier = Modifier.weight(1f))
                    IconAction(DsIcons.Plus, "Yangi restoran", { newOpen = true }, enabled = !saving)
                }
            }
            if (list == null) {
                item(contentType = "placeholder") { ListPlaceholder(offline) { scope.launch { load(force = true) } } }
            } else {
                if (filtered.isEmpty()) item(contentType = "empty") { EmptyState(title = if (list.isEmpty()) "Restoranlar yöq" else "Topilmadi", hint = if (list.isEmpty()) "Tepadagi «+» tugmasi bilan qöşing." else "Qidiruv matnini özgartirib köring.") }
                items(filtered, key = { it.id }, contentType = { "restaurant" }) { r ->
                    AdminCard {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(r.name, style = MaterialTheme.typography.titleMedium)
                                Text(r.slug, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            Switch(checked = r.isActive, enabled = !saving, onCheckedChange = { target = r to it })
                        }
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Column(Modifier.weight(1f)) {
                                val phone = r.phone
                                if (phone.isNullOrBlank()) Text("Telefon kiritilmagan", style = MaterialTheme.typography.titleSmall, color = WarnColor)
                                else Text(phoneText(phone), style = MaterialTheme.typography.titleSmall.merge(AmountStyle))
                                r.phone2?.takeIf { it.isNotBlank() }?.let { Text(phoneText(it), style = MaterialTheme.typography.titleSmall.merge(AmountStyle)) }
                                r.address?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                            }
                            if (dialable(r.phone.orEmpty()).isEmpty()) AddPhoneAction("Telefon raqamini qöşiş", enabled = !saving) { contactFor = r }
                            else RestaurantCallAction(r.phone, r.phone2)
                            IconAction(DsIcons.ChatBubble, "Restoranga yoziş", { onChat(r.id, r.name) })
                            IconAction(DsIcons.Pen, "Telefon va manzilni özgartiriş", { contactFor = r }, enabled = !saving)
                            DotsMenu(
                                listOf(
                                    MenuAction("Yangi parol", DsIcons.Key) { resetFor = r },
                                    MenuAction("Moliya kodi", DsIcons.Lock) { pinFor = r },
                                    MenuAction("Telegram xodimi", DsIcons.PaperPlane) { linkFor = r },
                                    MenuAction("Rasm", DsIcons.Picture) { photoForId = r.id; picker.launch("image/*") },
                                    MenuAction("Öçiriş", DsIcons.Trash, Tone.URGENT) {
                                        saving = true
                                        scope.launch {
                                            val res = unwrap(app.repository.removalPlan(r.id), onMessage)
                                            saving = false
                                            if (res != null) removal = r to res.plan
                                        }
                                    },
                                ),
                                enabled = !saving,
                            )
                        }
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            StatusChip(if (r.isActive) "Faol" else "Töxtatilgan", if (r.isActive) Tone.OK else Tone.URGENT)
                            if (r.isPaused) StatusChip(pauseText(r.pauseReason, r.pausedUntil), Tone.WARN)
                        }
                        if (r.isActive) {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                if (r.isPaused) KitPrimaryButton("Hozir oçiş", { openFor = r }, Modifier.weight(1f), enabled = !saving)
                                SecondaryButton(if (r.isPaused) "Muddatini özgartiriş" else "Vaqtinça yopiş", { pauseError = null; pauseFor = r }, Modifier.weight(1f), enabled = !saving)
                            }
                        }
                        val notes = listOfNotNull(
                            if (!r.hasPassword) "parol yöq" else null,
                            if (!r.hasFinancePin) "moliya kodi berilmagan" else null,
                            if (!r.staffLinked) "Telegram xodimi ulanmagan" else null,
                            "kartalar: ${r.enabledCards} faol" + if (r.pendingCards > 0) ", ${r.pendingCards} kutmoqda" else "",
                        )
                        Text(notes.joinToString(" • "), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
    }

    target?.let { (r, active) ->
        ConfirmDialog(
            title = if (active) "${r.name}: qayta yoqilsinmi?" else "${r.name}: töxtatilsinmi?",
            message = if (active) "Restoran yana buyurtma qabul qila oladi."
            else "Yangi buyurtmalar qabul qilinmaydi va restoran ilovadan çiqarib yuboriladi. Mavjud buyurtmalar özgarmaydi.",
            confirmText = if (active) "Ha, yoqiş" else "Ha, töxtatiş",
            onConfirm = {
                saving = true
                scope.launch {
                    val res = unwrap(app.repository.setRestaurantActive(r.id, active), onMessage)
                    saving = false
                    target = null
                    if (res != null) {
                        onMessage(
                            when (res.result) {
                                "CHANGED" -> if (active) "${r.name} yoqildi." else "${r.name} töxtatildi (${res.signedOut} ta seans yopildi)."
                                else -> "Holat allaqaçon şunday."
                            },
                        )
                    }
                    load(force = true)
                }
            },
            onDismiss = { target = null },
            danger = !active,
            busy = saving,
            dismissText = "Yöq",
        )
    }

    pauseFor?.let { r ->
        RestaurantPauseSheet(r, busy = saving, error = pauseError, onDismiss = { pauseFor = null }) { body ->
            saving = true
            pauseError = null
            scope.launch {
                val res = unwrap(app.repository.pauseRestaurant(r.id, body)) { pauseError = it }
                saving = false
                if (res != null) { pauseFor = null; onMessage(pauseDoneText(r.name, body.reason.orEmpty(), res)) }
                load(force = true)
            }
        }
    }

    openFor?.let { r ->
        ConfirmDialog(
            title = "${r.name}: hozir oçilsinmi?",
            message = "Mijozlar yana buyurtma bera oladi (iş vaqti içida). Avval restoran işlayotganini aniqlang.",
            confirmText = "Ha, oçaman", busy = saving, dismissText = "Yöq", onDismiss = { openFor = null },
            onConfirm = {
                saving = true
                scope.launch {
                    val res = unwrap(app.repository.pauseRestaurant(r.id, RestaurantPauseRequest(paused = false)), onMessage)
                    saving = false
                    openFor = null
                    if (res != null) onMessage("${r.name} oçildi.")
                    load(force = true)
                }
            },
        )
    }

    if (newOpen) {
        NewRestaurantDialog(
            busy = saving, onDismiss = { newOpen = false },
            onCreate = { name, address, phone ->
                saving = true
                scope.launch {
                    val res = unwrap(app.repository.createRestaurant(name, address, phone), onMessage)
                    saving = false
                    if (res != null) { newOpen = false; secret = res }
                    load(force = true)
                }
            },
        )
    }

    contactFor?.let { r ->
        RestaurantContactDialog(
            name = r.name, phone = r.phone, phone2 = r.phone2, address = r.address, busy = saving, onDismiss = { contactFor = null },
            onSave = { address, phone, phone2 ->
                saving = true
                scope.launch {
                    val res = unwrap(app.repository.setRestaurantContact(r.id, address, phone, phone2), onMessage)
                    saving = false
                    if (res != null) { contactFor = null; onMessage("${r.name}: telefon va manzil saqlandi.") }
                    load(force = true)
                }
            },
        )
    }

    secret?.let { SecretDialog(it, onDone = { secret = null }) }

    resetFor?.let { r ->
        ResetPasswordDialog(
            name = r.name, busy = saving, onDismiss = { resetFor = null },
            onConfirm = {
                saving = true
                scope.launch {
                    val res = unwrap(app.repository.resetPassword(r.id), onMessage)
                    saving = false
                    resetFor = null
                    if (res != null) secret = res
                    load(force = true)
                }
            },
        )
    }

    pinFor?.let { r ->
        IssueFinancePinDialog(
            name = r.name, hasPin = r.hasFinancePin, busy = saving, onDismiss = { pinFor = null },
            onConfirm = {
                saving = true
                scope.launch {
                    val res = unwrap(app.repository.issueFinancePin(r.id), onMessage)
                    saving = false
                    pinFor = null
                    if (res != null) pinShown = res
                    load(force = true)
                }
            },
        )
    }

    pinShown?.let { FinancePinDialog(it, onDone = { pinShown = null }) }

    linkFor?.let { r ->
        LinkStaffDialog(
            name = r.name, busy = saving, onDismiss = { linkFor = null },
            onLink = { tg ->
                saving = true
                scope.launch {
                    val res = unwrap(app.repository.linkStaff(r.id, tg), onMessage)
                    saving = false
                    if (res != null) { linkFor = null; onMessage("${r.name}: Telegram xodimi ulandi.") }
                    load(force = true)
                }
            },
        )
    }

    removal?.let { (r, plan) ->
        RemovalDialog(
            name = r.name, plan = plan, busy = saving, onDismiss = { removal = null },
            onConfirm = { expected ->
                saving = true
                scope.launch {
                    val res = unwrap(app.repository.removeRestaurant(r.id, expected), onMessage)
                    saving = false
                    removal = null
                    if (res != null) onMessage(if (res.result == "DELETED") "${r.name} öçirildi." else "${r.name} arxivlandi.")
                    load(force = true)
                }
            },
        )
    }
}
