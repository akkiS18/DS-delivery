package com.dsdelivery.admin.ui

import com.dsdelivery.admin.data.RestaurantPauseResponse
import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.LocalDate
import java.time.LocalDateTime

class RestaurantPauseTest {
    private val eve = LocalDate.of(2026, 12, 31)

    @Test fun `the opening day starts from tomorrow, after midnight from this morning`() {
        val days = openDayChoices(LocalDateTime.of(2026, 12, 31, 15, 0))
        assertEquals(LocalDate.of(2027, 1, 1), days.first())
        assertEquals(LocalDate.of(2027, 1, 10), days.last())
        assertEquals(LocalDate.of(2027, 1, 1), openDayChoices(LocalDateTime.of(2027, 1, 1, 1, 0)).first())
        assertEquals("Ertaga, 1-yanvar", openDayText(days[0], eve))
        assertEquals("3-yanvar", openDayText(days[2], eve))
        assertEquals("2027-01-03", days[2].toString()) // what the server is sent
    }

    @Test fun `a closed restaurant says why and until when, in Tashkent time`() {
        assertEquals("Bayram: 3-yanvar 10:00 gaça yopiq", pauseText("HOLIDAY", "2027-01-03T05:00:00.000Z"))
        assertEquals("Vaqtinça 3-yanvar 10:00 gaça yopiq", pauseText("OTHER", "2027-01-03T05:00:00.000Z"))
        assertEquals("Vaqtinça yopiq", pauseText(null, null))
        assertEquals("Ta’mir: yopiq", pauseText("REPAIR", null))
    }

    @Test fun `orders nobody accepted yet are named`() {
        assertEquals("Turon yopildi. Bayram: 3-yanvar 10:00 gaça yopiq.", pauseDoneText("Turon", "HOLIDAY", RestaurantPauseResponse("CHANGED", "2027-01-03T05:00:00.000Z")))
        assertEquals("Turon yopildi. Vaqtinça yopiq. 2 ta buyurtma hali qabul qilinmagan edi: mijozga qönğiroq qiling.", pauseDoneText("Turon", "OTHER", RestaurantPauseResponse("CHANGED", null, 2)))
    }
}
