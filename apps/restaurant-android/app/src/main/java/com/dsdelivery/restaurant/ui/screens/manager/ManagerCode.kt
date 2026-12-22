package com.dsdelivery.restaurant.ui.screens.manager

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Check
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.viewModelScope
import com.dsdelivery.restaurant.data.api.dto.ManagerLocksDto
import com.dsdelivery.restaurant.data.model.FinanceUnlock
import com.dsdelivery.restaurant.data.model.Resource
import com.dsdelivery.restaurant.data.repository.RestaurantRepository
import com.dsdelivery.restaurant.ui.screens.finance.FinancePhase
import com.dsdelivery.restaurant.ui.screens.finance.FinanceUiState
import com.dsdelivery.restaurant.ui.screens.finance.NoPinNotice
import com.dsdelivery.restaurant.ui.screens.finance.PinPad
import com.dsdelivery.restaurant.ui.screens.operations.SettingsSection
import com.dsdelivery.restaurant.ui.theme.BrandPrimary
import com.dsdelivery.restaurant.ui.theme.ErrorRed
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** What a cashier must not do without the manager's code; [reason] is what the code screen says. */
enum class ManagerArea(val reason: String) {
    PRICE("Narxni o‘zgartirish uchun 4 xonali kod"),
    DELETE("Taomni olib tashlash uchun 4 xonali kod"),
    HOURS("Ish vaqtini o‘zgartirish uchun 4 xonali kod"),
    RESERVATIONS("Bron sozlamasini o‘zgartirish uchun 4 xonali kod"),
    LOGOUT("Hisobdan chiqish uchun 4 xonali kod"),
    SETTINGS("Kod sozlamasini ochish uchun 4 xonali kod");

    fun lockedBy(l: ManagerLocksDto): Boolean = when (this) {
        PRICE, DELETE -> l.menu
        HOURS, RESERVATIONS -> l.hours
        LOGOUT -> l.logout
        SETTINGS -> true
    }
}

data class ManagerUiState(
    /** Not null: the code screen is open for this. */
    val asking: ManagerArea? = null,
    /** The code screen reuses the look and the messages of the Moliya one. */
    val pad: FinanceUiState = FinanceUiState(phase = FinancePhase.LOCKED),
    val checking: Boolean = false,
    /** Not null: the "Rahbar kodi" settings page is open. */
    val locks: ManagerLocksDto? = null,
    val locksBusy: Boolean = false,
    val locksError: String? = null
)

/**
 * The finance code used for more than money (docs/PLAN_RESTAURANT_APP.md, stage 4): there is no separate manager login. The server knows the code, what it
 * protects and for how long it stays open (10 idle minutes); this class only asks for it at the right moment. Leaving the app closes it.
 */
class ManagerCodeViewModel(private val repository: RestaurantRepository) : ViewModel() {
    private val _state = MutableStateFlow(ManagerUiState())
    val state: StateFlow<ManagerUiState> = _state.asStateFlow()
    private var action: (() -> Unit)? = null
    private var opened = false

    /** Runs [then] at once when [area] is free or the code is already entered; asks for the code first otherwise. */
    fun guard(area: ManagerArea, then: () -> Unit) {
        if (_state.value.checking || _state.value.asking != null) return
        _state.update { it.copy(checking = true) }
        viewModelScope.launch {
            val r = repository.getFinanceState()
            _state.update { it.copy(checking = false) }
            val s = (r as? Resource.Success)?.data
            val locks = s?.locks
            when {
                s == null -> ask(area, then, FinanceUiState(phase = FinancePhase.LOCKED, errorMessage = (r as? Resource.Error)?.message))
                // An older server protects only the money.
                locks == null -> if (area != ManagerArea.SETTINGS) then()
                !s.hasPin && area == ManagerArea.SETTINGS -> ask(area, then, FinanceUiState(phase = FinancePhase.NO_PIN))
                !s.hasPin || !area.lockedBy(locks) || s.unlocked -> then()
                else -> ask(area, then, FinanceUiState(phase = FinancePhase.LOCKED))
            }
        }
    }

    private fun ask(area: ManagerArea, then: () -> Unit, pad: FinanceUiState) {
        action = then
        _state.update { it.copy(asking = area, pad = pad) }
    }

    fun cancel() {
        action = null
        _state.update { it.copy(asking = null, pad = FinanceUiState(phase = FinancePhase.LOCKED)) }
    }

    /** "Tekshirish" on the "no code yet" page. */
    fun recheck() {
        val area = _state.value.asking ?: return
        val then = action ?: return
        cancel()
        guard(area, then)
    }

    private fun pad(change: (FinanceUiState) -> FinanceUiState) = _state.update { it.copy(pad = change(it.pad)) }

    fun onBackspace() { if (!_state.value.pad.pinBusy) pad { it.copy(pin = it.pin.dropLast(1), pinError = null) } }

    fun onDigit(d: Char) {
        val p = _state.value.pad
        if (p.pinBusy || p.pin.length >= 4) return
        val pin = p.pin + d
        pad { it.copy(pin = pin, pinError = null, errorMessage = null) }
        if (pin.length < 4) return
        pad { it.copy(pinBusy = true) }
        viewModelScope.launch {
            when (val r = repository.unlockFinance(pin)) {
                FinanceUnlock.Opened -> {
                    opened = true
                    // Null when the screen was closed meanwhile: then nothing happens.
                    val then = action
                    cancel()
                    then?.invoke()
                }
                is FinanceUnlock.Wrong -> fail(if (r.attemptsLeft != null) "Kod noto‘g‘ri. Yana ${r.attemptsLeft} marta urinish mumkin." else "Kod noto‘g‘ri.")
                is FinanceUnlock.Blocked -> fail("Juda ko‘p xato kiritildi. ${(r.retryAfterSeconds + 59) / 60} daqiqadan keyin urinib ko‘ring.")
                // The code was taken away: nothing is protected any more.
                FinanceUnlock.NoPin -> pad { FinanceUiState(phase = FinancePhase.NO_PIN) }
                is FinanceUnlock.Failed -> fail(r.message)
            }
        }
    }

    private fun fail(message: String) = pad { it.copy(pin = "", pinBusy = false, pinError = message) }

    /** The app went to the background. */
    fun lock() {
        cancel()
        closeSettings()
        if (opened) {
            opened = false
            viewModelScope.launch { repository.lockFinance() }
        }
    }

    // ---- what the code protects
    fun openSettings() = guard(ManagerArea.SETTINGS) {
        viewModelScope.launch {
            val s = (repository.getFinanceState() as? Resource.Success)?.data
            s?.locks?.let { l -> _state.update { it.copy(locks = l, locksError = null) } }
        }
    }

    fun closeSettings() = _state.update { it.copy(locks = null, locksError = null) }

    fun save(locks: ManagerLocksDto) {
        val before = _state.value.locks ?: return
        if (_state.value.locksBusy) return
        _state.update { it.copy(locks = locks, locksBusy = true, locksError = null) }
        viewModelScope.launch {
            when (val r = repository.setManagerLocks(locks)) {
                is Resource.Success -> _state.update { it.copy(locksBusy = false) }
                is Resource.Error -> _state.update { it.copy(locksBusy = false, locks = if (it.locks == null) null else before, locksError = r.message) }
                Resource.Loading -> {}
            }
        }
    }
}

/** Null in previews and tests: then nothing is protected. */
val LocalManagerCode = staticCompositionLocalOf<ManagerCodeViewModel?> { null }

fun ManagerCodeViewModel?.run(area: ManagerArea, then: () -> Unit) { if (this == null) then() else guard(area, then) }

/** The whole app with the code screen and its settings page on top. */
@Composable
fun ManagerCodeHost(viewModel: ManagerCodeViewModel, content: @Composable () -> Unit) {
    val state by viewModel.state.collectAsState()
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { viewModel.lock() }
    CompositionLocalProvider(LocalManagerCode provides viewModel) {
        Box(Modifier.fillMaxSize()) {
            content()
            state.locks?.let { LocksPage(it, state.locksBusy, state.locksError, viewModel::save, viewModel::closeSettings) }
            state.asking?.let { area ->
                Page("Rahbar kodi", viewModel::cancel) {
                    if (state.pad.phase == FinancePhase.NO_PIN) NoPinNotice(onRetry = viewModel::recheck, title = "Rahbar kodi berilmagan")
                    else PinPad(state.pad, viewModel::onDigit, viewModel::onBackspace, title = "Rahbar kodi", subtitle = area.reason)
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Page(title: String, onBack: () -> Unit, content: @Composable () -> Unit) {
    BackHandler(onBack = onBack)
    Scaffold(topBar = {
        TopAppBar(
            title = { Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold) },
            navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Ortga") } },
            colors = TopAppBarDefaults.topAppBarColors(containerColor = BrandPrimary, titleContentColor = Color.White, navigationIconContentColor = Color.White)
        )
    }) { inner -> Box(Modifier.fillMaxSize().padding(inner).background(MaterialTheme.colorScheme.background)) { content() } }
}

@Composable
private fun LocksPage(locks: ManagerLocksDto, busy: Boolean, error: String?, onChange: (ManagerLocksDto) -> Unit, onBack: () -> Unit) {
    Page("Rahbar kodi", onBack) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(18.dp)) {
            SettingsSection("Kod bilan ochiladi", footer = "Bitta kod: hozirgi moliya kodi. Kod 10 daqiqadan keyin yoki ilovadan chiqqanda yana yopiladi.") {
                LockRow("Moliya", "Hisob-kitob va to‘lovlar")
                HorizontalDivider()
                LockRow("Tarix", "Eski buyurtmalar")
                HorizontalDivider()
                LockRow("Taom narxi va o‘chirish", "Sotuvda / tugadi kaliti hammaga ochiq", locks.menu, busy) { onChange(locks.copy(menu = it)) }
                HorizontalDivider()
                LockRow("Ish vaqti va bron", null, locks.hours, busy) { onChange(locks.copy(hours = it)) }
                HorizontalDivider()
                LockRow("Hisobdan chiqish", "Bexosdan chiqib ketmaslik uchun", locks.logout, busy) { onChange(locks.copy(logout = it)) }
            }
            if (busy) CircularProgressIndicator(color = BrandPrimary)
            error?.let { Text(it, color = ErrorRed) }
            SettingsSection("Hammaga ochiq") {
                listOf("Buyurtmani qabul qilish, “Tayyor”", "Taom tugadi, tanaffus", "Xabarlar va DS yordam").forEach {
                    Row(Modifier.fillMaxWidth().heightIn(min = 44.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Icon(Icons.Default.Check, contentDescription = null, tint = BrandPrimary)
                        Text(it)
                    }
                }
            }
        }
    }
}

/** [checked] null = always behind the code. */
@Composable
private fun LockRow(title: String, detail: String?, checked: Boolean? = null, busy: Boolean = false, onChange: (Boolean) -> Unit = {}) {
    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyLarge)
            detail?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        }
        if (checked == null) Text("Doim", color = MaterialTheme.colorScheme.onSurfaceVariant)
        else Switch(checked = checked, onCheckedChange = onChange, enabled = !busy, colors = SwitchDefaults.colors(checkedThumbColor = Color.White, checkedTrackColor = BrandPrimary))
    }
}
