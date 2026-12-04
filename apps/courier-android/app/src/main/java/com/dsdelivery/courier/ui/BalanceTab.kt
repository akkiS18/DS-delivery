package com.dsdelivery.courier.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.dsdelivery.courier.data.BalanceDto
import com.dsdelivery.courier.data.DeliveryDto

@Composable
fun BalanceTab(balance: BalanceDto?, history: List<DeliveryDto>, onRefresh: () -> Unit) {
    PullRefresh(onRefresh = onRefresh, modifier = Modifier.fillMaxSize()) {
        LazyColumn(
            Modifier.fillMaxSize(),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (balance != null) {
                item { BalanceCard(balance) }
            }
            item { Text("Sönggi 24 soat", style = MaterialTheme.typography.titleMedium) }
            if (history.isEmpty()) {
                item { Text("Hali yakunlangan yetkazişlar yöq.", color = MaterialTheme.colorScheme.onSurfaceVariant) }
            }
            items(history, key = { it.id }) { d ->
                val look = statusLook(d.status)
                Column(
                    Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface, RoundedCornerShape(12.dp)).padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Row {
                        Text("#${d.orderCode}", style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                        Text(look.label, color = toneColor(look.tone), fontWeight = FontWeight.SemiBold)
                    }
                    Text("${d.restaurant.name} → ${d.delivery.address}", style = MaterialTheme.typography.bodyMedium)
                    Row {
                        Text("Sizga: ${som(d.courierSom)}", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                        clockOf(d.deliveredAt ?: d.noShowAt)?.let {
                            Text(it, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
                        }
                    }
                    if (d.suspiciousDelivery) {
                        Text("GPS: manzildan uzoq (${d.deliveredDistanceM ?: 0} m)", color = WarnColor, style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }
        }
    }
}

@Composable
private fun BalanceCard(b: BalanceDto) {
    val limit = b.cashLimitSom.coerceAtLeast(1)
    val ratio = (b.cashHeldTotalSom.toFloat() / limit.toFloat()).coerceIn(0f, 1f)

    Column(
        Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface, RoundedCornerShape(16.dp)).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text("Hisob-kitob", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)

        MetricRow("Bugungi daromadingiz", som(b.earnedTodaySom), OkColor)
        MetricRow("Karta yetkazişdan tölov", som(b.cardEarningDueSom), MaterialTheme.colorScheme.onSurface)
        MetricRow("Qölingizdagi ovqat puli (naqd)", som(b.cashFoodHeldSom), MaterialTheme.colorScheme.onSurface)
        MetricRow("DS uluşi qarzi (naqddan)", som(b.dsShareDebtSom), WarnColor)
        MetricRow("Kun oxirida DS ötkazadi", som(b.netPayoutDueSom), CourierGreen)

        Column(verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.padding(top = 4.dp)) {
            Row {
                Text("Qöldagi naqd limiti", style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
                Text("${som(b.cashHeldTotalSom)} / ${som(b.cashLimitSom)}", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
            }
            LinearProgressIndicator(
                progress = ratio,
                color = if (b.cashBlocked) UrgentColor else CourierGreen,
                modifier = Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(4.dp)),
            )
            if (b.cashBlocked) {
                Box(Modifier.fillMaxWidth().background(UrgentColor.copy(alpha = 0.12f), RoundedCornerShape(10.dp)).padding(10.dp)) {
                    Text(
                        "Naqd pul limitingizga yetdi. Yangi naqd buyurtma oliş uçun naqd pulni adminga topşiring.",
                        color = UrgentColor,
                        style = MaterialTheme.typography.bodyMedium,
                        fontWeight = FontWeight.SemiBold,
                    )
                }
            }
        }
    }
}

@Composable
private fun MetricRow(label: String, value: String, valueColor: androidx.compose.ui.graphics.Color) {
    Row(Modifier.fillMaxWidth()) {
        Text(label, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f))
        Text(value, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold, color = valueColor)
    }
}
