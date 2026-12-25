package com.dsdelivery.admin.ui

import com.dsdelivery.update.Release
import com.dsdelivery.update.UpdateRules
import com.dsdelivery.update.UpdateState
import com.dsdelivery.update.UpdateTexts
import com.dsdelivery.update.updateUi
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The code is shared by the admin, courier and restaurant apps (apps/shared-android). */
class AppUpdateTest {
    private val sha = "6820e78f0a79a6eb24744b923f544c9623f2f2681a018016ee00bcc0c6699ea0"
    private fun json(code: String = "24", size: String = "12368817", hash: String = sha) =
        """{"restoran":{"version":"1.9.1","versionCode":$code,"size":$size,"sha256":"$hash","updatedAt":"2026-11-24T11:06:10Z"},"restoran-windows":{"version":"1.0.0","versionCode":0,"size":5,"sha256":"$hash"}}"""

    @Test fun `reads its own entry of the site's list and nothing else`() {
        assertEquals(Release(24, "1.9.1", 12_368_817, sha), UpdateRules.parse(json(), "restoran"))
        assertNull(UpdateRules.parse(json(), "admin"))
        assertNull(UpdateRules.parse(json(), "restoran-windows"))
    }

    @Test fun `an incomplete or strange entry offers nothing`() {
        for (bad in listOf("", "<html>", "[]", "{}", json(code = "0"), json(code = "\"x\""), json(size = "0"), json(size = "999999999999"), json(hash = "abc"))) assertNull(bad, UpdateRules.parse(bad, "restoran"))
    }

    @Test fun `only a newer version is offered`() {
        val r = UpdateRules.parse(json(), "restoran")
        assertEquals(r, UpdateRules.offer(23, r))
        assertNull(UpdateRules.offer(24, r))
        assertNull(UpdateRules.offer(25, r))
        assertNull(UpdateRules.offer(1, null))
    }

    @Test fun `one button, none while an order is in hand or the file is coming`() {
        val r = Release(24, "1.9.1", 10, sha)
        val t = UpdateTexts.UZ_NEW
        assertNull(updateUi(UpdateState.None, t, hold = false))
        assertEquals("Yangilaş", updateUi(UpdateState.Available(r), t, hold = false)!!.button)
        updateUi(UpdateState.Available(r), t, hold = true)!!.let { assertNull(it.button); assertEquals(t.hold, it.text) }
        updateUi(UpdateState.Downloading(r, 40), t, hold = true)!!.let { assertNull(it.button); assertEquals(40, it.percent) }
        assertTrue(updateUi(UpdateState.Failed(r, UpdateState.Why.NETWORK), t, hold = false)!!.bad)
        assertEquals(50, UpdateRules.percent(5, 10))
        assertEquals(0, UpdateRules.percent(5, 0))
    }
}
