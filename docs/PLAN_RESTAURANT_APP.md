# Reja: restoran ilovasi yangi qismlari

Holati: **maket 2026-12-22 da egasi tomonidan tasdiqlangan ("Tasdiqlayman"). 10 bosqichning hammasi yozildi (2026-12-23), holati oxirida. Server prodga chiqdi: `73083175ac2a` (2026-12-23), restoran APK 2.0.0 (25) yig'ilmoqda, telefonda sinalmagan.**

Maket: https://claude.ai/artifact/Lw91PRHzxprMSkQCty9jwt (1-8 bo'limlar: hozirgi ilova; 9-13 bo'limlar: yangi qismlar; mijoz tomoni va kompyuter alohida sahifalarda).
Matn, rang va joylashuv maketdan olinadi.

## Egasining qarorlari

| Mavzu | Qaror (2026-12-22) |
|---|---|
| Telefonda gaplashayotganda | Jiringlamasin (oddiy va Telegram qo'ng'irog'i). Suhbat tugagach chalinsin |
| Aloqa | DS yordam bilan chat, qo'ng'iroq, "Menga qo'ng'iroq qiling"; har buyurtmadan yordam |
| Tanaffus | Muddat bilan: 30 daqiqa, 1 soat, ertagacha, "Men yoqmaguncha" |
| Bitta taom tugasa | Mijozga tanlov: buyurtmani o'zgartirish (son, boshqa taom, qolganini olish) yoki bekor qilish |
| "Kechikamiz" (qo'shimcha vaqt) | **Kerak emas** |
| O'tkazib yuborilgan buyurtmalar hisoboti | Kerak |
| Kuryer kelishi va topshirish kodi | Kerak |
| Xodim huquqlari | Alohida kirish yo'q: hozirgi 4 xonali moliya kodi kengayadi |
| Chek printeri | Bluetooth, telefonga ulanadi, "Qabul qildim" da o'zi chiqadi. Printer hali olinmagan |
| Mijoz fikri restoranga | [PLAN_FEEDBACK.md](PLAN_FEEDBACK.md), 10 savolga javob olingan |

## Bosqichlar

Har bosqich alohida yoziladi, tekshiriladi va o'zidan oldingisini buzmaydi. Server qismi avval, ilova keyin chiqadi: eski ilova yangi server bilan ishlayverishi shart.

| # | Nima | Maket | Server | Restoran APK | Boshqa |
|---|---|---|---|---|---|
| **1** | Telefonda gaplashayotganda jiringlamaslik | 10 | Yo'q | Ha | — |
| **2** | Muddatli tanaffus: vaqti kelganda qabul o'zi ochiladi | 13.1-13.2 | Ha, migratsiya | Ha | Mijozga "Tanaffus, 15:38 da ochiladi" |
| **3** | Taom soatlari ekranlari: "Bugun tugadi", "Hozir yoqish", soat qo'yish | 11 | Yozilgan (20-dekabr), qayta tekshiriladi | Ha | Tafsilot: [PLAN_DISH_SCHEDULE.md](PLAN_DISH_SCHEDULE.md) |
| **4** | Rahbar kodi: narx, taom o'chirish, ish vaqti, chiqish | 13.16-13.17 | Ha (kod serverda ham tekshiriladi) | Ha | — |
| **5** | Aloqa: DS yordam chati, qo'ng'iroq so'rovi | 9.1-9.9 | Ha, migratsiya | Ha | DS Admin ilovasida javob yozish |
| **6** | Mijoz fikri restoranga | 9.10-9.12, mijoz sahifasi | Ha, migratsiya | Ha | Mini App; bosqichlari PLAN_FEEDBACK F1-F5 |
| **7a** | Bitta taom tugadi: mijoz qolganini oladi yoki bekor qiladi | 13.3-13.13 | Ha, migratsiya | Ha | Mini App; qaytariladigan pulni admin qaytaradi |
| **7b** | Bitta taom tugadi: boshqa taomga almashtirish, farqini to'lash | 13.8-13.9 | Ha, to'lovga tegadi | Ozgina | Eng xavfli qism, alohida |
| **8** | O'tkazib yuborilganlar hisoboti | 13.14 | Ha | Ha | — |
| **9** | Kuryer kelishi va topshirish kodi | 13.15 | Ha | Ha | DS Kuryer ilovasi |
| **10** | Chek printeri | 13.18-13.20 | Yo'q | Ha | Avval bitta printer olinadi |

12-bo'limdagi ekranlar (taksi bosqichlari, to'liq ekranli yangi buyurtma) 5-bosqichgacha, joyi kelganda qo'shiladi.
Kompyuter (Windows) ilovasi telefon ilovasi sinovdan o'tgach alohida.

## 1-bosqich: telefonda gaplashayotganda jiringlamaslik

**Holat 2026-12-22: kod yozilgan, commit qilinmagan, APK yig'ilmagan, telefonda sinalmagan.** `unit-checks\run.ps1` o'tdi. Kotlin kompilyatsiyasi Firebase
o'rniga bo'sh qolip qo'yilgan vaqtinchalik nusxada o'tdi: `firebase-messaging` bu kompyuterga hali yuklanmagan, birinchi haqiqiy yig'ishda internet kerak bo'ladi.

- Suhbat Android ovoz rejimidan aniqlanadi (`AudioManager.mode`: oddiy qo'ng'iroq va internet qo'ng'iroqlari). **Hech qanday ruxsat so'ralmaydi**, kim bilan gaplashilgani bilinmaydi.
- Suhbat paytida: qo'ng'iroq ovozi yo'q, yangi buyurtma uchun bitta qisqa tebranish va bildirishnoma. To'liq ekran ochilmaydi (qo'ng'iroq ekranini yopib qo'ymasin).
- Suhbat tugashi bilan (1 soniya ichida) odatdagi qo'ng'iroq chaladi. Suhbat jiringlash ustidan boshlansa, ovoz o'sha zahoti to'xtaydi.
- **Himoya:** bitta buyurtma suhbat tufayli ko'pi bilan 10 daqiqa jim turadi, keyin baribir jiringlaydi. Sababi: ba'zi eski telefonlarda qo'ng'iroq dasturi "suhbat" rejimini yopmay qoldiradi, himoyasiz oshxona umuman eshitmay qolardi.
- Sozlamada kalit: "Suhbat paytida jiringlamasin", odatda **yoqilgan**, faqat shu telefonga tegishli.
- Qoida Androidsiz sinfda (`data/alarm/CallQuiet.kt`), `unit-checks/CallQuietChecks.kt` bilan tekshiriladi.
- Telefonda sinash: oddiy va Telegram qo'ng'irog'i paytida DS Admin'dan sinov buyurtmasi yuborish (`/demo`), suhbatni tugatish, ekran o'chiq holatda ham takrorlash.

## 2–10-bosqichlar holati (2026-12-23)

**Hammasining kodi yozildi, commit 928afaf. Server prodda: `73083175ac2a`, orqaga qaytarish `2e9a00799141`. Telefonda sinalmagan.** Admin va kuryer ilovalarining yangi APK'lari hali yig'ilmagan.

| # | Holat | Qayerda | Bilib qo'yish kerak |
|---|---|---|---|
| 2 | Yozildi | `restaurant-operations`, Holat oynasi | Tanaffus vaqti kelganda o'zi ochiladi |
| 3 | Yozildi | `restaurant-catalog/sale-hours.ts`, menyu ekranlari | Soatlarni restoranning o'zi qo'yadi |
| 4 | Yozildi | moliya kodining kengaytmasi | Server kodni faqat rahbar "Rahbar kodi" sahifasini bir marta saqlagandan keyin talab qiladi. Shundan keyin eski/Windows ilovada narx va ish vaqtini o'zgartirish rad etiladi |
| 5 | Yozildi, rasmsiz | `src/modules/restaurant-chat`, DS Admin `RestaurantChats.kt` | Qo'ng'iroq tugmasi uchun `SUPPORT_PHONE` kerak |
| 6 | Yozildi (F1–F4) | `restaurant-chat/feedback.ts`, Mini App `Feedback.tsx` | `RESTAURANT_FEEDBACK=false` bilan o'chadi. Javob uchun push yo'q |
| 7a, 7b | Yozildi | `src/modules/order-shortage`, Mini App `ShortageEdit.tsx` | Qaytariladigan pulni admin o'zi o'tkazadi. Play'dagi eski ilovada bu ekran yo'q: bekor qilish tugmasi ishlaydi, 10 daqiqadan keyin DSga "qo'ng'iroq qiling" chiqadi |
| 8 | Yozildi | `restaurant-operations/missed.ts` | "Telefon serverga ulanmagan edi" izohi faqat yangi server chiqqandan keyingi kunlar uchun |
| 9 | Yozildi | `courier/arrival.ts`, `courier/runtime.ts`, DS Kuryer kod oynasi | Kuryer kodsiz ham oladi, bu tarixga yoziladi (`handoverCode: SKIPPED`) |
| 10 | Yozildi, printersiz | `data/print/*`, "Chek printeri" | Chek rasm bo'lib yuboriladi. Haqiqiy printerda sinalmagan. Printer telefonning Bluetooth sozlamasida ulanadi. Faqat navbatchi va internetga ulangan telefon chiqaradi |

Migratsiyalar: `20261220000100` dan `20261223000600` gacha, hammasi faqat qo'shadi. Prodga chiqishda avval server, keyin ilovalar.

**Telefonda sinash tartibi:** `/demo` buyurtma (jiringlash, suhbat, tanaffus) → "Taom tugadi" (naqd va karta) → DS chati → mijoz fikri → kuryer kodi → chek.

**Bizga bog'liq bo'lmagan, yiqilib turgan testlar:** `admin-reports` (testning o'zi eski cheklovga mos emas), `pool` (mahalliy bazada 12-dekabrdan qolgan faol karta bor, sababi shu bo'lsa kerak, tasdiqlanmagan), Mini App `theme.test.ts` (2 ta, `styles.css`).
