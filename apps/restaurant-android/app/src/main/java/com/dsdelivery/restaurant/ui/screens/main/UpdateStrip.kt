package com.dsdelivery.restaurant.ui.screens.main

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.dsdelivery.restaurant.RestaurantApp
import com.dsdelivery.restaurant.ui.theme.BrandPrimary
import com.dsdelivery.restaurant.ui.theme.TextSecondary
import com.dsdelivery.restaurant.ui.theme.WarningBg
import com.dsdelivery.update.UpdateUi

/** "Yangi versiya chiqdi" over the orders: one button installs it over this version. */
@Composable
fun UpdateStrip(ui: UpdateUi, modifier: Modifier = Modifier) {
    Surface(color = if (ui.bad) WarningBg else Color.White, shape = RoundedCornerShape(16.dp), modifier = modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp)) {
        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(ui.title, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Bold)
            Text(ui.text, color = TextSecondary, style = MaterialTheme.typography.bodyMedium)
            ui.percent?.let { p -> LinearProgressIndicator(progress = { p / 100f }, color = BrandPrimary, modifier = Modifier.fillMaxWidth()) }
            ui.button?.let {
                Button(onClick = RestaurantApp.instance.updater::start, colors = ButtonDefaults.buttonColors(containerColor = BrandPrimary), modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) { Text(it) }
            }
        }
    }
}
