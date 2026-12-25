# DS Recorder — reklamasiz ekran yozish ilovasi

Egasining o'z telefoni uchun kichik Android ilova (Play Marketga chiqmaydi). Reklama yo'q, internetga ruxsati yo'q
(`INTERNET` permission umuman yo'q), uchinchi tomon kutubxonalari yo'q — faqat Android'ning o'zi.

## Nima qiladi
- Bitta ekran: katta **«Yozishni boshlash»** tugmasi, **«Mikrofon ovozi»** (standart o'chiq), sifat **1080p · 30 fps**
  (standart) yoki **720p · 30 fps**, **3-2-1 sanash** (standart yoqiq).
- Boshlaganda Android «ekranni yozishga ruxsat» so'raydi → sanash → ilova orqaga yashirinadi → yozuv boshlanadi.
- Yozish paytida bildirishnomada **«To'xtatish»** tugmasi bor. Ilovani ochib katta tugmani bossangiz ham to'xtaydi.
  Tizimning o'zi to'xtatsa (status bardagi chip / «Ulashishni to'xtatish») ham video saqlanadi.
- Video: H.264 MP4, telefon ekranining tik o'lchami, eni 1080 (yoki 720) gacha kichraytiriladi, o'lchamlar juft,
  bitreyt ~8–10 Mbit/s (1080p). Eski telefon kodeki 1920 px dan kattani qabul qilmasa, o'zi kichraytiradi.
- Saqlash joyi: **Galereya → Movies/DS-Recorder** (`DS_20261211_153005.mp4`). Android 10+ da MediaStore orqali
  (ruxsat kerak emas), Android 7–9 da xotiraga ruxsat so'raydi. Tugagach «Saqlandi: …» xabari chiqadi.

## Barmoq bosishlari (nuqtalar)
Ilova boshqa ilovalardagi bosishlarni chiza olmaydi (buning uchun maxsus imkoniyatlar xizmati kerak bo'lardi).
Telefonning o'zida yoqiladi: **Sozlamalar → Dasturchilar uchun → «Bosishlarni ko'rsatish» / «Показывать нажатия»**.
Ilovadagi «Dasturchi sozlamalarini ochish» tugmasi shu joyni ochadi. Dasturchi rejimi yoqilmagan bo'lsa:
«Telefon haqida» → «Build raqami» (Xiaomi: «MIUI/HyperOS versiyasi») ga 7 marta bosing.

## Telefonga o'rnatish
1. APK: `apps\screen-recorder-android\app\build\outputs\apk\debug\app-debug.apk` (~0.8 MB).
2. Telefonga yuboring: Telegram'da o'zingizga (Saqlangan xabarlar) **fayl sifatida** jo'nating yoki USB orqali nusxalang.
3. Telefonda faylni oching → «Noma'lum ilovalarni o'rnatish» (Install unknown apps) ga Telegram / Fayllar ilovasi
   uchun ruxsat bering → **O'rnatish**. Play Protect ogohlantirsa: «Baribir o'rnatish».
4. Birinchi ishga tushirishda: bildirishnoma ruxsati (Android 13+), mikrofon yoqilgan bo'lsa — mikrofon ruxsati.

## Yig'ish (build)
```powershell
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"; & "C:\Users\Acer\Documents\DS\apps\customer-miniapp\android\gradlew.bat" -p "C:\Users\Acer\Documents\DS\apps\screen-recorder-android" :app:assembleDebug
```
Unit testlar (o'lcham/bitreyt/fayl nomi hisobi): xuddi shu buyruq, `:app:testDebugUnitTest` bilan.
Imzo: oddiy debug kaliti (shaxsiy APK uchun yetarli). DS release keystore'iga tegilmaydi.
`local.properties` (SDK yo'li) va `build/` gitga kirmaydi (`.gitignore`).

## Android 14 qoidalari (kodda qanday bajarilgan)
- Avval foydalanuvchi roziligi (`createScreenCaptureIntent`), keyin servis `startForeground(type = mediaProjection
  [+ microphone])`, **undan keyin** `getMediaProjection()` — `RecorderService.handleStart`.
- `MediaProjection.Callback` `createVirtualDisplay` dan oldin ro'yxatdan o'tadi; bitta rozilik — bitta virtual displey.
- Yozuv boshlangach bildirishnoma `notify()` bilan yangilanadi (fonda `startForeground` qayta chaqirilmaydi).
- Mikrofon band bo'lsa — ovozsiz qayta urinadi va xabar beradi.

## Holat
Kompilyatsiya bo'ldi, unit testlar o'tdi, lint'da xato yo'q. **Haqiqiy telefonda hali sinalmagan.**
