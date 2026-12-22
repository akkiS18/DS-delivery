package com.dsdelivery.admin.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ManageTextsTest {
    // Must match ADMIN_ORDER_ACTIONS / ADMIN_ACTION_REASONS / REJECT_REASONS in src/modules (server).
    private val serverActions = listOf(
        "ACCEPT", "REJECT", "VERIFY_PAYMENT", "START_PREPARING", "MARK_READY", "SELF_DELIVERED", "PICKED_UP",
        "TAXI_ACCEPT", "TAXI_SENT", "TAXI_DELIVERED",
        "COURIER_PICKED_UP", "COURIER_DELIVERED",
        "ASSIGN_COURIER", "SWITCH_TO_TAXI",
        "BACK_TO_PREPARING", "REOPEN_ORDER",
        "SHORTAGE_KEEP", "SHORTAGE_CANCEL", "SHORTAGE_PAID",
    )

    @Test fun everyServerActionHasANamedButton() {
        serverActions.forEach { a ->
            val t = assertNotNull(a, ManageTexts.of(a)).let { ManageTexts.of(a)!! }
            assertTrue(a, t.label.isNotBlank() && t.confirm.startsWith("Ha, "))
        }
        assertNull("an unknown code from a newer server is hidden", ManageTexts.of("SOMETHING_NEW"))
    }

    @Test fun closingStepsWarnTheyAreFinal() {
        listOf("REJECT", "SELF_DELIVERED", "PICKED_UP", "TAXI_DELIVERED", "COURIER_DELIVERED").forEach { assertTrue(it, ManageTexts.of(it)!!.final) }
        assertEquals(false, ManageTexts.of("MARK_READY")!!.final)
    }

    @Test fun reasonCodesAreTheServerOnes() {
        assertEquals(listOf("APP_DOWN", "PHONE_CONFIRMED", "TAXI_SAID", "CUSTOMER_SAID", "OTHER"), ManageTexts.reasons.map { it.first })
        assertTrue(ManageTexts.rejectReasons.map { it.first }.all { it in listOf("UNAVAILABLE", "PRICE_CHANGED", "CLOSED", "OTHER") })
    }
}
