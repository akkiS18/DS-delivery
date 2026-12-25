package com.dsdelivery.restaurant.ui.components

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dsdelivery.restaurant.data.model.DishStatus
import com.dsdelivery.restaurant.data.model.Product
import com.dsdelivery.restaurant.data.model.SaleHoursText
import com.dsdelivery.restaurant.data.model.onSale
import com.dsdelivery.restaurant.data.model.status
import com.dsdelivery.restaurant.data.model.statusDetail
import com.dsdelivery.restaurant.data.model.statusTitle
import com.dsdelivery.restaurant.ui.theme.DividerLine
import com.dsdelivery.restaurant.ui.theme.ErrorText
import com.dsdelivery.restaurant.ui.theme.Ink
import com.dsdelivery.restaurant.ui.theme.TextSecondary
import com.dsdelivery.restaurant.ui.theme.WarningText

/** A dish of the menu: round picture, name, price (or why it is not on sale) and the switch. A tap opens it for editing. */
@Composable
fun DishRow(product: Product, onClick: () -> Unit, onToggle: () -> Unit) {
    val on = product.onSale
    Row(modifier = Modifier.fillMaxWidth().clickable(onClick = onClick).padding(start = 14.dp), verticalAlignment = Alignment.CenterVertically) {
        DishPhoto(product.imageUrl, 56.dp, modifier = Modifier.alpha(if (on) 1f else 0.5f))
        Spacer(Modifier.width(12.dp))
        Column(modifier = Modifier.weight(1f)) {
            Row(modifier = Modifier.fillMaxWidth().heightIn(min = 75.dp).padding(end = 14.dp, top = 8.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(modifier = Modifier.weight(1f).padding(end = 10.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Text(product.name, fontSize = 16.sp, lineHeight = 21.sp, fontWeight = FontWeight.SemiBold, color = Ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    val hours = SaleHoursText.label(product.saleHours)
                    if (on) Text(listOfNotNull(product.formattedPrice, hours).joinToString(" · "), fontSize = 15.sp, lineHeight = 20.sp, color = TextSecondary)
                    else Text(
                        listOfNotNull(product.statusTitle, product.statusDetail?.takeIf { product.status != DishStatus.OFF }).joinToString(" · "), fontSize = 15.sp, lineHeight = 20.sp,
                        color = when (product.status) { DishStatus.OFF -> ErrorText; DishStatus.SOLD_OUT -> WarningText; else -> TextSecondary }
                    )
                }
                DsSwitch(checked = on, label = "${product.name} sotuvda", onChange = { onToggle() })
            }
            HorizontalDivider(color = DividerLine)
        }
    }
}
