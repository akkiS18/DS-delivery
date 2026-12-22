package com.dsdelivery.admin.ui.kit

import android.view.Gravity
import android.view.WindowManager
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ChevronLeft
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import com.dsdelivery.admin.ui.AmountStyle
import com.dsdelivery.admin.ui.Tone
import java.time.LocalDate
import java.time.YearMonth

/**
 * Shared LinePOS-style date range bar: ‹ [ 📅 1–15 dek ▾ ] ›.
 * Tapping the center button opens [DateRangeSheet] with quick presets + calendar range selection.
 */
@Composable
fun DateRangeBar(
    selection: DateSelection,
    onSelect: (DateSelection) -> Unit,
    modifier: Modifier = Modifier,
    today: LocalDate = tashkentToday(),
    allowAll: Boolean = true,
) {
    var sheetOpen by remember { mutableStateOf(false) }

    Row(
        modifier = modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        IconButton(
            onClick = { onSelect(selection.shift(-1, today)) },
            enabled = selection.canShiftBackward(),
            modifier = Modifier.size(48.dp),
        ) {
            Icon(Icons.Filled.ChevronLeft, contentDescription = "Oldingi davr")
        }

        Surface(
            onClick = { sheetOpen = true },
            modifier = Modifier.weight(1f).heightIn(min = 48.dp),
            shape = MaterialTheme.shapes.medium,
            color = MaterialTheme.colorScheme.surface,
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        ) {
            Row(
                Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Icon(
                    Icons.Filled.DateRange,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.size(18.dp),
                )
                Text(
                    selection.buttonLabel(today),
                    style = MaterialTheme.typography.titleSmall.merge(AmountStyle),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                Icon(
                    Icons.Filled.ExpandMore,
                    contentDescription = "Sanani tanlaş",
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.size(18.dp),
                )
            }
        }

        IconButton(
            onClick = { onSelect(selection.shift(+1, today)) },
            enabled = selection.canShiftForward(today),
            modifier = Modifier.size(48.dp),
        ) {
            Icon(Icons.Filled.ChevronRight, contentDescription = "Keyingi davr")
        }
    }

    if (sheetOpen) {
        DateRangeSheet(
            initial = selection,
            today = today,
            allowAll = allowAll,
            onApply = { picked ->
                sheetOpen = false
                onSelect(picked)
            },
            onDismiss = { sheetOpen = false },
        )
    }
}

/** Bottom sheet with LinePOS quick presets ("Tez tanlov") and interactive Monday-first calendar range picker. */
@OptIn(ExperimentalLayoutApi::class, ExperimentalMaterial3Api::class)
@Composable
fun DateRangeSheet(
    initial: DateSelection,
    today: LocalDate = tashkentToday(),
    allowAll: Boolean = true,
    onApply: (DateSelection) -> Unit,
    onDismiss: () -> Unit,
) {
    val initialStart = (initial as? DateSelection.Range)?.from ?: today
    val initialEnd = (initial as? DateSelection.Range)?.to ?: today

    var startDate by remember { mutableStateOf<LocalDate?>(initialStart) }
    var endDate by remember { mutableStateOf<LocalDate?>(initialEnd) }
    var displayMonth by remember { mutableStateOf(YearMonth.from(initialEnd)) }
    var error by remember { mutableStateOf<String?>(null) }

    val presets = remember(allowAll) {
        if (allowAll) DatePreset.values().toList()
        else DatePreset.values().filter { it != DatePreset.ALL }
    }
    val cells = remember(displayMonth, today) { calendarCells(displayMonth, today) }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        val window = (LocalView.current.parent as? DialogWindowProvider)?.window
        SideEffect {
            window?.setGravity(Gravity.BOTTOM)
            @Suppress("DEPRECATION")
            window?.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
        }
        Surface(
            Modifier.fillMaxWidth().padding(12.dp),
            shape = MaterialTheme.shapes.extraLarge,
            color = MaterialTheme.colorScheme.surface,
        ) {
            Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Column(
                    Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Text("Sana oraliği", style = MaterialTheme.typography.titleLarge)

                    Text(
                        "Tez tanlov",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        presets.forEach { preset ->
                            val sel = preset.toSelection(today)
                            FilterChip(
                                selected = initial == sel,
                                onClick = { onApply(sel) },
                                label = { Text(preset.label, style = MaterialTheme.typography.labelMedium) },
                            )
                        }
                    }

                    HorizontalDivider(color = MaterialTheme.colorScheme.outline)

                    Row(
                        Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        IconButton(
                            onClick = { displayMonth = displayMonth.minusMonths(1) },
                            modifier = Modifier.size(48.dp),
                        ) {
                            Icon(Icons.Filled.ChevronLeft, contentDescription = "Oldingi oy")
                        }
                        Text(
                            fullMonthTitle(displayMonth),
                            style = MaterialTheme.typography.titleMedium,
                        )
                        IconButton(
                            onClick = { displayMonth = displayMonth.plusMonths(1) },
                            enabled = displayMonth.isBefore(YearMonth.from(today)),
                            modifier = Modifier.size(48.dp),
                        ) {
                            Icon(Icons.Filled.ChevronRight, contentDescription = "Keyingi oy")
                        }
                    }

                    Row(Modifier.fillMaxWidth()) {
                        WEEKDAY_HEADERS.forEach { day ->
                            Text(
                                day,
                                modifier = Modifier.weight(1f),
                                textAlign = TextAlign.Center,
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }

                    val activeStart = startDate
                    val activeEnd = endDate
                    for (week in cells.chunked(7)) {
                        Row(Modifier.fillMaxWidth()) {
                            week.forEach { cell ->
                                val d = cell.date
                                val isStart = activeStart != null && d == activeStart
                                val isEnd = activeEnd != null && d == activeEnd
                                val isEdge = isStart || isEnd
                                val inRange = activeStart != null && activeEnd != null && d.isAfter(activeStart) && d.isBefore(activeEnd)
                                val bg = when {
                                    !cell.inMonth -> Color.Transparent
                                    isEdge -> MaterialTheme.colorScheme.primary
                                    inRange -> MaterialTheme.colorScheme.primaryContainer
                                    else -> Color.Transparent
                                }
                                val fg = when {
                                    !cell.inMonth -> MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.45f)
                                    isEdge -> MaterialTheme.colorScheme.onPrimary
                                    inRange -> MaterialTheme.colorScheme.onPrimaryContainer
                                    cell.isFuture -> MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.45f)
                                    cell.isToday -> MaterialTheme.colorScheme.primary
                                    else -> MaterialTheme.colorScheme.onSurface
                                }
                                val shape = when {
                                    isStart && (activeEnd == null || activeStart == activeEnd) -> RoundedCornerShape(10.dp)
                                    isStart -> RoundedCornerShape(topStart = 10.dp, bottomStart = 10.dp)
                                    isEnd -> RoundedCornerShape(topEnd = 10.dp, bottomEnd = 10.dp)
                                    inRange -> RoundedCornerShape(0.dp)
                                    else -> RoundedCornerShape(10.dp)
                                }

                                Box(
                                    modifier = Modifier
                                        .weight(1f)
                                        .heightIn(min = 42.dp)
                                        .padding(vertical = 1.dp)
                                        .clip(shape)
                                        .background(bg)
                                        .clickable(enabled = !cell.isFuture) {
                                            val res = tapCalendarDay(startDate, endDate, d)
                                            startDate = res.start
                                            endDate = res.end
                                            error = res.error
                                            if (!cell.inMonth) displayMonth = YearMonth.from(d)
                                        },
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Text(
                                        d.dayOfMonth.toString(),
                                        style = MaterialTheme.typography.bodyMedium.merge(AmountStyle).copy(
                                            fontWeight = if (isEdge || cell.isToday) FontWeight.Bold else FontWeight.Normal,
                                        ),
                                        color = fg,
                                    )
                                }
                            }
                        }
                    }

                    Text(
                        rangePreviewText(startDate, endDate),
                        style = MaterialTheme.typography.titleSmall.merge(AmountStyle),
                        color = MaterialTheme.colorScheme.primary,
                    )
                    error?.let { Notice(it, Tone.WARN) }
                }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    SecondaryButton(
                        text = "Tozalaş",
                        onClick = {
                            startDate = today
                            endDate = today
                            displayMonth = YearMonth.from(today)
                            error = null
                        },
                        modifier = Modifier.weight(1f),
                    )
                    PrimaryButton(
                        text = "Qöllaş",
                        enabled = startDate != null,
                        onClick = {
                            val s = startDate ?: return@PrimaryButton
                            val e = endDate ?: s
                            val sel = if (s.isAfter(e)) DateSelection.Range(e, s) else DateSelection.Range(s, e)
                            onApply(sel)
                        },
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }
    }
}
