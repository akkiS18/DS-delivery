package com.dsdelivery.restaurant.ui.screens.missed

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.dsdelivery.restaurant.data.api.dto.MissedOfflineDto
import com.dsdelivery.restaurant.data.api.dto.MissedOrderDto
import com.dsdelivery.restaurant.data.api.dto.MissedReportDto
import com.dsdelivery.restaurant.data.model.Resource
import com.dsdelivery.restaurant.data.model.parseIsoMillis
import com.dsdelivery.restaurant.data.model.som
import com.dsdelivery.restaurant.data.repository.RestaurantRepository
import com.dsdelivery.restaurant.ui.components.PullRefresh
import com.dsdelivery.restaurant.ui.theme.BrandMintLight
import com.dsdelivery.restaurant.ui.theme.BrandPrimary
import com.dsdelivery.restaurant.ui.theme.BrandPrimaryDark
import com.dsdelivery.restaurant.ui.theme.ErrorRed
import com.dsdelivery.restaurant.ui.theme.ErrorText
import com.dsdelivery.restaurant.ui.theme.WarningOrange
import com.dsdelivery.restaurant.ui.theme.WarningText
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private enum class MissedPeriod(val title: String, val lostTitle: String) {
    TODAY("Bugun", "Bugun qo‘ldan ketgan savdo"),
    WEEK("7 kun", "7 kunda qo‘ldan ketgan savdo"),
    MONTH("Shu oy", "Shu oyda qo‘ldan ketgan savdo")
}

private fun reasonText(raw: String): String = when (raw) {
    "NO_ANSWER" -> "Javob berilmadi"
    "OUT_OF_STOCK" -> "Taom tugagan"
    "PRICE_CHANGED" -> "Narx o‘zgargan"
    "RESTAURANT_CLOSED" -> "Restoran yopiq"
    "CANNOT_FULFIL" -> "Tayyorlab bo‘lmadi"
    else -> "Boshqa sabab"
}

/** Said only as far as it is known: the phones did not speak to the server; whether it was the internet or a closed app nobody can tell. */
internal fun offlineText(o: MissedOfflineDto): String {
    val at = o.range?.let { " ${it.from}–${it.to} orasida" }.orEmpty()
    return "${o.count} tasi$at: shu paytda navbatchi telefon serverga ulanmagan edi. Internetni va ilova ochiqligini tekshiring."
}

/** "O‘tkazib yuborilgan buyurtmalar": what the restaurant lost by itself, why, and how much. Opened from Sozlamalar. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MissedOrdersScreen(repository: RestaurantRepository, onBack: () -> Unit, modifier: Modifier = Modifier) {
    var period by rememberSaveable { mutableStateOf(MissedPeriod.WEEK) }
    var attempt by remember { mutableIntStateOf(0) }
    var loading by remember { mutableStateOf(true) }
    // Cleared when the period changes or loading fails: old numbers never stand under a new title.
    var report by remember(period) { mutableStateOf<MissedReportDto?>(null) }
    var error by remember(period) { mutableStateOf<String?>(null) }
    LaunchedEffect(period, attempt) {
        loading = true
        when (val r = repository.getMissedOrders(period.name)) {
            is Resource.Success -> { report = r.data; error = null }
            is Resource.Error -> { report = null; error = r.message }
            Resource.Loading -> {}
        }
        loading = false
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("O‘tkazib yuborilgan buyurtmalar", style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold)) },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Orqaga") } },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = BrandPrimary, titleContentColor = Color.White, navigationIconContentColor = Color.White)
            )
        },
        modifier = modifier
    ) { innerPadding ->
        PullRefresh(
            isRefreshing = loading && report != null,
            onRefresh = { attempt++ },
            modifier = Modifier.fillMaxSize().padding(innerPadding).background(MaterialTheme.colorScheme.background)
        ) {
            LazyColumn(modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        MissedPeriod.entries.forEach { p ->
                            FilterChip(
                                selected = p == period, onClick = { period = p }, label = { Text(p.title) },
                                colors = FilterChipDefaults.filterChipColors(selectedContainerColor = BrandPrimary, selectedLabelColor = Color.White)
                            )
                        }
                    }
                }
                val r = report
                if (r != null) {
                    item { LostCard(period, r) }
                    if (r.lostCount > 0) item { ReasonsCard(r) }
                    r.offline?.let { o -> item { OfflineNote(offlineText(o)) } }
                    if (r.orders.orEmpty().isNotEmpty()) item { OrdersCard(r.orders.orEmpty()) }
                } else if (error != null) {
                    item {
                        PlainCard {
                            Text(error ?: "Yuklanmadi.", color = ErrorRed, style = MaterialTheme.typography.bodyMedium)
                            Button(onClick = { attempt++ }, enabled = !loading, colors = ButtonDefaults.buttonColors(containerColor = BrandPrimary)) { Text("Qayta urinish") }
                        }
                    }
                } else {
                    item {
                        Row(modifier = Modifier.fillMaxWidth().padding(vertical = 32.dp), horizontalArrangement = Arrangement.Center) { CircularProgressIndicator(color = BrandPrimary) }
                    }
                }
            }
        }
    }
}

@Composable
private fun LostCard(period: MissedPeriod, r: MissedReportDto) {
    PlainCard {
        Text(period.lostTitle, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (r.lostCount == 0) {
            Text("Hammasi qabul qilingan", style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold), color = BrandPrimary)
            Text(
                if (r.acceptedCount == 0) "Bu davrda buyurtma bo‘lmagan" else "Qabul qilingani ${r.acceptedCount} ta",
                style = MaterialTheme.typography.bodyLarge
            )
        } else {
            Text(som(r.lostSom), style = MaterialTheme.typography.headlineMedium.copy(fontWeight = FontWeight.Bold), color = ErrorText)
            Text("${r.lostCount} ta buyurtma • qabul qilingani ${r.acceptedCount} ta", style = MaterialTheme.typography.bodyLarge)
        }
    }
}

@Composable
private fun ReasonsCard(r: MissedReportDto) {
    PlainCard {
        Text("Nega", style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Bold))
        r.reasons.orEmpty().forEach { x ->
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text(reasonText(x.reason), style = MaterialTheme.typography.bodyMedium)
                Text("${x.count} ta", style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Bold))
            }
            LinearProgressIndicator(
                progress = { x.count.toFloat() / r.lostCount.coerceAtLeast(1) },
                modifier = Modifier.fillMaxWidth().height(6.dp), color = WarningOrange, trackColor = MaterialTheme.colorScheme.surfaceVariant
            )
        }
    }
}

@Composable
private fun OfflineNote(text: String) {
    Surface(color = BrandMintLight, shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
        Text(text, color = BrandPrimaryDark, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), modifier = Modifier.padding(14.dp))
    }
}

@Composable
private fun OrdersCard(orders: List<MissedOrderDto>) {
    val format = remember { SimpleDateFormat("dd.MM HH:mm", Locale.US) }
    PlainCard {
        orders.forEachIndexed { i, o ->
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Column {
                    Text("#${o.code}", style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold))
                    Text(parseIsoMillis(o.createdAt)?.let { format.format(Date(it)) }.orEmpty(), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                Column(horizontalAlignment = Alignment.End) {
                    Text(som(o.totalSom), style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold))
                    Text(reasonText(o.reason), style = MaterialTheme.typography.bodySmall, color = WarningText)
                }
            }
            if (i < orders.lastIndex) HorizontalDivider(color = MaterialTheme.colorScheme.surfaceVariant)
        }
    }
}

@Composable
private fun PlainCard(content: @Composable ColumnScope.() -> Unit) {
    Card(
        modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface), elevation = CardDefaults.cardElevation(defaultElevation = 1.dp)
    ) { Column(modifier = Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp), content = content) }
}
