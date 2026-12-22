package com.dsdelivery.restaurant.data.print

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.DashPathEffect
import android.graphics.Paint
import android.graphics.Typeface

/** Draws a receipt as black dots. Drawn, not sent as text: printers do not know ‘ and Cyrillic letters, a picture looks the same on all of them. */
object ReceiptPainter {
    fun paint(lines: List<ReceiptLine>, width: Int): BooleanArray {
        val k = width / 576f
        val margin = 8f * k
        fun paintOf(l: ReceiptLine) = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.BLACK
            typeface = Typeface.create(Typeface.MONOSPACE, if (l.bold) Typeface.BOLD else Typeface.NORMAL)
            // Narrow paper keeps letters readable: they shrink less than the paper does.
            textSize = when (l.size) { ReceiptLine.Size.NORMAL -> 26f; ReceiptLine.Size.DISH -> 32f; ReceiptLine.Size.CODE -> 58f } * (if (k < 1f) 0.86f else 1f)
        }
        class Row(val line: ReceiptLine, val paint: Paint, val texts: List<String>, val height: Float)
        val rows = lines.map { l ->
            val p = paintOf(l)
            if (l.rule) Row(l, p, emptyList(), 22f) else {
                val room = width - 2 * margin - (if (l.boxed) 2 * margin else 0f) - (l.right?.let { p.measureText(" $it") } ?: 0f)
                val texts = wrap(l.text, room) { p.measureText(it) }
                Row(l, p, texts, texts.size * p.fontSpacing + if (l.boxed) 36f else 4f)
            }
        }
        val height = rows.sumOf { it.height.toDouble() }.toInt() + 24
        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap).apply { drawColor(Color.WHITE) }
        var y = 12f
        for (r in rows) {
            if (r.line.rule) {
                val dash = Paint().apply { color = Color.BLACK; strokeWidth = 2f; style = Paint.Style.STROKE; pathEffect = DashPathEffect(floatArrayOf(10f, 7f), 0f) }
                canvas.drawLine(margin, y + 10f, width - margin, y + 10f, dash)
            } else {
                var base = y + (if (r.line.boxed) 16f else 0f) - r.paint.ascent()
                r.texts.forEachIndexed { i, t ->
                    val x = if (r.line.center) (width - r.paint.measureText(t)) / 2 else margin
                    canvas.drawText(t, x, base, r.paint)
                    if (i == 0) r.line.right?.let { canvas.drawText(it, width - margin - r.paint.measureText(it), base, r.paint) }
                    base += r.paint.fontSpacing
                }
                if (r.line.boxed) canvas.drawRect(margin, y + 6f, width - margin, y + r.height - 6f, Paint().apply { color = Color.BLACK; style = Paint.Style.STROKE; strokeWidth = 2f })
            }
            y += r.height
        }
        val px = IntArray(width * height)
        bitmap.getPixels(px, 0, width, 0, 0, width, height)
        bitmap.recycle()
        return BooleanArray(px.size) { (px[it] and 0xFF) < 128 }
    }
}
