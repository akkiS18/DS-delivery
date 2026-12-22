package com.dsdelivery.admin.ui

import com.dsdelivery.admin.ui.kit.AdminCard
import com.dsdelivery.admin.ui.kit.DsIcons
import com.dsdelivery.admin.ui.kit.IconAction
import com.dsdelivery.admin.ui.kit.ConfirmDialog
import com.dsdelivery.admin.ui.kit.EmptyState
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.PrimaryButton as KitPrimaryButton
import com.dsdelivery.admin.ui.kit.SearchField
import com.dsdelivery.admin.ui.kit.SecondaryButton
import com.dsdelivery.admin.ui.kit.ListPlaceholder
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.data.LandmarkDto
import com.dsdelivery.admin.data.PatchLandmarkRequest
import kotlinx.coroutines.launch

private val KIND_LABEL = mapOf(
    "MARKET" to "Bozor", "MOSQUE" to "Masjid", "SCHOOL" to "Maktab", "KINDERGARTEN" to "Boğça", "PHARMACY" to "Dorixona",
    "HOSPITAL" to "Şifoxona", "BANK" to "Bank", "SHOP" to "Dökon", "CAFE" to "Kafe / çoyxona", "GAS_STATION" to "Yoqilği quyiş",
    "BUS_STOP" to "Bekat", "OFFICE" to "Idora",
    "VILLAGE" to "Mahalla / Qişloq", "RESIDENTIAL" to "Domlar / Turar joy", "JUNCTION" to "Çorraha / Pereyezd",
    "FACTORY" to "Zavod / Baza", "AUTO_SERVICE" to "Avtoservis / Moyka", "SPORT" to "Sport / Stadion", "PARK" to "Boğ / Köngiloçar",
    "OTHER" to "Boşqa",
)
internal fun kindLabel(kind: String): String = KIND_LABEL[kind] ?: kind

/**
 * "Joylar": the named places (market, mosque, school...) that customers see on the address map and that taxi drivers read under the delivery address.
 * The administrator adds one standing at the spot (phone position) or by pasting coordinates copied from a map. The server audits every change
 * and refuses a point outside the map area (the usual cause is latitude and longitude swapped).
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun LandmarksPane(onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var data by remember { mutableStateOf(app.cache.landmarks) }
    val gate = remember { LoadGate() }
    var offline by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var adding by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf<LandmarkDto?>(null) }
    var deleting by remember { mutableStateOf<LandmarkDto?>(null) }
    var filter by remember { mutableStateOf("") }

    suspend fun load(force: Boolean = false) {
        gate.run(force) {
            when (val r = app.repository.landmarks()) {
                is ApiResult.Ok -> { data = r.data; app.cache.landmarks = r.data; offline = false }
                is ApiResult.Unauthorized -> app.watcher.signOutLocally()
                else -> offline = true
            }
        }
    }

    LaunchedEffect(Unit) { load() }

    /** One server change: tells the administrator the result (or why not) and reloads the list. */
    fun run(done: String?, block: suspend () -> ApiResult<*>) {
        if (saving) return
        saving = true
        scope.launch {
            val r = block()
            if (r is ApiResult.Ok<*>) {
                if (done != null) onMessage(done)
            } else {
                unwrap(r, onMessage)
            }
            saving = false
            load(force = true)
        }
    }

    fun showOnMap(l: LandmarkDto) {
        val uri = Uri.parse("geo:${l.lat},${l.lng}?q=${l.lat},${l.lng}(${Uri.encode(l.name)})")
        runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, uri)) }
            .onFailure { onMessage("Xarita ilovasini oçib bölmadi.") }
    }

    val shown = remember(data, filter) {
        val q = filter.trim()
        data?.landmarks?.filter { q.isEmpty() || it.name.contains(q, ignoreCase = true) }.orEmpty()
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
            val d = data
            if (d == null) {
                item(contentType = "placeholder") { ListPlaceholder(offline) { scope.launch { load(force = true) } } }
            } else {
                item(contentType = "header") { Text("Joylar (${d.landmarks.size})", style = MaterialTheme.typography.titleLarge) }
                item(contentType = "info") {
                    Text(
                        "Mijoz xaritada şu joylarni köradi va ular orqali möljal oladi; taksi haydovçisi yetkaziş manzili tagida eng yaqin joyni öqiydi. " +
                            "Joyning özida turib «Hozirgi joyim»ni bosing yoki xaritadan nusxalangan koordinatani qöying.",
                        style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                item(contentType = "actions") { KitPrimaryButton("Yangi joy", { adding = true }, enabled = !saving) }
                if (d.landmarks.size > 6) {
                    item(contentType = "search") {
                        SearchField(value = filter, onValueChange = { filter = it }, placeholder = "Qidiruv", maxLength = 60)
                    }
                }
                if (shown.isEmpty()) item(contentType = "empty") { EmptyState(title = if (d.landmarks.isEmpty()) "Hali joy qöşilmagan" else "Topilmadi") }
                items(shown, key = { it.id }, contentType = { "landmark" }) { l ->
                    AdminCard {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(l.name, style = MaterialTheme.typography.titleMedium)
                                Text(kindLabel(l.kind), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            Switch(checked = l.isActive, enabled = !saving, onCheckedChange = { on -> run(null) { app.repository.setLandmarkActive(l.id, on) } })
                        }
                        Text(
                            if (l.isActive) "Mijozlarga körinadi" else "Öçiq (mijozga körinmaydi)",
                            style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold,
                            color = if (l.isActive) OkColor else MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(CoordText.format(GeoPoint(l.lat, l.lng)), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f))
                            IconAction(DsIcons.Map, "Xaritada köriş", { showOnMap(l) })
                        }
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            SecondaryButton("Tahrirlaş", { editing = l }, Modifier, enabled = !saving)
                            OutlinedButton(enabled = !saving, onClick = { deleting = l }) { Text("Öçiriş", color = UrgentColor) }
                        }
                    }
                }
            }
        }
    }

    if (adding) {
        LandmarkDialog(
            initial = null, kinds = data?.kinds.orEmpty(), busy = saving, onDismiss = { adding = false },
            onSave = { name, kind, p ->
                adding = false
                run("«$name» qöşildi.") { app.repository.createLandmark(name, kind, p.lat, p.lng) }
            },
        )
    }

    editing?.let { l ->
        LandmarkDialog(
            initial = l, kinds = data?.kinds.orEmpty(), busy = saving, onDismiss = { editing = null },
            onSave = { name, kind, p ->
                editing = null
                run("«$name» saqlandi.") { app.repository.updateLandmark(l.id, PatchLandmarkRequest(name = name, kind = kind, lat = p.lat, lng = p.lng)) }
            },
        )
    }

    deleting?.let { l ->
        ConfirmDialog(
            title = "«${l.name}» öçirilsinmi?",
            message = "Joy xaritadan va taksi matnidan yöqoladi. Berilgan buyurtmalarga ta’sir qilmaydi. Vaqtinça yaşiriş uçun öçirmasdan, tugmani öçiring.",
            confirmText = "Ha, öçiriş",
            onConfirm = {
                deleting = null
                run("«${l.name}» öçirildi.") { app.repository.deleteLandmark(l.id) }
            },
            onDismiss = { deleting = null },
            danger = true,
            busy = saving,
            dismissText = "Yöq",
        )
    }
}

/** Add or edit one place: name, kind, and the point (phone position or pasted coordinates). */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun LandmarkDialog(
    initial: LandmarkDto?, kinds: List<String>, busy: Boolean, onDismiss: () -> Unit,
    onSave: (name: String, kind: String, point: GeoPoint) -> Unit,
) {
    val context = LocalContext.current
    var name by remember { mutableStateOf(initial?.name ?: "") }
    var kind by remember { mutableStateOf(initial?.kind) }
    var coords by remember { mutableStateOf(initial?.let { CoordText.format(GeoPoint(it.lat, it.lng)) } ?: "") }
    var gpsNote by remember { mutableStateOf("") }
    var finding by remember { mutableStateOf(false) }
    var cancelLocation by remember { mutableStateOf<(() -> Unit)?>(null) }
    val point = CoordText.parse(coords)
    val ready = name.trim().length >= 2 && kind != null && point != null

    DisposableEffect(Unit) { onDispose { cancelLocation?.invoke() } }

    fun findHere() {
        cancelLocation?.invoke()
        finding = true
        gpsNote = ""
        cancelLocation = LocationFinder.current(context) { fix, problem ->
            finding = false
            cancelLocation = null
            if (fix != null) {
                coords = CoordText.format(GeoPoint(fix.lat, fix.lng))
                gpsNote = if (fix.accuracyM > 40f) "Aniqlik past (±${if (fix.accuracyM < 10_000f) fix.accuracyM.toInt() else 0} m). Oçiq joyda qayta bosing."
                else "Joylaşuv olindi (±${fix.accuracyM.toInt()} m)."
            } else {
                gpsNote = when (problem) {
                    FixProblem.NO_PERMISSION -> "Joylaşuvga ruxsat berilmadi."
                    FixProblem.NO_PROVIDER -> "Telefonda joylaşuv (GPS) öçiq. Uni yoqing."
                    else -> "Joylaşuv aniqlanmadi. Oçiq joyda qayta urining."
                }
            }
        }
    }
    val askPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { granted ->
        if (granted.values.any { it }) findHere() else gpsNote = "Joylaşuvga ruxsat berilmadi."
    }

    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text(if (initial == null) "Yangi joy" else "Joyni tahrirlaş") },
        text = {
            Column(Modifier.heightIn(max = 480.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = name, onValueChange = { if (it.length <= 60) name = it }, label = { Text("Nomi (masalan: Markaziy bozor)") },
                    singleLine = true, modifier = Modifier.fillMaxWidth(),
                )
                Text("Turi", fontWeight = FontWeight.SemiBold)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    kinds.forEach { k ->
                        if (kind == k) Button(onClick = { kind = k }) { Text(kindLabel(k)) }
                        else OutlinedButton(onClick = { kind = k }) { Text(kindLabel(k)) }
                    }
                }
                Text("Joylaşuvi", fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 4.dp))
                Button(
                    enabled = !busy && !finding,
                    onClick = { if (LocationFinder.hasPermission(context)) findHere() else askPermission.launch(LocationFinder.permissions) },
                    modifier = Modifier.fillMaxWidth(),
                ) { Text(if (finding) "Aniqlanmoqda…" else "Hozirgi joyim (şu yerda turibman)") }
                if (gpsNote.isNotEmpty()) Text(gpsNote, style = MaterialTheme.typography.bodyMedium)
                OutlinedTextField(
                    value = coords, onValueChange = { if (it.length <= 200) coords = it }, label = { Text("Koordinata: 40.0304, 65.6672") },
                    modifier = Modifier.fillMaxWidth(),
                )
                if (coords.isNotBlank()) {
                    Text(
                        if (point != null) "${CoordText.format(point)}" else "Koordinata öqilmadi (kenglik va uzunlik: 40.0304, 65.6672)",
                        style = MaterialTheme.typography.bodyMedium, color = if (point != null) OkColor else UrgentColor,
                    )
                }
                Text(
                    "Google yoki Yandex xaritada joyni bosib turing va çiqqan koordinatani nusxalab şu yerga qöying. Avval kenglik (40 atrofida), keyin uzunlik (65 atrofida).",
                    style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        },
        confirmButton = {
            TextButton(enabled = !busy && ready, onClick = {
                val k = kind ?: return@TextButton
                val p = point ?: return@TextButton
                onSave(name.trim(), k, p)
            }) { Text("Saqlaş") }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onDismiss) { Text("Bekor qiliş") } },
    )
}
