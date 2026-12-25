package com.dsdelivery.restaurant.ui.components

import android.app.Activity
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Fastfood
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.outlined.CreditCard
import androidx.compose.material.icons.outlined.Payments
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import coil.request.ImageRequest
import com.dsdelivery.restaurant.ui.theme.BrandPrimary
import com.dsdelivery.restaurant.ui.theme.BrandPrimaryDark
import com.dsdelivery.restaurant.ui.theme.CanvasGrey
import com.dsdelivery.restaurant.ui.theme.DividerLine
import com.dsdelivery.restaurant.ui.theme.ErrorRed
import com.dsdelivery.restaurant.ui.theme.Ink
import com.dsdelivery.restaurant.ui.theme.InkSoft
import com.dsdelivery.restaurant.ui.theme.PillSelected
import com.dsdelivery.restaurant.ui.theme.SwitchOff
import com.dsdelivery.restaurant.ui.theme.TextSecondary
import com.dsdelivery.restaurant.ui.theme.WarningBg
import com.dsdelivery.restaurant.ui.theme.WarningText

// The shared pieces of the "variant C" look (owner 2026-12-23): white screens, a big title with icons on the right, pills, round
// avatars, plain rows with a line under them. Screens use these instead of drawing their own bars, chips and switches.

/** Colours of a Material title bar on the inner screens: white with dark text. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun dsBarColors() = TopAppBarDefaults.topAppBarColors(
    containerColor = Color.White, scrolledContainerColor = Color.White,
    titleContentColor = Ink, navigationIconContentColor = Ink, actionIconContentColor = Ink
)

/** The status bar takes the colour of the screen under it while that screen is open (white everywhere else). */
@Composable
fun StatusBarTint(color: Color) {
    val view = LocalView.current
    if (view.isInEditMode) return
    DisposableEffect(color) {
        val window = (view.context as? Activity)?.window
        @Suppress("DEPRECATION")
        window?.statusBarColor = color.toArgb()
        onDispose {
            @Suppress("DEPRECATION")
            window?.statusBarColor = Color.White.toArgb()
        }
    }
}

/** Title of one of the four main screens. */
@Composable
fun MainHeader(title: String, actions: @Composable RowScope.() -> Unit = {}) {
    Row(
        modifier = Modifier.fillMaxWidth().background(Color.White).statusBarsPadding().heightIn(min = 60.dp).padding(start = 16.dp, end = 4.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(title, fontSize = 24.sp, lineHeight = 30.sp, fontWeight = FontWeight.ExtraBold, color = Ink, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        actions()
    }
}

@Composable
fun HeaderIcon(icon: ImageVector, label: String, onClick: () -> Unit) {
    IconButton(onClick = onClick) { Icon(icon, contentDescription = label, tint = Ink, modifier = Modifier.size(25.dp)) }
}

/** An inner screen: back arrow, title, white bar. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BackBar(title: String, onBack: () -> Unit, actions: @Composable RowScope.() -> Unit = {}) {
    androidx.compose.material3.TopAppBar(
        title = { Text(title, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis) },
        navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Orqaga") } },
        actions = actions, colors = dsBarColors()
    )
}

@Composable
fun DsSwitch(checked: Boolean, label: String, onChange: (Boolean) -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true) {
    Switch(
        checked = checked, onCheckedChange = onChange, enabled = enabled, modifier = modifier.semantics { contentDescription = label },
        colors = SwitchDefaults.colors(
            checkedThumbColor = Color.White, checkedTrackColor = BrandPrimary,
            uncheckedThumbColor = Color.White, uncheckedTrackColor = SwitchOff, uncheckedBorderColor = SwitchOff
        )
    )
}

@Composable
fun DsPill(text: String, selected: Boolean, onClick: () -> Unit) {
    Box(
        modifier = Modifier.height(44.dp).clip(CircleShape).background(if (selected) PillSelected else CanvasGrey)
            .selectable(selected = selected, role = Role.Tab, onClick = onClick).padding(horizontal = 16.dp),
        contentAlignment = Alignment.Center
    ) { Text(text, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = if (selected) BrandPrimaryDark else InkSoft, maxLines = 1) }
}

/** Pills in one line that scrolls sideways. */
@Composable
fun <T> PillRow(items: List<T>, selected: T, label: (T) -> String, onSelect: (T) -> Unit, modifier: Modifier = Modifier, side: Dp = 12.dp) {
    Row(modifier = modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = side, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        items.forEach { DsPill(label(it), it == selected) { onSelect(it) } }
    }
}

/** Grey rounded search box; [onClose] puts a cross on the right that also closes it. */
@Composable
fun SearchBox(value: String, onChange: (String) -> Unit, modifier: Modifier = Modifier, onClose: (() -> Unit)? = null) {
    Row(
        modifier = modifier.fillMaxWidth().height(48.dp).clip(CircleShape).background(CanvasGrey).padding(start = 16.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Icon(Icons.Default.Search, contentDescription = null, tint = TextSecondary, modifier = Modifier.size(22.dp))
        Spacer(Modifier.width(10.dp))
        Box(modifier = Modifier.weight(1f)) {
            if (value.isEmpty()) Text("Qidirish", fontSize = 16.sp, color = TextSecondary)
            BasicTextField(
                value = value, onValueChange = onChange, singleLine = true, textStyle = TextStyle(fontSize = 16.sp, color = Ink), cursorBrush = SolidColor(BrandPrimary),
                modifier = Modifier.fillMaxWidth().semantics { contentDescription = "Qidirish" }
            )
        }
        if (value.isNotEmpty() || onClose != null) {
            IconButton(onClick = { if (onClose != null) onClose() else onChange("") }) {
                Icon(Icons.Default.Close, contentDescription = if (onClose != null) "Qidiruvni yopish" else "Tozalash", tint = TextSecondary, modifier = Modifier.size(20.dp))
            }
        }
    }
}

@Composable
fun Avatar(color: Color, size: Dp = 56.dp, content: @Composable () -> Unit) {
    Box(modifier = Modifier.size(size).clip(CircleShape).background(color), contentAlignment = Alignment.Center) { content() }
}

/** A dish picture; the plate icon when there is none. */
@Composable
fun DishPhoto(url: String?, size: Dp, shape: androidx.compose.ui.graphics.Shape = CircleShape, modifier: Modifier = Modifier) {
    Box(modifier = modifier.size(size).clip(shape).background(CanvasGrey), contentAlignment = Alignment.Center) {
        if (url.isNullOrBlank()) Icon(Icons.Default.Fastfood, contentDescription = null, tint = BrandPrimary.copy(alpha = 0.6f), modifier = Modifier.size(size / 2.2f))
        else AsyncImage(
            model = ImageRequest.Builder(LocalContext.current).data(url).crossfade(true).build(),
            contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize()
        )
    }
}

@Composable
fun CountBadge(count: Int, modifier: Modifier = Modifier, color: Color = ErrorRed) {
    if (count <= 0) return
    Box(modifier = modifier.defaultMinSize(minWidth = 20.dp, minHeight = 20.dp).clip(CircleShape).background(color).padding(horizontal = 5.dp), contentAlignment = Alignment.Center) {
        Text(if (count > 99) "99+" else count.toString(), fontSize = 13.sp, lineHeight = 18.sp, fontWeight = FontWeight.Bold, color = Color.White)
    }
}

/** How the customer pays: the first thing the owner wants to see on an order. The word stands beside the colour. */
@Composable
fun PayTag(cash: Boolean, modifier: Modifier = Modifier) {
    val fg = if (cash) Color(0xFF713F12) else Color(0xFF4C1D95)
    Row(
        modifier = modifier.clip(CircleShape).background(if (cash) Color(0xFFFDE68A) else Color(0xFFDDD6FE)).padding(horizontal = 9.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Icon(if (cash) Icons.Outlined.Payments else Icons.Outlined.CreditCard, contentDescription = null, tint = fg, modifier = Modifier.size(16.dp))
        Spacer(Modifier.width(5.dp))
        Text(if (cash) "Naqd" else "Karta", fontSize = 14.sp, lineHeight = 18.sp, fontWeight = FontWeight.Bold, color = fg)
    }
}

enum class NoticeTone { WARN, DANGER, CALM }

/** One line under the title that asks for something: text, an optional second line and one word to tap. */
@Composable
fun NoticeStrip(text: String, tone: NoticeTone = NoticeTone.WARN, detail: String? = null, icon: ImageVector? = null, action: String? = null, onAction: () -> Unit = {}) {
    val bg = when (tone) { NoticeTone.WARN -> WarningBg; NoticeTone.DANGER -> ErrorRed; NoticeTone.CALM -> Ink }
    val fg = if (tone == NoticeTone.WARN) WarningText else Color.White
    Surface(color = bg, shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp)) {
        Row(modifier = Modifier.heightIn(min = 48.dp).padding(start = 14.dp, end = if (action == null) 14.dp else 4.dp, top = 2.dp, bottom = 2.dp), verticalAlignment = Alignment.CenterVertically) {
            if (icon != null) { Icon(icon, contentDescription = null, tint = fg, modifier = Modifier.size(20.dp)); Spacer(Modifier.width(10.dp)) }
            Column(modifier = Modifier.weight(1f).padding(vertical = 6.dp)) {
                Text(text, color = fg, fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold)
                if (detail != null) Text(detail, color = fg, fontSize = 13.sp, lineHeight = 17.sp)
            }
            if (action != null) TextButton(onClick = onAction) { Text(action, color = fg, fontWeight = FontWeight.Bold) }
        }
    }
}

/** A white rounded block of rows, like one group of Telegram's settings. */
@Composable
fun RowGroup(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Surface(color = Color.White, shape = RoundedCornerShape(18.dp), modifier = modifier.fillMaxWidth()) { Column(content = content) }
}

/** One row of a group: coloured icon square, name, a value or [trailing], and an arrow when it opens something. */
@Composable
fun SettingRow(
    icon: ImageVector, iconBg: Color, title: String, onClick: (() -> Unit)?, last: Boolean = false, value: String? = null, valueColor: Color = TextSecondary,
    trailing: (@Composable () -> Unit)? = null
) {
    Row(
        modifier = Modifier.fillMaxWidth().then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier).padding(start = 14.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(modifier = Modifier.size(30.dp).clip(RoundedCornerShape(8.dp)).background(iconBg), contentAlignment = Alignment.Center) {
            Icon(icon, contentDescription = null, tint = Color.White, modifier = Modifier.size(19.dp))
        }
        Spacer(Modifier.width(14.dp))
        Column(modifier = Modifier.weight(1f)) {
            Row(modifier = Modifier.fillMaxWidth().heightIn(min = 51.dp).padding(end = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(title, fontSize = 16.sp, lineHeight = 21.sp, color = Ink, modifier = Modifier.weight(1f).padding(vertical = 6.dp))
                if (value != null) Text(value, fontSize = 15.sp, color = valueColor, maxLines = 1, modifier = Modifier.padding(start = 8.dp))
                trailing?.invoke()
                if (onClick != null && trailing == null) Icon(Icons.Default.ChevronRight, contentDescription = null, tint = SwitchOff, modifier = Modifier.padding(start = 4.dp).size(20.dp))
            }
            if (!last) HorizontalDivider(color = DividerLine)
        }
    }
}
