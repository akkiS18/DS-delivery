package com.dsdelivery.restaurant.unitchecks

import com.dsdelivery.restaurant.data.net.ReconnectDetector
import kotlin.system.exitProcess

private var failures = 0
private fun check(name: String, actual: Any?, expected: Any?) {
    if (actual == expected) println("  ok   $name") else { failures++; println("  FAIL $name: expected $expected, actual $actual") }
}

fun main() {
    println("Internet comes back")
    val d = ReconnectDetector()
    check("first network after the start is not a reconnect", d.onAvailable(1), false)
    check("internet confirmed", d.onValidated(1, true), true)
    check("signal changes are ignored", d.onValidated(1, true), false)
    check("same network again is ignored", d.onAvailable(1), false)
    d.onLost(1)
    check("offline", d.online, false)
    check("Wi-Fi switched on again", d.onAvailable(2), true)
    check("and online", d.online, true)
    check("Wi-Fi to mobile data", d.onAvailable(3), true)
    d.onLost(2)
    check("late loss of the old network does not mean offline", d.online, true)
    d.onValidated(3, true)
    check("router on, internet off", d.onValidated(3, false), false)
    check("router on, internet back", d.onValidated(3, true), true)
    check("news about an old network is ignored", d.onValidated(2, true), false)

    val cold = ReconnectDetector()
    cold.onLost(9)
    check("started offline, then online", cold.onAvailable(1), true)
    if (failures > 0) { println("$failures failed"); exitProcess(1) }
}
