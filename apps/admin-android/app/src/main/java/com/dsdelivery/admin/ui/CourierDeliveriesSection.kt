package com.dsdelivery.admin.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.data.CourierDeliveryRowDto
import com.dsdelivery.admin.data.CourierRowDto
import com.dsdelivery.admin.data.RestaurantPointDto
import com.dsdelivery.admin.ui.kit.AdminCard
import com.dsdelivery.admin.ui.kit.DangerButton
import com.dsdelivery.admin.ui.kit.EmptyState
import com.dsdelivery.admin.ui.kit.FormField
import com.dsdelivery.admin.ui.kit.ListPlaceholder
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.PrimaryButton
import com.dsdelivery.admin.ui.kit.SecondaryButton
import com.dsdelivery.admin.ui.kit.StatusChip
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

/** Yana > Kuryerlar > Buyurtmalar: active & recent courier deliveries + manual assign/reassign + staging test-order generator. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun CourierDeliveriesSection(
    initialRestaurants: List<RestaurantPointDto>?,
    onMessage: (String) -> Unit,
) {
    val app = AdminApp.instance
    val scope = rememberCoroutineScope()
    val cachedDeliveries = app.cache.courierDeliveries
    var deliveries by remember { mutableStateOf(cachedDeliveries?.deliveries) }
    var couriers by remember { mutableStateOf(app.cache.couriers?.couriers ?: emptyList()) }
    var restaurants by remember { mutableStateOf(initialRestaurants ?: app.cache.restaurantPoints ?: emptyList()) }
    var testEnabled by remember { mutableStateOf(cachedDeliveries?.testOrdersEnabled ?: app.cache.couriers?.testOrdersEnabled ?: false) }
    var offline by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    val gate = remember { LoadGate() }
    var saving by remember { mutableStateOf(false) }
    var creatingTest by remember { mutableStateOf(false) }
    var assignFor by remember { mutableStateOf<CourierDeliveryRowDto?>(null) }
    var lostFor by remember { mutableStateOf<CourierDeliveryRowDto?>(null) }

    LaunchedEffect(initialRestaurants) {
        if (initialRestaurants != null) restaurants = initialRestaurants
    }

    suspend fun load(force: Boolean = false) {
        gate.run(force) {
            val (d, c, p) = coroutineScope {
                val dDef = async { app.repository.courierDeliveries() }
                val cDef = async { app.repository.couriers() }
                val pDef = if (restaurants.isEmpty()) async { app.repository.restaurantPoints() } else null
                Triple(dDef.await(), cDef.await(), pDef?.await())
            }
            if (d is ApiResult.Unauthorized || c is ApiResult.Unauthorized) app.watcher.signOutLocally()
            if (d is ApiResult.Ok) {
                app.cache.courierDeliveries = d.data
                deliveries = d.data.deliveries
                testEnabled = d.data.testOrdersEnabled
                offline = false
            } else {
                offline = true
            }
            if (c is ApiResult.Ok) {
                app.cache.couriers = c.data
                couriers = c.data.couriers
                if (d !is ApiResult.Ok) testEnabled = c.data.testOrdersEnabled
            }
            if (p is ApiResult.Ok) {
                app.cache.restaurantPoints = p.data.restaurants
                restaurants = p.data.restaurants
            }
        }
    }

    LifecyclePollEffect(intervalMs = 10_000) { load() }

    val activeCouriers = remember(couriers) { couriers.filter { it.isActive } }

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
            if (testEnabled) {
                item(contentType = "actions") {
                    PrimaryButton(
                        "Sinov buyurtma yaratiş",
                        onClick = { creatingTest = true },
                        enabled = !saving,
                        icon = Icons.Filled.Add,
                    )
                }
            }
            val list = deliveries
            if (list == null) {
                item(contentType = "placeholder") { ListPlaceholder(offline) { scope.launch { load(force = true) } } }
            } else if (list.isEmpty()) {
                item(contentType = "empty") {
                    EmptyState(
                        "Hozirça kuryer buyurtmalari yöq",
                        hint = if (testEnabled) "«Sinov buyurtma yaratiş» bilan test buyurtma yuboring." else "Yangi buyurtmalar şu yerda körinadi.",
                    )
                }
            } else {
                items(list, key = { it.id }, contentType = { "delivery" }) { d ->
                    val canAssign = d.status == "SEARCHING" || d.status == "OFFERED" || d.status == "ASSIGNED"
                    AdminCard {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                "#${d.orderCode} • ${d.restaurant.name}",
                                modifier = Modifier.weight(1f),
                                style = MaterialTheme.typography.titleMedium,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                            )
                            StatusChip(deliveryStatusLabel(d.status), deliveryStatusTone(d.status))
                        }
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (d.isTest) StatusChip("SINOV", Tone.INFO)
                            StatusChip(if (d.paymentMethod == "CASH") "Naqd" else "Karta", if (d.paymentMethod == "CASH") Tone.WARN else Tone.OK)
                            if (d.suspiciousDelivery) StatusChip("Şubhali GPS (${d.deliveredDistanceM ?: 0} m)", Tone.URGENT)
                            k8Chips(d).forEach { (text, tone) -> StatusChip(text, tone) }
                        }
                        Text(
                            "Taom: ${somText(d.foodTotalSom)} • Yetkaziş: ${somText(d.deliveryFeeSom)} (DS ${somText(d.dsShareSom)})",
                            style = MaterialTheme.typography.bodyMedium.merge(AmountStyle),
                        )
                        Text(d.delivery.addressText, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(
                            if (d.courier != null) "Kuryer: ${d.courier.name} (${phoneText(d.courier.phone)})" else "Kuryer hali biriktirilmagan (tur #${d.roundNo})",
                            style = MaterialTheme.typography.bodyMedium,
                            color = if (d.courier != null) OkColor else MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        d.stats?.let { st ->
                            val line = routeSummaryText(st)
                            if (line.isNotEmpty()) Text(line, style = MaterialTheme.typography.bodySmall.merge(AmountStyle), color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        if (canAssign) {
                            SecondaryButton(
                                if (d.courier == null) "Kuryer biriktiriş" else "Kuryerni almaştiriş",
                                onClick = { assignFor = d },
                                modifier = Modifier.fillMaxWidth(),
                                enabled = !saving,
                            )
                        }
                        if (d.courier != null && (d.status == "ASSIGNED" || d.status == "PICKED_UP")) {
                            DangerButton("Kuryer yöqoldi", onClick = { lostFor = d }, enabled = !saving)
                        }
                    }
                }
            }
        }
    }

    if (creatingTest) {
        CreateTestOrderDialog(
            restaurants = restaurants,
            couriers = couriers,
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
    }

    lostFor?.let { d ->
        LostCourierDialog(
            delivery = d,
            busy = saving,
            onDismiss = { lostFor = null },
            onConfirm = { redispatch, debtSom, note ->
                saving = true
                scope.launch {
                    val res = unwrapCourier(app.repository.markCourierLost(d.id, redispatch, debtSom, note), onMessage)
                    saving = false
                    if (res != null) {
                        lostFor = null
                        onMessage(
                            when {
                                !res.changed -> "#${res.orderCode}: allaqaçon belgilangan."
                                res.outcome == "RESEARCH" -> "#${res.orderCode}: qayta qidiruvga tuşdi. ${res.courierName}ga ogohlantiriş yozildi."
                                res.redispatched -> "#${res.orderCode}: yöqolgan deb belgilandi, yangi kuryer qidirilmoqda. Restoranga qayta tayyorlaşni ayting."
                                else -> "#${res.orderCode}: yöqolgan deb belgilandi. ${res.courierName} bloklandi."
                            },
                        )
                    }
                    load(force = true)
                }
            },
        )
    }

    assignFor?.let { d ->
        AssignCourierDialog(
            delivery = d,
            couriers = activeCouriers,
            busy = saving,
            onDismiss = { assignFor = null },
            onAssign = { courierId ->
                saving = true
                scope.launch {
                    val res = unwrapCourier(app.repository.assignCourierDelivery(d.id, courierId), onMessage)
                    saving = false
                    if (res != null) {
                        assignFor = null
                        onMessage("#${res.orderCode}: ${res.courierName} ga biriktirildi.")
                        load(force = true)
                    }
                }
            },
        )
    }
}

private fun deliveryStatusLabel(status: String): String = when (status) {
    "SEARCHING" -> "Kuryer qidirilmoqda"
    "OFFERED" -> "Taklif yuborildi"
    "ASSIGNED" -> "Biriktirildi"
    "PICKED_UP" -> "Yölda"
    "DELIVERED" -> "Yetkazildi"
    "NO_SHOW" -> "Mijoz olmadi"
    "FALLBACK_TAXI" -> "Taksiga ötdi"
    "CANCELLED" -> "Bekor qilindi"
    "LOST" -> "Kuryer yöqoldi"
    else -> status
}

/** K8: what the watchdog noticed about this delivery (text + tone; the colour is never the only signal). */
private fun k8Chips(d: CourierDeliveryRowDto): List<Pair<String, Tone>> = buildList {
    val active = d.status == "ASSIGNED" || d.status == "PICKED_UP"
    if (active && d.silentEscalatedAt != null) add("Aloqa yöq — qaror kerak" to Tone.URGENT)
    else if (active && d.silentAlertedAt != null) add("Aloqa yöq" to Tone.WARN)
    if (active && d.lateAlertedAt != null) add("Keçikmoqda" to Tone.WARN)
    if (d.customerDisputeAt != null) add("Mijoz: «Yöq, olmadim»" to Tone.URGENT)
    if (d.mockDetected) add("Soxta GPS" to Tone.URGENT)
    d.lostDebtSom?.takeIf { it > 0 }?.let { add("Qarz: ${somText(it)}" to Tone.WARN) }
}

private fun deliveryStatusTone(status: String): Tone = when (status) {
    "SEARCHING" -> Tone.URGENT
    "OFFERED" -> Tone.WARN
    "ASSIGNED", "PICKED_UP" -> Tone.INFO
    "DELIVERED" -> Tone.OK
    "NO_SHOW", "FALLBACK_TAXI" -> Tone.WARN
    "LOST" -> Tone.URGENT
    else -> Tone.NEUTRAL
}

@OptIn(ExperimentalLayoutApi::class, ExperimentalMaterial3Api::class)
@Composable
internal fun CreateTestOrderDialog(
    restaurants: List<RestaurantPointDto>,
    couriers: List<CourierRowDto>,
    busy: Boolean,
    onDismiss: () -> Unit,
    onCreate: (paymentMethod: String, restaurantId: String?, totalSom: Long?, deliveryFeeSom: Long?, courierId: String?) -> Unit,
) {
    val activeCouriers = remember(couriers) { couriers.filter { it.isActive } }
    var paymentMethod by remember { mutableStateOf("CARD") }
    var selectedRestaurantId by remember(restaurants) {
        mutableStateOf(restaurants.firstOrNull { it.lat != null && it.lng != null }?.id ?: restaurants.firstOrNull()?.id)
    }
    var selectedCourierId by remember { mutableStateOf<String?>(null) }
    var totalText by remember { mutableStateOf("45000") }
    var feeText by remember { mutableStateOf("10000") }

    val totalSom = parseSom(totalText)
    val totalError = if (totalSom == null || totalSom < 1_000 || totalSom > 5_000_000) "1 000 dan 5 000 000 gaça" else null
    val feeSom = parseSom(feeText)
    val feeError = if (feeSom != null && (feeSom < 1_000 || feeSom > 200_000)) "1 000 dan 200 000 gaça yoki böş qoldiring" else null
    val ready = totalError == null && feeError == null

    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("Sinov kuryer buyurtmasi") },
        text = {
            Column(Modifier.heightIn(max = 520.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Tölov turi", style = MaterialTheme.typography.titleSmall)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected = paymentMethod == "CARD", onClick = { paymentMethod = "CARD" }, label = { Text("Karta (tölangan)") })
                    FilterChip(selected = paymentMethod == "CASH", onClick = { paymentMethod = "CASH" }, label = { Text("Naqd (kuryer oladi)") })
                }
                if (restaurants.isNotEmpty()) {
                    Text("Restoran", style = MaterialTheme.typography.titleSmall)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        restaurants.forEach { r ->
                            FilterChip(
                                selected = selectedRestaurantId == r.id,
                                onClick = { selectedRestaurantId = r.id },
                                label = { Text(r.name) },
                            )
                        }
                    }
                }
                FormField(totalText, { if (it.length <= 10) totalText = it }, "Taom summasi (söm)", keyboardType = KeyboardType.Number, error = totalError)
                FormField(
                    feeText, { if (it.length <= 10) feeText = it }, "Yetkaziş narxi (söm)",
                    keyboardType = KeyboardType.Number, error = feeError,
                    hint = "Böş qoldirilsa zona jadvalidan olinadi (bölmaganida 10 000).",
                )
                Text("Kuryer", style = MaterialTheme.typography.titleSmall)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    FilterChip(
                        selected = selectedCourierId == null,
                        onClick = { selectedCourierId = null },
                        label = { Text("Avtomatik (eng yaqin)") },
                    )
                    activeCouriers.forEach { c ->
                        FilterChip(
                            selected = selectedCourierId == c.id,
                            onClick = { selectedCourierId = c.id },
                            label = { Text(c.name) },
                        )
                    }
                }
            }
        },
        confirmButton = {
            TextButton(
                enabled = ready && !busy,
                onClick = { onCreate(paymentMethod, selectedRestaurantId, totalSom, feeSom, selectedCourierId) },
            ) { Text("Yuboriş") }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onDismiss) { Text("Bekor qiliş") } },
    )
}

@OptIn(ExperimentalLayoutApi::class, ExperimentalMaterial3Api::class)
@Composable
private fun AssignCourierDialog(
    delivery: CourierDeliveryRowDto,
    couriers: List<CourierRowDto>,
    busy: Boolean,
    onDismiss: () -> Unit,
    onAssign: (courierId: String) -> Unit,
) {
    var pickedId by remember { mutableStateOf(delivery.courier?.id ?: couriers.firstOrNull()?.id) }
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("#${delivery.orderCode} • Kuryer tanlang") },
        text = {
            if (couriers.isEmpty()) {
                Text("Faol kuryer yöq.")
            } else {
                Column(Modifier.heightIn(max = 360.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        couriers.forEach { c ->
                            FilterChip(
                                selected = pickedId == c.id,
                                onClick = { pickedId = c.id },
                                label = { Text("${c.name} (${transportLabel(c.transport)})") },
                            )
                        }
                    }
                }
            }
        },
        confirmButton = {
            TextButton(enabled = pickedId != null && !busy, onClick = { pickedId?.let(onAssign) }) { Text("Biriktiriş") }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onDismiss) { Text("Bekor qiliş") } },
    )
}

/**
 * K8: the courier vanished. Before "Taomni oldim" the order simply goes back to the search (one warning for the courier).
 * With the food: the delivery is closed as LOST, the courier is blocked until an admin lifts it, the debt goes to his balance,
 * and the admin chooses whether a new courier is searched (the restaurant has to cook again).
 */
@OptIn(ExperimentalLayoutApi::class, ExperimentalMaterial3Api::class)
@Composable
private fun LostCourierDialog(
    delivery: CourierDeliveryRowDto,
    busy: Boolean,
    onDismiss: () -> Unit,
    onConfirm: (redispatch: Boolean, debtSom: Long?, note: String?) -> Unit,
) {
    val withFood = delivery.status == "PICKED_UP"
    var redispatch by remember { mutableStateOf(true) }
    var debtText by remember { mutableStateOf(defaultLostDebtSom(delivery.paymentMethod, delivery.foodTotalSom).toString()) }
    var note by remember { mutableStateOf("") }
    val debt = parseSom(debtText)
    val debtError = if (withFood && (debt == null || debt < 0 || debt > 100_000_000)) "0 dan 100 000 000 gaça" else null
    val noteError = if (note.length > 300) "300 belgidan oşmasin" else null
    val ready = debtError == null && noteError == null

    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("#${delivery.orderCode} • Kuryer yöqoldi") },
        text = {
            Column(Modifier.heightIn(max = 520.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    if (withFood) {
                        "Taom ${delivery.courier?.name ?: "kuryer"}da. Yetkaziş yopiladi, kuryer admin oçgunça bloklanadi va qarzi yoziladi."
                    } else {
                        "Taom hali olinmagan. Buyurtma qayta qidiruvga tuşadi, ${delivery.courier?.name ?: "kuryer"}ga ogohlantiriş yoziladi."
                    },
                    style = MaterialTheme.typography.bodyLarge,
                )
                if (withFood) {
                    Text("Keyin nima bölsin", style = MaterialTheme.typography.titleSmall)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(selected = redispatch, onClick = { redispatch = true }, label = { Text("Yangi kuryer qidiriş") })
                        FilterChip(selected = !redispatch, onClick = { redispatch = false }, label = { Text("Qayta yubormaslik") })
                    }
                    if (redispatch) Text("Restoranga qayta tayyorlaşni aytiş kerak.", style = MaterialTheme.typography.bodyMedium, color = WarnColor)
                    FormField(
                        debtText, { if (it.length <= 12) debtText = it }, "Kuryer qarzi (söm)",
                        keyboardType = KeyboardType.Number, error = debtError,
                        hint = if (delivery.paymentMethod == "CASH") "Naqd: restoranga kuryerning özi tölagan, odatda 0." else "Karta: taom puli mijozdan olingan.",
                    )
                }
                FormField(note, { note = it }, "Izoh (ixtiyoriy)", error = noteError, singleLine = false)
            }
        },
        confirmButton = {
            TextButton(enabled = ready && !busy, onClick = { onConfirm(redispatch, if (withFood) debt else null, note) }) {
                Text("Ha, yöqoldi", color = MaterialTheme.colorScheme.error)
            }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onDismiss) { Text("Bekor qiliş") } },
    )
}
