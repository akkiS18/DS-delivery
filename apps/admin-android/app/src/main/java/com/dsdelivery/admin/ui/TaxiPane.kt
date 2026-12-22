package com.dsdelivery.admin.ui

import com.dsdelivery.admin.ui.kit.AdminCard
import com.dsdelivery.admin.ui.kit.EmptyState
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.PrimaryButton as KitPrimaryButton
import com.dsdelivery.admin.ui.kit.StatusChip
import com.dsdelivery.admin.ui.kit.DetailHeader
import com.dsdelivery.admin.ui.kit.SecondaryButton
import com.dsdelivery.admin.ui.kit.ListPlaceholder
import com.dsdelivery.admin.ui.kit.SectionHeader
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.data.CompanyRowDto
import com.dsdelivery.admin.data.CredentialResponse
import com.dsdelivery.admin.data.ProblemDetailDto
import com.dsdelivery.admin.data.ProblemRowDto
import com.dsdelivery.admin.data.RemovalPlanDto
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

private const val NOTE_MIN = 10
private const val NOTE_MAX = 300

private val STATUS_LABEL = mapOf(
    "SCHEDULED" to "rejalaştirilgan", "REQUESTED" to "javob kutilmoqda", "ACCEPTED" to "qabul qilingan", "ASSIGNED" to "haydovçi yuborilgan",
    "DELIVERED" to "yetkazilgan", "DECLINED" to "rad etilgan", "NEEDS_HELP" to "yordam kerak", "CANCELLATION_PENDING" to "javob keçikdi",
    "CANCELLED" to "bekor qilingan (tarix)",
)
private fun label(status: String): String = STATUS_LABEL[status] ?: status

/** Taxi: stuck dispatches (the bot's /taxiadmin) and the taxi companies (/newtaxi, /taxiapp, /deletetaxi). */
@Composable
fun TaxiPane(onMessage: (String) -> Unit) {
    var openId by rememberSaveable { mutableStateOf<String?>(null) }
    val id = openId
    BackHandler(enabled = id != null) { openId = null }
    if (id == null) TaxiHome(onOpen = { openId = it }, onMessage = onMessage)
    else ProblemScreen(id = id, onBack = { openId = null }, onMessage = onMessage)
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TaxiHome(onOpen: (String) -> Unit, onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val scope = rememberCoroutineScope()
    var problems by remember { mutableStateOf(app.cache.taxiProblems) }
    var companies by remember { mutableStateOf(app.cache.taxiCompanies) }
    val gate = remember { LoadGate() }
    var offline by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var newOpen by remember { mutableStateOf(false) }
    var secret by remember { mutableStateOf<CredentialResponse?>(null) }
    var resetFor by remember { mutableStateOf<CompanyRowDto?>(null) }
    var removal by remember { mutableStateOf<Pair<CompanyRowDto, RemovalPlanDto>?>(null) }

    suspend fun load(force: Boolean = false) {
        gate.run(force) {
            val (p, c) = coroutineScope {
                val pDef = async { app.repository.taxiProblems() }
                val cDef = async { app.repository.taxiCompanies() }
                pDef.await() to cDef.await()
            }
            if (p is ApiResult.Unauthorized || c is ApiResult.Unauthorized) app.watcher.signOutLocally()
            if (p is ApiResult.Ok) { problems = p.data.problems; app.cache.taxiProblems = p.data.problems; offline = false } else offline = true
            if (c is ApiResult.Ok) { companies = c.data.companies; app.cache.taxiCompanies = c.data.companies }
        }
    }

    LifecyclePollEffect(intervalMs = 10_000) { load() }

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
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (offline) item(contentType = "notice") { Notice("Ulaniş yöq — ma’lumot eskirgan bölişi mumkin", Tone.URGENT) }
            item(contentType = "header") { SectionHeader("Taksi muammolari") }
            val ps = problems
            if (ps == null) item(contentType = "placeholder") { ListPlaceholder(offline) { scope.launch { load(force = true) } } }
            else {
                if (ps.isEmpty()) item(contentType = "empty") { EmptyState(title = "Hal qilinişi kerak bölgan taksi buyurtmasi yöq") }
                items(ps, key = { "prob-${it.id}" }, contentType = { "problem" }) { p ->
                    AdminCard(onClick = { onOpen(p.id) }) {
                        Text("#${p.orderCode} • ${p.restaurantName}", style = MaterialTheme.typography.titleMedium)
                        StatusChip("${p.companyName} — ${label(p.status)} (uriniş #${p.attemptNo})", Tone.WARN)
                        Text(stampOf(p.updatedAt), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
            item(contentType = "header") { SectionHeader("Taksi kompaniyalari") }
            item(contentType = "actions") { KitPrimaryButton("Yangi kompaniya", { newOpen = true }, enabled = !saving) }
            val cs = companies
            if (cs != null) {
                if (cs.isEmpty()) item(contentType = "empty") { EmptyState(title = "Kompaniyalar yöq", hint = "«Yangi kompaniya» tugmasi bilan qöşing.") }
                items(cs, key = { "comp-${it.id}" }, contentType = { "company" }) { c ->
                    AdminCard {
                        Text(c.name, style = MaterialTheme.typography.titleMedium)
                        StatusChip(
                            when {
                                !c.isActive -> "Öçirilgan"
                                c.reachable -> "Buyurtma olişi mumkin"
                                else -> "Ilova logini yöq — buyurtma olmaydi"
                            },
                            if (!c.isActive) Tone.NEUTRAL else if (c.reachable) Tone.OK else Tone.WARN,
                        )
                        if (c.login != null) Text("Login: ${c.login}", fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.bodyMedium)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            SecondaryButton("Yangi parol", { resetFor = c }, Modifier, enabled = !saving)
                            OutlinedButton(enabled = !saving, onClick = {
                                saving = true
                                scope.launch {
                                    val res = unwrap(app.repository.taxiRemovalPlan(c.id), onMessage)
                                    saving = false
                                    if (res != null) removal = c to res.plan
                                }
                            }) { Text("Öçiriş", color = UrgentColor) }
                        }
                    }
                }
            }
        }
    }

    if (newOpen) NewCompanyDialog(
        busy = saving, onDismiss = { newOpen = false },
        onCreate = { name ->
            saving = true
            scope.launch {
                val res = unwrap(app.repository.createTaxiCompany(name), onMessage)
                saving = false
                if (res != null) { newOpen = false; secret = CredentialResponse(true, res.login, res.name, res.password) }
                load(force = true)
            }
        },
    )

    secret?.let { SecretDialog(it, onDone = { secret = null }) }

    resetFor?.let { c ->
        ResetPasswordDialog(
            name = c.name, busy = saving, onDismiss = { resetFor = null }, owner = "kompaniyaning",
            onConfirm = {
                saving = true
                scope.launch {
                    val res = unwrap(app.repository.resetTaxiPassword(c.id), onMessage)
                    saving = false
                    resetFor = null
                    if (res != null) secret = CredentialResponse(true, res.login, res.name, res.password)
                    load(force = true)
                }
            },
        )
    }

    removal?.let { (c, plan) ->
        RemovalDialog(
            name = c.name, plan = plan, busy = saving, taxi = true, onDismiss = { removal = null },
            onConfirm = { expected ->
                saving = true
                scope.launch {
                    val res = unwrap(app.repository.removeTaxiCompany(c.id, expected), onMessage)
                    saving = false
                    removal = null
                    if (res != null) onMessage(if (res.result == "DELETED") "${c.name} öçirildi." else "${c.name} arxivlandi.")
                    load(force = true)
                }
            },
        )
    }
}

@Composable
private fun NewCompanyDialog(busy: Boolean, onDismiss: () -> Unit, onCreate: (String) -> Unit) {
    var name by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("Yangi taksi kompaniyasi") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = name, onValueChange = { if (it.length <= 80) name = it }, label = { Text("Kompaniya nomi") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Text(
                    "DS Taxi ilovasiga kiriş uçun login va parol beriladi. Parol keyingi oynada BIR MARTA körsatiladi.",
                    style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        },
        confirmButton = { TextButton(enabled = !busy && name.trim().length >= 2, onClick = { onCreate(name) }) { Text("Qöşiş") } },
        dismissButton = { TextButton(enabled = !busy, onClick = onDismiss) { Text("Bekor qiliş") } },
    )
}

/** The administrator's written confirmation. Retry/reassign are only safe when no driver was sent, so the sentence says what is being attested. */
@Composable
internal fun NoteDialog(title: String, hint: String, busy: Boolean, onDismiss: () -> Unit, onSubmit: (String) -> Unit) {
    var note by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text(title) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(hint, style = MaterialTheme.typography.bodyLarge)
                OutlinedTextField(
                    value = note, onValueChange = { if (it.length <= NOTE_MAX) note = it }, label = { Text("Izoh (kamida $NOTE_MIN belgi)") },
                    supportingText = { Text("${note.trim().length}/$NOTE_MAX") }, minLines = 2, modifier = Modifier.fillMaxWidth(),
                )
            }
        },
        confirmButton = { TextButton(enabled = !busy && note.trim().length in NOTE_MIN..NOTE_MAX, onClick = { onSubmit(note) }) { Text("Tasdiqlayman") } },
        dismissButton = { TextButton(enabled = !busy, onClick = onDismiss) { Text("Bekor qiliş") } },
    )
}

private data class RecoverAction(val action: String, val companyId: String? = null, val companyName: String? = null)

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ProblemScreen(id: String, onBack: () -> Unit, onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val scope = rememberCoroutineScope()
    var detail by remember { mutableStateOf<ProblemDetailDto?>(null) }
    var offline by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    val gate = remember { LoadGate() }
    var busy by remember { mutableStateOf(false) }
    var picking by remember { mutableStateOf(false) }
    var pending by remember { mutableStateOf<RecoverAction?>(null) }

    suspend fun load(force: Boolean = false) {
        gate.run(force) {
            when (val r = app.repository.taxiProblem(id)) {
                is ApiResult.Ok -> { detail = r.data; offline = false }
                is ApiResult.Unauthorized -> app.watcher.signOutLocally()
                is ApiResult.Failed -> if (r.code == 404) { onMessage("Topilmadi."); onBack() } else offline = true
                else -> offline = true
            }
        }
    }

    LifecyclePollEffect(id, intervalMs = 8_000) { load() }

    Column(Modifier.fillMaxSize()) {
        DetailHeader(detail?.let { "#${it.orderCode} • ${it.restaurantName}" } ?: "Taksi sörovi", onBack)
        if (offline) Notice("Ulaniş yöq — ma’lumot eskirgan bölişi mumkin", Tone.URGENT)
        PullRefresh(
            onRefresh = {
                if (!refreshing) {
                    refreshing = true
                    scope.launch { try { load(force = true) } finally { refreshing = false } }
                }
            },
            refreshing = refreshing,
            modifier = Modifier.weight(1f).fillMaxWidth(),
        ) {
            val d = detail
            if (d == null) {
                ListPlaceholder(offline) { scope.launch { load(force = true) } }
            } else {
                LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                item(contentType = "detail_card") {
                    AdminCard {
                        Text("#${d.orderCode} • ${d.restaurantName}", style = MaterialTheme.typography.titleMedium)
                        Text("Manzil: ${d.addressText}", style = MaterialTheme.typography.bodyMedium)
                        Text("Buyurtma: ${d.orderStatus}", style = MaterialTheme.typography.bodyMedium)
                        Text("Joriy uriniş #${d.attemptNo}: ${d.companyName} — ${label(d.status)}", style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold)
                        Text("Tarix:", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        d.history.forEach { Text("  ${it.attemptNo}. ${it.companyName} — ${label(it.status)}", style = MaterialTheme.typography.bodyMedium) }
                    }
                }
                item {
                    if (d.open) {
                        AdminCard {
                            Text(
                                "Qayta yuborişdan oldin haydovçi YUBORILMAGANINI operator bilan telefon orqali aniqlang. Yuborilgan bölsa — «Haydovçi allaqaçon yuborilgan»ni bosing: yangi buyurtma yaratilmaydi.",
                                style = MaterialTheme.typography.bodyMedium, color = WarnColor,
                            )
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                SecondaryButton("Şu kompaniyaga qayta yuboriş", { pending = RecoverAction("RETRY_SAME") }, Modifier, enabled = !busy)
                                SecondaryButton("Boşqa kompaniyaga ötkaziş", { picking = true }, Modifier, enabled = !busy)
                                SecondaryButton("Haydovçi allaqaçon yuborilgan", { pending = RecoverAction("DRIVER_SENT") }, Modifier, enabled = !busy)
                            }
                        }
                    } else {
                        Text("Holat özgargan — qölda amal kerak emas.", style = MaterialTheme.typography.bodyLarge, color = OkColor)
                    }
                }
                }
            }
        }
    }

    if (picking) {
        val d = detail
        AlertDialog(
            onDismissRequest = { picking = false },
            title = { Text("Qaysi kompaniyaga ötkazamiz?") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (d == null || d.companies.isEmpty()) Text("Mos faol kompaniya yöq.")
                    d?.companies?.forEach { c ->
                        OutlinedButton(modifier = Modifier.fillMaxWidth(), onClick = { picking = false; pending = RecoverAction("REASSIGN", c.id, c.name) }) { Text(c.name) }
                    }
                }
            },
            confirmButton = {},
            dismissButton = { TextButton(onClick = { picking = false }) { Text("Ortga") } },
        )
    }

    pending?.let { p ->
        val driverSent = p.action == "DRIVER_SENT"
        NoteDialog(
            title = when (p.action) { "RETRY_SAME" -> "Qayta yuboriş"; "REASSIGN" -> "${p.companyName} ga ötkaziş"; else -> "Haydovçi yuborilgan" },
            hint = if (driverSent) "Haydovçi qaysi kompaniya/operator orqali yuborilganini yozing."
            else "Operator bilan gaplaşib, bu uriniş uçun haydovçi YUBORILMAGANINI yozma tasdiqlang.",
            busy = busy, onDismiss = { pending = null },
            onSubmit = { note ->
                busy = true
                scope.launch {
                    val res = unwrap(app.repository.taxiRecover(id, p.action, note, p.companyId), onMessage)
                    busy = false
                    pending = null
                    if (res != null) {
                        onMessage(
                            if (res.action == "DRIVER_SENT") "Haydovçi yuborilgani qayd etildi."
                            else "Yangi sörov ${res.companyName ?: ""} operatoriga navbatga qöyildi (bir neça soniyada yuboriladi).",
                        )
                    }
                    load(force = true) // a refusal (CHANGED) also means the situation moved on: show the current state
                }
            },
        )
    }
}
