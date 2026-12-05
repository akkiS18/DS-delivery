package com.dsdelivery.courier.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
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

    @Test fun somFormatsRoundThousandsCleanly() {
        assertEquals("10 000 so‘m", som(10_000))
        assertEquals("11 000 сум", som(11_000, stringsFor(AppLang.RU).somSuffix))
        assertEquals("12 000 сўм", som(12_000, stringsFor(AppLang.UZ_CYR).somSuffix))
        assertEquals("10 000 söm", som(10_000, stringsFor(AppLang.UZ_NEW).somSuffix))
    }

    @Test fun transportLabelsAcrossLanguages() {
        assertEquals("Moto", transportLabel("MOTO"))
        assertEquals("Mashina", transportLabel("CAR"))
        assertEquals("Maşina", transportLabel("CAR", stringsFor(AppLang.UZ_NEW)))
        assertEquals("Машина", transportLabel("CAR", stringsFor(AppLang.UZ_CYR)))
        assertEquals("Авто", transportLabel("CAR", stringsFor(AppLang.RU)))
    }

    @Test fun languagePreferencesResolveAndHaveAllCoreStrings() {
        assertEquals(AppLang.UZ_OLD, AppLang.fromCode(null))
        assertEquals(AppLang.UZ_OLD, AppLang.fromCode("unknown"))
        assertEquals(AppLang.RU, AppLang.fromCode("ru"))
        AppLang.entries.forEach { lang ->
            val s = stringsFor(lang)
            assertTrue(s.tabOrders.isNotBlank())
            assertTrue(s.loginBtn.isNotBlank())
            assertTrue(s.acceptBtn.isNotBlank())
            assertTrue(s.balanceTodayHero.isNotBlank())
        }
    }
}
