package com.dsdelivery.admin.ui

import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import com.dsdelivery.admin.ui.kit.AdminCard
import com.dsdelivery.admin.ui.kit.PrimaryButton
import com.dsdelivery.update.AppUpdater
import com.dsdelivery.update.UpdateUi

/** "Yangi versiya çiqdi": one button, the app installs its newer version over itself. */
@Composable
fun UpdateCard(ui: UpdateUi, updater: AppUpdater) {
    AdminCard(border = if (ui.bad) Tone.WARN else Tone.INFO) {
        Text(ui.title, style = MaterialTheme.typography.titleSmall)
        Text(ui.text, style = MaterialTheme.typography.bodyMedium.merge(AmountStyle), color = MaterialTheme.colorScheme.onSurfaceVariant)
        ui.percent?.let { p -> LinearProgressIndicator(progress = { p / 100f }, modifier = Modifier.fillMaxWidth()) }
        ui.button?.let { PrimaryButton(it, onClick = updater::start) }
    }
}
