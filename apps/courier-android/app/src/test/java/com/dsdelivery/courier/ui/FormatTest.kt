package com.dsdelivery.courier.ui

import org.junit.Assert.assertEquals
import org.junit.Test

class FormatTest {
    @Test fun mmssFormatsCountdown() {
        assertEquals("0:40", mmss(40))
        assertEquals("9:59", mmss(599))
        assertEquals("0:00", mmss(-5))
    }

    @Test fun dialableKeepsDigitsAndPlus() {
        assertEquals("+998901234567", dialable("+998 90-123-45-67"))
    }

    @Test fun transportLabels() {
        assertEquals("Moto", transportLabel("MOTO"))
        assertEquals("Maşina", transportLabel("CAR"))
    }
}
