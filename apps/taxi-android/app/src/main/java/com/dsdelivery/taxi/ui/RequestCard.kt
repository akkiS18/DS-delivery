package com.dsdelivery.taxi.ui

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.Map
import androidx.compose.material.icons.filled.NotificationsOff
import androidx.compose.material.icons.filled.Place
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dsdelivery.taxi.data.Action
import com.dsdelivery.taxi.data.RequestDto
import kotlinx.coroutines.delay

/** One taxi request: the price of the way first, then the two places, the money, and at the bottom what to do next (the server decides the buttons). */
@Composable
fun RequestCard(
    r: RequestDto,
    clockOffsetMs: Long,
    ringing: Boolean,
    busy: Boolean,
    onAction: (String) -> Unit,
    onSilence: () -> Unit,
) {
    val look = statusLook(r.status)
    val money = tripMoney(r)
    val urgent = look.tone == Tone.URGENT
    val context = LocalContext.current
    var confirm by remember { mutableStateOf<String?>(null) }

    Card(
        shape = RoundedCornerShape(24.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(defaultElevation = 3.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column {
            CardHead(r, look, money, urgent, clockOffsetMs)
            Column(Modifier.padding(start = 20.dp, end = 20.dp, top = 16.dp, bottom = 20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Stop(false, r.restaurant.name, listOfNotNull(foodText(r), r.restaurant.address, r.restaurant.phone), r.restaurant.phone, null, null, context)
                Stop(true, r.fare?.address ?: r.delivery.address, listOfNotNull(r.delivery.customerPhone), r.delivery.customerPhone, r.delivery.lat, r.delivery.lng, context)

                MoneyBox(r, money)

                r.deliverBlockedReason?.let { Text(it, color = WarnColor, style = MaterialTheme.typography.bodyMedium) }

                // News for the customer only: the request stays open until "Yetkazildi".
                if (r.canArrive) {
                    SoftButton("Mijoz oldiga yetib keldi", Icons.Filled.Place, !busy, Modifier.fillMaxWidth().height(56.dp)) { onAction(Action.ARRIVED) }
                } else if (r.arrivedAt != null && r.status == "ASSIGNED") {
                    Text("Yetib keldi, mijozga xabar berildi", color = OkColor, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
                }

                r.actions.filter { it != Action.NO_TAXI }.forEach { action ->
                    Button(
                        onClick = { if (action == Action.DELIVERED) confirm = action else onAction(action) },
                        enabled = !busy && !(action == Action.DELIVERED && r.deliverBlockedReason != null),
                        shape = RoundedCornerShape(16.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = TaxiYellow, contentColor = Ink),
                        modifier = Modifier.fillMaxWidth().height(62.dp),
                    ) {
                        if (busy) CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp, color = Ink)
                        else Text(actionLabel(action, r.status), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    }
                }
                val canRefuse = Action.NO_TAXI in r.actions
                if (canRefuse || ringing) {
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        if (canRefuse) {
                            OutlinedButton(
                                onClick = { confirm = Action.NO_TAXI }, enabled = !busy, shape = RoundedCornerShape(16.dp),
                                colors = ButtonDefaults.outlinedButtonColors(contentColor = UrgentColor), border = BorderStroke(2.dp, UrgentColor),
                                contentPadding = PaddingValues(horizontal = 8.dp), modifier = Modifier.weight(1f).height(52.dp),
                            ) { Text(actionLabel(Action.NO_TAXI, r.status), maxLines = 1) }
                        }
                        if (ringing) SoftButton("Ovozsiz", Icons.Filled.NotificationsOff, true, Modifier.weight(1f).height(52.dp), onSilence)
                    }
                }
            }
        }
    }

    confirm?.let { action ->
        val (title, body) = if (action == Action.DELIVERED)
            "Yetkazildimi?" to "Buyurtma mijozga haqiqatan topshirildimi? Tasdiqlasangiz buyurtma yakunlanadi, qaytarib bo‘lmaydi."
        else
            "Taksi yo‘qmi?" to "Bu so‘rovga haydovchi yuborib bo‘lmasligini tasdiqlaysizmi? Mijoz roziligi bo‘lsa boshqa kompaniyaga murojaat qilinadi."
        AlertDialog(
            onDismissRequest = { confirm = null },
            title = { Text(title) },
            text = { Text(body) },
            confirmButton = { TextButton(onClick = { confirm = null; onAction(action) }) { Text(if (action == Action.DELIVERED) "Ha, yetkazildi" else "Ha, taksi yo‘q") } },
            dismissButton = { TextButton(onClick = { confirm = null }) { Text("Yo‘q, ortga") } },
        )
    }
}

/** Dark while an answer is needed, plain afterwards. The price is the biggest thing on the card. */
@Composable
private fun CardHead(r: RequestDto, look: StatusLook, money: TripMoney, urgent: Boolean, offsetMs: Long) {
    val ink = if (urgent) Color.White else Ink
    Column(
        Modifier.fillMaxWidth().background(if (urgent) Ink else Color.Transparent).padding(start = 20.dp, end = 20.dp, top = 16.dp, bottom = if (urgent) 18.dp else 0.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("#${r.orderCode}", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, color = ink, maxLines = 1)
            if (r.isTest) Chip("SINOV", NeutralColor, Color.White)
            Spacer(Modifier.weight(1f))
            if (r.status == "REQUESTED") AnswerTimer(r.answerBy, offsetMs)
        }
        Text(
            look.label, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Bold,
            color = when {
                r.status == "REQUESTED" -> Color(0xFFD3D3DA)
                urgent -> Color(0xFFFF9C94)
                else -> toneColor(look.tone)
            },
        )
        Row(verticalAlignment = Alignment.Bottom) {
            Column(Modifier.weight(1f)) {
                Text("Yetkazish haqi", style = MaterialTheme.typography.bodyMedium, color = if (urgent) Color(0xFFD3D3DA) else MaterialTheme.colorScheme.onSurfaceVariant)
                if (money.fareSom != null) {
                    Text(som(money.fareSom), fontSize = 34.sp, lineHeight = 40.sp, fontWeight = FontWeight.ExtraBold, color = if (urgent) TaxiYellow else Ink, maxLines = 1, softWrap = false)
                } else {
                    Text(if (money.dsPays) "DS to‘laydi" else "Narxini o‘zingiz aytasiz", style = MaterialTheme.typography.titleMedium, color = if (urgent) TaxiYellow else Ink)
                }
            }
            r.fare?.roadM?.let { Text(wayText(it), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, color = ink, maxLines = 1) }
        }
    }
}

@Composable
private fun Chip(text: String, color: Color, ink: Color) {
    Box(Modifier.background(color, RoundedCornerShape(50)).padding(horizontal = 12.dp, vertical = 4.dp)) {
        Text(text, color = ink, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Bold, maxLines = 1)
    }
}

@Composable
private fun SoftButton(text: String, icon: ImageVector, enabled: Boolean, modifier: Modifier, onClick: () -> Unit) {
    Button(
        onClick = onClick, enabled = enabled, shape = RoundedCornerShape(16.dp), contentPadding = PaddingValues(horizontal = 10.dp),
        colors = ButtonDefaults.buttonColors(containerColor = SoftGrey, contentColor = Ink), modifier = modifier,
    ) {
        Icon(icon, null, Modifier.size(20.dp))
        Spacer(Modifier.size(8.dp))
        Text(text, maxLines = 1)
    }
}

/** Counts down the time left to answer a new request. */
@Composable
private fun AnswerTimer(answerBy: String?, offsetMs: Long) {
    val end = remember(answerBy) { answerBy?.let { runCatching { java.time.Instant.parse(it).toEpochMilli() }.getOrNull() } }
    if (end != null) {
        var left by remember(end, offsetMs) { mutableStateOf((end - (System.currentTimeMillis() + offsetMs)) / 1000) }
        LaunchedEffect(end, offsetMs) {
            while (true) {
                left = (end - (System.currentTimeMillis() + offsetMs)) / 1000
                delay(1000)
            }
        }
        if (left > 0) Chip(mmss(left), if (left > 30) TaxiYellow else UrgentColor, if (left > 30) Ink else Color.White)
        else Chip("Hoziroq javob bering", UrgentColor, Color.White)
    }
}

/** One end of the trip. The phone number is also readable: an operator may have to say it to the driver. */
@Composable
private fun Stop(customer: Boolean, title: String, lines: List<String>, phone: String?, lat: Double?, lng: Double?, context: Context) {
    Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Box(
            Modifier.padding(top = 6.dp).size(14.dp).background(if (customer) TaxiYellow else Ink, CircleShape).border(3.dp, Ink, CircleShape),
        )
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(title.ifBlank { "Manzil kiritilmagan" }, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Bold)
            lines.filter { it.isNotBlank() }.forEach { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        }
        if (!phone.isNullOrBlank()) RoundAction(Icons.Filled.Call, if (customer) "Mijozga qo‘ng‘iroq" else "Restoranga qo‘ng‘iroq") { dial(context, phone) }
        // Only a place the customer actually shared (coordinates) gets a map button: a typed address searched on a map is a guess.
        if (lat != null && lng != null) RoundAction(Icons.Filled.Map, "Xaritada ko‘rish") { openMap(context, lat, lng) }
    }
}

@Composable
private fun RoundAction(icon: ImageVector, label: String, onClick: () -> Unit) {
    IconButton(onClick = onClick, modifier = Modifier.size(48.dp).background(SoftGrey, CircleShape)) { Icon(icon, label, tint = Ink) }
}

private fun foodText(r: RequestDto): String {
    val f = r.food
    return when {
        f.ready -> "Taom tayyor" + (clockOf(f.readyAt)?.let { ", $it" } ?: "")
        f.estimatedReadyAt != null -> "Taom tayyorlanmoqda, taxminan ${clockOf(f.estimatedReadyAt)}"
        else -> "Taom tayyorlanmoqda"
    }
}

/** What the driver pays, takes and keeps. */
@Composable
private fun MoneyBox(r: RequestDto, m: TripMoney) {
    Column(
        Modifier.fillMaxWidth().background(if (m.cash) TaxiCream else SoftGrey, RoundedCornerShape(16.dp)).padding(horizontal = 16.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        if (m.cash) {
            // The driver pays the restaurant, so the operator must send a driver who has the money.
            Text(if (r.status == "ASSIGNED") "Naqd buyurtma" else "Naqd: puli bor haydovchi yuboring", style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.ExtraBold)
            MoneyRow("Restoranga beradi", som(m.toRestaurantSom))
        } else if (r.payment != null) {
            Text("Taom puli kartadan to‘langan", style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Bold)
        }
        when {
            m.fromCustomerSom == null -> MoneyRow("Mijozdan oladi", if (m.cash) "${som(m.toRestaurantSom)} + yo‘l haqi" else "yo‘l haqi")
            m.fromCustomerSom > 0 -> MoneyRow("Mijozdan oladi", som(m.fromCustomerSom), bold = true)
        }
        if (m.dsPays) Text("Yo‘l haqini DS to‘laydi, mijozdan so‘ramang", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold, color = UrgentColor)
        else if (m.cash && m.fareSom != null) {
            HorizontalDivider(color = Color(0xFFE5D48F))
            MoneyRow("O‘ziga qoladi", som(m.fareSom), bold = true)
        }
    }
}

@Composable
private fun MoneyRow(label: String, value: String, bold: Boolean = false) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(label, style = MaterialTheme.typography.bodyLarge, fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal, modifier = Modifier.weight(1f))
        Text(value, style = MaterialTheme.typography.bodyLarge.copy(fontFeatureSettings = "tnum"), fontWeight = FontWeight.Bold)
    }
}

private fun dial(context: Context, phone: String) {
    runCatching { context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + dialable(phone))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
}

private fun openMap(context: Context, lat: Double, lng: Double) {
    val uri = Uri.parse("geo:$lat,$lng?q=$lat,$lng")
    try {
        context.startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (e: ActivityNotFoundException) {
        Toast.makeText(context, "Xarita ilovasi topilmadi", Toast.LENGTH_SHORT).show()
    }
}
