package com.dsdelivery.admin.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.CreditCard
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import com.dsdelivery.admin.ui.kit.AdminCard
import com.dsdelivery.admin.ui.kit.IconAction
import com.dsdelivery.admin.ui.kit.MenuAction
import com.dsdelivery.admin.ui.kit.MenuLines
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.SecondaryButton
import com.dsdelivery.admin.ui.kit.toneColors

// The building blocks of the "Pul" screens: one look for every card about money.

/** "292 000 söm": the unit is smaller than the number. Never wraps: a cut amount would be a wrong amount. */
@Composable
fun AmountText(som: Long, style: TextStyle, modifier: Modifier = Modifier, color: Color = MaterialTheme.colorScheme.onSurface) {
    val text = buildAnnotatedString {
        append(somText(som).removeSuffix(" söm"))
        withStyle(SpanStyle(fontSize = 0.72.em)) { append(" söm") }
    }
    Text(text, style = style.merge(AmountStyle), color = color, maxLines = 1, softWrap = false, modifier = modifier)
}

/** The small square with an icon that starts a card. */
@Composable
fun ToneBadge(icon: ImageVector, tone: Tone) {
    val (fg, bg) = toneColors(tone)
    Box(Modifier.size(40.dp).background(bg, MaterialTheme.shapes.medium), contentAlignment = Alignment.Center) {
        Icon(icon, contentDescription = null, tint = fg, modifier = Modifier.size(22.dp))
    }
}

/** Who, why and how much, on one line. */
@Composable
fun MoneyHead(icon: ImageVector, tone: Tone, title: String, subtitle: String, som: Long?, trailing: (@Composable () -> Unit)? = null) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        ToneBadge(icon, tone)
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (subtitle.isNotEmpty()) Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if (som != null) AmountText(som, MaterialTheme.typography.titleMedium)
        trailing?.invoke()
    }
}

/** One thing to do with money: who and how much, what is unusual about it, and one main button with small ones beside it. */
@Composable
fun MoneyCard(
    icon: ImageVector, tone: Tone, title: String, subtitle: String, som: Long?, modifier: Modifier = Modifier,
    urgent: Boolean = false, warning: String? = null, note: String? = null, extra: (@Composable () -> Unit)? = null, actions: (@Composable RowScope.() -> Unit)? = null,
) {
    AdminCard(modifier, border = if (urgent) tone else null) {
        MoneyHead(icon, tone, title, subtitle, som)
        warning?.let { Notice(it, Tone.WARN) }
        note?.let { GreyNote(it) }
        extra?.invoke()
        actions?.let { ActionRow(it) }
    }
}

@Composable
fun ActionRow(content: @Composable RowScope.() -> Unit) {
    Row(Modifier.fillMaxWidth().padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp), content = content)
}

/** Opens the dialer; nothing when there is no number to call. */
@Composable
fun CallAction(phone: String?, label: String) {
    val context = LocalContext.current
    val number = phone?.takeIf { dialable(it).isNotEmpty() } ?: return
    IconAction(Icons.Filled.Call, label, { dial(context, number) })
}

/** Calls a restaurant: one number opens the dialer at once, with two the administrator picks which one. */
@Composable
fun RestaurantCallAction(phone: String?, phone2: String?, container: Color = MaterialTheme.colorScheme.primaryContainer, border: Color? = null) {
    val context = LocalContext.current
    var open by remember { mutableStateOf(false) }
    val numbers = listOfNotNull(phone, phone2).filter { dialable(it).isNotEmpty() }
    if (numbers.isNotEmpty()) {
        Box {
            IconAction(Icons.Filled.Call, "Restoranga qönğiroq", { if (numbers.size == 1) dial(context, numbers[0]) else open = true }, container = container, border = border)
            DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
                MenuLines(numbers.map { n -> MenuAction(phoneText(n), Icons.Filled.Call) { dial(context, n) } }) { open = false }
            }
        }
    }
}

/** Copies the bare number ("292000"), ready to paste into the bank app. */
@Composable
fun CopySomAction(som: Long, onMessage: (String) -> Unit) {
    val clipboard = LocalClipboardManager.current
    IconAction(Icons.Filled.ContentCopy, "Summadan nusxa", {
        clipboard.setText(AnnotatedString(som.toString()))
        onMessage("Nusxa olindi: ${somText(som)}")
    })
}

/**
 * Where this restaurant's money is sent: the attached card with one button that copies its 16 digits for the bank app, or the button that attaches one.
 * [canChange] adds the pencil (the detail screen); in the list there is only the copy button.
 */
@Composable
fun PayoutCardLine(card: String?, live: Boolean, canChange: Boolean, onAttach: () -> Unit, onMessage: (String) -> Unit) {
    val clipboard = LocalClipboardManager.current
    if (card == null) {
        SecondaryButton("Karta biriktiriş", onAttach, enabled = live, icon = Icons.Filled.CreditCard)
        return
    }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(groupCard(card), style = MaterialTheme.typography.titleSmall.merge(AmountStyle), maxLines = 1, softWrap = false, modifier = Modifier.weight(1f))
        if (canChange) IconAction(Icons.Filled.Edit, "Kartani almaştiriş", onAttach, enabled = live)
        IconAction(Icons.Filled.ContentCopy, "Karta raqamidan nusxa", {
            clipboard.setText(AnnotatedString(card))
            onMessage("Karta raqami nusxalandi: ***${card.takeLast(4)}")
        })
    }
}

@Composable
fun DetailAction(onClick: () -> Unit) = IconAction(Icons.Filled.ChevronRight, "Batafsil", onClick)

/** Rows in one outlined block, with a line between them. */
@Composable
fun <T> GroupBlock(rows: List<T>, modifier: Modifier = Modifier, row: @Composable (T) -> Unit) {
    Surface(modifier.fillMaxWidth(), shape = MaterialTheme.shapes.large, color = MaterialTheme.colorScheme.surface, border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)) {
        Column {
            rows.forEachIndexed { i, r ->
                if (i > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outline)
                row(r)
            }
        }
    }
}

/** A row of a [GroupBlock]: a name with its second line, and whatever stands on the right. */
@Composable
fun GroupRow(title: String, subtitle: String, onClick: (() -> Unit)? = null, trailing: @Composable ColumnScope.() -> Unit) {
    val body: @Composable () -> Unit = {
        Row(Modifier.fillMaxWidth().heightIn(min = 60.dp).padding(horizontal = 14.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Column(Modifier.weight(1f)) {
                Text(title, style = MaterialTheme.typography.titleSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (subtitle.isNotEmpty()) Text(subtitle, style = MaterialTheme.typography.bodySmall.merge(AmountStyle), color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp), content = trailing)
        }
    }
    if (onClick != null) Surface(onClick = onClick, color = Color.Transparent, content = body) else body()
}

/** "Mijozlar töladi … 312 000": one line of a sum. */
@Composable
fun SumLine(label: String, value: String, strong: Boolean = false) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
            label, modifier = Modifier.weight(1f), style = if (strong) MaterialTheme.typography.titleSmall else MaterialTheme.typography.bodyMedium,
            color = if (strong) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Text(value, style = MaterialTheme.typography.titleSmall.merge(AmountStyle), maxLines = 1)
    }
}

@Composable
fun GreyNote(text: String, modifier: Modifier = Modifier) =
    Text(text, modifier = modifier, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
