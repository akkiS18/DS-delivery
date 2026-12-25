package com.dsdelivery.taxi.ui

import com.dsdelivery.taxi.data.RequestDto
import java.util.Locale

/**
 * Who hands what to whom on one trip (no Compose, unit-tested). The price of the way comes from the server (km tariff) and is paid to the driver at
 * the door, unless DS pays it. [fareSom] null = the server knows no price: the operator names it, and nothing here pretends to know the total.
 */
data class TripMoney(
    val cash: Boolean,
    val fareSom: Int?,
    val dsPays: Boolean,
    val toRestaurantSom: Int,
    /** What the driver takes from the customer. null = the food money plus a price of the way that is not known here. */
    val fromCustomerSom: Int?,
)

fun tripMoney(r: RequestDto): TripMoney {
    val cash = r.payment?.method == "CASH"
    val toRestaurant = if (cash) r.payment?.payRestaurantSom ?: 0 else 0
    val dsPays = r.fare?.paidBy == "DS" || r.payment?.dsPaysTaxi == true
    val fare = r.fare?.som
    val fromCustomer = if (dsPays) toRestaurant else fare?.let { it + toRestaurant }
    return TripMoney(cash, fare, dsPays, toRestaurant, fromCustomer)
}

/** 847 -> "850 m", 4256 -> "4,3 km". */
fun wayText(metres: Int): String {
    val m = (metres + 5) / 10 * 10
    return if (m < 1000) "${maxOf(10, m)} m" else String.format(Locale.US, "%.1f", metres / 1000.0).replace('.', ',') + " km"
}
