package com.dsdelivery.admin.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import java.io.ByteArrayOutputStream
import kotlin.math.max

/**
 * Shrinks a gallery photo before it is uploaded as the restaurant's picture: longest side 1280 px, JPEG, well under the server's 3 MB limit,
 * so it also goes through on a weak mobile connection. The server still decides the real type from the bytes.
 */
object ImagePrep {
    const val MAX_SIDE = 1280
    const val MAX_BYTES = 900_000

    /** Power-of-two decode step: keeps the decoded bitmap at most about twice the target size (saves memory on 12 MP photos). */
    fun sampleSizeFor(width: Int, height: Int, maxSide: Int = MAX_SIDE): Int {
        var sample = 1
        while (max(width, height) / (sample * 2) >= maxSide) sample *= 2
        return sample
    }

    /** 1.0 when the picture already fits, otherwise the factor that brings its longest side to [maxSide]. */
    fun scaleFor(width: Int, height: Int, maxSide: Int = MAX_SIDE): Float {
        val longest = max(width, height)
        return if (longest <= maxSide || longest <= 0) 1f else maxSide.toFloat() / longest
    }

    /** Null when the file cannot be read as a picture. Blocking: call from a background dispatcher. */
    fun prepare(context: Context, uri: Uri): ByteArray? = try {
        shrink(context, uri)
    } catch (e: Exception) {
        null
    } catch (e: OutOfMemoryError) {
        null
    }

    sealed interface Cutout {
        class Ready(val webp: ByteArray) : Cutout
        /** The picture has a solid ground: it would show as a box on the slide. */
        data object Solid : Cutout
        data object Unreadable : Cutout
    }

    /** A dish on a transparent ground: shrunk to 1024 px and kept see-through (WebP, not JPEG). Blocking. */
    fun prepareCutout(context: Context, uri: Uri): Cutout = try {
        val bitmap = decode(context, uri, 1024)
        when {
            bitmap == null -> Cutout.Unreadable
            !bitmap.hasAlpha() -> Cutout.Solid
            else -> {
                var quality = 88
                var bytes = compress(bitmap, quality, WEBP)
                while (bytes.size > MAX_BYTES && quality > 50) {
                    quality -= 10
                    bytes = compress(bitmap, quality, WEBP)
                }
                Cutout.Ready(bytes)
            }
        }
    } catch (e: Exception) {
        Cutout.Unreadable
    } catch (e: OutOfMemoryError) {
        Cutout.Unreadable
    }

    /** Lossy WebP with transparency; the newer constant needs Android 11, the app runs from 8. */
    @Suppress("DEPRECATION")
    private val WEBP = Bitmap.CompressFormat.WEBP

    private fun shrink(context: Context, uri: Uri): ByteArray? {
        val bitmap = decode(context, uri, MAX_SIDE) ?: return null
        var quality = 88
        var bytes = compress(bitmap, quality)
        while (bytes.size > MAX_BYTES && quality > 50) {
            quality -= 10
            bytes = compress(bitmap, quality)
        }
        return bytes
    }

    /** Upright and at most [maxSide] px on its longest side. */
    private fun decode(context: Context, uri: Uri, maxSide: Int): Bitmap? {
        val resolver = context.contentResolver
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) } ?: return null
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        val opts = BitmapFactory.Options().apply { inSampleSize = sampleSizeFor(bounds.outWidth, bounds.outHeight, maxSide) }
        val decoded = resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, opts) } ?: return null
        val orientation = resolver.openInputStream(uri)?.use { ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL) }
            ?: ExifInterface.ORIENTATION_NORMAL
        val rotation = rotationOf(orientation)
        val scale = scaleFor(decoded.width, decoded.height, maxSide)
        val matrix = Matrix().apply {
            if (scale < 1f) postScale(scale, scale)
            if (rotation != 0f) postRotate(rotation)
        }
        return if (matrix.isIdentity) decoded else Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, matrix, true)
    }

    private fun compress(bitmap: Bitmap, quality: Int, format: Bitmap.CompressFormat = Bitmap.CompressFormat.JPEG): ByteArray {
        val out = ByteArrayOutputStream()
        bitmap.compress(format, quality, out)
        return out.toByteArray()
    }

    private fun rotationOf(orientation: Int): Float = when (orientation) {
        ExifInterface.ORIENTATION_ROTATE_90 -> 90f
        ExifInterface.ORIENTATION_ROTATE_180 -> 180f
        ExifInterface.ORIENTATION_ROTATE_270 -> 270f
        else -> 0f
    }
}
