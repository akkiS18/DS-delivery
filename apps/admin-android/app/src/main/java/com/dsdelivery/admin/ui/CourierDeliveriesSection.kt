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
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.data.CourierDeliveryRowDto
import com.dsdelivery.admin.data.CourierRowDto
import com.dsdelivery.admin.data.RestaurantPointDto
import com.dsdelivery.admin.ui.kit.AdminCard
import com.dsdelivery.admin.ui.kit.EmptyState
import com.dsdelivery.admin.ui.kit.FormField
import com.dsdelivery.admin.ui.kit.ListPlaceholder
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.PrimaryButton
import com.dsdelivery.admin.ui.kit.SecondaryButton
import com.dsdelivery.admin.ui.kit.StatusChip
import kotlinx.coroutines.delay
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
    var deliveries by remember { mutableStateOf<List<CourierDeliveryRowDto>?>(null) }
    var couriers by remember { mutableStateOf<List<CourierRowDto>>(emptyList()) }
    var restaurants by remember { mutableStateOf(initialRestaurants ?: emptyList()) }
    var testEnabled by remember { mutableStateOf(false) }
    var offline by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var creatingTest by remember { mutableStateOf(false) }
    var assignFor by remember { mutableStateOf<CourierDeliveryRowDto?>(null) }

    LaunchedEffect(initialRestaurants) {
        if (initialRestaurants != null) restaurants = initialRestaurants
    }

    suspend fun load() {
        if (loading) return
        loading = true
        val d = app.repository.courierDeliveries()
        val c = app.repository.couriers()
        if (d is ApiResult.Unauthorized || c is ApiResult.Unauthorized) app.watcher.signOutLocally()
        if (d is ApiResult.Ok) {
            deliveries = d.data.deliveries
            testEnabled = d.data.testOrdersEnabled
            offline = false
        } else {
            offline = true
        }
        if (c is ApiResult.Ok) {
            couriers = c.data.couriers
            if (d !is ApiResult.Ok) testEnabled = c.data.testOrdersEnabled
        }
        if (restaurants.isEmpty()) {
            val p = app.repository.restaurantPoints()
            if (p is ApiResult.Ok) restaurants = p.data.restaurants
        }
        loading = false
    }

    LaunchedEffect(Unit) {
        while (true) {
            load()
            delay(10_000)
        }
    }

    PullRefresh(onRefresh = { scope.launch { load() } }, modifier = Modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (offline) item { Notice("Ulaniş yöq — ma’lumot eskirgan bölişi mumkin", Tone.WARN) }
            if (testEnabled) {
                item {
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
                item { ListPlaceholder(offline) { scope.launch { load() } } }
            } else if (list.isEmpty()) {
                item {
                    EmptyState(
                        "Hozirça kuryer buyurtmalari yöq",
                        hint = if (testEnabled) "«Sinov buyurtma yaratiş» bilan test buyurtma yuboring." else "Yangi buyurtmalar şu yerda körinadi.",
                    )
                }
            } else {
                items(list, key = { it.id }) { d ->
                    val canAssign = d.status == "SEARCHING" || d.status == "OFFERED" || d.status == "ASSIGNED"
                    AdminCard {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("#${d.orderCode} • ${d.restaurant.name}", style = MaterialTheme.typography.titleMedium)
                            StatusChip(deliveryStatusLabel(d.status), deliveryStatusTone(d.status))
                        }
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (d.isTest) StatusChip("SINOV", Tone.INFO)
                            StatusChip(if (d.paymentMethod == "CASH") "Naqd" else "Karta", if (d.paymentMethod == "CASH") Tone.WARN else Tone.OK)
                            if (d.suspiciousDelivery) StatusChip("Şubhali GPS (${d.deliveredDistanceM ?: 0} m)", Tone.URGENT)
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
                        if (canAssign) {
                            SecondaryButton(
                                if (d.courier == null) "Kuryer biriktiriş" else "Kuryerni almaştiriş",
                                onClick = { assignFor = d },
                                modifier = Modifier.fillMaxWidth(),
                                enabled = !saving,
                            )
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
                        load()
                    }
                }
            },
        )
    }

    assignFor?.let { d ->
        AssignCourierDialog(
            delivery = d,
            couriers = couriers.filter { it.isActive },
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
                        load()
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
    else -> status
}

private fun deliveryStatusTone(status: String): Tone = when (status) {
    "SEARCHING" -> Tone.URGENT
    "OFFERED" -> Tone.WARN
    "ASSIGNED", "PICKED_UP" -> Tone.INFO
    "DELIVERED" -> Tone.OK
    "NO_SHOW", "FALLBACK_TAXI" -> Tone.WARN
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
                        restaurants.take(12).forEach { r ->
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
