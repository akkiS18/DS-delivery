package com.dsdelivery.admin.ui

import com.dsdelivery.admin.data.SlideDto
import com.google.gson.Gson
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SlideLookTest {
    private val old = Gson().fromJson("""{"id":"b","title":"Lavash","position":1,"isActive":true,"hasImage":true,"live":true}""", SlideDto::class.java)

    @Test fun `an older server's slide is read and says what is missing`() {
        assertEquals("nomi, rangi, fonsiz rasmi", slideMissing(old))
        assertEquals("fonsiz rasmi", slideMissing(old.copy(headline = "Lavash 1+1", tone = "BLUE")))
        assertNull(slideMissing(old.copy(headline = "Lavash 1+1", tone = "BLUE", cutoutVersion = 1)))
    }

    @Test fun `colours and limits are the server's`() {
        val scene = generateSequence(File("").absoluteFile) { it.parentFile }.map { File(it, "src/modules/promotions/scene.ts") }.first { it.exists() }.readText()
        val server = Regex("""BANNER_TONES = \[([^\]]+)]""").find(scene)!!.groupValues[1].split(",").map { it.trim(' ', '\'') }
        assertEquals(server, SLIDE_TONES.map { it.first })
        assertEquals(SLIDE_HEADLINE_MAX, Regex("""HEADLINE_MAX = (\d+)""").find(scene)!!.groupValues[1].toInt())
        assertEquals(SLIDE_SUBLINE_MAX, Regex("""SUBLINE_MAX = (\d+)""").find(scene)!!.groupValues[1].toInt())
    }
}
