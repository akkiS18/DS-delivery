package com.dsdelivery.restaurant.ui.screens.printer

import android.Manifest
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Bluetooth
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.material.icons.filled.Print
import androidx.compose.material.icons.filled.Remove
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedIconButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.dsdelivery.restaurant.data.print.PrintCenter
import com.dsdelivery.restaurant.data.print.PrinterState
import com.dsdelivery.restaurant.ui.screens.operations.SettingsSection
import com.dsdelivery.restaurant.ui.theme.BrandPrimary
import com.dsdelivery.restaurant.ui.theme.WarningBg
import com.dsdelivery.restaurant.ui.theme.WarningText

private fun Context.open(action: String) { runCatching { startActivity(Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } }

/**
 * "Chek printeri" of this phone. A new printer is joined in the phone's own Bluetooth settings (it asks the printer's code there); this page then
 * lists it. So the app never has to search by itself and needs no location permission.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PrinterScreen(printer: PrintCenter, onBack: () -> Unit, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val s by printer.settings.collectAsState()
    val state by printer.state.collectAsState()
    var allowed by remember { mutableStateOf(printer.hasPermission()) }
    var on by remember { mutableStateOf(printer.bluetoothOn()) }
    var paired by remember { mutableStateOf(printer.paired()) }
    val refresh = { allowed = printer.hasPermission(); on = printer.bluetoothOn(); paired = printer.paired() }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { refresh() }
    // Back from the phone's settings: a printer joined there appears at once.
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { refresh() }
    LaunchedEffect(s.address, allowed, on) { if (allowed && on) printer.check() }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Chek printeri", style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold)) },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Orqaga") } },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = BrandPrimary, titleContentColor = Color.White, navigationIconContentColor = Color.White)
            )
        },
        modifier = modifier
    ) { innerPadding ->
        Column(
            modifier = Modifier.fillMaxSize().padding(innerPadding).background(MaterialTheme.colorScheme.background).verticalScroll(rememberScrollState()).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(20.dp)
        ) {
            if (!allowed) {
                Warning("Printerga ulanish uchun Bluetooth ruxsati kerak.", "Ruxsat berish") {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) ask.launch(Manifest.permission.BLUETOOTH_CONNECT)
                }
            } else if (!on) {
                Warning("Telefonda Bluetooth o‘chiq.", "Yoqish") { context.open(Settings.ACTION_BLUETOOTH_SETTINGS) }
            }

            if (s.address != null) {
                SettingsSection(title = "Shu telefonning printeri") {
                    Row(modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Icon(Icons.Default.Print, contentDescription = null, tint = BrandPrimary, modifier = Modifier.size(28.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(s.name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                            val bad = state == PrinterState.FAILED
                            Text(
                                when (state) {
                                    PrinterState.OK -> "Bluetooth orqali ulangan"
                                    PrinterState.CHECKING -> "Tekshirilmoqda…"
                                    PrinterState.FAILED -> "Ulanmadi. Printer yoqilganini va yaqinligini tekshiring"
                                    PrinterState.UNKNOWN -> "Hali tekshirilmagan"
                                },
                                style = MaterialTheme.typography.bodyMedium, color = if (bad) WarningText else MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                    Row(modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Button(onClick = printer::printTest, modifier = Modifier.weight(1f).heightIn(min = 48.dp), colors = ButtonDefaults.buttonColors(containerColor = BrandPrimary)) { Text("Sinov cheki") }
                        OutlinedButton(onClick = { printer.update { it.copy(address = null, name = "") } }, modifier = Modifier.heightIn(min = 48.dp)) { Text("Uzish") }
                    }
                }
                PrintFailureStrip(printer)

                SettingsSection(title = "Qachon chiqsin", footer = "Buyurtma boshqa telefonda qabul qilinsa ham, chek shu printerdan chiqadi. Buning uchun shu telefon navbatchi va internetga ulangan bo‘lsin.") {
                    SwitchRow("“Qabul qildim” bosilganda", s.onAccept) { v -> printer.update { it.copy(onAccept = v) } }
                    HorizontalDivider(color = MaterialTheme.colorScheme.surfaceVariant)
                    SwitchRow("Bron tasdiqlanganda", s.onReservation) { v -> printer.update { it.copy(onReservation = v) } }
                }

                SettingsSection(title = "Chek") {
                    Row(modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Qog‘oz eni", style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                        listOf(58, 80).forEach { mm ->
                            FilterChip(
                                selected = s.paperMm == mm, onClick = { printer.update { it.copy(paperMm = mm) } }, label = { Text("$mm mm") },
                                colors = FilterChipDefaults.filterChipColors(selectedContainerColor = BrandPrimary, selectedLabelColor = Color.White)
                            )
                        }
                    }
                    HorizontalDivider(color = MaterialTheme.colorScheme.surfaceVariant)
                    Row(modifier = Modifier.fillMaxWidth().heightIn(min = 60.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Nusxa soni", style = MaterialTheme.typography.bodyLarge)
                            Text("Oshxonaga va paketga", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        OutlinedIconButton(onClick = { printer.update { it.copy(copies = it.copies - 1) } }, enabled = s.copies > 1, modifier = Modifier.size(48.dp)) { Icon(Icons.Default.Remove, contentDescription = "Kamaytirish") }
                        Text(s.copies.toString(), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 16.dp))
                        OutlinedIconButton(onClick = { printer.update { it.copy(copies = it.copies + 1) } }, enabled = s.copies < 3, modifier = Modifier.size(48.dp)) { Icon(Icons.Default.Add, contentDescription = "Ko‘paytirish") }
                    }
                }
            }

            val others = paired.filter { it.address != s.address }
            SettingsSection(
                title = if (s.address == null) "Printerni tanlang" else "Boshqa printerlar",
                footer = "Printerni yoqing va telefon yoniga qo‘ying. “Yangi printer ulash” telefonning Bluetooth sozlamasini ochadi: u yerda printerni tanlang (kod so‘rasa 0000 yoki 1234), keyin shu sahifaga qayting. Bir marta ulanadi, keyin o‘zi ulanadi."
            ) {
                others.forEach { p ->
                    Row(
                        modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp).clickable { printer.update { it.copy(address = p.address, name = p.name) } },
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Icon(if (p.looksLikePrinter) Icons.Default.Print else Icons.Default.Bluetooth, contentDescription = null, tint = BrandPrimary, modifier = Modifier.size(22.dp))
                        Text(p.name, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                        Text("Tanlash", color = BrandPrimary, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.bodyMedium)
                    }
                    HorizontalDivider(color = MaterialTheme.colorScheme.surfaceVariant)
                }
                Row(
                    modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp).clickable { context.open(Settings.ACTION_BLUETOOTH_SETTINGS) },
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Icon(Icons.Default.Bluetooth, contentDescription = null, tint = BrandPrimary, modifier = Modifier.size(22.dp))
                    Text("Yangi printer ulash", style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                    Icon(Icons.Default.ChevronRight, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(24.dp))
                }
            }
        }
    }
}

@Composable
private fun SwitchRow(title: String, on: Boolean, onChange: (Boolean) -> Unit) {
    Row(modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(title, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
        Switch(checked = on, onCheckedChange = onChange, colors = SwitchDefaults.colors(checkedThumbColor = Color.White, checkedTrackColor = BrandPrimary))
    }
}

@Composable
private fun Warning(text: String, button: String, onClick: () -> Unit) {
    Surface(color = WarningBg, shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
        Row(modifier = Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(text, color = WarningText, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
            Button(onClick = onClick, colors = ButtonDefaults.buttonColors(containerColor = BrandPrimary)) { Text(button) }
        }
    }
}

/** "Chek chiqmadi: #D4R9T" with "Qayta": on top of the orders and on the printer page, until it is printed or dismissed. */
@Composable
fun PrintFailureStrip(printer: PrintCenter, modifier: Modifier = Modifier) {
    val failures by printer.failures.collectAsState()
    val first = failures.firstOrNull()
    if (first != null) {
        Surface(color = WarningBg, shape = RoundedCornerShape(12.dp), modifier = modifier.fillMaxWidth()) {
            Row(modifier = Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Icon(Icons.Default.Print, contentDescription = null, tint = WarningText, modifier = Modifier.size(24.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text("Chek chiqmadi: " + failures.joinToString(", ") { it.title }, color = WarningText, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Bold)
                    Text(first.reason, color = WarningText, style = MaterialTheme.typography.bodyMedium)
                    Text("Yopish", color = WarningText, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.clickable(onClick = printer::dismissFailures).padding(vertical = 12.dp))
                }
                Button(onClick = { failures.forEach { printer.retry(it.key) } }, colors = ButtonDefaults.buttonColors(containerColor = BrandPrimary)) { Text("Qayta") }
            }
        }
    }
}
