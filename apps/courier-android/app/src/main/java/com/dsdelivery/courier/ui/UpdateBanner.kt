package com.dsdelivery.courier.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.dsdelivery.courier.CourierApp
import com.dsdelivery.courier.core.CourierUiState
import com.dsdelivery.update.UpdateTexts
import com.dsdelivery.update.UpdateUi
import com.dsdelivery.update.rememberUpdateUi

internal fun updateTexts(lang: AppLang): UpdateTexts = when (lang) {
    AppLang.UZ_OLD -> UpdateTexts.UZ
    AppLang.UZ_NEW -> UpdateTexts.UZ_NEW
    AppLang.UZ_CYR -> UpdateTexts.UZ_CYR
    AppLang.RU -> UpdateTexts.RU
}

/** An offer or an order in hand: the update would close the app and stop the courier's position for a moment. */
internal fun hasWork(s: CourierUiState): Boolean = s.offer != null || s.activeDeliveries.isNotEmpty()

@Composable
internal fun courierUpdate(state: CourierUiState): UpdateUi? {
    val lang by CourierApp.instance.session.lang.collectAsState()
    return rememberUpdateUi(CourierApp.instance.updater, updateTexts(lang), hold = hasWork(state))
}

/** A newer version is out: one button installs it over this one. */
@Composable
internal fun UpdateBanner(ui: UpdateUi) {
    Column(
        Modifier.fillMaxWidth().background((if (ui.bad) WarnColor else MaterialTheme.colorScheme.primary).copy(alpha = 0.12f), RoundedCornerShape(14.dp)).padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(ui.title, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.bodyLarge)
        Text(ui.text, style = MaterialTheme.typography.bodyMedium)
        ui.percent?.let { p -> LinearProgressIndicator(progress = { p / 100f }, modifier = Modifier.fillMaxWidth()) }
        ui.button?.let { Button(onClick = CourierApp.instance.updater::start, shape = RoundedCornerShape(10.dp), modifier = Modifier.heightIn(min = 48.dp)) { Text(it) } }
    }
}
