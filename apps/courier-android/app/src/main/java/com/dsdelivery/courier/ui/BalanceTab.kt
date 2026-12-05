package com.dsdelivery.courier.ui

import androidx.compose.foundation.BorderStroke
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
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dsdelivery.courier.data.BalanceDto
import com.dsdelivery.courier.data.DeliveryDto

@Composable
fun BalanceTab(balance: BalanceDto?, history: List<DeliveryDto>, onRefresh: () -> Unit) {
    val s = LocalStrings.current
    PullRefresh(onRefresh = onRefresh, modifier = Modifier.fillMaxSize()) {
        LazyColumn(
            Modifier.fillMaxSize(),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (balance != null) {
                item { BalanceHeroCard(balance, s) }
                item { BalanceBreakdownCard(balance, s) }
            }
            item { Text(s.last24hTitle, style = MaterialTheme.typography.titleMedium) }
            if (history.isEmpty()) {
                item { Text(s.noHistoryYet, color = MaterialTheme.colorScheme.onSurfaceVariant) }
            }
            items(history, key = { it.id }) { d ->
                val look = statusLook(d.status, s)
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = MaterialTheme.colorScheme.surface,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Row {
                            Text("#${d.orderCode}", style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                            Text(look.label, color = toneColor(look.tone), fontWeight = FontWeight.SemiBold)
                        }
                        Text("${d.restaurant.name} → ${d.delivery.address}", style = MaterialTheme.typography.bodyMedium)
                        Row {
                            Text(
                                "${s.yourEarning}: ${som(d.courierSom, s.somSuffix)}",
                                style = MaterialTheme.typography.bodyMedium,
                                fontWeight = FontWeight.SemiBold,
                                color = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.weight(1f),
                            )
                            clockOf(d.deliveredAt ?: d.noShowAt)?.let {
                                Text(it, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
                            }
                        }
                        if (d.suspiciousDelivery) {
                            Text(s.suspiciousGps(d.deliveredDistanceM ?: 0), color = WarnColor, style = MaterialTheme.typography.bodyMedium)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun BalanceHeroCard(b: BalanceDto, s: CourierStrings) {
    Box(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(20.dp))
            .background(Brush.linearGradient(listOf(DsEmeraldDark, DsEmerald)))
            .padding(18.dp),
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(s.balanceTodayHero, color = Color.White.copy(alpha = 0.85f), style = MaterialTheme.typography.bodyMedium)
            Text(
                som(b.earnedTodaySom, s.somSuffix),
                color = Color.White,
                fontSize = 30.sp,
                fontWeight = FontWeight.Bold,
            )
            Surface(
                shape = RoundedCornerShape(50),
                color = Color.White.copy(alpha = 0.16f),
            ) {
                Row(
                    Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(s.metricNetPayout, color = Color.White.copy(alpha = 0.9f), style = MaterialTheme.typography.bodyMedium)
                    Text(som(b.netPayoutDueSom, s.somSuffix), color = DsGold, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

@Composable
private fun BalanceBreakdownCard(b: BalanceDto, s: CourierStrings) {
    val limit = b.cashLimitSom.coerceAtLeast(1)
    val ratio = (b.cashHeldTotalSom.toFloat() / limit.toFloat()).coerceIn(0f, 1f)

    Surface(
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(s.balanceSummaryTitle, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)

            MetricRow(s.metricCardEarning, som(b.cardEarningDueSom, s.somSuffix), MaterialTheme.colorScheme.onSurface)
            MetricRow(s.metricCashFoodHeld, som(b.cashFoodHeldSom, s.somSuffix), MaterialTheme.colorScheme.onSurface)
            MetricRow(s.metricDsShareDebt, som(b.dsShareDebtSom, s.somSuffix), WarnColor)
            MetricRow(s.metricNetPayout, som(b.netPayoutDueSom, s.somSuffix), MaterialTheme.colorScheme.primary)

            Column(verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.padding(top = 4.dp)) {
                Row {
                    Text(s.cashLimitLabel, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
                    Text("${som(b.cashHeldTotalSom, s.somSuffix)} / ${som(b.cashLimitSom, s.somSuffix)}", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
                }
                LinearProgressIndicator(
                    progress = ratio,
                    color = if (b.cashBlocked) UrgentColor else MaterialTheme.colorScheme.primary,
                    modifier = Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(4.dp)),
                )
                if (b.cashBlocked) {
                    Box(Modifier.fillMaxWidth().background(UrgentColor.copy(alpha = 0.12f), RoundedCornerShape(10.dp)).padding(10.dp)) {
                        Text(s.cashBlockedWarn, color = UrgentColor, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        }
    }
}

@Composable
private fun MetricRow(label: String, value: String, valueColor: Color) {
    Row(Modifier.fillMaxWidth()) {
        Text(label, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f))
        Text(value, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold, color = valueColor)
    }
}
