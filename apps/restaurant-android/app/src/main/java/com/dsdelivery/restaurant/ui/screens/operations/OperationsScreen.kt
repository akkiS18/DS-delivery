package com.dsdelivery.restaurant.ui.screens.operations

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import java.time.ZoneId
import java.time.ZonedDateTime
import java.util.Locale
import androidx.compose.foundation.layout.Box
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Surface
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.sp
import com.dsdelivery.restaurant.ui.screens.main.SettingsPage
import androidx.compose.material.icons.filled.EventBusy
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.NotificationsOff
import androidx.compose.material.icons.filled.PowerSettingsNew
import androidx.compose.material.icons.filled.Print
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.ShoppingBag
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.outlined.AccountBalanceWallet
import androidx.compose.material.icons.outlined.EventSeat
import com.dsdelivery.restaurant.ui.components.Avatar
import com.dsdelivery.restaurant.ui.components.BackBar
import com.dsdelivery.restaurant.ui.components.CountBadge
import com.dsdelivery.restaurant.ui.components.DsSwitch
import com.dsdelivery.restaurant.ui.components.HeaderIcon
import com.dsdelivery.restaurant.ui.components.RowGroup
import com.dsdelivery.restaurant.ui.components.SettingRow
import com.dsdelivery.restaurant.ui.components.StatusBarTint
import com.dsdelivery.restaurant.ui.theme.BrandPrimaryDark
import com.dsdelivery.restaurant.ui.theme.CanvasGrey
import com.dsdelivery.restaurant.ui.theme.DividerLine
import com.dsdelivery.restaurant.ui.theme.Ink
import com.dsdelivery.restaurant.ui.theme.SwitchOff
import com.dsdelivery.restaurant.ui.theme.TextSecondary
import com.dsdelivery.restaurant.ui.theme.WarningBg
import com.dsdelivery.restaurant.BuildConfig
import com.dsdelivery.restaurant.data.model.PayeeCard
import com.dsdelivery.restaurant.data.model.PauseChoice
import com.dsdelivery.restaurant.data.model.WorkingDay
import com.dsdelivery.restaurant.ui.components.PauseSheet
import com.dsdelivery.restaurant.ui.screens.manager.LocalManagerCode
import com.dsdelivery.restaurant.ui.screens.manager.ManagerArea
import com.dsdelivery.restaurant.ui.screens.manager.run
import com.dsdelivery.restaurant.ui.components.ActionConfirmDialog
import com.dsdelivery.restaurant.ui.components.PullRefresh
import com.dsdelivery.restaurant.ui.components.ServerConfigDialog
import com.dsdelivery.restaurant.ui.theme.WarningText
import com.dsdelivery.restaurant.ui.theme.BrandPrimary
import com.dsdelivery.restaurant.ui.theme.DSRestaurantTheme
import com.dsdelivery.restaurant.ui.theme.ErrorRed

@Composable
fun OperationsScreen(
    viewModel: OperationsViewModel,
    /** HOURS or BELL; null = the settings list. */
    page: SettingsPage?,
    onOpenPage: (SettingsPage) -> Unit,
    onClosePage: () -> Unit,
    onLoggedOut: () -> Unit,
    modifier: Modifier = Modifier,
    /** The bell of this phone. */
    ringing: Boolean = true,
    onRinging: (Boolean) -> Unit = {},
    backgroundWarning: Boolean = false,
    reservationsNew: Int = 0,
    rating: Double? = null,
    onOpenFinance: () -> Unit = {}
) {
    val state by viewModel.uiState.collectAsState()
    val manager = LocalManagerCode.current
    val snackbarHostState = remember { SnackbarHostState() }

    LaunchedEffect(state.infoMessage) {
        state.infoMessage?.let {
            snackbarHostState.showSnackbar(it)
            viewModel.dismissInfo()
        }
    }

    OperationsContent(
        state = state,
        snackbarHostState = snackbarHostState,
        onTogglePause = viewModel::requestTogglePause,
        onPause = viewModel::pause,
        onResume = viewModel::resume,
        onDismissPauseDialog = viewModel::dismissPauseDialog,
        onPrepMinutesChange = viewModel::onPrepMinutesChange,
        onEditWorkingDay = { manager.run(ManagerArea.HOURS) { viewModel.onEditWorkingDay(it) } },
        onDismissWorkingDayDialog = viewModel::dismissWorkingDayDialog,
        onSaveWorkingDay = viewModel::onSaveWorkingDay,
        onOpenServerConfig = { viewModel.showServerConfig(true) },
        onCloseServerConfig = { viewModel.showServerConfig(false) },
        onSaveServerUrl = viewModel::updateBaseUrl,
        onOpenLogoutDialog = { manager.run(ManagerArea.LOGOUT) { viewModel.showLogoutDialog(true) } },
        onDismissLogoutDialog = { viewModel.showLogoutDialog(false) },
        onConfirmLogout = { viewModel.logout(onLoggedOut) },
        onDismissNotice = viewModel::dismissNotice,
        onAddCard = { viewModel.showAddCard(true) },
        onDismissAddCard = { viewModel.showAddCard(false) },
        onSubmitCard = viewModel::submitCard,
        onToggleCard = viewModel::toggleCard,
        onReloadCards = { viewModel.loadOperations(); viewModel.loadCards() },
        page = page,
        onOpenPage = onOpenPage,
        onClosePage = onClosePage,
        ringing = ringing,
        onRinging = onRinging,
        backgroundWarning = backgroundWarning,
        reservationsNew = reservationsNew,
        rating = rating,
        onOpenFinance = onOpenFinance,
        onOpenManagerCode = manager?.let { m -> { m.openSettings() } },
        onSaveSchedule = { manager.run(ManagerArea.HOURS) { viewModel.saveShownWorkingHours() } },
        onToggleCustomerPickup = viewModel::setCustomerPickup,
        modifier = modifier
    )
}

/** Owner 2026-11-22: restaurants do not add their own cards now (all money goes to the platform card). */
private const val SHOW_PAYEE_CARDS = false

/** A titled group of rows, like a grouped list in system settings: the title says what it is, the card holds the controls. */
@Composable
internal fun SettingsSection(
    title: String,
    modifier: Modifier = Modifier,
    footer: String? = null,
    content: @Composable ColumnScope.() -> Unit
) {
    Column(modifier = modifier.fillMaxWidth()) {
        Text(
            text = title,
            style = MaterialTheme.typography.titleSmall,
            fontWeight = FontWeight.SemiBold,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(start = 4.dp, bottom = 6.dp)
        )
        Card(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(18.dp),
            colors = CardDefaults.cardColors(containerColor = Color.White),
            elevation = CardDefaults.cardElevation(defaultElevation = 0.dp)
        ) {
            Column(modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), content = content)
        }
        if (footer != null) {
            Text(
                text = footer,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(start = 4.dp, top = 6.dp)
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OperationsContent(
    state: OperationsUiState,
    snackbarHostState: SnackbarHostState,
    onTogglePause: (Boolean) -> Unit,
    onPause: (PauseChoice) -> Unit,
    onResume: () -> Unit,
    onDismissPauseDialog: () -> Unit,
    onPrepMinutesChange: (Int) -> Unit,
    onEditWorkingDay: (WorkingDay) -> Unit,
    onDismissWorkingDayDialog: () -> Unit,
    onSaveWorkingDay: (WorkingDay) -> Unit,
    onOpenServerConfig: () -> Unit,
    onCloseServerConfig: () -> Unit,
    onSaveServerUrl: (String) -> Unit,
    onOpenLogoutDialog: () -> Unit,
    onDismissLogoutDialog: () -> Unit,
    onConfirmLogout: () -> Unit,
    onDismissNotice: () -> Unit,
    onAddCard: () -> Unit,
    onDismissAddCard: () -> Unit,
    onSubmitCard: (String, String) -> Unit,
    onToggleCard: (PayeeCard) -> Unit,
    onReloadCards: () -> Unit,
    modifier: Modifier = Modifier,
    page: SettingsPage? = null,
    onOpenPage: (SettingsPage) -> Unit = {},
    onClosePage: () -> Unit = {},
    ringing: Boolean = true,
    onRinging: (Boolean) -> Unit = {},
    backgroundWarning: Boolean = false,
    reservationsNew: Int = 0,
    rating: Double? = null,
    onOpenFinance: () -> Unit = {},
    /** null = this restaurant's server has no manager code. */
    onOpenManagerCode: (() -> Unit)? = null,
    onSaveSchedule: () -> Unit = {},
    onToggleCustomerPickup: (Boolean) -> Unit = {}
) {
    // One careless tap must not leave the kitchen without a bell: switching it off is asked, switching it on is not.
    var confirmSilent by remember { mutableStateOf(false) }
    if (confirmSilent) ActionConfirmDialog(
        title = "Bu telefon jim bo‘lsinmi?", message = "Yangi buyurtma kelsa ham jiringlamaydi. Boshqa telefonlarga ta’sir qilmaydi.", confirmText = "Jim qilish",
        confirmButtonColor = ErrorRed, onConfirm = { confirmSilent = false; onRinging(false) }, onDismiss = { confirmSilent = false }
    )

    Scaffold(
        topBar = {
            if (page == SettingsPage.HOURS) BackBar("Ish vaqti", onClosePage)
            else if (page == SettingsPage.BELL) BackBar("Ovoz va bildirishnoma", onClosePage)
        },
        containerColor = CanvasGrey,
        snackbarHost = { SnackbarHost(snackbarHostState) },
        modifier = modifier
    ) { innerPadding ->
        PullRefresh(isRefreshing = state.cardsLoading, onRefresh = onReloadCards, modifier = Modifier.fillMaxSize().padding(innerPadding).background(CanvasGrey)) {
            Column(
                modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 12.dp).padding(top = if (page == null) 0.dp else 12.dp, bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                if (page == SettingsPage.HOURS) HoursRows(state, onEditWorkingDay, onSaveSchedule)
                else if (page == SettingsPage.BELL) BellSection()
                else {
                    StatusBarTint(CanvasGrey)
                    Profile(state, onOpenLogoutDialog, onOpenServerConfig)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Tile(Icons.Default.PowerSettingsNew, "Qabul", Modifier.weight(1f), on = !state.isPaused) { onTogglePause(!state.isPaused) }
                        Tile(if (ringing) Icons.Default.Notifications else Icons.Default.NotificationsOff, "Jiringlash", Modifier.weight(1f), on = ringing) { if (ringing) confirmSilent = true else onRinging(true) }
                        Tile(Icons.Outlined.EventSeat, "Bronlar", Modifier.weight(1f), badge = reservationsNew) { onOpenPage(SettingsPage.RESERVATIONS) }
                        Tile(Icons.Outlined.AccountBalanceWallet, "Moliya", Modifier.weight(1f), onClick = onOpenFinance)
                    }
                    RowGroup {
                        val pickup = state.customerPickupEnabled
                        SettingRow(Icons.Default.Schedule, Color(0xFF2563EB), "Ish vaqti", { onOpenPage(SettingsPage.HOURS) }, last = pickup == null, value = hoursToday(state), valueColor = if (state.workingHoursSet) TextSecondary else WarningText)
                        // "O‘zim olib ketaman" (owner 2026-11-22: on for every restaurant, each can switch it off)
                        if (pickup != null) SettingRow(Icons.Default.ShoppingBag, Color(0xFF7C3AED), "Mijoz o‘zi olib ketadi", onClick = null, last = true, trailing = {
                            DsSwitch(checked = pickup, label = "Mijoz o‘zi olib ketadi", onChange = onToggleCustomerPickup, enabled = !state.pickupBusy)
                        })
                    }
                    RowGroup {
                        SettingRow(Icons.Default.EventBusy, Color(0xFFDC2626), "O‘tkazib yuborilganlar", { onOpenPage(SettingsPage.MISSED) })
                        SettingRow(Icons.Default.Star, Color(0xFFB45309), "Baholar", { onOpenPage(SettingsPage.RATINGS) }, last = true, value = rating?.let { String.format(Locale.US, "%.1f", it).replace('.', ',') })
                    }
                    RowGroup {
                        SettingRow(Icons.Default.Print, Color(0xFF0F766E), "Chek printeri", { onOpenPage(SettingsPage.PRINTER) })
                        SettingRow(
                            Icons.AutoMirrored.Filled.VolumeUp, Color(0xFFC2410C), "Ovoz va bildirishnoma", { onOpenPage(SettingsPage.BELL) }, last = onOpenManagerCode == null,
                            value = if (backgroundWarning) "Sozlash kerak" else null, valueColor = WarningText
                        )
                        if (onOpenManagerCode != null) SettingRow(Icons.Default.Lock, Color(0xFF475569), "Rahbar kodi", onOpenManagerCode, last = true)
                    }
                    // Payee cards: hidden (owner 2026-11-22: every restaurant is paid through the platform card now). Kept so they can come back.
                    if (SHOW_PAYEE_CARDS) PayeeCardsSection(
                        cards = state.cards, loading = state.cardsLoading, error = state.cardsError, busyCardId = state.busyCardId,
                        onAdd = onAddCard, onToggle = onToggleCard, onRetry = onReloadCards
                    )
                }
            }
        }

        if (state.showAddCardDialog) {
            AddCardDialog(
                busy = state.addCardBusy,
                error = state.addCardError,
                onDismiss = onDismissAddCard,
                onSubmit = onSubmitCard
            )
        }

        if (state.showPauseConfirmDialog && state.pendingPauseState) {
            PauseSheet(onPause = onPause, onDismiss = onDismissPauseDialog)
        } else if (state.showPauseConfirmDialog) {
            ActionConfirmDialog(
                title = "Qabulni yoqasizmi?",
                message = "Mijozlar yana buyurtma bera oladi.",
                confirmText = "Yoqish",
                confirmButtonColor = BrandPrimary,
                onConfirm = onResume,
                onDismiss = onDismissPauseDialog
            )
        }

        state.editingWorkingDay?.let { day ->
            var isOpen by remember { mutableStateOf(day.isOpen) }
            var openTime by remember { mutableStateOf(day.openTime) }
            var closeTime by remember { mutableStateOf(day.closeTime) }
            val hhmm = remember { Regex("^([01]\\d|2[0-3]):[0-5]\\d$") }
            // HH:MM 24h; closing earlier than opening means the next day, 10:30-02:30 (same rule as the server).
            val timesError: String? = when {
                !hhmm.matches(openTime) || !hhmm.matches(closeTime) -> "Vaqtni 09:00 ko‘rinishida yozing."
                closeTime == openTime -> "Ochilish va yopilish vaqti bir xil bo‘lmasin."
                else -> null
            }

            AlertDialog(
                onDismissRequest = onDismissWorkingDayDialog,
                title = { Text(day.dayName, fontWeight = FontWeight.Bold) },
                text = {
                    Column {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("Ochiq", style = MaterialTheme.typography.bodyLarge)
                            Switch(
                                checked = isOpen,
                                onCheckedChange = { isOpen = it },
                                colors = SwitchDefaults.colors(checkedThumbColor = Color.White, checkedTrackColor = BrandPrimary)
                            )
                        }

                        if (isOpen) {
                            Spacer(modifier = Modifier.height(10.dp))
                            OutlinedTextField(
                                value = openTime,
                                onValueChange = { openTime = it },
                                label = { Text("Ochilish") },
                                placeholder = { Text("09:00") },
                                singleLine = true,
                                isError = !hhmm.matches(openTime),
                                modifier = Modifier.fillMaxWidth()
                            )
                            Spacer(modifier = Modifier.height(8.dp))
                            OutlinedTextField(
                                value = closeTime,
                                onValueChange = { closeTime = it },
                                label = { Text("Yopilish") },
                                placeholder = { Text("22:00") },
                                singleLine = true,
                                isError = !hhmm.matches(closeTime),
                                modifier = Modifier.fillMaxWidth()
                            )
                            if (timesError != null) {
                                Spacer(modifier = Modifier.height(6.dp))
                                Text(timesError, style = MaterialTheme.typography.bodySmall, color = ErrorRed)
                            } else if (closeTime < openTime) {
                                Spacer(modifier = Modifier.height(6.dp))
                                Text("Yopilish: ertasi kuni soat $closeTime da.", style = MaterialTheme.typography.bodySmall, color = TextSecondary)
                            }
                        }
                    }
                },
                confirmButton = {
                    Button(
                        enabled = !isOpen || timesError == null,
                        onClick = {
                            // A closed day keeps its last valid times: the server still stores HH:MM for it.
                            onSaveWorkingDay(
                                if (isOpen) day.copy(isOpen = true, openTime = openTime, closeTime = closeTime)
                                else day.copy(isOpen = false)
                            )
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = BrandPrimary)
                    ) {
                        Text("Saqlash")
                    }
                },
                dismissButton = {
                    TextButton(onClick = onDismissWorkingDayDialog) {
                        Text("Yopish")
                    }
                },
                shape = RoundedCornerShape(16.dp)
            )
        }

        if (state.showServerConfigDialog) {
            ServerConfigDialog(
                currentBaseUrl = state.currentBaseUrl,
                onDismiss = onCloseServerConfig,
                onSave = onSaveServerUrl
            )
        }

        if (state.showLogoutConfirmDialog) {
            ActionConfirmDialog(
                title = "Chiqasizmi?",
                message = "Qayta kirish uchun parol kerak bo‘ladi.",
                confirmText = "Chiqish",
                confirmButtonColor = ErrorRed,
                onConfirm = onConfirmLogout,
                onDismiss = onDismissLogoutDialog
            )
        }

        // Anything the server refused to save, in one sentence.
        if (state.backendNotice != null) {
            AlertDialog(
                onDismissRequest = onDismissNotice,
                title = { Text("Saqlanmadi", fontWeight = FontWeight.Bold) },
                text = { Text(text = state.backendNotice ?: "", style = MaterialTheme.typography.bodyMedium) },
                confirmButton = {
                    Button(onClick = onDismissNotice, colors = ButtonDefaults.buttonColors(containerColor = BrandPrimary)) {
                        Text("Yaxshi")
                    }
                },
                shape = RoundedCornerShape(16.dp)
            )
        }
    }
}

private fun today(state: OperationsUiState): WorkingDay? {
    val day = ZonedDateTime.now(ZoneId.of("Asia/Tashkent")).dayOfWeek.value
    return state.workingDays.firstOrNull { it.dayOfWeek == day }
}

private fun hoursToday(state: OperationsUiState): String {
    if (!state.workingHoursSet) return "Belgilanmagan"
    val d = today(state) ?: return ""
    return if (d.isOpen) "${d.openTime}–${d.closeTime}" else "Bugun yopiq"
}

/** One line under the name: are customers able to order right now, and until when. */
internal fun openLine(state: OperationsUiState, now: String): Pair<String, Boolean> {
    val d = today(state)
    // Last night's shift (10:30-02:30) is still running after midnight.
    val night = d?.let { t -> state.workingDays.firstOrNull { it.dayOfWeek == (t.dayOfWeek + 5) % 7 + 1 } }
        ?.takeIf { it.isOpen && it.closeTime < it.openTime && now < it.closeTime }
    return when {
        state.isPaused -> (state.timedPause?.let { "Tanaffus · ${it.untilText} gacha" } ?: "Qabul to‘xtatilgan") to false
        !state.workingHoursSet || d == null -> "Ochiq · ish vaqti belgilanmagan" to true
        d.isOpen && now >= d.openTime && (now < d.closeTime || d.closeTime < d.openTime) -> "Ochiq · ${d.closeTime} gacha" to true
        night != null -> "Ochiq · ${night.closeTime} gacha" to true
        !d.isOpen -> "Bugun yopiq" to false
        now < d.openTime -> "Yopiq · ${d.openTime} da ochiladi" to false
        else -> "Yopiq · ish vaqti tugadi" to false
    }
}

@Composable
private fun Profile(state: OperationsUiState, onLogout: () -> Unit, onServer: () -> Unit) {
    var menu by remember { mutableStateOf(false) }
    Box(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.fillMaxWidth().padding(top = 22.dp, bottom = 4.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Avatar(BrandPrimary, 88.dp) { Text(state.restaurantName.trim().take(1).uppercase().ifEmpty { "R" }, fontSize = 36.sp, fontWeight = FontWeight.Bold, color = Color.White) }
            Text(state.restaurantName.ifBlank { "Restoran" }, fontSize = 22.sp, lineHeight = 28.sp, fontWeight = FontWeight.ExtraBold, color = Ink, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 8.dp, start = 40.dp, end = 40.dp))
            val (text, open) = openLine(state, ZonedDateTime.now(ZoneId.of("Asia/Tashkent")).toLocalTime().toString().take(5))
            Text(text, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = if (open) BrandPrimaryDark else WarningText)
        }
        Box(modifier = Modifier.align(Alignment.TopEnd).padding(top = 6.dp)) {
            HeaderIcon(Icons.Default.MoreVert, "Yana") { menu = true }
            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                // The server address is a developer setting: it does not exist in the release app.
                if (BuildConfig.DEBUG) DropdownMenuItem(text = { Text("Server", fontSize = 16.sp) }, onClick = { menu = false; onServer() })
                DropdownMenuItem(text = { Text("Hisobdan chiqish", fontSize = 16.sp, color = ErrorRed) }, onClick = { menu = false; onLogout() })
            }
        }
    }
}

/** A square button under the name. [on] = a switch: green while it is on; null = it opens something. */
@Composable
private fun Tile(icon: ImageVector, label: String, modifier: Modifier = Modifier, on: Boolean? = null, badge: Int = 0, onClick: () -> Unit) {
    val lit = on == true
    val fg = when (on) { true -> Color.White; false -> WarningText; null -> Ink }
    Box(modifier = modifier.semantics { if (on != null) stateDescription = if (on) "Yoqilgan" else "O‘chirilgan" }) {
        Surface(onClick = onClick, color = if (lit) BrandPrimary else Color.White, shape = RoundedCornerShape(18.dp), modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.heightIn(min = 72.dp).padding(vertical = 8.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(5.dp, Alignment.CenterVertically)) {
                Icon(icon, contentDescription = null, tint = fg, modifier = Modifier.size(25.dp))
                Text(label, fontSize = 13.sp, lineHeight = 16.sp, fontWeight = FontWeight.SemiBold, color = fg, maxLines = 1)
            }
        }
        CountBadge(badge, Modifier.align(Alignment.TopEnd).padding(top = 6.dp, end = 12.dp))
    }
}

@Composable
private fun HoursRows(state: OperationsUiState, onEdit: (WorkingDay) -> Unit, onSaveSchedule: () -> Unit) {
    if (!state.workingHoursSet) {
        Surface(color = WarningBg, shape = RoundedCornerShape(18.dp), modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Ish vaqti saqlanmagan: mijozlar istalgan soatda buyurtma bera oladi.", fontSize = 15.sp, lineHeight = 20.sp, color = WarningText)
                Button(onClick = onSaveSchedule, colors = ButtonDefaults.buttonColors(containerColor = BrandPrimary)) { Text("Shu soatlarni saqlash") }
            }
        }
    }
    RowGroup {
        state.workingDays.forEachIndexed { i, day ->
            Row(modifier = Modifier.fillMaxWidth().clickable { onEdit(day) }.heightIn(min = 52.dp).padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(day.dayName, fontSize = 16.sp, color = Ink, modifier = Modifier.weight(1f))
                Text(if (day.isOpen) "${day.openTime}–${day.closeTime}" else "Yopiq", fontSize = 15.sp, color = if (day.isOpen) TextSecondary else ErrorRed)
                Icon(Icons.Default.ChevronRight, contentDescription = null, tint = SwitchOff, modifier = Modifier.padding(start = 4.dp).size(20.dp))
            }
            if (i < state.workingDays.lastIndex) HorizontalDivider(color = DividerLine, modifier = Modifier.padding(start = 16.dp))
        }
    }
}

@Preview(showBackground = true)
@Composable
private fun OperationsScreenPreview() {
    DSRestaurantTheme {
        OperationsContent(
            state = OperationsUiState(
                restaurantName = "Klassik Burger Express",
                restaurantSlug = "burger-express",
                isPaused = false
            ),
            snackbarHostState = remember { SnackbarHostState() },
            onTogglePause = {},
            onPause = {},
            onResume = {},
            onDismissPauseDialog = {},
            onPrepMinutesChange = {},
            onEditWorkingDay = {},
            onDismissWorkingDayDialog = {},
            onSaveWorkingDay = {},
            onOpenServerConfig = {},
            onCloseServerConfig = {},
            onSaveServerUrl = {},
            onOpenLogoutDialog = {},
            onDismissLogoutDialog = {},
            onConfirmLogout = {},
            onDismissNotice = {},
            onAddCard = {},
            onDismissAddCard = {},
            onSubmitCard = { _, _ -> },
            onToggleCard = {},
            onReloadCards = {}
        )
    }
}
