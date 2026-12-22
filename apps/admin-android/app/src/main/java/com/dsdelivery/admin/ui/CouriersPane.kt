package com.dsdelivery.admin.ui

import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.PersonAdd
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.data.CourierCredentialResponse
import com.dsdelivery.admin.data.CourierRowDto
import com.dsdelivery.admin.data.RestaurantPointDto
import com.dsdelivery.admin.data.ZoneBoardResponse
import com.dsdelivery.admin.data.ZoneDto
import com.dsdelivery.admin.ui.kit.AdminCard
import com.dsdelivery.admin.ui.kit.ConfirmDialog
import com.dsdelivery.admin.ui.kit.EmptyState
import com.dsdelivery.admin.ui.kit.FormField
import com.dsdelivery.admin.ui.kit.ListPlaceholder
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.PrimaryButton
import com.dsdelivery.admin.ui.kit.SearchField
import com.dsdelivery.admin.ui.kit.SecondaryButton
import com.dsdelivery.admin.ui.kit.StatusChip
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private val MULTISPACE_RE = Regex("\\s+")

/** Main sections of the Kuryer tab; setup screens live together under Sozlama so the top bar stays compact. */
private enum class CourierSection(val label: String) {
    MAP("Xarita"), COURIERS("Kuryerlar"), DELIVERIES("Buyurtmalar"), MONEY("Pul"), MANAGE("Sozlama")
}

private enum class ManageTab(val label: String) {
    ZONES("Zonalar"), PRICES("Narxlar"), POINTS("Nuqtalar"), STATS("Statistika"), SETTINGS("Umumiy")
}

/** What the map editor is open for. */
internal sealed interface EditorTarget {
    data class NewZone(val name: String) : EditorTarget
    data class Zone(val zone: ZoneDto) : EditorTarget
    data class Point(val restaurant: RestaurantPointDto) : EditorTarget
}

/**
 * DS Kuryer K1 (docs/PLAN_COURIER_APP.md): couriers, delivery zones drawn on the town map, the zone-to-zone price table, restaurant pickup
 * points and the courier settings. Nothing here sends orders to couriers yet (that is K3); the courier mode switch only stores the choice.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CouriersPane(onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val scope = rememberCoroutineScope()
    var section by rememberSaveable { mutableStateOf(CourierSection.MAP) }
    var manageTab by rememberSaveable { mutableStateOf(ManageTab.ZONES) }
    var editor by remember { mutableStateOf<EditorTarget?>(null) }
    var saving by remember { mutableStateOf(false) }
    var refreshingMap by remember { mutableStateOf(false) }
    var board by remember { mutableStateOf(app.cache.zoneBoard) }
    var points by remember { mutableStateOf(app.cache.restaurantPoints) }
    var mapOffline by remember { mutableStateOf(false) }
    val mapGate = remember { LoadGate() }

    suspend fun loadMap(force: Boolean = false) {
        mapGate.run(force) {
            val (b, p) = coroutineScope {
                val bDef = async { app.repository.zoneBoard() }
                val pDef = async { app.repository.restaurantPoints() }
                bDef.await() to pDef.await()
            }
            if (b is ApiResult.Unauthorized || p is ApiResult.Unauthorized) app.watcher.signOutLocally()
            if (b is ApiResult.Ok) { board = b.data; app.cache.zoneBoard = b.data }
            if (p is ApiResult.Ok) { points = p.data.restaurants; app.cache.restaurantPoints = p.data.restaurants }
            mapOffline = b !is ApiResult.Ok || p !is ApiResult.Ok
        }
    }
    LaunchedEffect(section, manageTab) {
        val needsMap = section == CourierSection.COURIERS || section == CourierSection.DELIVERIES ||
            (section == CourierSection.MANAGE && manageTab in setOf(ManageTab.ZONES, ManageTab.PRICES, ManageTab.POINTS))
        if ((board == null || points == null) && needsMap) {
            loadMap()
        }
    }

    fun openEditor(t: EditorTarget) {
        if (board == null || points == null) { onMessage("Xarita ma’lumoti hali yuklanmadi. Birozdan keyin qayta bosing."); return }
        editor = t
    }

    fun saveEditor(t: EditorTarget, r: EditorResult) {
        if (saving) return
        when (t) {
            is EditorTarget.Point -> {
                val lat = r.lat
                val lng = r.lng
                if (r.kind != "point" || lat == null || lng == null) { onMessage("Nuqta notöğri."); return }
                saving = true
                scope.launch {
                    val res = unwrapCourier(app.repository.setRestaurantPoint(t.restaurant.id, lat, lng), onMessage)
                    saving = false
                    if (res != null) { onMessage("${res.restaurant.name}: nuqta saqlandi."); editor = null; loadMap(force = true) }
                }
            }
            else -> {
                val pts = r.points
                if (r.kind != "zone" || pts == null || pts.size !in 3..300 || pts.any { it.size != 2 }) { onMessage("Zona şakli notöğri."); return }
                saving = true
                scope.launch {
                    val call = if (t is EditorTarget.Zone) app.repository.updateZone(t.zone.id, points = pts)
                    else app.repository.createZone((t as EditorTarget.NewZone).name, pts)
                    val res = unwrapCourier(call, onMessage)
                    saving = false
                    // A refusal (overlap, bad shape) keeps the editor open: the drawing is not lost and can be fixed.
                    if (res != null) { onMessage("«${res.zone.name}» zonasi saqlandi."); editor = null; loadMap(force = true) }
                }
            }
        }
    }

    val target = editor
    val b = board
    val p = points
    if (target != null && b != null && p != null) {
        val title = when (target) {
            is EditorTarget.NewZone -> "Yangi zona: ${target.name}"
            is EditorTarget.Zone -> "Zona: ${target.zone.name}"
            is EditorTarget.Point -> "Nuqta: ${target.restaurant.name}"
        }
        ZoneEditorScreen(
            title = title, payload = editorPayload(target, b, p), busy = saving,
            onBack = { if (!saving) editor = null }, onResult = { saveEditor(target, it) },
        )
        return
    }

    BackHandler(enabled = section != CourierSection.MAP) { section = CourierSection.MAP }

    Column(Modifier.fillMaxSize()) {
        Row(
            Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            CourierSection.values().forEach { s ->
                FilterChip(selected = section == s, onClick = { section = s }, label = { Text(s.label, style = MaterialTheme.typography.labelLarge) })
            }
        }
        if (section == CourierSection.MANAGE) {
            Row(
                Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(start = 16.dp, end = 16.dp, bottom = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                ManageTab.values().forEach { m ->
                    FilterChip(selected = manageTab == m, onClick = { manageTab = m }, label = { Text(m.label, style = MaterialTheme.typography.labelMedium) })
                }
            }
        }
        Box(Modifier.weight(1f).fillMaxWidth()) {
            // Keep the live map WebView mounted across sub-section switches so returning to Xarita never reloads tiles.
            CourierBoardSection(visible = section == CourierSection.MAP)
            if (section != CourierSection.MAP) {
                val reload: () -> Unit = {
                    if (!refreshingMap) {
                        refreshingMap = true
                        scope.launch { try { loadMap(force = true) } finally { refreshingMap = false } }
                    }
                }
                Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                    when (section) {
                        CourierSection.MAP -> Unit
                        CourierSection.COURIERS -> CouriersSection(p, onMessage)
                        CourierSection.DELIVERIES -> CourierDeliveriesSection(p, onMessage)
                        CourierSection.MONEY -> CourierMoneySection(onMessage)
                        CourierSection.MANAGE -> when (manageTab) {
                            ManageTab.ZONES -> ZonesSection(b, mapOffline, refreshingMap, reload, onOpen = { openEditor(it) }, onMessage = onMessage)
                            ManageTab.PRICES -> PricesSection(b, p, mapOffline, refreshingMap, reload, onMessage)
                            ManageTab.POINTS -> PointsSection(p, mapOffline, refreshingMap, reload, onOpen = { openEditor(it) }, onMessage = onMessage)
                            ManageTab.STATS -> CourierStatsSection(onMessage)
                            ManageTab.SETTINGS -> CourierSettingsSection(onMessage)
                        }
                    }
                }
            }
        }
    }
}

/** The JSON the editor page's load() reads (apps/customer-miniapp/src/zone-editor/editor.ts parseInput). */
private fun editorPayload(t: EditorTarget, board: ZoneBoardResponse, points: List<RestaurantPointDto>): String = SHARED_GSON.toJson(
    linkedMapOf(
        "mode" to if (t is EditorTarget.Point) "point" else "zone",
        "zones" to board.zones.map { linkedMapOf("id" to it.id, "name" to it.name, "isActive" to it.isActive, "polygon" to it.polygon) },
        "restaurants" to points.map { linkedMapOf("id" to it.id, "name" to it.name, "lat" to it.lat, "lng" to it.lng) },
        "editZoneId" to (t as? EditorTarget.Zone)?.zone?.id,
        "pointRestaurantId" to (t as? EditorTarget.Point)?.restaurant?.id,
    ),
)

// ---- Kuryerlar ---------------------------------------------------------------------------------------------------------------------------

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CouriersSection(restaurants: List<RestaurantPointDto>?, onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val cachedCouriers = app.cache.couriers
    var couriers by remember { mutableStateOf(cachedCouriers?.couriers) }
    var testEnabled by remember { mutableStateOf(cachedCouriers?.testOrdersEnabled ?: false) }
    var offline by remember { mutableStateOf(false) }
    val gate = remember { LoadGate() }
    var saving by remember { mutableStateOf(false) }
    var adding by remember { mutableStateOf(false) }
    var creatingTest by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf<CourierRowDto?>(null) }
    var resetFor by remember { mutableStateOf<CourierRowDto?>(null) }
    var toggleFor by remember { mutableStateOf<CourierRowDto?>(null) }
    var secret by remember { mutableStateOf<CourierCredentialResponse?>(null) }
    var photoTargetId by rememberSaveable { mutableStateOf<String?>(null) }
    var photoTargetKind by rememberSaveable { mutableStateOf<String?>(null) }
    var strikesFor by remember { mutableStateOf<CourierRowDto?>(null) }
    var refreshing by remember { mutableStateOf(false) }
    var filter by rememberSaveable { mutableStateOf("") }

    suspend fun load(force: Boolean = false) {
        gate.run(force) {
            val c = app.repository.couriers()
            if (c is ApiResult.Unauthorized) app.watcher.signOutLocally()
            if (c is ApiResult.Ok) {
                app.cache.couriers = c.data
                couriers = c.data.couriers
                testEnabled = c.data.testOrdersEnabled
                offline = false
            } else {
                offline = true
            }
        }
    }
    LifecyclePollEffect(intervalMs = 30_000) { load() }

    val filtered = remember(couriers, filter) {
        val list = couriers ?: return@remember emptyList()
        val q = filter.trim()
        if (q.isEmpty()) list
        else list.filter {
            it.name.contains(q, ignoreCase = true) ||
                it.phone.contains(q, ignoreCase = true) ||
                (it.vehiclePlate?.contains(q, ignoreCase = true) == true)
        }
    }

    val photoPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        val id = photoTargetId
        val kind = photoTargetKind
        photoTargetId = null
        photoTargetKind = null
        if (uri == null || id == null || kind == null || saving) return@rememberLauncherForActivityResult
        val courierName = couriers?.firstOrNull { it.id == id }?.name ?: ""
        saving = true
        scope.launch {
            val jpeg = withContext(Dispatchers.IO) { ImagePrep.prepare(context, uri) }
            if (jpeg == null) {
                onMessage("Rasmni öqib bölmadi. Boşqa rasm tanlang.")
            } else {
                val res = unwrapCourier(app.repository.setCourierPhoto(id, kind, jpeg), onMessage)
                if (res != null) {
                    val label = if (kind == "driver") "Haydovçi rasmi" else "Transport rasmi"
                    val prefix = if (courierName.isNotEmpty()) "$courierName: " else ""
                    onMessage("$prefix$label saqlandi.")
                    load(force = true)
                }
            }
            saving = false
        }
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
            if (offline) item(contentType = "notice") { Notice("Ulaniş yöq — ma’lumot eskirgan bölişi mumkin", Tone.WARN) }
            item(contentType = "actions") {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    PrimaryButton("Yangi kuryer", onClick = { adding = true }, modifier = Modifier, enabled = !saving, icon = Icons.Filled.PersonAdd)
                    if (testEnabled) {
                        SecondaryButton("Sinov buyurtma", { creatingTest = true }, modifier = Modifier, enabled = !saving)
                    }
                }
            }
            val cs = couriers
            if (cs != null && cs.size > 4) {
                item(contentType = "search") {
                    SearchField(value = filter, onValueChange = { filter = it }, placeholder = "Qidiruv")
                }
            }
            if (cs == null) item(contentType = "placeholder") { ListPlaceholder(offline) { scope.launch { load(force = true) } } }
            else if (cs.isEmpty()) item(contentType = "empty") { EmptyState("Hali kuryer yöq", hint = "«Yangi kuryer» bilan qöşing: DS Kuryer ilovasiga kiriş uçun parol beriladi.") }
            else if (filtered.isEmpty()) item(contentType = "empty") { EmptyState("Heç kim topilmadi", hint = "Qidiruv matnini özgartirib köring.") }
            else items(filtered, key = { it.id }, contentType = { "courier" }) { c ->
                AdminCard {
                    Text(c.name, style = MaterialTheme.typography.titleMedium)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        StatusChip(if (c.isActive) "Faol" else "Öçirilgan", if (c.isActive) Tone.OK else Tone.NEUTRAL)
                        val seen = lastSeenText(c.lastSeenAt)
                        StatusChip(seen?.first ?: "Ilovaga hali kirmagan", if (seen?.second == true) Tone.OK else Tone.NEUTRAL)
                        if (c.driverPhotoUrl != null) StatusChip("Haydovçi rasmi ✓", Tone.OK)
                        if (c.vehiclePhotoUrl != null && c.transport != "FOOT") StatusChip("Transport rasmi ✓", Tone.OK)
                        blockText(c.blockedUntil)?.let { StatusChip(it, Tone.URGENT) }
                        if (c.activeStrikes > 0) StatusChip("${c.activeStrikes} ta ogohlantiriş", Tone.WARN)
                        dutyOffText(c.dutyOffReason)?.let { StatusChip(it, Tone.WARN) }
                        if (c.mockSeenAt != null) StatusChip("Soxta GPS: ${stampOf(c.mockSeenAt)}", Tone.URGENT)
                    }
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("${phoneText(c.phone)} • ${transportLabel(c.transport)}", style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
                        CallAction(c.phone, "Kuryerga qönğiroq")
                    }
                    val vehicleSummary = listOfNotNull(
                        c.vehicleColor?.takeIf { it.isNotBlank() },
                        c.vehicleModel?.takeIf { it.isNotBlank() },
                        c.vehiclePlate?.takeIf { it.isNotBlank() },
                    ).joinToString(" • ")
                    if (vehicleSummary.isNotBlank() && c.transport != "FOOT") {
                        Text(vehicleSummary, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
                    }
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        SecondaryButton("Tahrirlaş", { editing = c }, Modifier, enabled = !saving)
                        SecondaryButton(if (c.driverPhotoUrl != null) "Haydovçi rasmi ✓" else "Haydovçi rasmi", {
                            photoTargetId = c.id
                            photoTargetKind = "driver"
                            photoPicker.launch("image/*")
                        }, Modifier, enabled = !saving)
                        if (c.transport != "FOOT") {
                            SecondaryButton(if (c.vehiclePhotoUrl != null) "Transport rasmi ✓" else "Transport rasmi", {
                                photoTargetId = c.id
                                photoTargetKind = "vehicle"
                                photoPicker.launch("image/*")
                            }, Modifier, enabled = !saving)
                        }
                        SecondaryButton("Yangi parol", { resetFor = c }, Modifier, enabled = !saving)
                        SecondaryButton("Ogohlantirişlar", { strikesFor = c }, Modifier, enabled = !saving)
                        SecondaryButton(if (c.isActive) "Öçiriş" else "Yoqiş", { toggleFor = c }, Modifier, enabled = !saving)
                    }
                }
            }
        }
    }

    strikesFor?.let { c ->
        CourierStrikesDialog(courier = c, onMessage = onMessage, onDismiss = { strikesFor = null; scope.launch { load(force = true) } })
    }

    if (adding) CourierDialog(
        initial = null, busy = saving, onDismiss = { adding = false },
        onSave = { name, phone, transport, model, color, plate ->
            saving = true
            scope.launch {
                val res = unwrapCourier(app.repository.createCourier(name, phone, transport, null, model, color, plate), onMessage)
                saving = false
                if (res != null) { adding = false; secret = res }
                load(force = true)
            }
        },
    )

    if (creatingTest) CreateTestOrderDialog(
        restaurants = restaurants ?: emptyList(),
        couriers = couriers ?: emptyList(),
        busy = saving,
        onDismiss = { creatingTest = false },
        onCreate = { method, restId, totalSom, feeSom, courierId ->
            saving = true
            scope.launch {
                val res = unwrapCourier(
                    app.repository.createCourierTestOrder(method, restId, totalSom, feeSom, courierId),
                    onMessage,
                )
                saving = false
                if (res != null) {
                    creatingTest = false
                    val target = res.offeredToName?.let { " → $it" } ?: " (kuryer qidirilmoqda)"
                    onMessage("Sinov buyurtma #${res.orderCode} yaratildi$target")
                    load(force = true)
                }
            }
        },
    )

    editing?.let { c ->
        CourierDialog(
            initial = c, busy = saving, onDismiss = { editing = null },
            onSave = { name, _, transport, model, color, plate ->
                val newName = name.takeIf { it != c.name }
                val newTransport = transport.takeIf { it != c.transport }
                val cleanM = model?.takeIf { it.isNotBlank() }
                val cleanC = color?.takeIf { it.isNotBlank() }
                val cleanP = plate?.takeIf { it.isNotBlank() }?.uppercase()
                val modelChanged = cleanM != c.vehicleModel
                val colorChanged = cleanC != c.vehicleColor
                val plateChanged = cleanP != c.vehiclePlate
                if (newName == null && newTransport == null && !modelChanged && !colorChanged && !plateChanged) {
                    editing = null; onMessage("Özgariş yöq."); return@CourierDialog
                }
                saving = true
                scope.launch {
                    val res = unwrapCourier(
                        app.repository.updateCourier(
                            c.id, name = newName, transport = newTransport,
                            vehicleModel = if (modelChanged) cleanM else null, clearVehicleModel = modelChanged && cleanM == null,
                            vehicleColor = if (colorChanged) cleanC else null, clearVehicleColor = colorChanged && cleanC == null,
                            vehiclePlate = if (plateChanged) cleanP else null, clearVehiclePlate = plateChanged && cleanP == null,
                        ),
                        onMessage,
                    )
                    saving = false
                    if (res != null) { editing = null; onMessage("${res.courier.name}: saqlandi.") }
                    load(force = true)
                }
            },
        )
    }

    resetFor?.let { c ->
        ConfirmDialog(
            title = "${c.name}: yangi parol berilsinmi?",
            message = "Eski parol işlamaydi va kuryer barça telefonlardan çiqariladi. Yangi parol keyingi oynada bir marta körsatiladi.",
            confirmText = "Ha, yangi parol", busy = saving, onDismiss = { resetFor = null },
            onConfirm = {
                saving = true
                scope.launch {
                    val res = unwrapCourier(app.repository.resetCourierPassword(c.id), onMessage)
                    saving = false
                    resetFor = null
                    if (res != null) secret = res
                    load(force = true)
                }
            },
        )
    }

    toggleFor?.let { c ->
        val off = c.isActive
        ConfirmDialog(
            title = if (off) "${c.name}ni öçirasizmi?" else "${c.name}ni yoqasizmi?",
            message = if (off) "Kuryer ilovadan darhol çiqariladi va yangi buyurtma olmaydi. Keyin qayta yoqiş mumkin."
            else "Kuryer eski paroli bilan yana kira oladi.",
            confirmText = if (off) "Ha, öçiraman" else "Ha, yoqaman", danger = off, busy = saving, onDismiss = { toggleFor = null },
            onConfirm = {
                saving = true
                scope.launch {
                    val res = unwrapCourier(app.repository.updateCourier(c.id, isActive = !off), onMessage)
                    saving = false
                    toggleFor = null
                    if (res != null) onMessage(if (off) "${c.name} öçirildi." else "${c.name} yoqildi.")
                    load(force = true)
                }
            },
        )
    }

    secret?.let { CourierSecretDialog(it, onDone = { secret = null }) }
}

/** Add (initial = null) or edit a courier. The phone is the login and is set once. */
@OptIn(ExperimentalLayoutApi::class, ExperimentalMaterial3Api::class)
@Composable
private fun CourierDialog(
    initial: CourierRowDto?, busy: Boolean, onDismiss: () -> Unit,
    onSave: (name: String, phone: String, transport: String, model: String?, color: String?, plate: String?) -> Unit,
) {
    var name by remember { mutableStateOf(initial?.name ?: "") }
    var phone by remember { mutableStateOf(initial?.phone?.let { phoneText(it) } ?: "+998 ") }
    var transport by remember { mutableStateOf(initial?.transport) }
    var vehicleModel by remember { mutableStateOf(initial?.vehicleModel ?: "") }
    var vehicleColor by remember { mutableStateOf(initial?.vehicleColor ?: "") }
    var vehiclePlate by remember { mutableStateOf(initial?.vehiclePlate ?: "") }
    val cleanName = name.trim().replace(MULTISPACE_RE, " ")
    val nameError = if (name.isNotBlank() && cleanName.length !in 2..80) "Ism 2–80 belgi bölsin." else null
    val normalized = normalizeUzPhone(phone)
    val phoneError = if (initial == null && phone.count { it.isDigit() } > 3 && normalized == null) "+998 va 9 raqam: +998 90 123 45 67" else null
    val ready = cleanName.length in 2..80 && transport != null && (initial != null || normalized != null)

    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text(if (initial == null) "Yangi kuryer" else "Kuryerni tahrirlaş") },
        text = {
            Column(Modifier.heightIn(max = 520.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                FormField(name, { if (it.length <= 80) name = it }, "Ism familiya", error = nameError)
                if (initial == null) {
                    FormField(phone, { if (it.length <= 20) phone = it }, "Telefon (login böladi)", error = phoneError, keyboardType = KeyboardType.Phone)
                } else {
                    Text("Telefon (login): ${phoneText(initial.phone)}", style = MaterialTheme.typography.bodyMedium)
                }
                Text("Transport", style = MaterialTheme.typography.titleSmall)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TRANSPORTS.forEach { (code, label) ->
                        FilterChip(selected = transport == code, onClick = { transport = code }, label = { Text(label) })
                    }
                }
                if (transport != null && transport != "FOOT") {
                    val modelHint = when (transport) {
                        "CAR" -> "Modeli (masalan: Chevrolet Cobalt)"
                        "MOTO" -> "Modeli (masalan: Yadea, Honda Dio)"
                        else -> "Modeli (masalan: Stels, Trek)"
                    }
                    FormField(vehicleModel, { if (it.length <= 60) vehicleModel = it }, modelHint)
                    FormField(vehicleColor, { if (it.length <= 40) vehicleColor = it }, "Rangi (masalan: Oq, Qora)")
                    if (transport == "CAR" || transport == "MOTO") {
                        FormField(
                            vehiclePlate,
                            { if (it.length <= 24) vehiclePlate = it },
                            if (transport == "CAR") "Davlat raqami (masalan: 30 A 777 AA)" else "Raqami (ixtiyoriy)",
                        )
                    }
                }
                if (initial == null) {
                    Text(
                        "DS Kuryer ilovasiga kiriş uçun parol keyingi oynada BIR MARTA körsatiladi. Haydovçi va transport rasmini saqlagandan keyin kartadan yuklaysiz.",
                        style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        },
        confirmButton = {
            TextButton(enabled = !busy && ready, onClick = {
                val t = transport ?: return@TextButton
                val m = if (t == "FOOT") null else vehicleModel.trim().ifBlank { null }
                val c = if (t == "FOOT") null else vehicleColor.trim().ifBlank { null }
                val p = if (t == "CAR" || t == "MOTO") vehiclePlate.trim().ifBlank { null }?.uppercase() else null
                onSave(cleanName, normalized ?: initial?.phone ?: "", t, m, c, p)
            }) {
                Text(if (initial == null) "Qöşiş" else "Saqlaş")
            }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onDismiss) { Text("Bekor qiliş") } },
    )
}

/** The courier's login and the one-time password. Never stored, never shown again. */
@Composable
private fun CourierSecretDialog(c: CourierCredentialResponse, onDone: () -> Unit) {
    val clipboard = LocalClipboardManager.current
    var copied by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = {},
        title = { Text(c.name) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Login (telefon):", style = MaterialTheme.typography.bodyMedium)
                Text(c.phone, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleMedium)
                Text("Parol:", style = MaterialTheme.typography.bodyMedium)
                Text(c.password, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleMedium)
                OutlinedButton(onClick = {
                    clipboard.setText(AnnotatedString("DS Kuryer\nLogin: ${c.phone}\nParol: ${c.password}"))
                    copied = true
                }) { Text(if (copied) "Nusxalandi" else "Nusxalaş") }
                Text(
                    "Parol faqat şu yerda va faqat hozir körinadi: tizim uni saqlamaydi. Kuryerga özingiz ayting yoki şaxsiy xabarda yuboring. Yuborgaç, boşqa narsani nusxalab qöying.",
                    style = MaterialTheme.typography.bodyMedium, color = WarnColor,
                )
            }
        },
        confirmButton = { TextButton(onClick = onDone) { Text("Yozib oldim") } },
    )
}

// ---- Zonalar ----------------------------------------------------------------------------------------------------------------------------

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ZonesSection(board: ZoneBoardResponse?, offline: Boolean, refreshing: Boolean, reload: () -> Unit, onOpen: (EditorTarget) -> Unit, onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val scope = rememberCoroutineScope()
    var saving by remember { mutableStateOf(false) }
    var naming by remember { mutableStateOf(false) }
    var renaming by remember { mutableStateOf<ZoneDto?>(null) }
    var toggleFor by remember { mutableStateOf<ZoneDto?>(null) }
    val names = remember(board?.zones) { board?.zones?.associate { it.id to it.name }.orEmpty() }
    val routesByZone = remember(board?.prices) { board?.prices?.groupingBy { it.fromZoneId }?.eachCount().orEmpty() }

    PullRefresh(onRefresh = reload, refreshing = refreshing, modifier = Modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (offline) item(contentType = "notice") { Notice("Ulaniş yöq — ma’lumot eskirgan bölişi mumkin", Tone.WARN) }
            item(contentType = "actions") { PrimaryButton("Yangi zona", onClick = { naming = true }, enabled = board != null && !saving, icon = Icons.Filled.Add) }
            if (board == null) item(contentType = "placeholder") { ListPlaceholder(offline) { reload() } }
            else {
                if (board.overlaps.isNotEmpty()) item(contentType = "notice") {
                    Notice(
                        "Ustma-ust zonalar: " + board.overlaps.joinToString("; ") { pair -> pair.joinToString(" va ") { names[it] ?: "?" } } +
                            ". U yerdagi manzillarga narx çiqmaydi: birining çegarasini tuzating.",
                        Tone.URGENT,
                    )
                }
                if (board.zones.isEmpty()) item(contentType = "empty") {
                    EmptyState("Hali zona yöq", hint = "Şahar xaritasida birinçi zonani çizing. Qöşni zonalar umumiy çegarada bir-biriga yopişadi.")
                }
                items(board.zones, key = { it.id }, contentType = { "zone" }) { z ->
                    val routes = routesByZone[z.id] ?: 0
                    AdminCard {
                        Text(z.name, style = MaterialTheme.typography.titleMedium)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            StatusChip(if (z.isActive) "Faol" else "Öçirilgan", if (z.isActive) Tone.OK else Tone.NEUTRAL)
                            StatusChip("${z.polygon.size} burçak", Tone.NEUTRAL)
                            StatusChip(if (routes == 0) "Narx yozilmagan" else "$routes ta narx", if (routes == 0) Tone.WARN else Tone.INFO)
                        }
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            SecondaryButton("Xaritada özgartiriş", { onOpen(EditorTarget.Zone(z)) }, Modifier, enabled = !saving)
                            SecondaryButton("Nomi", { renaming = z }, Modifier, enabled = !saving)
                            SecondaryButton(if (z.isActive) "Öçiriş" else "Yoqiş", { toggleFor = z }, Modifier, enabled = !saving)
                        }
                    }
                }
            }
        }
    }

    if (naming) NameDialog(
        title = "Yangi zona", initial = "", confirm = "Xaritani oçiş", busy = saving, taken = board?.zones?.map { it.name }.orEmpty(),
        onDismiss = { naming = false }, onSave = { naming = false; onOpen(EditorTarget.NewZone(it)) },
    )

    renaming?.let { z ->
        NameDialog(
            title = "Zona nomi", initial = z.name, confirm = "Saqlaş", busy = saving, taken = board?.zones?.filter { it.id != z.id }?.map { it.name }.orEmpty(),
            onDismiss = { renaming = null },
            onSave = { name ->
                saving = true
                scope.launch {
                    val res = unwrapCourier(app.repository.updateZone(z.id, name = name), onMessage)
                    saving = false
                    if (res != null) { renaming = null; onMessage("Nomi saqlandi.") }
                    reload()
                }
            },
        )
    }

    toggleFor?.let { z ->
        val off = z.isActive
        ConfirmDialog(
            title = if (off) "«${z.name}» zonasini öçirasizmi?" else "«${z.name}» zonasini yoqasizmi?",
            message = if (off) "Bu zonadagi mijoz va restoranlarga kuryer narxi çiqmaydi. Şakli va narxlari saqlanib qoladi."
            else "Zona yana işlaydi. Boşqa faol zona bilan ustma-ust tuşsa, server rad etadi.",
            confirmText = if (off) "Ha, öçiraman" else "Ha, yoqaman", danger = off, busy = saving, onDismiss = { toggleFor = null },
            onConfirm = {
                saving = true
                scope.launch {
                    val res = unwrapCourier(app.repository.updateZone(z.id, isActive = !off), onMessage)
                    saving = false
                    toggleFor = null
                    if (res != null) onMessage(if (off) "«${z.name}» öçirildi." else "«${z.name}» yoqildi.")
                    reload()
                }
            },
        )
    }
}

/** A zone name (1–60 characters, not already used: the server refuses duplicates too). */
@Composable
private fun NameDialog(title: String, initial: String, confirm: String, busy: Boolean, taken: List<String>, onDismiss: () -> Unit, onSave: (String) -> Unit) {
    var name by remember { mutableStateOf(initial) }
    val clean = name.trim().replace(MULTISPACE_RE, " ")
    val error = when {
        clean.length > 60 -> "60 belgidan oşmasin."
        taken.any { it.equals(clean, ignoreCase = true) } -> "Bunday nomli zona bor."
        else -> null
    }
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text(title) },
        text = { FormField(name, { if (it.length <= 70) name = it }, "Nomi (masalan: Markaz)", error = error) },
        confirmButton = { TextButton(enabled = !busy && clean.isNotEmpty() && error == null, onClick = { onSave(clean) }) { Text(confirm) } },
        dismissButton = { TextButton(enabled = !busy, onClick = onDismiss) { Text("Bekor qiliş") } },
    )
}

// ---- Narxlar ----------------------------------------------------------------------------------------------------------------------------

private fun cellKey(from: String, to: String) = "$from|$to"

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PricesSection(board: ZoneBoardResponse?, points: List<RestaurantPointDto>?, offline: Boolean, refreshing: Boolean, reload: () -> Unit, onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val scope = rememberCoroutineScope()
    var saving by remember { mutableStateOf(false) }
    var both by rememberSaveable { mutableStateOf(true) }
    var confirmCells by remember { mutableStateOf<List<Triple<String, String, Long?>>?>(null) }
    // The typed table, reset whenever a fresh board arrives.
    val original = remember(board) { board?.prices?.associate { cellKey(it.fromZoneId, it.toZoneId) to it.priceSom }.orEmpty() }
    var typed by remember(board) { mutableStateOf(original.mapValues { it.value.toString() }) }
    val zones = remember(board) { board?.zones?.filter { it.isActive }.orEmpty() }
    val placedPoints = remember(points) { points.orEmpty().filter { it.lat != null } }

    fun bad(text: String?): Boolean {
        val v = parseSom(text ?: "") ?: return false
        return v < ZONE_PRICE_MIN_SOM || v > ZONE_PRICE_MAX_SOM
    }
    val anyBad = remember(zones, typed) { zones.any { f -> zones.any { t -> bad(typed[cellKey(f.id, t.id)]) } } }

    PullRefresh(onRefresh = reload, refreshing = refreshing, modifier = Modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (offline) item(contentType = "notice") { Notice("Ulaniş yöq — ma’lumot eskirgan bölişi mumkin", Tone.WARN) }
            if (board == null) item(contentType = "placeholder") { ListPlaceholder(offline) { reload() } }
            else if (zones.isEmpty()) item(contentType = "empty") { EmptyState("Avval zona çizing", hint = "Narx ikki faol zona orasida yoziladi: restoran zonasidan mijoz zonasiga.") }
            else {
                item(contentType = "intro") {
                    AdminCard {
                        Text("Narx restoran zonasidan mijoz zonasigaça, mijoz tölaydigan yetkaziş narxi. Böş katak = narx yöq (kuryer narxi çiqmaydi).", style = MaterialTheme.typography.bodyMedium)
                        Row(Modifier.fillMaxWidth()) {
                            Text("Ikki tomonga bir xil narx", style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f).padding(top = 12.dp))
                            androidx.compose.material3.Switch(checked = both, onCheckedChange = { both = it })
                        }
                    }
                }
                items(zones, key = { it.id }, contentType = { "zone_prices" }) { from ->
                    AdminCard {
                        Text("${from.name} zonasidan", style = MaterialTheme.typography.titleMedium)
                        zones.forEach { to ->
                            val key = cellKey(from.id, to.id)
                            val text = typed[key] ?: ""
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                Text(
                                    if (to.id == from.id) "${to.name} içida" else "→ ${to.name}",
                                    style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f).padding(top = 16.dp),
                                )
                                androidx.compose.material3.OutlinedTextField(
                                    value = text, singleLine = true, enabled = !saving, isError = bad(text),
                                    onValueChange = { v ->
                                        if (v.length <= 9) {
                                            val next = typed.toMutableMap()
                                            next[key] = v
                                            if (both && from.id != to.id) next[cellKey(to.id, from.id)] = v
                                            typed = next
                                        }
                                    },
                                    placeholder = { Text("söm") },
                                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                    textStyle = MaterialTheme.typography.bodyLarge.merge(AmountStyle),
                                    modifier = Modifier.weight(1f),
                                )
                            }
                        }
                    }
                }
                item(contentType = "save") {
                    if (anyBad) Notice("Narx ${somText(ZONE_PRICE_MIN_SOM)} dan ${somText(ZONE_PRICE_MAX_SOM)} gaça bölsin.", Tone.URGENT)
                    PrimaryButton(
                        "Narxlarni saqlaş", enabled = !saving && !anyBad, loading = saving,
                        onClick = {
                            val cells = zones.flatMap { f -> zones.map { t -> f to t } }.mapNotNull { (f, t) ->
                                val key = cellKey(f.id, t.id)
                                val now = parseSom(typed[key] ?: "")
                                if (now == original[key]) null else Triple(f.id, t.id, now)
                            }
                            if (cells.isEmpty()) onMessage("Özgariş yöq.") else confirmCells = cells
                        },
                    )
                }
                item(contentType = "quote") { QuoteCheckCard(placedPoints, onMessage) }
            }
        }
    }

    confirmCells?.let { cells ->
        ConfirmDialog(
            title = "${cells.size} ta narx saqlansinmi?",
            message = "Yangi narx keyingi buyurtmalardan boşlab işlaydi. Böş qilingan kataklar uçun kuryer narxi çiqmaydi.",
            confirmText = "Ha, saqlayman", busy = saving, onDismiss = { confirmCells = null },
            onConfirm = {
                saving = true
                scope.launch {
                    val res = unwrapCourier(app.repository.setZonePrices(cells), onMessage)
                    saving = false
                    confirmCells = null
                    if (res != null) onMessage("Saqlandi: ${res.changed} ta narx özgardi.")
                    reload()
                }
            },
        )
    }
}

/** "What would a customer here pay from this restaurant?" with the saved zones, prices and DS share. */
@OptIn(ExperimentalLayoutApi::class, ExperimentalMaterial3Api::class)
@Composable
private fun QuoteCheckCard(restaurants: List<RestaurantPointDto>, onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val scope = rememberCoroutineScope()
    var restaurantId by rememberSaveable { mutableStateOf<String?>(null) }
    var coords by rememberSaveable { mutableStateOf("") }
    var result by remember { mutableStateOf<Pair<String, Tone>?>(null) }
    var busy by remember { mutableStateOf(false) }
    val point = CoordText.parse(coords)
    AdminCard {
        Text("Narxni tekşiriş", style = MaterialTheme.typography.titleMedium)
        if (restaurants.isEmpty()) {
            Text("Avval «Nuqtalar» böliminda restoran nuqtasini belgilang.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            return@AdminCard
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            restaurants.forEach { r -> FilterChip(selected = restaurantId == r.id, onClick = { restaurantId = r.id; result = null }, label = { Text(r.name) }) }
        }
        FormField(
            coords, { if (it.length <= 200) { coords = it; result = null } }, "Mijoz nuqtasi: 40.0304, 65.6672",
            error = if (coords.isNotBlank() && point == null) "Koordinata öqilmadi" else null,
        )
        PrimaryButton(
            "Tekşiriş", enabled = !busy && restaurantId != null && point != null, loading = busy,
            onClick = {
                val rid = restaurantId ?: return@PrimaryButton
                val pt = point ?: return@PrimaryButton
                busy = true
                scope.launch {
                    val res = unwrapCourier(app.repository.courierQuote(rid, pt.lat, pt.lng), onMessage)
                    busy = false
                    val q = res?.quote ?: return@launch
                    result = if (q.ok && q.priceSom != null) {
                        "Narx ${somText(q.priceSom)}: DS ${somText(q.dsShareSom ?: 0)}, kuryerga ${somText(q.courierSom ?: 0)}" to Tone.OK
                    } else quoteReasonText(q.reason) to Tone.WARN
                }
            },
        )
        result?.let { (text, tone) -> Notice(text, tone) }
    }
}

// ---- Nuqtalar ---------------------------------------------------------------------------------------------------------------------------

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PointsSection(points: List<RestaurantPointDto>?, offline: Boolean, refreshing: Boolean, reload: () -> Unit, onOpen: (EditorTarget) -> Unit, onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val scope = rememberCoroutineScope()
    val context = androidx.compose.ui.platform.LocalContext.current
    var saving by remember { mutableStateOf(false) }
    var finding by remember { mutableStateOf<String?>(null) }
    var gpsFor by remember { mutableStateOf<RestaurantPointDto?>(null) }
    var pendingFix by remember { mutableStateOf<Pair<RestaurantPointDto, Fix>?>(null) }
    var clearFor by remember { mutableStateOf<RestaurantPointDto?>(null) }
    var cancelLocation by remember { mutableStateOf<(() -> Unit)?>(null) }

    DisposableEffect(Unit) { onDispose { cancelLocation?.invoke() } }

    fun findHere(r: RestaurantPointDto) {
        cancelLocation?.invoke()
        finding = r.id
        cancelLocation = LocationFinder.current(context) { fix, problem ->
            finding = null
            cancelLocation = null
            if (fix != null) pendingFix = r to fix
            else onMessage(
                when (problem) {
                    FixProblem.NO_PERMISSION -> "Joylaşuvga ruxsat berilmadi."
                    FixProblem.NO_PROVIDER -> "Telefonda joylaşuv (GPS) öçiq. Uni yoqing."
                    else -> "Joylaşuv aniqlanmadi. Oçiq joyda qayta urining."
                },
            )
        }
    }
    val askPermission = androidx.activity.compose.rememberLauncherForActivityResult(
        androidx.activity.result.contract.ActivityResultContracts.RequestMultiplePermissions(),
    ) { granted ->
        val r = gpsFor
        if (r != null && granted.values.any { it }) findHere(r) else onMessage("Joylaşuvga ruxsat berilmadi.")
    }

    PullRefresh(onRefresh = reload, refreshing = refreshing, modifier = Modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (offline) item(contentType = "notice") { Notice("Ulaniş yöq — ma’lumot eskirgan bölişi mumkin", Tone.WARN) }
            item(contentType = "info") { Notice("Kuryer narxi restoran nuqtasidan hisoblanadi. Nuqtasi yöq restoranga kuryer narxi çiqmaydi.", Tone.INFO) }
            if (points == null) item(contentType = "placeholder") { ListPlaceholder(offline) { reload() } }
            else if (points.isEmpty()) item(contentType = "empty") { EmptyState("Faol restoran yöq") }
            else items(points, key = { it.id }, contentType = { "point" }) { r ->
                val lat = r.lat
                val lng = r.lng
                AdminCard {
                    Text(r.name, style = MaterialTheme.typography.titleMedium)
                    if (lat != null && lng != null) {
                        StatusChip("Nuqta belgilangan", Tone.OK)
                        Text(CoordText.format(GeoPoint(lat, lng)), style = MaterialTheme.typography.bodyMedium.merge(AmountStyle), color = MaterialTheme.colorScheme.onSurfaceVariant)
                    } else {
                        StatusChip("Nuqta yöq", Tone.WARN)
                    }
                    r.pickupAddress?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodyMedium) }
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        SecondaryButton("Xaritada belgilaş", { onOpen(EditorTarget.Point(r)) }, Modifier, enabled = !saving && finding == null)
                        SecondaryButton(
                            if (finding == r.id) "Aniqlanmoqda…" else "Şu yerda turibman",
                            {
                                gpsFor = r
                                if (LocationFinder.hasPermission(context)) findHere(r) else askPermission.launch(LocationFinder.permissions)
                            },
                            Modifier, enabled = !saving && finding == null,
                        )
                        if (lat != null) SecondaryButton("Öçiriş", { clearFor = r }, Modifier, enabled = !saving && finding == null)
                    }
                }
            }
        }
    }

    pendingFix?.let { (r, fix) ->
        val weak = fix.accuracyM > 40f
        ConfirmDialog(
            title = "${r.name}: nuqta şu yerga qöyilsinmi?",
            message = "Telefon joylaşuvi: ${CoordText.format(GeoPoint(fix.lat, fix.lng))} (±${fix.accuracyM.toInt()} m)." +
                if (weak) " Aniqlik past: oçiq joyda qayta urinib köring yoki xaritada belgilang." else " Restoran eşigi oldida turganingizda saqlang.",
            confirmText = "Ha, saqlayman", busy = saving, onDismiss = { pendingFix = null },
            onConfirm = {
                saving = true
                scope.launch {
                    val res = unwrapCourier(app.repository.setRestaurantPoint(r.id, fix.lat, fix.lng), onMessage)
                    saving = false
                    pendingFix = null
                    if (res != null) onMessage("${r.name}: nuqta saqlandi.")
                    reload()
                }
            },
        )
    }

    clearFor?.let { r ->
        ConfirmDialog(
            title = "${r.name}: nuqta öçirilsinmi?",
            message = "Bu restoranga kuryer narxi çiqmay qoladi, toki nuqta qayta belgilanmagunça.",
            confirmText = "Ha, öçiraman", danger = true, busy = saving, onDismiss = { clearFor = null },
            onConfirm = {
                saving = true
                scope.launch {
                    val res = unwrapCourier(app.repository.setRestaurantPoint(r.id, null, null), onMessage)
                    saving = false
                    clearFor = null
                    if (res != null) onMessage("${r.name}: nuqta öçirildi.")
                    reload()
                }
            },
        )
    }
}
