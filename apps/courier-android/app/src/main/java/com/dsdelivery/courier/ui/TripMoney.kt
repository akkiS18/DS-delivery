package com.dsdelivery.courier.ui

import com.dsdelivery.courier.data.PaymentInfo

/** The cash of one trip, split the way the courier counts it (no Compose, unit-tested). Zero everywhere = nothing is paid by hand. */
data class TripMoney(val toRestaurantSom: Int, val fromCustomerSom: Int) {
    /** Of what the customer gives: the way. The rest is the food the courier already paid for. */
    val waySom: Int get() = (fromCustomerSom - toRestaurantSom).coerceAtLeast(0)
    val hasCash: Boolean get() = fromCustomerSom > 0 || toRestaurantSom > 0
}

/** The server says CASH also when the food is paid by card but the way is paid at the door: then nothing goes to the restaurant. */
fun tripMoney(p: PaymentInfo): TripMoney =
    if (p.method == "CASH") TripMoney(p.payToRestaurantSom, p.collectFromCustomerSom) else TripMoney(0, 0)

/** How many of the four steps (go to the restaurant, take the food, arrive, hand over) are reached. */
fun tripStep(status: String, arrived: Boolean): Int = when {
    status == "ASSIGNED" -> 1
    status == "PICKED_UP" -> if (arrived) 3 else 2
    else -> 4
}
