package com.dsdelivery.restaurant.data.print

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothClass
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothSocket
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.ContextCompat
import com.dsdelivery.restaurant.data.model.Order
import com.dsdelivery.restaurant.data.model.Reservation
import com.dsdelivery.restaurant.data.model.ReservationsReport
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.IOException
import java.util.UUID

data class PrinterSettings(
    /** Null = this phone has no printer and prints nothing. */
    val address: String? = null,
    val name: String = "",
    val onAccept: Boolean = true,
    val onReservation: Boolean = false,
    val paperMm: Int = 80,
    val copies: Int = 2
)

data class PairedPrinter(val address: String, val name: String, val looksLikePrinter: Boolean)

enum class PrinterState { UNKNOWN, CHECKING, OK, FAILED }

data class PrintFailure(val key: String, val title: String, val reason: String)

private class PrintProblem(message: String) : IOException(message)

/**
 * The Bluetooth receipt printer of THIS phone. A receipt comes out by itself when an order is accepted, on whichever phone that was done: the phone
 * with the printer sees it in the next answer of the server. Every order is printed once; the app remembers that after a restart too.
 */
class PrintCenter(private val context: Context, private val restaurantName: () -> String) {
    private val prefs = context.getSharedPreferences("receipt_printer", Context.MODE_PRIVATE)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val oneAtATime = Mutex()

    private val _settings = MutableStateFlow(
        PrinterSettings(
            address = prefs.getString("address", null), name = prefs.getString("name", "").orEmpty(), onAccept = prefs.getBoolean("onAccept", true),
            onReservation = prefs.getBoolean("onReservation", false), paperMm = prefs.getInt("paperMm", 80), copies = prefs.getInt("copies", 2)
        )
    )
    val settings: StateFlow<PrinterSettings> = _settings
    private val _state = MutableStateFlow(PrinterState.UNKNOWN)
    val state: StateFlow<PrinterState> = _state
    private val _failures = MutableStateFlow<List<PrintFailure>>(emptyList())
    /** Receipts that did not come out; each waits for "Qayta". */
    val failures: StateFlow<List<PrintFailure>> = _failures

    private val again = mutableMapOf<String, () -> Unit>()
    /** Printing right now or failed: not taken a second time by the next poll. */
    private val busy = mutableSetOf<String>()
    /** order id -> signature of what is on paper; newest last. */
    private val printed = LinkedHashMap<String, String>().apply {
        prefs.getString("printed", "").orEmpty().split(',').filter { ':' in it }.forEach { put(it.substringBefore(':'), it.substringAfter(':')) }
    }

    fun update(change: (PrinterSettings) -> PrinterSettings) {
        val before = _settings.value
        val s = change(before).let { it.copy(copies = it.copies.coerceIn(1, 3), paperMm = if (it.paperMm == 58) 58 else 80) }
        val edit = prefs.edit().putString("address", s.address).putString("name", s.name).putBoolean("onAccept", s.onAccept)
            .putBoolean("onReservation", s.onReservation).putInt("paperMm", s.paperMm).putInt("copies", s.copies)
        // Switching printing on must not pour out everything that was accepted before.
        if (s.address != null && s.onAccept && (before.address == null || !before.onAccept)) edit.putLong("ordersSince", System.currentTimeMillis())
        if (s.address != null && s.onReservation && (before.address == null || !before.onReservation)) edit.putBoolean("skipReservations", true)
        edit.apply()
        _settings.value = s
        if (s.address != before.address) { _state.value = PrinterState.UNKNOWN; dismissFailures() }
    }

    fun dismissFailures() { _failures.value = emptyList(); again.keys.forEach { busy.remove(it) }; again.clear() }

    /** Every order the server sends to this phone passes here (lists, details and answers to buttons). */
    fun onOrders(orders: List<Order>) { scope.launch { orders.forEach(::consider) } }

    private fun consider(o: Order) {
        val s = _settings.value
        if (s.address == null || !s.onAccept) return
        val now = System.currentTimeMillis()
        if (!shouldPrint(o, printed[o.id], prefs.getLong("ordersSince", now), now)) return
        printOrder(o)
    }

    /** From the order's page: prints even when it was printed before. */
    fun printOrder(o: Order) {
        val before = printed[o.id]
        val signature = o.receiptSignature()
        enqueue(o.id, "#${o.code}", { orderReceipt(o, restaurantName(), System.currentTimeMillis(), updated = before != null && before != signature) }) { remember(o.id, signature) }
    }

    fun onReservations(report: ReservationsReport) {
        scope.launch {
            val s = _settings.value
            if (s.address == null || !s.onReservation) return@launch
            val ready = report.upcoming.filter { !it.cancelled && !it.awaitingConfirm }
            if (prefs.getBoolean("skipReservations", false)) {
                ready.forEach { remember("r-${it.id}", "1") }
                prefs.edit().putBoolean("skipReservations", false).apply()
                return@launch
            }
            ready.filter { "r-${it.id}" !in printed }.forEach(::printReservation)
        }
    }

    private fun printReservation(r: Reservation) =
        enqueue("r-${r.id}", "bron #${r.code}", { reservationReceipt(r, restaurantName()) }) { remember("r-${r.id}", "1") }

    fun printTest() = enqueue("test", "sinov cheki", { testReceipt(restaurantName(), System.currentTimeMillis()) }, copies = 1) {}

    fun retry(key: String) {
        val job = again.remove(key) ?: return
        busy.remove(key)
        _failures.update { l -> l.filter { it.key != key } }
        job()
    }

    private fun remember(key: String, signature: String) {
        printed.remove(key)
        printed[key] = signature
        while (printed.size > MAX_REMEMBERED) printed.remove(printed.keys.first())
        prefs.edit().putString("printed", printed.entries.joinToString(",") { "${it.key}:${it.value}" }).apply()
    }

    private fun enqueue(key: String, title: String, lines: () -> List<ReceiptLine>, copies: Int? = null, onDone: () -> Unit) {
        if (!busy.add(key)) return
        scope.launch {
            val problem = oneAtATime.withLock { send(lines(), copies) }
            if (problem == null) {
                busy.remove(key)
                onDone()
            } else {
                again[key] = { enqueue(key, title, lines, copies, onDone) }
                _failures.update { l -> l.filter { it.key != key } + PrintFailure(key, title, problem) }
            }
        }
    }

    /** Null = printed. A printer that has just been switched on needs a second try. */
    private suspend fun send(lines: List<ReceiptLine>, copies: Int?): String? {
        val s = _settings.value
        val address = s.address ?: return "Printer tanlanmagan"
        var problem: String? = null
        for (attempt in 1..TRIES) {
            problem = withContext(Dispatchers.IO) {
                try {
                    val width = EscPos.dots(s.paperMm)
                    val bytes = EscPos.picture(ReceiptPainter.paint(lines, width), width, copies ?: s.copies, cut = s.paperMm == 80)
                    connect(address).use { socket -> write(socket, bytes) }
                    null
                } catch (e: PrintProblem) {
                    e.message
                } catch (_: IOException) {
                    "Printer uzilgan yoki o‘chiq"
                } catch (_: SecurityException) {
                    "Bluetooth uchun ruxsat berilmagan"
                } catch (_: RuntimeException) {
                    "Chekni chiqarib bo‘lmadi"
                }
            }
            if (problem == null) break
            if (attempt < TRIES) delay(RETRY_MS)
        }
        _state.value = if (problem == null) PrinterState.OK else PrinterState.FAILED
        return problem
    }

    private suspend fun write(socket: BluetoothSocket, bytes: ByteArray) {
        val out = socket.outputStream
        val input = socket.inputStream
        out.write(EscPos.ASK_PAPER); out.flush()
        // No answer within half a second = this printer does not know the question; then it simply prints.
        for (i in 1..5) {
            delay(100)
            if (input.available() > 0) { if (EscPos.paperIsOut(input.read())) throw PrintProblem("Qog‘oz tugagan"); break }
        }
        var from = 0
        while (from < bytes.size) {
            val n = minOf(CHUNK, bytes.size - from)
            out.write(bytes, from, n); out.flush()
            from += n
            delay(CHUNK_PAUSE_MS)
        }
        // Closing at once cuts off the end of the receipt on slow printers.
        delay(END_PAUSE_MS)
    }

    @SuppressLint("MissingPermission") // checked in ready(); a refusal in between is caught as SecurityException
    private fun connect(address: String): BluetoothSocket {
        if (!hasPermission()) throw PrintProblem("Bluetooth uchun ruxsat berilmagan")
        val adapter = adapter() ?: throw PrintProblem("Bu telefonda Bluetooth yo‘q")
        if (!adapter.isEnabled) throw PrintProblem("Telefonda Bluetooth o‘chiq")
        val device = adapter.getRemoteDevice(address)
        var last: IOException? = null
        // Some cheap printers refuse the secure channel.
        for (secure in listOf(true, false)) {
            val socket = if (secure) device.createRfcommSocketToServiceRecord(SPP) else device.createInsecureRfcommSocketToServiceRecord(SPP)
            try { socket.connect(); return socket } catch (e: IOException) { last = e; runCatching { socket.close() } }
        }
        throw last ?: IOException("connect")
    }

    /** Opens and closes the connection, so the page shows the truth and not what it was yesterday. */
    fun check() {
        val address = _settings.value.address ?: return
        if (_state.value == PrinterState.CHECKING) return
        _state.value = PrinterState.CHECKING
        scope.launch {
            val ok = oneAtATime.withLock { withContext(Dispatchers.IO) { runCatching { connect(address).close() }.isSuccess } }
            _state.value = if (ok) PrinterState.OK else PrinterState.FAILED
        }
    }

    fun hasPermission(): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.S || ContextCompat.checkSelfPermission(context, Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED

    fun bluetoothOn(): Boolean = runCatching { adapter()?.isEnabled == true }.getOrDefault(false)

    /** Devices already joined to this phone in its Bluetooth settings, printers first. */
    @SuppressLint("MissingPermission")
    fun paired(): List<PairedPrinter> {
        if (!hasPermission()) return emptyList()
        return runCatching {
            adapter()?.bondedDevices.orEmpty().map { d ->
                PairedPrinter(d.address, d.name ?: d.address, d.bluetoothClass?.majorDeviceClass == BluetoothClass.Device.Major.IMAGING)
            }.sortedWith(compareByDescending<PairedPrinter> { it.looksLikePrinter }.thenBy { it.name })
        }.getOrDefault(emptyList())
    }

    private fun adapter() = context.getSystemService(BluetoothManager::class.java)?.adapter

    companion object {
        private val SPP: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
        private const val TRIES = 2
        private const val RETRY_MS = 2_500L
        private const val CHUNK = 512
        private const val CHUNK_PAUSE_MS = 15L
        private const val END_PAUSE_MS = 800L
        private const val MAX_REMEMBERED = 300
    }
}
