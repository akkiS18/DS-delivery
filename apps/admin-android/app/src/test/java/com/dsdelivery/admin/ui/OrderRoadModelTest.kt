package com.dsdelivery.admin.ui

import com.dsdelivery.admin.data.TodayOrderCustomer
import com.dsdelivery.admin.data.TodayOrderDelivery
import com.dsdelivery.admin.data.TodayOrderDto
import com.dsdelivery.admin.data.TodayOrderTrack
import java.time.Instant
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The road on the order card: the badge stands where the server says the order is, and the minutes are never invented. */
class OrderRoadModelTest {
    private val now = Instant.parse("2026-12-21T04:17:30Z")
    private fun t(hm: String?) = hm?.let { "2026-12-21T$it:00.000Z" }

    /** Steps as "KEY" to "HH:mm"; [reached] of them are done, the last reached one is the current one. */
    private fun order(reached: Int, vararg steps: Pair<String, String?>, mode: String = "COURIER", stage: String = "IN_PROGRESS", pay: String = "CASH", reason: String? = null) = TodayOrderDto(
        code = "K7M2P", createdAt = "2026-12-21T04:02:00.000Z", status = "X", stage = stage, restaurantName = "Muslima", totalSom = 86_000, paymentMethod = pay, items = null,
        customer = TodayOrderCustomer(null, null, null, "APP", 3), delivery = TodayOrderDelivery(mode, "manzil", null, null, null, null, null, null),
        rating = null, tickets = 0, steps = null, closeReason = reason,
        track = steps.mapIndexed { i, (k, at) ->
            TodayOrderTrack(k, if (k == "DONE") "Yetkazildi" else k, t(at), if (stage == "DELIVERED" || i < reached - 1) "DONE" else if (i == reached - 1) "CURRENT" else "FUTURE")
        },
    )
    private val all = arrayOf("PLACED" to "04:02", "ACCEPTED" to "04:03", "READY" to "04:11", "ON_WAY" to "04:14", "DONE" to null)
    private fun road(o: TodayOrderDto, kind: String? = null, age: Long? = null) = roadOf(o, kind, age, now)!!

    @Test fun `each step says how long it has lasted`() {
        assertEquals(listOf("15", "daq", "Javob kutilmoqda"), road(order(1, *all)).let { listOf(it.figure, it.unit, it.title) })
        val cook = road(order(2, *all))
        assertEquals(listOf("14", "Tayyorlanmoqda", "Restoran 1 daqiqada qabul qildi"), listOf(cook.figure, cook.title, cook.note))
        assertEquals(listOf("6", "Kuryer kutilmoqda", "Tayyorlaş 8 daq"), road(order(3, *all)).let { listOf(it.figure, it.title, it.note) })
        val way = road(order(4, *all))
        assertEquals(listOf("3", "Kuryer yölda", "Buyurtma tuşganiga 15 daqiqa böldi"), listOf(way.figure, way.title, way.note))
        assertEquals(RoadMark.SCOOTER, way.mark)
        assertEquals("the badge only moves forward", listOf(0.17f, 0.33f, 0.52f, 0.70f), (1..4).map { road(order(it, *all)).at })
    }

    @Test fun `the way of delivery changes the words, not the place`() {
        fun ready(mode: String) = road(order(3, "PLACED" to "04:02", "ACCEPTED" to "04:03", "READY" to "04:11", "DONE" to null, mode = mode))
        assertEquals(listOf("Mijoz kutilmoqda", "Restoran yetkazadi", "Taksi kutilmoqda"), listOf("PICKUP", "SELF", "TAXI").map { ready(it).title })
        assertEquals("Taksi yölda", road(order(4, *all, mode = "TAXI")).title)
        assertEquals("Tölov kutilmoqda", road(order(1, "PLACED" to "04:02", "PAID" to null, "ACCEPTED" to null, "READY" to null, "DONE" to null, pay = "CARD")).title)
    }

    @Test fun `a card order's minutes before acceptance are not blamed on the restaurant`() {
        assertTrue(road(order(2, *all, pay = "CARD")).note.startsWith("Qabul qilindi"))
    }

    @Test fun `an open problem shows the clock of the red band, a dark app alone does not`() {
        val r = road(order(1, *all), "CASH_UNACCEPTED", 384)
        assertEquals(listOf(RoadLook.URGENT, "6:24", "", "Restoranga qönğiroq qiliş vaqti keldi"), listOf(r.look, r.figure, r.unit, r.note))
        assertEquals("2:10" to "soat", road(order(3, *all), "READY_NO_TAXI", 7_805).let { it.figure to it.unit })
        assertEquals("a refused taxi while cooking keeps the kitchen's place", 0.33f, road(order(2, *all), "TAXI_NEEDS_HELP", 60).at)
        assertEquals("sent out is not delivered", RoadLook.URGENT to "Yetkazildimi?", road(order(4, *all), "NOT_DELIVERED", 3_600).let { it.look to it.title })
        assertEquals(RoadLook.RUNNING, road(order(1, *all), KIND_OFFLINE, 60).look)
    }

    @Test fun `finished orders`() {
        val done = road(order(5, "PLACED" to "04:02", "ACCEPTED" to "04:03", "READY" to "04:11", "ON_WAY" to "04:14", "DONE" to "04:26", stage = "DELIVERED"))
        assertEquals(listOf("24", "Yetkazildi", "Tayyorlaş 8 daq, yölda 12 daq"), listOf(done.figure, done.title, done.note))
        assertEquals(1f, done.at)
        val off = order(1, "PLACED" to "04:02", stage = "CANCELLED", reason = "Maşulot tugagan").let {
            it.copy(track = listOf(TodayOrderTrack("PLACED", "Tuşdi", t("04:02"), "DONE"), TodayOrderTrack("CLOSED", "Rad etildi", t("04:07"), "CANCELLED")))
        }
        assertEquals(listOf(RoadLook.CLOSED, "5", "Restoran rad etdi", "Maşulot tugagan"), road(off).let { listOf(it.look, it.figure, it.title, it.note) })
    }

    @Test fun `an unknown or impossible time shows no number`() {
        assertEquals("", road(order(3, "PLACED" to "04:02", "ACCEPTED" to "04:03", "READY" to null, "ON_WAY" to null, "DONE" to null)).figure)
        assertEquals("a phone clock behind the server", "", road(order(1, "PLACED" to "04:59", "ACCEPTED" to null)).figure)
        assertNull(roadOf(order(0).copy(track = null), null, null, now))
        assertEquals("2" to "kun", roadFigure(2 * 86_400L + 5))
    }

    @Test fun `the badge lies on the arc and inside the card at every width`() {
        for (w in listOf(280f, 308f, 380f)) {
            val a = RoadArc(w)
            assertEquals(a.start, a.at(0f)); assertEquals(a.end.x, a.at(1f).x, 0.01f)
            listOf(0.17f, 0.33f, 0.52f, 0.70f).forEach { f -> a.at(f).let { p -> assertTrue("$w $f $p", p.x in 17f..(w - 17f) && p.y >= 17f) } }
            // Badges (34 dp) at the first and the last running place stay clear of the round ends.
            fun gap(p: ArcPoint, q: ArcPoint) = Math.hypot((p.x - q.x).toDouble(), (p.y - q.y).toDouble())
            assertTrue(gap(a.start, a.at(0.17f)) > 38 && gap(a.end, a.at(0.70f)) > 60)
        }
    }
}
