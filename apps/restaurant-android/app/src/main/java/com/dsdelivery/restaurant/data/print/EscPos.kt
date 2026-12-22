package com.dsdelivery.restaurant.data.print

import java.io.ByteArrayOutputStream

/** The few ESC/POS commands every small receipt printer knows. Pure: no Android here. */
object EscPos {
    /** Dots across the paper. */
    const val DOTS_58 = 384
    const val DOTS_80 = 576
    /** Rows sent in one picture command: cheap printers have a small memory. */
    const val BAND_ROWS = 128

    fun dots(paperMm: Int): Int = if (paperMm == 58) DOTS_58 else DOTS_80

    private val INIT = byteArrayOf(0x1B, 0x40)
    /** Real-time question "is there paper?" (DLE EOT 4). Many cheap printers do not answer it. */
    val ASK_PAPER = byteArrayOf(0x10, 0x04, 0x04)

    /** The answer to [ASK_PAPER]: both end-of-paper bits. */
    fun paperIsOut(answer: Int): Boolean = answer and 0x60 == 0x60

    /**
     * [black] = one flag per dot, row by row, [width] dots a row (a multiple of 8). Wide paper has a cutter; a printer without one ignores the
     * command, but on 58 mm it is not sent at all, there the paper is only pushed out to be torn.
     */
    fun picture(black: BooleanArray, width: Int, copies: Int, cut: Boolean): ByteArray {
        require(width % 8 == 0 && width > 0 && black.size % width == 0) { "picture size" }
        val rows = black.size / width
        val stride = width / 8
        val out = ByteArrayOutputStream()
        repeat(copies.coerceIn(1, 5)) {
            out.write(INIT)
            var y = 0
            while (y < rows) {
                val h = minOf(BAND_ROWS, rows - y)
                out.write(byteArrayOf(0x1D, 0x76, 0x30, 0, (stride and 0xFF).toByte(), (stride shr 8).toByte(), (h and 0xFF).toByte(), (h shr 8).toByte()))
                for (row in y until y + h) for (b in 0 until stride) {
                    var v = 0
                    for (bit in 0 until 8) if (black[row * width + b * 8 + bit]) v = v or (0x80 shr bit)
                    out.write(v)
                }
                y += h
            }
            out.write(byteArrayOf(0x1B, 0x64, 4)) // four lines of empty paper
            if (cut) out.write(byteArrayOf(0x1D, 0x56, 0x42, 0))
        }
        return out.toByteArray()
    }
}
