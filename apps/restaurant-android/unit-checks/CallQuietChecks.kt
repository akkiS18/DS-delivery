package com.dsdelivery.restaurant.unitchecks

import com.dsdelivery.restaurant.data.alarm.CallQuiet
import com.dsdelivery.restaurant.data.alarm.CallQuiet.Decision
import com.dsdelivery.restaurant.data.alarm.NewOrderAttention
import kotlin.system.exitProcess

private var failures = 0
private fun check(name: String, actual: Any?, expected: Any?) {
    if (actual == expected) println("  ok   $name") else { failures++; println("  FAIL $name: expected $expected, actual $actual") }
}

private val RING = Decision(ring = true, held = false, buzz = false)
private val QUIET = Decision(ring = false, held = false, buzz = false)
private val HELD = Decision(ring = false, held = true, buzz = false)
private val HELD_BUZZ = Decision(ring = false, held = true, buzz = true)

fun main() {
    println("The bell and phone calls")
    val a = CallQuiet(maxQuietMs = 600_000)
    check("nothing waits, no call", a.decide(emptySet(), false, 0), QUIET)
    check("nothing waits, in a call", a.decide(emptySet(), true, 1_000), QUIET)
    check("new order in a call: one buzz, no ring", a.decide(setOf("A"), true, 2_000), HELD_BUZZ)
    check("same order again: no second buzz", a.decide(setOf("A"), true, 3_000), HELD)
    check("second order in the same call buzzes", a.decide(setOf("A", "B"), true, 4_000), HELD_BUZZ)
    check("one of them answered: still held, no buzz", a.decide(setOf("B"), true, 5_000), HELD)
    check("call over: rings at once", a.decide(setOf("B"), false, 6_000), RING)
    check("answered: silence", a.decide(emptySet(), false, 7_000), QUIET)

    val b = CallQuiet(maxQuietMs = 600_000)
    check("rings without a call", b.decide(setOf("A"), false, 0), RING)
    check("picked up while it rings: stops, no buzz", b.decide(setOf("A"), true, 1_000), HELD)
    check("just before the limit", b.decide(setOf("A"), true, 600_999), HELD)
    check("held for the limit: rings although in a call", b.decide(setOf("A"), true, 601_000), RING)
    check("and keeps ringing", b.decide(setOf("A"), true, 700_000), RING)
    check("answered: quiet again", b.decide(emptySet(), true, 701_000), QUIET)
    check("the next order gets its own limit", b.decide(setOf("C"), true, 702_000), HELD_BUZZ)

    val c = CallQuiet(maxQuietMs = 600_000)
    c.decide(setOf("A"), true, 0)
    c.decide(setOf("A"), false, 590_000)
    check("a new call starts the limit again", c.decide(setOf("A"), true, 595_000), HELD)
    check("and does not carry the old wait over", c.decide(setOf("A"), true, 605_000), HELD)

    println("Together with the mute button")
    val att = NewOrderAttention(silenceMs = 30_000)
    val d = CallQuiet(maxQuietMs = 600_000)
    check("rings", d.decide(att.update(setOf("A"), 0), false, 0), RING)
    att.silence(1_000)
    check("muted", d.decide(att.ringing(1_000), false, 1_000), QUIET)
    check("mute over during a call: buzz, no ring", d.decide(att.ringing(31_000), true, 31_000), HELD_BUZZ)
    check("call over: rings", d.decide(att.ringing(40_000), false, 40_000), RING)
    if (failures > 0) { println("$failures failed"); exitProcess(1) }
}
