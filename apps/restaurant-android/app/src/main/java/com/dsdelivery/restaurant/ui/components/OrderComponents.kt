package com.dsdelivery.restaurant.ui.components

import androidx.compose.material.icons.automirrored.filled.DirectionsWalk
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CreditCard
import androidx.compose.material.icons.filled.ShoppingBag
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dsdelivery.restaurant.data.model.CourierDeliveryStatus
import com.dsdelivery.restaurant.data.model.Order
import com.dsdelivery.restaurant.data.model.OrderStatus
import com.dsdelivery.restaurant.data.model.PaymentStatus
import com.dsdelivery.restaurant.data.model.TaxiStage
import com.dsdelivery.restaurant.ui.theme.WarningText
import com.dsdelivery.restaurant.ui.theme.WarningBg
import com.dsdelivery.restaurant.ui.theme.ReadyBg
import com.dsdelivery.restaurant.ui.theme.ReadyText
import com.dsdelivery.restaurant.ui.theme.CookingBg
import com.dsdelivery.restaurant.ui.theme.CookingText
import com.dsdelivery.restaurant.ui.theme.ErrorBg
import com.dsdelivery.restaurant.ui.theme.ErrorText
import com.dsdelivery.restaurant.ui.theme.DoneBg
import com.dsdelivery.restaurant.ui.theme.DoneText
import com.dsdelivery.restaurant.ui.theme.BrandDark
import com.dsdelivery.restaurant.ui.theme.BrandMint
import com.dsdelivery.restaurant.ui.theme.BrandPrimary
import com.dsdelivery.restaurant.ui.theme.ErrorRed
import com.dsdelivery.restaurant.ui.theme.SuccessGreen
import com.dsdelivery.restaurant.ui.theme.WarningOrange
import java.text.NumberFormat
import java.util.Locale

@Composable
fun OrderStatusBadge(
    status: OrderStatus,
    modifier: Modifier = Modifier
) {
    val (bgColor, textColor) = when (status) {
        OrderStatus.WAITING_RESTAURANT -> Pair(WarningBg, WarningText)
        OrderStatus.PREPARING -> Pair(CookingBg, CookingText)
        OrderStatus.READY -> Pair(ReadyBg, ReadyText)
        OrderStatus.PAYMENT_PENDING,
        OrderStatus.WAITING_CUSTOMER_CONSENT -> Pair(WarningBg, WarningText)
        OrderStatus.PAYMENT_MATCHED_UNVERIFIED -> Pair(BrandMint.copy(alpha = 0.3f), BrandDark)
        OrderStatus.PAYMENT_CONFIRMED,
        OrderStatus.ACCEPTED -> Pair(BrandPrimary.copy(alpha = 0.12f), BrandPrimary)
        OrderStatus.COMPLETED -> Pair(DoneBg, DoneText)
        OrderStatus.RESTAURANT_REJECTED,
        OrderStatus.RESTAURANT_EXPIRED,
        OrderStatus.PAYMENT_EXPIRED,
        OrderStatus.CUSTOMER_CANCELLED,
        OrderStatus.CANCELLATION_REQUESTED,
        OrderStatus.CANCELLED,
        OrderStatus.FAILED -> Pair(ErrorBg, ErrorText)
        OrderStatus.TAXI_REQUESTED,
        OrderStatus.DRIVER_ASSIGNED,
        OrderStatus.DELIVERY_ASSUMED -> Pair(BrandPrimary.copy(alpha = 0.12f), BrandPrimary)
        OrderStatus.UNKNOWN -> Pair(Color.Gray.copy(alpha = 0.15f), Color.Gray)
    }

    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(8.dp),
        color = bgColor
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(
                modifier = Modifier
                    .size(6.dp)
                    .clip(CircleShape)
                    .background(textColor)
            )
            Spacer(modifier = Modifier.width(6.dp))
            Text(
                text = status.title,
                color = textColor,
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold
            )
        }
    }
}

@Composable
fun PaymentStatusBadge(
    status: PaymentStatus?,
    modifier: Modifier = Modifier
) {
    if (status == null) return

    val (bgColor, textColor) = when (status) {
        PaymentStatus.CONFIRMED_MANUAL -> Pair(SuccessGreen.copy(alpha = 0.12f), SuccessGreen)
        PaymentStatus.QUEUED,
        PaymentStatus.AWAITING -> Pair(WarningOrange.copy(alpha = 0.12f), WarningOrange)
        PaymentStatus.MATCHED_UNVERIFIED -> Pair(BrandMint.copy(alpha = 0.35f), BrandDark)
        PaymentStatus.CASH_PENDING -> Pair(WarningOrange.copy(alpha = 0.12f), WarningOrange)
        PaymentStatus.CASH_ACCEPTED -> Pair(BrandMint.copy(alpha = 0.35f), BrandDark)
        PaymentStatus.CANCELLED,
        PaymentStatus.QUEUE_EXPIRED,
        PaymentStatus.EXPIRED -> Pair(ErrorRed.copy(alpha = 0.12f), ErrorRed)
        PaymentStatus.UNKNOWN -> Pair(Color.Gray.copy(alpha = 0.12f), Color.Gray)
    }

    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(6.dp),
        color = bgColor
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(
                imageVector = Icons.Default.CreditCard,
                contentDescription = null,
                tint = textColor,
                modifier = Modifier.size(12.dp)
            )
            Spacer(modifier = Modifier.width(4.dp))
            Text(
                text = status.title,
                color = textColor,
                fontSize = 13.sp,
                fontWeight = FontWeight.Medium
            )
        }
    }
}

/** Payment state as a pill that is readable at arm's length (the small badge is kept for dense places). */
@Composable
fun PaymentPill(order: Order, modifier: Modifier = Modifier) {
    val status = order.paymentStatus ?: return
    val (bg, fg) = when (status) {
        PaymentStatus.CONFIRMED_MANUAL -> SuccessGreen.copy(alpha = 0.14f) to SuccessGreen
        PaymentStatus.QUEUED, PaymentStatus.AWAITING -> WarningOrange.copy(alpha = 0.14f) to WarningOrange
        PaymentStatus.MATCHED_UNVERIFIED -> BrandMint.copy(alpha = 0.45f) to BrandDark
        PaymentStatus.CASH_PENDING -> WarningOrange.copy(alpha = 0.14f) to WarningOrange
        PaymentStatus.CASH_ACCEPTED -> BrandMint.copy(alpha = 0.45f) to BrandDark
        PaymentStatus.CANCELLED, PaymentStatus.QUEUE_EXPIRED, PaymentStatus.EXPIRED -> ErrorRed.copy(alpha = 0.12f) to ErrorRed
        PaymentStatus.UNKNOWN -> Color.Gray.copy(alpha = 0.12f) to Color.Gray
    }
    Surface(modifier = modifier, shape = RoundedCornerShape(8.dp), color = bg) {
        Row(modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(imageVector = Icons.Default.CreditCard, contentDescription = null, tint = fg, modifier = Modifier.size(14.dp))
            Spacer(modifier = Modifier.width(5.dp))
            Text(text = status.title, color = fg, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
        }
    }
}

/** Cash orders only: how much the taxi driver pays the restaurant at pickup (the driver collects it from the customer). */
fun cashDueText(order: Order): String? {
    val due = order.cashDueSom ?: return null
    if (order.paymentMethod != "CASH") return null
    val amount = NumberFormat.getNumberInstance(Locale("uz", "UZ")).format(due)
    return when {
        order.pickup -> "Mijoz kassada $amount so‘m to‘laydi"
        order.selfDelivery -> "Mijozdan $amount so‘m naqd oling"
        order.isCourier -> "DS kuryer olib ketayotganda restoranga $amount so‘m to‘laydi"
        else -> "Haydovchi restoranga $amount so‘m to‘laydi"
    }
}

@Composable
fun CashDueLine(order: Order, modifier: Modifier = Modifier) {
    val text = cashDueText(order) ?: return
    Text(text, modifier = modifier.padding(top = 6.dp), style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.SemiBold, color = BrandDark)
}

/** The one-line, human reason an order needs attention (most important first). Shared by the list and the detail screen. */
fun attentionLine(codes: List<String>): String? = codes.firstNotNullOfOrNull { ATTENTION_TEXT[it] }
val ATTENTION_TEXT: Map<String, String> = mapOf(
    "VERIFY_PAYMENT" to "To‘lov hali tasdiqlanmadi. Tekshirib tasdiqlang.",
    "CANCELLATION_REQUESTED" to "Mijoz bekor qilmoqchi. Qaror kerak.",
    "AUTO_START_FAILED" to "Tayyorlash boshlanmadi. Qo‘lda boshlang.",
    "MENU_PROBLEM" to "Menyudagi taom mavjud emas.",
    "PRICE_CHANGED" to "Narx o‘zgargan. Buyurtmani rad eting.",
    "TAXI_NEEDS_HELP" to "Taksi muammosi. Administrator hal qiladi."
)

fun taxiStageText(stage: TaxiStage): String = when (stage) {
    TaxiStage.SCHEDULED -> "kutilmoqda"
    TaxiStage.REQUESTED -> "chaqirildi"
    TaxiStage.ACCEPTED -> "qabul qilindi"
    TaxiStage.DISPATCHED -> "yo‘lda"
    TaxiStage.DELIVERED -> "yetkazildi"
    TaxiStage.NEEDS_HELP -> "yordam kerak"
    TaxiStage.CANCELLED -> "bekor qilingan"
}

/** One line on the order card: when he comes and the code, as soon as they are known. */
fun courierLine(status: CourierDeliveryStatus, c: com.dsdelivery.restaurant.data.model.CourierInfo?): String {
    val a = c?.arrival
    val start = when {
        a == null -> "Kuryer: ${courierStatusText(status)}"
        a.atDoor -> "Kuryer yetib keldi"
        else -> "Kuryer ${a.minutes} daqiqada keladi"
    }
    return listOfNotNull(start, c?.handoverCode?.let { "kod $it" }, c?.name).joinToString(" • ")
}

fun courierStatusText(status: CourierDeliveryStatus): String = when (status) {
    CourierDeliveryStatus.SEARCHING, CourierDeliveryStatus.OFFERED -> "qidirilmoqda"
    CourierDeliveryStatus.ASSIGNED -> "tayinlandi"
    CourierDeliveryStatus.PICKED_UP -> "yo‘lda"
    CourierDeliveryStatus.DELIVERED -> "yetkazildi"
    CourierDeliveryStatus.NO_SHOW -> "mijoz olmadi"
    CourierDeliveryStatus.CANCELLED -> "bekor qilindi"
    CourierDeliveryStatus.FALLBACK_TAXI -> "taksiga o‘tdi"
    CourierDeliveryStatus.LOST -> "kuryer yo‘qoldi"
}

/** "Mijoz piyoda olib borishga rozi" / "O'zimiz yetkazamiz", with the address the restaurant would walk to. */
@Composable
fun WalkLine(order: Order, modifier: Modifier = Modifier) {
    if (!order.walkOk) return
    Surface(shape = RoundedCornerShape(8.dp), color = BrandMint.copy(alpha = 0.25f), modifier = modifier) {
        Column(modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(imageVector = Icons.AutoMirrored.Filled.DirectionsWalk, contentDescription = null, tint = BrandDark, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.width(6.dp))
                Text(
                    text = if (order.selfDelivery) "O‘zimiz yetkazamiz" else "Mijoz piyoda olib borishga rozi",
                    style = MaterialTheme.typography.bodySmall, color = BrandDark, fontWeight = FontWeight.SemiBold
                )
            }
            order.addressText?.takeIf { it.isNotBlank() }?.let {
                Text(it, style = MaterialTheme.typography.bodySmall, color = BrandDark, modifier = Modifier.padding(top = 2.dp))
            }
        }
    }
}

/** Pickup colours (violet, so it never looks like the green walking box or the taxi row). */
private val PickupBg = Color(0xFFF3E8FF)
private val PickupFg = Color(0xFF6B21A8)

/** "O‘zim olib ketaman": the customer comes to the restaurant for the order; no taxi is called. */
@Composable
fun PickupLine(order: Order, modifier: Modifier = Modifier) {
    if (!order.pickup) return
    Surface(shape = RoundedCornerShape(8.dp), color = PickupBg, modifier = modifier) {
        Row(modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(imageVector = Icons.Default.ShoppingBag, contentDescription = null, tint = PickupFg, modifier = Modifier.size(16.dp))
            Spacer(modifier = Modifier.width(6.dp))
            Text("Mijoz o‘zi olib ketadi • taksi yo‘q", style = MaterialTheme.typography.bodySmall, color = PickupFg, fontWeight = FontWeight.SemiBold)
        }
    }
}

/**
 * "Tayyor" for an order whose customer allowed walking delivery: the restaurant decides who brings it. Taxi is the default
 * outcome of closing the dialog without choosing: nothing is sent until one of the two buttons is tapped.
 */
@Composable
fun ReadyChoiceDialog(order: Order, onSelf: () -> Unit, onTaxi: () -> Unit, onDismiss: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Buyurtma tayyor", style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold)) },
        text = {
            Column {
                Text("Mijoz uyi yaqin, piyoda olib borsangiz ham bo‘ladi, deb belgilagan. Kim yetkazadi?", style = MaterialTheme.typography.bodyMedium)
                order.addressText?.takeIf { it.isNotBlank() }?.let {
                    Spacer(modifier = Modifier.height(8.dp))
                    Text("Manzil: $it", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
                }
                Spacer(modifier = Modifier.height(6.dp))
                Text("“O‘zimiz yetkazamiz” bosilsa taksi chaqirilmaydi; yetkazgach “Yetkazildi” tugmasini bosasiz.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        },
        confirmButton = {
            Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = onSelf, colors = ButtonDefaults.buttonColors(containerColor = SuccessGreen)) { Text("O‘zimiz yetkazamiz") }
                Button(onClick = onTaxi, colors = ButtonDefaults.buttonColors(containerColor = BrandPrimary)) { Text("Taksi chaqirish") }
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Yopish") } },
        shape = RoundedCornerShape(16.dp)
    )
}

@Composable
fun ActionConfirmDialog(
    title: String,
    message: String,
    confirmText: String = "Tasdiqlash",
    cancelText: String = "Yopish",
    confirmButtonColor: Color = BrandPrimary,
    warningNote: String? = null,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Text(
                text = title,
                style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold)
            )
        },
        text = {
            Column {
                Text(
                    text = message,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
                if (warningNote != null) {
                    Spacer(modifier = Modifier.height(10.dp))
                    Surface(
                        color = WarningOrange.copy(alpha = 0.12f),
                        shape = RoundedCornerShape(8.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(
                                imageVector = Icons.Default.Warning,
                                contentDescription = null,
                                tint = WarningOrange,
                                modifier = Modifier.size(16.dp)
                            )
                            Spacer(modifier = Modifier.width(8.dp))
                            Text(
                                text = warningNote,
                                style = MaterialTheme.typography.bodySmall,
                                fontSize = 13.sp,
                                color = BrandDark
                            )
                        }
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = onConfirm,
                colors = ButtonDefaults.buttonColors(containerColor = confirmButtonColor)
            ) {
                Text(confirmText)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text(cancelText)
            }
        },
        shape = RoundedCornerShape(16.dp)
    )
}
