package com.dsdelivery.admin.ui

import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.DirectionsWalk
import androidx.compose.material.icons.filled.CreditCard
import androidx.compose.material.icons.filled.DeliveryDining
import androidx.compose.material.icons.filled.LocalTaxi
import androidx.compose.material.icons.filled.ShoppingBag
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import com.dsdelivery.admin.ui.kit.DsIcons
import com.dsdelivery.admin.ui.kit.toneColors
import java.time.Instant
import kotlin.math.roundToInt
import kotlinx.coroutines.delay

private val PIN = 34.dp
private val RING = 4.dp

/** The minutes on the road move on by themselves between two answers of the server. */
@Composable
fun rememberRoadClock(running: Boolean): Instant {
    val now by produceState(Instant.now(), running) {
        value = Instant.now()
        while (running) { delay(15_000); value = Instant.now() }
    }
    return now
}

/**
 * The order's road: from the restaurant over an arc to the customer, the badge stands where the order is now (owner's choice 2026-12-21).
 * [onTint] = inside a red or amber card; [alarm] = the colour of that card's band.
 */
@Composable
fun OrderRoad(s: RoadState, onTint: Boolean, alarm: Color, modifier: Modifier = Modifier) {
    val colors = MaterialTheme.colorScheme
    val base = if (onTint) colors.surface else colors.background
    val dark = colors.background.luminance() < 0.5f
    val running = s.look == RoadLook.RUNNING
    val hue = when (s.look) {
        RoadLook.RUNNING -> colors.primary
        RoadLook.URGENT -> alarm
        RoadLook.DELIVERED -> OkColor
        RoadLook.CLOSED -> colors.onSurfaceVariant
    }
    val tail = if (running) lerp(colors.primaryContainer, colors.primary, if (dark) 0.25f else 0.45f) else lerp(base, hue, 0.45f)
    val wash = when (s.look) {
        RoadLook.RUNNING -> lerp(base, colors.primaryContainer, if (dark) 0.52f else 1f)
        RoadLook.CLOSED -> lerp(base, hue, 0.10f)
        else -> lerp(base, hue, if (dark) 0.20f else 0.12f)
    }
    val spoken = listOf(s.title, "${s.figure} ${s.unit}".trim(), s.note, if (s.start.isEmpty()) "" else "Tuşgan vaqti ${s.start}").filter { it.isNotEmpty() }.joinToString(". ")

    Column(
        modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(base)
            .drawBehind { drawRect(Brush.radialGradient(listOf(wash, base), center = Offset.Zero, radius = size.width * 0.8f)) }
            .padding(start = 14.dp, end = 14.dp, top = 16.dp, bottom = 12.dp)
            .clearAndSetSemantics { contentDescription = spoken },
    ) {
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val arc = RoadArc(maxWidth.value)
            val place by animateFloatAsState(s.at, tween(900, easing = FastOutSlowInEasing), label = "place")
            val rest = colors.outline
            Canvas(Modifier.fillMaxWidth().height(94.dp)) {
                val k = density
                fun path(to: Float) = Path().apply {
                    val (c, e) = arc.cut(to)
                    moveTo(arc.start.x * k, arc.start.y * k); quadraticBezierTo(c.x * k, c.y * k, e.x * k, e.y * k)
                }
                drawPath(path(1f), rest, style = Stroke(3.dp.toPx(), cap = StrokeCap.Round, pathEffect = PathEffect.dashPathEffect(floatArrayOf(0.5f, 9.dp.toPx()))))
                val endX = arc.at(place).x * k
                drawPath(path(place), Brush.horizontalGradient(listOf(tail, hue), startX = arc.start.x * k, endX = maxOf(endX, arc.start.x * k + 40.dp.toPx())), style = Stroke(5.dp.toPx(), cap = StrokeCap.Round))
            }
            val delivered = s.look == RoadLook.DELIVERED
            val calm = if (dark) lerp(base, colors.primaryContainer, 0.75f) else colors.primaryContainer
            Badge(DsIcons.StoreSolid, arc.start, if (delivered) toneOkContainer() else calm, if (delivered) OkColor else colors.primary, base)
            if (delivered) Badge(DsIcons.Check, arc.end, toneOkContainer(), OkColor, base)
            else {
                Badge(DsIcons.HomeSolid, arc.end, colors.surfaceVariant, colors.onSurfaceVariant, base)
                val lit = running && dark // white on the dark card, the way a headlight stands out
                Knob(roadIcon(s.mark), arc.at(place), if (lit) colors.onSurface else hue, if (lit) colors.primaryContainer else if (running) colors.onPrimary else base, hue, base, pulsing = s.look != RoadLook.CLOSED)
            }
            // Under the arc: grows downwards when the phone uses large letters.
            Column(Modifier.fillMaxWidth().padding(start = 40.dp, end = 40.dp, top = 47.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                if (s.figure.isNotEmpty()) Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(s.figure, style = MaterialTheme.typography.displayMedium.merge(AmountStyle), color = if (running) colors.onSurface else hue, maxLines = 1, modifier = Modifier.alignByBaseline())
                    if (s.unit.isNotEmpty()) Text(s.unit, style = MaterialTheme.typography.labelLarge, color = colors.onSurfaceVariant, maxLines = 1, modifier = Modifier.alignByBaseline())
                }
                Text(s.title, style = MaterialTheme.typography.titleMedium, maxLines = 2, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 2.dp))
            }
        }
        Row(Modifier.fillMaxWidth().padding(top = 10.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(s.start, style = MaterialTheme.typography.labelMedium.merge(AmountStyle), color = colors.onSurfaceVariant, maxLines = 1)
            Text(
                s.note, style = MaterialTheme.typography.labelMedium, color = if (s.look == RoadLook.URGENT) hue else colors.onSurfaceVariant,
                maxLines = 2, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.End, modifier = Modifier.weight(1f),
            )
        }
    }
}

@Composable
private fun toneOkContainer(): Color = toneColors(Tone.OK).second

private fun roadIcon(m: RoadMark): ImageVector = when (m) {
    RoadMark.BELL -> DsIcons.BellFilled
    RoadMark.CARD -> Icons.Filled.CreditCard
    RoadMark.POT -> DsIcons.PotSolid
    RoadMark.BAG -> Icons.Filled.ShoppingBag
    RoadMark.SCOOTER -> Icons.Filled.DeliveryDining
    RoadMark.TAXI -> Icons.Filled.LocalTaxi
    RoadMark.WALK -> Icons.AutoMirrored.Filled.DirectionsWalk
    RoadMark.CHECK -> DsIcons.Check
    RoadMark.CLOSED -> DsIcons.Close
}

private fun Modifier.centredAt(p: ArcPoint, size: Dp): Modifier =
    offset { IntOffset(((p.x - size.value / 2) * density).roundToInt(), ((p.y - size.value / 2) * density).roundToInt()) }

/** A round end of the road; the ring in the card's colour cuts it off from the line. */
@Composable
private fun Badge(icon: ImageVector, at: ArcPoint, fill: Color, ink: Color, ring: Color) {
    Box(
        Modifier.centredAt(at, PIN).size(PIN).drawBehind { drawCircle(ring, radius = size.minDimension / 2 + RING.toPx()) }.background(fill, CircleShape),
        contentAlignment = Alignment.Center,
    ) { Icon(icon, contentDescription = null, tint = ink, modifier = Modifier.size(19.dp)) }
}

/** Where the order is now: a soft glow, and a slow wave while something is still expected. */
@Composable
private fun Knob(icon: ImageVector, at: ArcPoint, fill: Color, ink: Color, glow: Color, ring: Color, pulsing: Boolean) {
    val wave = if (pulsing) {
        val t = rememberInfiniteTransition(label = "wave")
        t.animateFloat(0f, 1f, infiniteRepeatable(tween(2200, easing = LinearOutSlowInEasing), RepeatMode.Restart), label = "wave")
    } else null
    Box(
        Modifier.centredAt(at, PIN).size(PIN).drawBehind {
            val r = size.minDimension / 2
            drawCircle(Brush.radialGradient(listOf(glow.copy(alpha = 0.45f), glow.copy(alpha = 0f)), radius = r * 1.75f), radius = r * 1.75f)
            drawCircle(ring, radius = r + RING.toPx())
            wave?.value?.let { v -> drawCircle(glow.copy(alpha = 0.6f * (1f - v)), radius = r * (1f + 0.7f * v), style = Stroke(2.dp.toPx())) }
        }.background(fill, CircleShape),
        contentAlignment = Alignment.Center,
    ) { Icon(icon, contentDescription = null, tint = ink, modifier = Modifier.size(22.dp)) }
}
