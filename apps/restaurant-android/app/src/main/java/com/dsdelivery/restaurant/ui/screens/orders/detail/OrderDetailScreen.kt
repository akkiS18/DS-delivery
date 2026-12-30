package com.dsdelivery.restaurant.ui.screens.orders.detail

import androidx.compose.material.icons.filled.Print
import androidx.compose.ui.platform.LocalUriHandler
import com.dsdelivery.restaurant.ui.components.WalkLine
import com.dsdelivery.restaurant.ui.components.PickupLine
import com.dsdelivery.restaurant.ui.components.ReadyChoiceDialog
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.ui.semantics.Role
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material.icons.filled.RadioButtonUnchecked
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Restaurant
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import com.dsdelivery.restaurant.ui.components.BackBar
import com.dsdelivery.restaurant.ui.components.PayTag
import com.dsdelivery.restaurant.ui.theme.Ink
import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalContext
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.foundation.shape.CircleShape
import com.dsdelivery.restaurant.ui.screens.chat.dial
import com.dsdelivery.restaurant.ui.theme.BrandPrimaryDark
import com.dsdelivery.restaurant.ui.screens.chat.ChatTopic
import com.dsdelivery.restaurant.ui.screens.chat.OrderHelpSheet
import kotlinx.coroutines.flow.StateFlow
import com.dsdelivery.restaurant.data.model.CancelReason
import com.dsdelivery.restaurant.data.model.CourierDeliveryStatus
import com.dsdelivery.restaurant.data.model.Order
import com.dsdelivery.restaurant.data.model.RefundRejectReason
import com.dsdelivery.restaurant.data.model.OrderAction
import com.dsdelivery.restaurant.data.model.RejectReason
import com.dsdelivery.restaurant.data.model.TaxiStage
import com.dsdelivery.restaurant.data.model.OrderStatus
import com.dsdelivery.restaurant.ui.components.ATTENTION_TEXT
import com.dsdelivery.restaurant.ui.components.ActionConfirmDialog
import com.dsdelivery.restaurant.ui.components.PaymentPill
import com.dsdelivery.restaurant.ui.components.ShortageButton
import com.dsdelivery.restaurant.ui.components.ShortagePanel
import com.dsdelivery.restaurant.ui.components.ShortageSheet
import com.dsdelivery.restaurant.ui.components.rememberNowElapsed
import com.dsdelivery.restaurant.ui.components.courierStatusText
import com.dsdelivery.restaurant.ui.components.taxiStageText
import androidx.compose.runtime.State
import com.dsdelivery.restaurant.data.model.PaymentStatus
import com.dsdelivery.restaurant.data.model.ageText
import com.dsdelivery.restaurant.data.model.formatClock
import com.dsdelivery.restaurant.ui.components.ErrorView
import com.dsdelivery.restaurant.ui.components.LoadingView
import com.dsdelivery.restaurant.ui.components.OrderStatusBadge
import com.dsdelivery.restaurant.ui.preview.SampleData
import com.dsdelivery.restaurant.ui.theme.WarningText
import com.dsdelivery.restaurant.ui.theme.BrandDark
import com.dsdelivery.restaurant.ui.theme.BrandPrimary
import com.dsdelivery.restaurant.ui.theme.DSRestaurantTheme
import com.dsdelivery.restaurant.ui.theme.ErrorRed
import com.dsdelivery.restaurant.ui.theme.SuccessGreen
import com.dsdelivery.restaurant.ui.theme.WarningOrange
import androidx.compose.runtime.setValue
import java.text.NumberFormat
import java.util.Locale

@Composable
fun OrderDetailScreen(
    viewModel: OrderDetailViewModel,
    onNavigateBack: () -> Unit,
    modifier: Modifier = Modifier,
    supportPhone: StateFlow<String?>? = null,
    /** "Yordam": writes to DS about this order; null hides the button. */
    onHelp: ((orderCode: String, topic: ChatTopic) -> Unit)? = null
) {
    val state by viewModel.uiState.collectAsState()

    // Another device or the taxi operator may have moved the order on while this screen was in the background.
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { viewModel.loadOrder() }

    var help by rememberSaveable { mutableStateOf(false) }
    var shortage by rememberSaveable { mutableStateOf(false) }
    val order = state.order
    if (shortage && order != null) {
        ShortageSheet(order, onAsk = { items, menu -> shortage = false; viewModel.askShortage(items, menu) }, onDismiss = { shortage = false })
    }
    if (help && order != null && onHelp != null) {
        OrderHelpSheet(
            orderNumber = order.orderNumberDisplay,
            // "Taksi kelmayapti" only where a taxi is expected.
            topics = ChatTopic.entries.filter { it != ChatTopic.TAXI_LATE || !order.pickup },
            supportPhone = supportPhone?.collectAsState()?.value,
            // A dish ran out: the customer is asked straight away; a message to DS only where that is no longer possible.
            onTopic = { help = false; if (it == ChatTopic.DISH_OUT && order.canAskShortage) shortage = true else onHelp(order.code, it) },
            onDismiss = { help = false }
        )
    }

    OrderDetailContent(
        state = state,
        callbacks = viewModel,
        onNavigateBack = onNavigateBack,
        modifier = modifier,
        onHelp = if (onHelp != null) ({ help = true }) else null,
        onShortage = { shortage = true }
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OrderDetailContent(
    state: OrderDetailUiState,
    callbacks: OrderDetailCallbacks,
    onNavigateBack: () -> Unit,
    modifier: Modifier = Modifier,
    onHelp: (() -> Unit)? = null,
    onShortage: (() -> Unit)? = null
) {
    val scrollState = rememberScrollState()
    val order = state.order
    val nowElapsed = rememberNowElapsed(periodMs = if (order?.status == OrderStatus.PREPARING) 1000L else 30_000L)
    val snackbarHostState = remember { SnackbarHostState() }

    LaunchedEffect(state.actionMessage) {
        val message = state.actionMessage ?: return@LaunchedEffect
        snackbarHostState.showSnackbar(message)
        callbacks.dismissActionMessage()
    }

    Scaffold(
        topBar = {
            BackBar(if (order != null) "Buyurtma ${order.orderNumberDisplay}" else "Buyurtma", onNavigateBack) {
                if (order != null) PrintReceiptAction(order)
                if (onHelp != null && order != null) TextButton(onClick = onHelp) { Text("Yordam", color = BrandPrimary, fontWeight = FontWeight.Bold) }
            }
        },
        bottomBar = {
            // Sticky and always visible while the order is being cooked, so the kitchen never has to scroll for it.
            if (order != null && OrderAction.MARK_READY in order.allowedActions) {
                StickyReadyBar(text = "Tayyor ${order.orderNumberDisplay}", busy = state.isSubmitting, onClick = { callbacks.showReadyConfirm(true) })
            } else if (order != null && (OrderAction.SELF_DELIVERED in order.allowedActions || OrderAction.PICKED_UP in order.allowedActions)) {
                // Walking delivery / pickup: nobody else can confirm it.
                StickyReadyBar(text = (if (order.pickup) "Mijozga berildi " else "Yetkazildi ") + order.orderNumberDisplay, busy = state.isSubmitting, onClick = { callbacks.showSelfDeliveredConfirm(true) })
            }
        },
        snackbarHost = { SnackbarHost(snackbarHostState) },
        modifier = modifier
    ) { innerPadding ->
        when {
            state.isLoading && order == null -> {
                LoadingView(
                    message = "Yuklanmoqda...",
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(innerPadding)
                )
            }
            order == null -> {
                ErrorView(
                    message = state.errorMessage ?: "Buyurtma yuklanmadi.",
                    onRetry = callbacks::loadOrder,
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(innerPadding)
                )
            }
            else -> {
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(innerPadding)
                        .background(MaterialTheme.colorScheme.background)
                        .verticalScroll(scrollState)
                        .padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(16.dp)
                ) {
                    SummaryCard(order, nowElapsed)
                    order.customerPhone?.takeIf { it.isNotBlank() }?.let { CallCustomerButton(it) }
                    AttentionBanner(order)
                    order.shortage?.let { s ->
                        ShortagePanel(
                            s, order.clock, nowElapsed, onWithdraw = callbacks::withdrawShortage,
                            onSeen = if (s.open || s.seen || OrderAction.SET_PREP_TIME in order.allowedActions && order.needsPrepChoice) null else callbacks::seeShortage, busy = state.isSubmitting
                        )
                    }

                    // Operational actions: only what the server lists in allowedActions.
                    val busy = state.isSubmitting
                    val allowed = order.allowedActions
                    // After the payment: one tap that says the kitchen has seen the order (no preparation time is asked).
                    if (OrderAction.SET_PREP_TIME in allowed && order.needsPrepChoice) {
                        AcknowledgeCard(busy = busy, onConfirm = callbacks::acknowledgeOrder)
                    }
                    if (OrderAction.ACCEPT in allowed || OrderAction.REJECT in allowed) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            if (OrderAction.REJECT in allowed) {
                                OutlinedButton(
                                    onClick = { callbacks.showRejectDialog(true) },
                                    enabled = !busy,
                                    modifier = Modifier.weight(1f).height(48.dp),
                                    shape = RoundedCornerShape(24.dp),
                                    colors = ButtonDefaults.outlinedButtonColors(contentColor = ErrorRed)
                                ) {
                                    Icon(imageVector = Icons.Default.Close, contentDescription = null, modifier = Modifier.size(18.dp))
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text("Rad etish")
                                }
                            }
                            if (OrderAction.ACCEPT in allowed) {
                                ActionButton("Qabul qilish", Icons.Default.Check, !busy, Modifier.weight(1.3f)) { callbacks.showAcceptDialog(true) }
                            }
                        }
                    }
                    if (order.canAskShortage && onShortage != null) ShortageButton(onShortage, !busy)
                    if (OrderAction.VERIFY_PAYMENT in allowed) {
                        ActionButton("To‘lovni tasdiqlash", Icons.Default.Check, !busy, Modifier.fillMaxWidth()) { callbacks.showVerifyDialog(true) }
                    }
                    if (OrderAction.START_PREPARING in allowed) {
                        ActionButton("Tayyorlashni boshlash", Icons.Default.Restaurant, !busy, Modifier.fillMaxWidth()) { callbacks.startPreparing() }
                    }
                    if (OrderAction.REFUND_APPROVE in allowed || OrderAction.REFUND_REJECT in allowed) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            if (OrderAction.REFUND_REJECT in allowed) {
                                OutlinedButton(
                                    onClick = { callbacks.showRefundRejectDialog(true) },
                                    enabled = !busy,
                                    modifier = Modifier.weight(1f).height(48.dp),
                                    shape = RoundedCornerShape(24.dp),
                                    colors = ButtonDefaults.outlinedButtonColors(contentColor = ErrorRed)
                                ) { Text("Rad etish") }
                            }
                            if (OrderAction.REFUND_APPROVE in allowed) {
                                ActionButton("Bekor qilishga rozi", Icons.Default.Check, !busy, Modifier.weight(1.4f)) { callbacks.showRefundApproveDialog(true) }
                            }
                        }
                    }
                    if (busy) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) {
                            CircularProgressIndicator(modifier = Modifier.size(24.dp), strokeWidth = 2.dp, color = BrandPrimary)
                        }
                    }

                    // A shop gathers a long order from the shelves: a tap ticks what is already in the bag. Only a help on this phone, nothing is sent.
                    val gathering = order.status == OrderStatus.PREPARING && order.items.any { it.grams != null }
                    var gathered by rememberSaveable(order.id) { mutableStateOf("") }
                    val inBag = gathered.split(' ').filter { it.isNotEmpty() }.toSet()
                    // Order Items Card: the dishes are what the kitchen reads first, so the card is tinted green and the quantities are big
                    Card(
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(12.dp),
                        colors = CardDefaults.cardColors(containerColor = BrandPrimary.copy(alpha = 0.10f).compositeOver(MaterialTheme.colorScheme.surface))
                    ) {
                        Column(modifier = Modifier.padding(16.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = "Taomlar",
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.SemiBold,
                                    color = MaterialTheme.colorScheme.onSurface
                                )
                                Text(
                                    text = if (gathering) "${inBag.size} / ${order.items.size}" else "${order.itemsCount} ta mahsulot",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }

                            Spacer(modifier = Modifier.height(12.dp))

                            order.items.forEachIndexed { index, item ->
                                val key = index.toString()
                                val done = gathering && key in inBag
                                Row(
                                    modifier = Modifier.fillMaxWidth().then(
                                        if (gathering) Modifier.toggleable(value = done, role = Role.Checkbox) { on -> gathered = (if (on) inBag + key else inBag - key).joinToString(" ") }.heightIn(min = 48.dp) else Modifier
                                    ),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.Top
                                ) {
                                    if (gathering) {
                                        Icon(
                                            if (done) Icons.Default.CheckCircle else Icons.Default.RadioButtonUnchecked, contentDescription = null,
                                            tint = if (done) BrandPrimary else MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 4.dp).size(28.dp)
                                        )
                                        Spacer(modifier = Modifier.width(10.dp))
                                    }
                                    androidx.compose.material3.Surface(shape = RoundedCornerShape(8.dp), color = BrandPrimary) {
                                        Text(
                                            text = item.amount,
                                            style = MaterialTheme.typography.titleLarge,
                                            fontWeight = FontWeight.ExtraBold,
                                            color = androidx.compose.ui.graphics.Color.White,
                                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                                        )
                                    }
                                    Spacer(modifier = Modifier.width(12.dp))
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = item.title,
                                            style = MaterialTheme.typography.titleMedium,
                                            fontWeight = FontWeight.Bold,
                                            color = MaterialTheme.colorScheme.onSurface
                                        )
                                        Text(
                                            text = if (item.grams == null) "${item.quantity} x ${item.formattedUnit}" else if (item.askedSom != null) "${item.formattedSubtotal}lik" else "Tortib beriladi",
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    }
                                    Spacer(modifier = Modifier.width(8.dp))
                                    Text(
                                        text = item.formattedSubtotal,
                                        style = MaterialTheme.typography.titleMedium,
                                        fontWeight = FontWeight.SemiBold,
                                        color = MaterialTheme.colorScheme.onSurface
                                    )
                                }
                                if (index < order.items.size - 1) {
                                    HorizontalDivider(
                                        modifier = Modifier.padding(vertical = 10.dp),
                                        color = MaterialTheme.colorScheme.surfaceVariant
                                    )
                                }
                            }

                            HorizontalDivider(
                                modifier = Modifier.padding(vertical = 12.dp),
                                thickness = 1.5.dp,
                                color = MaterialTheme.colorScheme.surfaceVariant
                            )

                            // The platform's service share is inside the customer's payment: the lines above are the restaurant's own prices.
                            if (order.serviceFeeSom > 0) {
                                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                    Text("Platforma xizmat haqi", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    Text(order.formattedServiceFee, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                Spacer(modifier = Modifier.height(8.dp))
                            }

                            // Total Sum
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = "Jami",
                                    style = MaterialTheme.typography.titleMedium,
                                    fontWeight = FontWeight.Bold,
                                    color = MaterialTheme.colorScheme.onSurface
                                )
                                Text(
                                    text = order.formattedTotal,
                                    style = MaterialTheme.typography.titleLarge,
                                    fontWeight = FontWeight.Bold,
                                    color = BrandPrimary
                                )
                            }
                        }
                    }

                    PaymentEvidenceCard(order)
                    RefundCard(order)

                    if (order.courier != null || order.isCourier) {
                        CourierComingCard(order)
                        CourierProgressCard(order)
                    }

                    TimelineCard(order)

                    CustomerCard(order)

                    // Cancelling a paid order is dangerous: last on the page, apart from the main buttons (audit B7).
                    if (OrderAction.CANCEL_ORDER in allowed) {
                        Spacer(modifier = Modifier.height(8.dp))
                        OutlinedButton(
                            onClick = { callbacks.showCancelDialog(true) },
                            enabled = !busy,
                            modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp),
                            shape = RoundedCornerShape(24.dp),
                            colors = ButtonDefaults.outlinedButtonColors(contentColor = ErrorRed)
                        ) {
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Text("Buyurtmani bekor qilish")
                                Text("Pulni mijozga administrator qaytaradi", style = MaterialTheme.typography.bodySmall)
                            }
                        }
                    }

                    Spacer(modifier = Modifier.height(16.dp))
                }
            }
        }

        // Accept: one yes/no question, no preparation time.
        if (state.showAcceptDialog && order != null) {
            AlertDialog(
                onDismissRequest = { callbacks.showAcceptDialog(false) },
                icon = { Icon(imageVector = Icons.Default.Check, contentDescription = null, tint = BrandPrimary, modifier = Modifier.size(32.dp)) },
                title = { Text("Qabul qilasizmi?", fontWeight = FontWeight.Bold) },
                confirmButton = {
                    Button(onClick = callbacks::confirmAccept, enabled = !state.isSubmitting, colors = ButtonDefaults.buttonColors(containerColor = BrandPrimary)) { Text("Qabul qilish") }
                },
                dismissButton = { TextButton(onClick = { callbacks.showAcceptDialog(false) }) { Text("Yopish") } },
                shape = RoundedCornerShape(16.dp)
            )
        }

        // Reject
        if (state.showRejectDialog) {
            AlertDialog(
                onDismissRequest = { callbacks.showRejectDialog(false) },
                icon = { Icon(imageVector = Icons.Default.Close, contentDescription = null, tint = ErrorRed, modifier = Modifier.size(32.dp)) },
                title = { Text("Rad etish sababi", fontWeight = FontWeight.Bold) },
                text = {
                    Column {
                        Spacer(modifier = Modifier.height(10.dp))
                        RejectReason.entries.forEach { reason ->
                            FilterChip(
                                selected = state.selectedRejectReason == reason,
                                onClick = { callbacks.onRejectReasonSelected(reason) },
                                label = { Text(reason.title) },
                                modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp),
                                colors = FilterChipDefaults.filterChipColors(selectedContainerColor = ErrorRed, selectedLabelColor = Color.White)
                            )
                        }
                    }
                },
                confirmButton = {
                    Button(onClick = callbacks::confirmReject, enabled = !state.isSubmitting, colors = ButtonDefaults.buttonColors(containerColor = ErrorRed)) { Text("Rad etish") }
                },
                dismissButton = { TextButton(onClick = { callbacks.showRejectDialog(false) }) { Text("Yopish") } },
                shape = RoundedCornerShape(16.dp)
            )
        }

        // Payment verification: the restaurant states that it has seen the money in its OWN bank account.
        if (state.showVerifyDialog && order != null) {
            val ev = order.paymentEvidence
            AlertDialog(
                onDismissRequest = { callbacks.showVerifyDialog(false) },
                icon = { Icon(imageVector = Icons.Default.Check, contentDescription = null, tint = BrandPrimary, modifier = Modifier.size(32.dp)) },
                title = { Text("To‘lovni tasdiqlash", fontWeight = FontWeight.Bold) },
                text = {
                    Column(modifier = Modifier.verticalScroll(rememberScrollState())) {
                        Text("${order.orderNumberDisplay} • ${som(ev?.expectedAmountSom ?: order.paymentAmountSom ?: order.totalSom)}", fontWeight = FontWeight.SemiBold)
                        if (ev?.isTest == true || order.isTest) {
                            Text("Sinov to‘lovi: haqiqiy pul emas.", color = WarningText, style = MaterialTheme.typography.bodyMedium)
                        } else {
                            Text("Pul kartangizga tushganini bankda tekshiring.", style = MaterialTheme.typography.bodyMedium)
                        }
                        Spacer(modifier = Modifier.height(8.dp))
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(checked = state.verifyChecked, onCheckedChange = callbacks::onVerifyChecked)
                            Text("Pul tushganini tekshirdim", style = MaterialTheme.typography.bodyLarge)
                        }
                    }
                },
                confirmButton = {
                    Button(
                        onClick = callbacks::confirmVerify,
                        enabled = state.verifyChecked && !state.isSubmitting,
                        colors = ButtonDefaults.buttonColors(containerColor = BrandPrimary)
                    ) { Text("Tasdiqlash") }
                },
                dismissButton = { TextButton(onClick = { callbacks.showVerifyDialog(false) }) { Text("Yopish") } },
                shape = RoundedCornerShape(16.dp)
            )
        }

        // Cancel an already paid order (the administrator then refunds the customer; owner decision 2026-11-22)
        if (state.showCancelDialog) {
            AlertDialog(
                onDismissRequest = { callbacks.showCancelDialog(false) },
                title = { Text("Buyurtmani bekor qilish", fontWeight = FontWeight.Bold) },
                text = {
                    Column {
                        Text("Pulni mijozga administrator qaytaradi. Sabab:", style = MaterialTheme.typography.bodyMedium)
                        Spacer(modifier = Modifier.height(10.dp))
                        CancelReason.entries.forEach { reason ->
                            FilterChip(
                                selected = state.selectedCancelReason == reason,
                                onClick = { callbacks.onCancelReasonSelected(reason) },
                                label = { Text(reason.title) },
                                modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp),
                                colors = FilterChipDefaults.filterChipColors(selectedContainerColor = ErrorRed, selectedLabelColor = Color.White)
                            )
                        }
                    }
                },
                confirmButton = {
                    Button(onClick = callbacks::confirmCancel, enabled = !state.isSubmitting, colors = ButtonDefaults.buttonColors(containerColor = ErrorRed)) { Text("Buyurtmani bekor qilish") }
                },
                dismissButton = { TextButton(onClick = { callbacks.showCancelDialog(false) }) { Text("Yopish") } },
                shape = RoundedCornerShape(16.dp)
            )
        }

        if (state.showRefundApproveDialog) {
            ActionConfirmDialog(
                title = "Bekor qilishga rozimisiz?",
                message = "Pulni mijozga administrator qaytaradi.",
                confirmText = "Rozi",
                onConfirm = callbacks::confirmRefundApprove,
                onDismiss = { callbacks.showRefundApproveDialog(false) }
            )
        }

        if (state.showRefundRejectDialog) {
            AlertDialog(
                onDismissRequest = { callbacks.showRefundRejectDialog(false) },
                title = { Text("Bekor qilishni rad etish", fontWeight = FontWeight.Bold) },
                text = {
                    Column {
                        Text("Sabab:", style = MaterialTheme.typography.bodyMedium)
                        Spacer(modifier = Modifier.height(10.dp))
                        RefundRejectReason.entries.forEach { reason ->
                            FilterChip(
                                selected = state.selectedRefundRejectReason == reason,
                                onClick = { callbacks.onRefundRejectReasonSelected(reason) },
                                label = { Text(reason.title) },
                                modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp),
                                colors = FilterChipDefaults.filterChipColors(selectedContainerColor = ErrorRed, selectedLabelColor = Color.White)
                            )
                        }
                    }
                },
                confirmButton = {
                    Button(onClick = callbacks::confirmRefundReject, enabled = !state.isSubmitting, colors = ButtonDefaults.buttonColors(containerColor = ErrorRed)) { Text("Rad etish") }
                },
                dismissButton = { TextButton(onClick = { callbacks.showRefundRejectDialog(false) }) { Text("Yopish") } },
                shape = RoundedCornerShape(16.dp)
            )
        }

        // Ready: the restaurant itself confirms the food is really ready (never automatic)
        if (state.showReadyConfirm) {
            val ready = state.order
            if (ready?.pickup == true) {
                ActionConfirmDialog(
                    title = "Buyurtma tayyor",
                    message = "Taksi chaqirilmaydi. Mijozga «Buyurtmangiz tayyor, olib keting» xabari boradi.",
                    confirmText = "Tayyor",
                    confirmButtonColor = SuccessGreen,
                    onConfirm = { callbacks.confirmReady(false) },
                    onDismiss = { callbacks.showReadyConfirm(false) }
                )
            } else if (ready?.walkOk == true) {
                // The customer allowed walking delivery: the restaurant chooses who brings it.
                ReadyChoiceDialog(
                    order = ready,
                    onSelf = { callbacks.confirmReady(true) },
                    onTaxi = { callbacks.confirmReady(false) },
                    onDismiss = { callbacks.showReadyConfirm(false) }
                )
            } else if (ready?.isCourier == true) {
                ActionConfirmDialog(
                    title = "Buyurtma tayyor",
                    message = "DS kuryeriga xabar yuboriladi.",
                    confirmText = "Tayyor",
                    confirmButtonColor = SuccessGreen,
                    onConfirm = { callbacks.confirmReady(false) },
                    onDismiss = { callbacks.showReadyConfirm(false) }
                )
            } else {
                ActionConfirmDialog(
                    title = "Buyurtma tayyor",
                    message = "Taksi operatoriga xabar yuboriladi.",
                    confirmText = "Tayyor",
                    confirmButtonColor = SuccessGreen,
                    onConfirm = { callbacks.confirmReady(false) },
                    onDismiss = { callbacks.showReadyConfirm(false) }
                )
            }
        }
        if (state.showSelfDeliveredConfirm) {
            val handOver = state.order?.pickup == true
            ActionConfirmDialog(
                title = if (handOver) "Mijozga berildimi?" else "Yetkazildimi?",
                message = if (handOver) "Buyurtmani mijozga berganingizni tasdiqlaysiz. Buyurtma yakunlanadi, bu qaytarilmaydi."
                    else "Buyurtma mijozga yetkazilganini tasdiqlaysiz. Bu qaytarilmaydi.",
                confirmText = if (handOver) "Mijozga berildi" else "Yetkazildi",
                confirmButtonColor = SuccessGreen,
                onConfirm = callbacks::confirmSelfDelivered,
                onDismiss = { callbacks.showSelfDeliveredConfirm(false) }
            )
        }

        // Action failure dialog (server message, e.g. the order was already changed from another device)
        if (state.actionNoticeText != null) {
            AlertDialog(
                onDismissRequest = callbacks::dismissActionNotice,
                icon = { Icon(imageVector = Icons.Default.Info, contentDescription = null, tint = BrandPrimary, modifier = Modifier.size(36.dp)) },
                title = { Text("Bajarilmadi", fontWeight = FontWeight.Bold) },
                text = { Text(text = state.actionNoticeText ?: "", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurface) },
                confirmButton = {
                    Button(onClick = callbacks::dismissActionNotice, colors = ButtonDefaults.buttonColors(containerColor = BrandPrimary)) { Text("Yaxshi") }
                },
                shape = RoundedCornerShape(16.dp)
            )
        }
    }
}

private val ATTENTION_FULL = ATTENTION_TEXT

/** A paid order the kitchen has not seen yet: ONE tap, no question. (It used to ask "ready in N minutes"; nobody is told a time any more.) */
@Composable
private fun AcknowledgeCard(busy: Boolean, onConfirm: () -> Unit) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(12.dp),
        colors = CardDefaults.cardColors(containerColor = WarningOrange.copy(alpha = 0.10f))
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text("To‘lov qabul qilindi. Buyurtmani qabul qiling — shundan keyin mijoz uni bekor qila olmaydi. Tayyorlashni boshlang.", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
            Spacer(modifier = Modifier.height(10.dp))
            Button(
                onClick = onConfirm,
                enabled = !busy,
                shape = RoundedCornerShape(24.dp),
                colors = ButtonDefaults.buttonColors(containerColor = BrandPrimary),
                modifier = Modifier.fillMaxWidth().height(52.dp)
            ) {
                Text("Qabul qildim", fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleMedium)
            }
        }
    }
}

/** Everything the kitchen needs first: number, age, status, payment, total and the preparation clock. */
@Composable
private fun SummaryCard(order: Order, nowElapsed: State<Long>) {
    val cooking = order.status == OrderStatus.PREPARING
    Card(modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(18.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface), elevation = CardDefaults.cardElevation(defaultElevation = 0.dp)) {
        Column(modifier = Modifier.padding(16.dp)) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.Top) {
                Column {
                    Text(order.orderNumberDisplay, style = MaterialTheme.typography.displaySmall, fontWeight = FontWeight.ExtraBold)
                    Text(
                        listOfNotNull(order.createdAtMillis?.let { "Berilgan: ${formatClock(it)}" }, ageText(order.createdAtMillis, order.clock, nowElapsed.value)).joinToString(" • "),
                        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                OrderStatusBadge(status = order.status)
            }
            Spacer(modifier = Modifier.height(10.dp))
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    PayTag(cash = order.paymentMethod == "CASH")
                    PaymentPill(order)
                }
                Text(order.formattedTotal, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold, color = BrandPrimary)
            }
            if (order.walkOk && !ended(order)) {
                WalkLine(order, modifier = Modifier.padding(top = 8.dp))
            }
            if (order.pickup && !ended(order)) {
                PickupLine(order, modifier = Modifier.padding(top = 8.dp))
            }
            if (order.paymentMethod == "CASH") {
                Text(
                    if (order.pickup) "Naqd to‘lov: mijoz olib ketayotganda kassaga ${som(order.cashDueSom ?: order.totalSom)} to‘laydi."
                    else if (order.selfDelivery) "Naqd to‘lov: yetkazganingizda mijozdan ${som(order.cashDueSom ?: order.totalSom)} oling."
                    else if (order.isCourier) "Naqd to‘lov: DS kuryer olib ketayotganda restoranga ${som(order.cashDueSom ?: order.totalSom)} to‘laydi."
                    else if (order.paymentStatus == PaymentStatus.CASH_PENDING) "Naqd to‘lov: buyurtmani qabul qilsangiz, taksi haydovchisi restoranga ${som(order.cashDueSom ?: order.totalSom)} to‘laydi va mijozdan oladi."
                    else "Naqd to‘lov: taksi haydovchisi olib ketayotganda restoranga ${som(order.cashDueSom ?: order.totalSom)} to‘laydi.",
                    style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold, color = BrandDark, modifier = Modifier.padding(top = 6.dp)
                )
            }
            Text("${order.itemsCount} ta mahsulot", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 4.dp))
            if (order.isTest) {
                Text("Sinov buyurtmasi", style = MaterialTheme.typography.bodySmall, color = ErrorRed, modifier = Modifier.padding(top = 4.dp))
            }
            if (!order.rejectReason.isNullOrBlank()) {
                Text("Rad etish sababi: ${RejectReason.entries.firstOrNull { it.code == order.rejectReason }?.title ?: order.rejectReason}", style = MaterialTheme.typography.bodySmall, color = ErrorRed, modifier = Modifier.padding(top = 4.dp))
            }
            // Ready: the time it was marked. (No preparation time or countdown is shown any more.)
            if (order.status == OrderStatus.READY || order.status == OrderStatus.COMPLETED) {
                HorizontalDivider(modifier = Modifier.padding(vertical = 10.dp), color = MaterialTheme.colorScheme.surfaceVariant)
                Text(
                    "Tayyor" + (order.readyAtMillis?.let { " • ${formatClock(it)}" } ?: ""),
                    style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, color = SuccessGreen
                )
            }
        }
    }
}

private enum class StepState { DONE, CURRENT, PENDING, FAILED }
private data class Step(val title: String, val state: StepState, val note: String? = null)

/** A short, linear picture of where the order is: placed -> paid -> cooking -> ready -> taxi -> delivered. */
@Composable
private fun TimelineCard(order: Order) {
    val s = order.status
    val ended = s in setOf(OrderStatus.RESTAURANT_REJECTED, OrderStatus.RESTAURANT_EXPIRED, OrderStatus.PAYMENT_EXPIRED, OrderStatus.CUSTOMER_CANCELLED, OrderStatus.CANCELLED, OrderStatus.FAILED)
    val paid = order.paymentStatus == PaymentStatus.CONFIRMED_MANUAL
    val cookedOrLater = s in setOf(OrderStatus.PREPARING, OrderStatus.READY, OrderStatus.COMPLETED, OrderStatus.TAXI_REQUESTED, OrderStatus.DRIVER_ASSIGNED, OrderStatus.DELIVERY_ASSUMED)
    val readyOrLater = s in setOf(OrderStatus.READY, OrderStatus.COMPLETED, OrderStatus.TAXI_REQUESTED, OrderStatus.DRIVER_ASSIGNED, OrderStatus.DELIVERY_ASSUMED) || order.readyAtMillis != null
    val steps = buildList {
        add(Step("Buyurtma berildi", StepState.DONE, order.createdAtMillis?.let { formatClock(it) }))
        add(
            when {
                ended && !paid -> Step("To‘lov", StepState.FAILED, order.paymentStatus?.title)
                paid || cookedOrLater -> Step("To‘langan", StepState.DONE, order.verifiedAtMillis?.let { formatClock(it) })
                order.paymentStatus == PaymentStatus.MATCHED_UNVERIFIED -> Step("To‘lov keldi", StepState.CURRENT, "tasdiqlanmoqda")
                else -> Step("To‘lov", StepState.CURRENT, order.paymentStatus?.title ?: "kutilmoqda")
            }
        )
        if (!ended || cookedOrLater) {
            add(Step("Tayyorlanmoqda", when { readyOrLater -> StepState.DONE; s == OrderStatus.PREPARING -> StepState.CURRENT; else -> StepState.PENDING }, order.prep?.startedAtMillis?.let { formatClock(it) }))
            add(Step("Tayyor", if (readyOrLater) StepState.DONE else StepState.PENDING, order.readyAtMillis?.let { formatClock(it) }))
            val stage = order.taxiStage
            if (order.pickup) {
                add(Step("Mijoz olib ketadi", when { s == OrderStatus.COMPLETED -> StepState.DONE; s == OrderStatus.READY -> StepState.CURRENT; else -> StepState.PENDING }, if (s == OrderStatus.READY) "bergach “Mijozga berildi” bosiladi" else "taksi chaqirilmaydi"))
            } else if (order.selfDelivery) {
                add(Step("Restoran yetkazadi", when { s == OrderStatus.COMPLETED -> StepState.DONE; s == OrderStatus.READY -> StepState.CURRENT; else -> StepState.PENDING }, if (s == OrderStatus.READY) "yetkazgach “Yetkazildi” bosiladi" else null))
            } else if (order.courier != null || order.isCourier) {
                val c = order.courier
                val cState = when (c?.status) {
                    CourierDeliveryStatus.PICKED_UP, CourierDeliveryStatus.DELIVERED -> StepState.DONE
                    CourierDeliveryStatus.SEARCHING, CourierDeliveryStatus.OFFERED, CourierDeliveryStatus.ASSIGNED, null -> StepState.CURRENT
                    CourierDeliveryStatus.NO_SHOW, CourierDeliveryStatus.CANCELLED, CourierDeliveryStatus.LOST -> StepState.FAILED
                    CourierDeliveryStatus.FALLBACK_TAXI -> StepState.CURRENT
                }
                val cNote = listOfNotNull(c?.status?.let { courierStatusText(it) } ?: "qidirilmoqda", c?.name).joinToString(" • ")
                add(Step("DS kuryer", cState, cNote))
            } else add(
                Step(
                    "Taksi",
                    when (stage) {
                        TaxiStage.DISPATCHED, TaxiStage.DELIVERED -> StepState.DONE
                        TaxiStage.REQUESTED, TaxiStage.ACCEPTED, TaxiStage.SCHEDULED -> StepState.CURRENT
                        TaxiStage.NEEDS_HELP, TaxiStage.CANCELLED -> StepState.FAILED
                        null -> StepState.PENDING
                    },
                    stage?.let { taxiStageText(it) } ?: if (order.walkOk) "taksi yoki piyoda: “Tayyor” bosilganda tanlanadi" else "o‘zi chaqiriladi"
                )
            )
            add(Step(if (order.pickup) "Mijozga berildi" else "Yetkazildi", if (s == OrderStatus.COMPLETED) StepState.DONE else StepState.PENDING, null))
        }
        if (ended) add(Step(s.title, StepState.FAILED, null))
    }
    Card(modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text("Holati", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
            Spacer(modifier = Modifier.height(8.dp))
            steps.forEach { step ->
                val color = when (step.state) {
                    StepState.DONE -> SuccessGreen
                    StepState.CURRENT -> BrandPrimary
                    StepState.FAILED -> ErrorRed
                    StepState.PENDING -> MaterialTheme.colorScheme.outline
                }
                Row(modifier = Modifier.padding(vertical = 4.dp), verticalAlignment = Alignment.Top) {
                    Box(modifier = Modifier.padding(top = 3.dp).size(14.dp), contentAlignment = Alignment.Center) {
                        when (step.state) {
                            StepState.DONE -> Icon(Icons.Default.Check, contentDescription = null, tint = color, modifier = Modifier.size(14.dp))
                            StepState.FAILED -> Icon(Icons.Default.Close, contentDescription = null, tint = color, modifier = Modifier.size(14.dp))
                            StepState.CURRENT -> Box(modifier = Modifier.size(10.dp).background(color, RoundedCornerShape(5.dp)))
                            StepState.PENDING -> Box(modifier = Modifier.size(8.dp).background(color.copy(alpha = 0.5f), RoundedCornerShape(4.dp)))
                        }
                    }
                    Spacer(modifier = Modifier.width(10.dp))
                    Column {
                        Text(step.title, style = MaterialTheme.typography.bodyMedium, fontWeight = if (step.state == StepState.CURRENT || step.state == StepState.FAILED) FontWeight.Bold else FontWeight.Normal, color = if (step.state == StepState.PENDING) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface)
                        step.note?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = if (step.state == StepState.FAILED) ErrorRed else MaterialTheme.colorScheme.onSurfaceVariant) }
                    }
                }
            }
        }
    }
}

/** Right under the summary, the same place in every order: one tap opens the phone with the number typed in. */
@Composable
private fun CallCustomerButton(phone: String) {
    val context = LocalContext.current
    Button(
        onClick = { context.dial(phone) }, shape = CircleShape, colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFD7F0E3), contentColor = BrandPrimaryDark),
        modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp)
    ) {
        Icon(Icons.Default.Phone, contentDescription = null, modifier = Modifier.size(22.dp))
        Spacer(modifier = Modifier.width(10.dp))
        Text("Mijozga qo‘ng‘iroq", fontSize = 17.sp, fontWeight = FontWeight.Bold)
    }
}

@Composable
private fun CustomerCard(order: Order) {
    Card(modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text("Mijoz", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
            Spacer(modifier = Modifier.height(10.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Default.Person, contentDescription = null, tint = BrandPrimary, modifier = Modifier.size(18.dp))
                Spacer(modifier = Modifier.width(8.dp))
                Text(order.customerName ?: "Telegram mijoz", style = MaterialTheme.typography.bodyMedium)
            }
            Spacer(modifier = Modifier.height(6.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Default.Phone, contentDescription = null, tint = BrandPrimary, modifier = Modifier.size(18.dp))
                Spacer(modifier = Modifier.width(8.dp))
                Text(order.customerPhone ?: "Telefon raqami kiritilmagan", style = MaterialTheme.typography.bodyMedium)
            }
            Spacer(modifier = Modifier.height(6.dp))
            Row(verticalAlignment = Alignment.Top) {
                Icon(Icons.Default.LocationOn, contentDescription = null, tint = BrandPrimary, modifier = Modifier.size(18.dp))
                Spacer(modifier = Modifier.width(8.dp))
                Text(order.addressText ?: "Manzil ko‘rsatilmagan", style = MaterialTheme.typography.bodyMedium)
            }
            // Walking delivery only: the customer's map point, so the restaurant can judge the distance and walk there.
            order.mapUrl?.let { url ->
                val uriHandler = LocalUriHandler.current
                TextButton(onClick = { runCatching { uriHandler.openUri(url) } }) { Text("Xaritada ochish") }
            }
        }
    }
}

/** Large, full-width, pinned to the bottom. While a request is in flight it is disabled and shows progress (no double submit). */
@Composable
private fun StickyReadyBar(text: String, busy: Boolean, onClick: () -> Unit) {
    Surface(color = MaterialTheme.colorScheme.surface, shadowElevation = 12.dp) {
        Column(modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp)) {
            Button(
                onClick = onClick,
                enabled = !busy,
                modifier = Modifier.fillMaxWidth().height(60.dp),
                shape = RoundedCornerShape(18.dp),
                colors = ButtonDefaults.buttonColors(containerColor = SuccessGreen)
            ) {
                if (busy) {
                    CircularProgressIndicator(modifier = Modifier.size(24.dp), strokeWidth = 2.dp, color = Color.White)
                } else {
                    Icon(imageVector = Icons.Default.Check, contentDescription = null, modifier = Modifier.size(24.dp))
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(text, fontSize = 20.sp, fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

private fun ended(order: Order): Boolean = order.status in setOf(
    OrderStatus.RESTAURANT_REJECTED, OrderStatus.RESTAURANT_EXPIRED, OrderStatus.PAYMENT_EXPIRED,
    OrderStatus.CUSTOMER_CANCELLED, OrderStatus.CANCELLED, OrderStatus.FAILED, OrderStatus.COMPLETED
)

private fun som(amount: Int): String = "${NumberFormat.getNumberInstance(Locale("uz", "UZ")).format(amount)} so‘m"

@Composable
private fun ActionButton(
    text: String,
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    enabled: Boolean,
    modifier: Modifier = Modifier,
    color: Color = BrandPrimary,
    onClick: () -> Unit
) {
    Button(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.height(48.dp),
        shape = RoundedCornerShape(24.dp),
        colors = ButtonDefaults.buttonColors(containerColor = color)
    ) {
        Icon(imageVector = icon, contentDescription = null, modifier = Modifier.size(18.dp))
        Spacer(modifier = Modifier.width(6.dp))
        Text(text, fontSize = 13.sp)
    }
}

/** Orders that automation cannot or must not decide are called out here instead of being hidden in a status. */
@Composable
private fun AttentionBanner(order: Order) {
    val lines = order.attention.mapNotNull { ATTENTION_TEXT[it] }
    if (lines.isEmpty()) return
    Surface(color = WarningOrange.copy(alpha = 0.14f), shape = RoundedCornerShape(24.dp), modifier = Modifier.fillMaxWidth()) {
        Row(modifier = Modifier.padding(12.dp), verticalAlignment = Alignment.Top) {
            Icon(imageVector = Icons.Default.Warning, contentDescription = null, tint = WarningOrange, modifier = Modifier.size(18.dp))
            Spacer(modifier = Modifier.width(8.dp))
            Column {
                lines.forEach { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurface) }
            }
        }
    }
}

@Composable
private fun PaymentEvidenceCard(order: Order) {
    val ev = order.paymentEvidence ?: return
    if (ev.status != "MATCHED_UNVERIFIED" && ev.status != "CONFIRMED_MANUAL") return
    Card(modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text("To‘lov", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurface)
            Spacer(modifier = Modifier.height(8.dp))
            Text(som(ev.expectedAmountSom) + (ev.cardLast4?.let { " • karta ***$it" } ?: ""), style = MaterialTheme.typography.bodyLarge)
            ev.matchedAt?.let { Text("Pul keldi: $it", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
            ev.verifiedAt?.let { Text("Tasdiqlandi: $it", style = MaterialTheme.typography.bodyMedium, color = SuccessGreen) }
        }
    }
}

@Composable
private fun RefundCard(order: Order) {
    val r = order.refund ?: return
    Card(modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text("Bekor qilish so‘rovi", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
            Spacer(modifier = Modifier.height(6.dp))
            val statusText = when (r.status) {
                "REQUESTED" -> "Mijoz bekor qilmoqchi. Qaror kerak."
                "APPROVED" -> "Rozi bo‘ldingiz. Pulni mijozga administrator qaytaradi."
                "SENT" -> "Administrator pulni qaytardi. Mijoz tasdig‘i kutilmoqda."
                "DISPUTED" -> "Mijoz pul kelmadi, deydi. Administrator tekshiradi."
                "CONFIRMED" -> "Qaytarish tasdiqlandi."
                "REJECTED" -> "Rad etilgan"
                else -> r.status
            }
            Text(statusText, style = MaterialTheme.typography.bodyMedium)
            Text("To‘langan: ${som(r.paidAmountSom)}" + (r.approvedAmountSom?.let { " • qaytariladi: ${som(it)}" } ?: ""), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (r.hasReceipt) Text("Chek yuklangan", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            else r.bankReference?.let { Text("Chek raqami: $it", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        }
    }
}

/** Prints the receipt (again); shown only on the phone that has a printer. */
@Composable
private fun PrintReceiptAction(order: Order) {
    if (!androidx.compose.ui.platform.LocalInspectionMode.current) {
        val printer = (androidx.compose.ui.platform.LocalContext.current.applicationContext as com.dsdelivery.restaurant.RestaurantApp).printer
        val settings by printer.settings.collectAsState()
        val cooked = order.status in setOf(OrderStatus.PREPARING, OrderStatus.READY)
        if (settings.address != null && cooked) IconButton(onClick = { printer.printOrder(order) }) { Icon(androidx.compose.material.icons.Icons.Filled.Print, contentDescription = "Chek chiqarish", tint = Ink) }
    }
}

/** The courier is on his way here: when he comes, how to call him, and the code he types when he takes the food. */
@Composable
private fun CourierComingCard(order: Order) {
    val c = order.courier
    if (c == null || c.status != CourierDeliveryStatus.ASSIGNED) return
    val context = androidx.compose.ui.platform.LocalContext.current
    Card(modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(listOfNotNull(c.name, "DS kuryer").joinToString(" • "), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    Text(if (c.arrival?.atDoor == true) "Restoran yonida" else "Restoranga kelyapti", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                c.phone?.takeIf { it.isNotBlank() }?.let { phone ->
                    androidx.compose.material3.FilledIconButton(
                        onClick = { runCatching { context.startActivity(android.content.Intent(android.content.Intent.ACTION_DIAL, android.net.Uri.parse("tel:$phone"))) } },
                        colors = androidx.compose.material3.IconButtonDefaults.filledIconButtonColors(containerColor = BrandPrimary, contentColor = Color.White),
                        modifier = Modifier.size(48.dp)
                    ) { Icon(Icons.Default.Phone, contentDescription = "Kuryerga qo‘ng‘iroq") }
                }
            }
            val a = c.arrival
            if (a == null) {
                Text("Kuryer qayerdaligi hozir ko‘rinmayapti. Kerak bo‘lsa qo‘ng‘iroq qiling.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            } else {
                Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(if (a.atDoor) "Yetib keldi" else "${a.minutes} daqiqa", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold, color = BrandPrimary)
                    if (!a.atDoor) Text(a.distanceText, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(bottom = 4.dp))
                }
                a.progress?.let { p ->
                    androidx.compose.material3.LinearProgressIndicator(progress = { p.coerceIn(0f, 1f) }, modifier = Modifier.fillMaxWidth().height(6.dp), color = BrandPrimary, trackColor = MaterialTheme.colorScheme.surfaceVariant)
                }
            }
        }
    }
    val code = c.handoverCode ?: return
    Card(modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Topshirish kodi", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally), modifier = Modifier.fillMaxWidth()) {
                code.forEach { digit ->
                    Box(modifier = Modifier.background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(12.dp)).padding(horizontal = 22.dp, vertical = 12.dp), contentAlignment = Alignment.Center) {
                        Text(digit.toString(), style = MaterialTheme.typography.displaySmall, fontWeight = FontWeight.Bold, color = BrandPrimary)
                    }
                }
            }
            Text("Paketni berayotganda shu kodni kuryerga ayting. U kodni o‘z ilovasiga yozadi va “Taomni oldi” deb belgilanadi.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun CourierProgressCard(order: Order) {
    val c = order.courier
    val st = c?.status ?: CourierDeliveryStatus.SEARCHING
    val assignedDone = c?.assignedAt != null || st in setOf(CourierDeliveryStatus.ASSIGNED, CourierDeliveryStatus.PICKED_UP, CourierDeliveryStatus.DELIVERED)
    val pickedDone = c?.pickedUpAt != null || st in setOf(CourierDeliveryStatus.PICKED_UP, CourierDeliveryStatus.DELIVERED)
    val deliveredDone = c?.deliveredAt != null || st == CourierDeliveryStatus.DELIVERED
    val steps = listOf(
        Triple("Kuryer qidirilmoqda", true, courierStatusText(st)),
        Triple("Kuryer tayinlandi", assignedDone, c?.name),
        Triple("Taomni oldi", pickedDone, null),
        Triple("Yetkazildi", deliveredDone, null)
    )
    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(12.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(
                text = "DS kuryer" + (c?.name?.let { " • $it" } ?: ""),
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.SemiBold,
                color = MaterialTheme.colorScheme.onSurface
            )
            if (!c?.phone.isNullOrBlank()) {
                Spacer(modifier = Modifier.height(6.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(imageVector = Icons.Default.Phone, contentDescription = null, tint = BrandPrimary, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(text = c!!.phone!!, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold, color = BrandPrimary)
                }
            }
            Spacer(modifier = Modifier.height(10.dp))
            steps.forEach { (title, done, note) ->
                Row(verticalAlignment = Alignment.Top, modifier = Modifier.padding(vertical = 3.dp)) {
                    if (done) {
                        Icon(imageVector = Icons.Default.Check, contentDescription = null, tint = SuccessGreen, modifier = Modifier.size(18.dp))
                    } else {
                        Box(modifier = Modifier.size(18.dp), contentAlignment = Alignment.Center) {
                            Box(modifier = Modifier.size(8.dp).background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(4.dp)))
                        }
                    }
                    Spacer(modifier = Modifier.width(8.dp))
                    Column {
                        Text(
                            text = title,
                            style = MaterialTheme.typography.bodyMedium,
                            fontWeight = if (done) FontWeight.SemiBold else FontWeight.Normal,
                            color = if (done) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        if (!note.isNullOrBlank()) {
                            Text(text = note, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }
        }
    }
}

/**
 * Real taxi progress from the backend: requested -> operator accepted -> taxi dispatched -> delivery completed.
 * Only the operator-confirmed last step means delivery; "needs help" is shown separately and never hides what was reached.
 */
@Composable
private fun TaxiProgressCard(order: Order) {
    val stage = order.taxiStage ?: return
    val reachedRequested = stage != TaxiStage.SCHEDULED
    val reachedAccepted = order.taxiAcceptedAt != null || stage == TaxiStage.ACCEPTED || stage == TaxiStage.DISPATCHED || stage == TaxiStage.DELIVERED
    val reachedDispatched = order.taxiDispatchedAt != null || stage == TaxiStage.DISPATCHED || stage == TaxiStage.DELIVERED
    val reachedDelivered = order.taxiDeliveredAt != null || stage == TaxiStage.DELIVERED
    val steps = listOf(
        Triple("Taksi so‘raldi", reachedRequested, if (stage == TaxiStage.SCHEDULED) "“Tayyor” bosilgach avtomatik yuboriladi" else null),
        Triple("Operator qabul qildi", reachedAccepted, null),
        Triple("Taksi yuborildi", reachedDispatched, null),
        Triple("Yetkazish tugallandi", reachedDelivered, if (reachedDelivered) "Taksi operatori tasdiqladi" else null)
    )
    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(12.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(
                text = "Taksi holati" + (order.taxiCompanyName?.let { " • $it" } ?: ""),
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.SemiBold,
                color = MaterialTheme.colorScheme.onSurface
            )
            Spacer(modifier = Modifier.height(10.dp))
            steps.forEach { (title, done, note) ->
                Row(verticalAlignment = Alignment.Top, modifier = Modifier.padding(vertical = 3.dp)) {
                    if (done) {
                        Icon(imageVector = Icons.Default.Check, contentDescription = null, tint = SuccessGreen, modifier = Modifier.size(18.dp))
                    } else {
                        Box(modifier = Modifier.size(18.dp), contentAlignment = Alignment.Center) {
                            Box(modifier = Modifier.size(8.dp).background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(4.dp)))
                        }
                    }
                    Spacer(modifier = Modifier.width(8.dp))
                    Column {
                        Text(
                            text = title,
                            style = MaterialTheme.typography.bodyMedium,
                            fontWeight = if (done) FontWeight.SemiBold else FontWeight.Normal,
                            color = if (done) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        if (note != null) {
                            Text(text = note, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }
            if (stage == TaxiStage.NEEDS_HELP) {
                Spacer(modifier = Modifier.height(8.dp))
                Surface(color = ErrorRed.copy(alpha = 0.1f), shape = RoundedCornerShape(8.dp), modifier = Modifier.fillMaxWidth()) {
                    Text(
                        text = "Taksi bo‘yicha yordam kerak: operator javob bermadi, rad etdi yoki holat noaniq. DS Delivery administratori taksi bosqichini ko‘rib chiqadi; restoran taksi chaqirishi shart emas.",
                        style = MaterialTheme.typography.bodySmall,
                        color = ErrorRed,
                        modifier = Modifier.padding(8.dp)
                    )
                }
            }
        }
    }
}

@Preview(showBackground = true)
@Composable
private fun OrderDetailScreenPreview() {
    DSRestaurantTheme {
        OrderDetailContent(
            state = OrderDetailUiState(
                orderId = "order_1042",
                order = SampleData.sampleOrders.first()
            ),
            callbacks = object : OrderDetailCallbacks {},
            onNavigateBack = {}
        )
    }
}
