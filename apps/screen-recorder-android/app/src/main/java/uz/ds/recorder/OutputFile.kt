package uz.ds.recorder

import android.content.ContentValues
import android.content.Context
import android.media.MediaRecorder
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.ParcelFileDescriptor
import android.provider.MediaStore
import java.io.File

/**
 * Where one recording goes: Movies/DS-Recorder/DS_<date>_<time>.mp4, visible in the Gallery.
 * Android 10+: a MediaStore row (scoped storage, no permission); it stays "pending" (hidden) until the video is finished.
 * Android 7-9: a plain file in the public Movies folder, then the media scanner is told about it.
 */
class OutputFile private constructor(
    private val context: Context,
    private val uri: Uri?,
    private val pfd: ParcelFileDescriptor?,
    private val file: File?,
    fileName: String,
) {
    /** Shown in the "Saqlandi" toast. */
    val shownPath: String = "$FOLDER/$fileName"

    fun attachTo(recorder: MediaRecorder) {
        if (pfd != null) recorder.setOutputFile(pfd.fileDescriptor) else recorder.setOutputFile(file!!.absolutePath)
    }

    /** success = the video is complete: publish it. Otherwise remove the half-written file. */
    fun finish(success: Boolean): Boolean {
        try {
            pfd?.close()
        } catch (_: Exception) {
        }
        if (uri != null) {
            val resolver = context.contentResolver
            return try {
                if (success) {
                    val values = ContentValues().apply { put(MediaStore.Video.Media.IS_PENDING, 0) }
                    resolver.update(uri, values, null, null)
                    true
                } else {
                    resolver.delete(uri, null, null)
                    false
                }
            } catch (_: Exception) {
                false
            }
        }
        val f = file ?: return false
        if (!success || f.length() == 0L) {
            f.delete()
            return false
        }
        MediaScannerConnection.scanFile(context, arrayOf(f.absolutePath), arrayOf(MIME), null)
        return true
    }

    companion object {
        const val FOLDER = "Movies/DS-Recorder"
        private const val MIME = "video/mp4"

        fun create(context: Context): OutputFile {
            val fileName = VideoSizing.fileName()
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val resolver = context.contentResolver
                val values = ContentValues().apply {
                    put(MediaStore.Video.Media.DISPLAY_NAME, fileName)
                    put(MediaStore.Video.Media.MIME_TYPE, MIME)
                    put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/DS-Recorder")
                    put(MediaStore.Video.Media.DATE_TAKEN, System.currentTimeMillis())
                    put(MediaStore.Video.Media.IS_PENDING, 1)
                }
                val collection = MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
                val uri = resolver.insert(collection, values) ?: error("MediaStore insert failed")
                val pfd = try {
                    resolver.openFileDescriptor(uri, "rw") ?: error("cannot open $uri")
                } catch (e: Exception) {
                    resolver.delete(uri, null, null)
                    throw e
                }
                OutputFile(context, uri, pfd, null, fileName)
            } else {
                @Suppress("DEPRECATION")
                val movies = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES)
                val dir = File(movies, "DS-Recorder")
                if (!dir.isDirectory && !dir.mkdirs()) error("cannot create $dir")
                OutputFile(context, null, null, File(dir, fileName), fileName)
            }
        }
    }
}
