package com.dsdelivery.admin.ui.kit

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentSize
import androidx.compose.foundation.pager.PagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ScrollableTabRow
import androidx.compose.material3.Tab
import androidx.compose.material3.TabPosition
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.lerp
import com.dsdelivery.admin.ui.Tone

/** Tabs over a pager, with a count each. The line under them follows the finger while a page is being swiped. [fill] = they share the whole width. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun SwipeTabStrip(pager: PagerState, tabs: List<Pair<String, Int>>, fill: Boolean = false, onSelect: (Int) -> Unit) {
    val colors = MaterialTheme.colorScheme
    val line: @Composable (List<TabPosition>) -> Unit = { spots ->
        val at = (pager.currentPage + pager.currentPageOffsetFraction).coerceIn(0f, spots.lastIndex.toFloat())
        val from = spots[at.toInt()]
        val to = spots[(at.toInt() + 1).coerceAtMost(spots.lastIndex)]
        val part = at - at.toInt()
        val inset = if (fill) 56.dp else 10.dp
        Box(
            Modifier.fillMaxWidth().wrapContentSize(Alignment.BottomStart).offset(x = lerp(from.left, to.left, part)).width(lerp(from.width, to.width, part)).padding(horizontal = inset).height(3.dp)
                .background(colors.primary, RoundedCornerShape(topStart = 3.dp, topEnd = 3.dp)),
        )
    }
    val row: @Composable () -> Unit = {
        tabs.forEachIndexed { i, (label, n) ->
            val selected = pager.currentPage == i
            Tab(selected = selected, onClick = { onSelect(i) }, selectedContentColor = colors.primary, unselectedContentColor = colors.onSurfaceVariant) {
                Row(Modifier.height(48.dp).padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(label, style = MaterialTheme.typography.labelLarge, color = LocalContentColor.current, maxLines = 1, softWrap = false)
                    if (n > 0) Box(
                        Modifier.defaultMinSize(minWidth = 20.dp, minHeight = 20.dp).background(if (selected) colors.primary else colors.surfaceVariant, CircleShape).padding(horizontal = 6.dp),
                        contentAlignment = Alignment.Center,
                    ) { Text(n.toString(), style = MaterialTheme.typography.labelSmall, color = if (selected) colors.onPrimary else colors.onSurfaceVariant) }
                }
            }
        }
    }
    if (fill) TabRow(selectedTabIndex = pager.currentPage, containerColor = colors.surface, contentColor = colors.primary, indicator = line, tabs = row)
    else ScrollableTabRow(selectedTabIndex = pager.currentPage, edgePadding = 4.dp, containerColor = colors.surface, contentColor = colors.primary, indicator = line, tabs = row)
}

/** An icon of a top bar (48 dp, no frame). */
@Composable
fun BarIcon(icon: ImageVector, label: String, onClick: () -> Unit, enabled: Boolean = true) {
    IconButton(onClick = onClick, enabled = enabled) { Icon(icon, contentDescription = label, modifier = Modifier.size(22.dp)) }
}

/** The search box inside a top bar: takes the title's place and the keyboard at once. */
@Composable
fun BarSearchField(value: String, onValueChange: (String) -> Unit) {
    val focus = remember { FocusRequester() }
    val keyboard = LocalSoftwareKeyboardController.current
    val colors = MaterialTheme.colorScheme
    LaunchedEffect(Unit) { if (value.isEmpty()) runCatching { focus.requestFocus() } }
    BasicTextField(
        value = value, onValueChange = { if (it.length <= 80) onValueChange(it) }, singleLine = true, cursorBrush = SolidColor(colors.primary),
        textStyle = MaterialTheme.typography.titleMedium.copy(color = colors.onSurface),
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search), keyboardActions = KeyboardActions(onSearch = { keyboard?.hide() }),
        modifier = Modifier.fillMaxWidth().focusRequester(focus).semantics { contentDescription = "Qidiruv" },
        decorationBox = { field ->
            Box(Modifier.height(48.dp), contentAlignment = Alignment.CenterStart) {
                if (value.isEmpty()) Text("Qidiruv", style = MaterialTheme.typography.titleMedium, color = colors.onSurfaceVariant, maxLines = 1)
                field()
            }
        },
    )
}

/** The call button of somebody whose number is missing: the same place and size, amber, with a plus. */
@Composable
fun AddPhoneAction(label: String, enabled: Boolean = true, onClick: () -> Unit) {
    val (fg, bg) = toneColors(Tone.WARN)
    Box {
        IconAction(DsIcons.Phone, label, onClick, enabled = enabled, container = bg, content = fg)
        Box(Modifier.align(Alignment.TopEnd).padding(6.dp).size(15.dp).background(fg, CircleShape), contentAlignment = Alignment.Center) {
            Icon(DsIcons.Plus, contentDescription = null, tint = bg, modifier = Modifier.size(11.dp))
        }
    }
}

/** One line of a [DotsMenu]. */
class MenuAction(val label: String, val icon: ImageVector, val tone: Tone = Tone.NEUTRAL, val enabled: Boolean = true, val onClick: () -> Unit)

/** What is used rarely, behind three dots: an icon AND words, because these are not everyday buttons. */
@Composable
fun DotsMenu(actions: List<MenuAction>, enabled: Boolean = true) {
    if (actions.isEmpty()) return
    var open by remember { mutableStateOf(false) }
    Box {
        BarIcon(DsIcons.Dots, "Yana amallar", { open = true }, enabled = enabled)
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) { MenuLines(actions) { open = false } }
    }
}

@Composable
fun MenuLines(actions: List<MenuAction>, onPicked: () -> Unit) {
    actions.forEach { a ->
        val color = if (a.tone == Tone.NEUTRAL) MaterialTheme.colorScheme.onSurface else toneColors(a.tone).first
        DropdownMenuItem(
            text = { Text(a.label, style = MaterialTheme.typography.labelLarge, color = color) },
            leadingIcon = { Icon(a.icon, contentDescription = null, tint = if (a.tone == Tone.NEUTRAL) MaterialTheme.colorScheme.onSurfaceVariant else color, modifier = Modifier.size(20.dp)) },
            enabled = a.enabled, onClick = { onPicked(); a.onClick() },
        )
    }
}
