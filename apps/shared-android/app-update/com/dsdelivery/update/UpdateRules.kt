package com.dsdelivery.update

import com.google.gson.JsonParser

/** One published version of a staff app, as https://apk.<domain>/latest.json tells it. */
data class Release(val versionCode: Int, val version: String, val size: Long, val sha256: String)

/** Everything that can be decided without a phone (unit-tested in admin-android). */
object UpdateRules {
    private const val MAX_BYTES = 200L * 1024 * 1024
    private val VERSION = Regex("[0-9A-Za-z._-]{1,32}")
    private val SHA = Regex("[0-9a-f]{64}")

    /** null = this app is not in the list, or its entry is not complete: then nothing is offered. */
    fun parse(json: String, app: String): Release? = runCatching {
        val o = JsonParser.parseString(json).asJsonObject.getAsJsonObject(app)
        Release(o["versionCode"].asInt, o["version"].asString, o["size"].asLong, o["sha256"].asString.lowercase())
    }.getOrNull()?.takeIf { it.versionCode > 0 && VERSION.matches(it.version) && it.size in 1..MAX_BYTES && SHA.matches(it.sha256) }

    fun offer(installedCode: Long, release: Release?): Release? = release?.takeIf { it.versionCode > installedCode }

    fun percent(done: Long, total: Long): Int = if (total <= 0) 0 else (done * 100 / total).coerceIn(0, 100).toInt()
}

sealed interface UpdateState {
    data object None : UpdateState
    data class Available(val release: Release) : UpdateState
    /** Android asks once to let this app install files; the person switches it on in the settings and comes back. */
    data class NeedsPermission(val release: Release) : UpdateState
    data class Downloading(val release: Release, val percent: Int) : UpdateState
    data class Installing(val release: Release) : UpdateState
    /** The system's own "Install?" window is (or was) on the screen. */
    data class Confirm(val release: Release) : UpdateState
    data class Failed(val release: Release, val why: Why) : UpdateState

    enum class Why { NETWORK, BAD_FILE, NO_SPACE, INSTALL }
}

data class UpdateTexts(
    val title: (version: String) -> String, val hint: String, val update: String, val hold: String,
    val permission: String, val allow: String, val downloading: (percent: Int) -> String, val installing: String, val confirm: String, val install: String,
    val network: String, val badFile: String, val noSpace: String, val failed: String, val retry: String,
) {
    companion object {
        val UZ = UpdateTexts(
            { "Yangi versiya chiqdi: $it" }, "Ilova yopilib yangilanadi. O‘zi ochilmasa, qayta oching.", "Yangilash", "Buyurtma tugagach yangilang.",
            "Ilovaga o‘zini yangilashga bir marta ruxsat bering.", "Ruxsat berish", { "Yuklanmoqda: $it%" }, "O‘rnatilmoqda…", "Telefon so‘raganda “O‘rnatish”ni bosing.", "O‘rnatish",
            "Yuklab bo‘lmadi. Internetni tekshiring.", "Fayl buzilib keldi. Qayta urining.", "Telefonda joy yetmadi. Joy bo‘shatib, qayta urining.", "O‘rnatilmadi. Qayta urining.", "Qayta urinish",
        )
        val UZ_NEW = UpdateTexts(
            { "Yangi versiya çiqdi: $it" }, "Ilova yopilib yangilanadi. Özi oçilmasa, qayta oçing.", "Yangilaş", "Buyurtma tugagaç yangilang.",
            "Ilovaga özini yangilaşga bir marta ruxsat bering.", "Ruxsat beriş", { "Yuklanmoqda: $it%" }, "Örnatilmoqda…", "Telefon söraganda “Örnatiş”ni bosing.", "Örnatiş",
            "Yuklab bölmadi. Internetni tekşiring.", "Fayl buzilib keldi. Qayta urining.", "Telefonda joy yetmadi. Joy böşatib, qayta urining.", "Örnatilmadi. Qayta urining.", "Qayta uriniş",
        )
        val UZ_CYR = UpdateTexts(
            { "Янги версия чиқди: $it" }, "Илова ёпилиб янгиланади. Ўзи очилмаса, қайта очинг.", "Янгилаш", "Буюртма тугагач янгиланг.",
            "Иловага ўзини янгилашга бир марта рухсат беринг.", "Рухсат бериш", { "Юкланмоқда: $it%" }, "Ўрнатилмоқда…", "Телефон сўраганда “Ўрнатиш”ни босинг.", "Ўрнатиш",
            "Юклаб бўлмади. Интернетни текширинг.", "Файл бузилиб келди. Қайта урининг.", "Телефонда жой етмади. Жой бўшатиб, қайта урининг.", "Ўрнатилмади. Қайта урининг.", "Қайта уриниш",
        )
        val RU = UpdateTexts(
            { "Вышла новая версия: $it" }, "Приложение закроется и обновится. Если не откроется само, откройте его.", "Обновить", "Обновите после завершения заказа.",
            "Один раз разрешите приложению обновлять себя.", "Разрешить", { "Загрузка: $it%" }, "Установка…", "Когда телефон спросит, нажмите «Установить».", "Установить",
            "Не удалось скачать. Проверьте интернет.", "Файл повреждён. Попробуйте ещё раз.", "На телефоне мало места. Освободите его и попробуйте ещё раз.", "Не установилось. Попробуйте ещё раз.", "Повторить",
        )
    }
}

/** What the strip shows. [button] null = nothing to press now; [percent] = the bar. */
data class UpdateUi(val title: String, val text: String, val button: String?, val percent: Int?, val bad: Boolean)

/** [hold] = an order is in the person's hands: the update would close the app, so it waits. A download already started is not stopped. */
fun updateUi(state: UpdateState, t: UpdateTexts, hold: Boolean): UpdateUi? {
    fun ask(r: Release, text: String, button: String, bad: Boolean = false) = UpdateUi(t.title(r.version), if (hold) t.hold else text, button.takeUnless { hold }, null, bad)
    return when (state) {
        UpdateState.None -> null
        is UpdateState.Available -> ask(state.release, t.hint, t.update)
        is UpdateState.NeedsPermission -> ask(state.release, t.permission, t.allow)
        is UpdateState.Downloading -> UpdateUi(t.title(state.release.version), t.downloading(state.percent), null, state.percent, false)
        is UpdateState.Installing -> UpdateUi(t.title(state.release.version), t.installing, null, null, false)
        is UpdateState.Confirm -> ask(state.release, t.confirm, t.install)
        is UpdateState.Failed -> ask(
            state.release,
            when (state.why) {
                UpdateState.Why.NETWORK -> t.network
                UpdateState.Why.BAD_FILE -> t.badFile
                UpdateState.Why.NO_SPACE -> t.noSpace
                UpdateState.Why.INSTALL -> t.failed
            },
            t.retry, bad = true,
        )
    }
}
