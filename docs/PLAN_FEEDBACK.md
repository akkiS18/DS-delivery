# Reja: mijoz fikrlari restoranga (taom) va DSga (ilova)

Holati: **F1–F4 kodi yozildi (2026-12-23), commit qilinmagan, prodga chiqmagan, telefonda sinalmagan; holat jadvali: [PLAN_RESTAURANT_APP.md](PLAN_RESTAURANT_APP.md).** 10 savolga javob olindi, maket tasdiqlandi (2026-12-22). 2026-12-16, egasining so'rovi:
"Restoran ilovasi mijozlardan fikr qabul qilsin. Taom haqidagi fikrlar bizga kelmasin.
Mijoz yozayotganda so'raladi: taom uchunmi yoki ilova uchunmi."

## Hozir qanday ishlaydi

- Mijoz ilovasi / Mini App -> **Yordam** -> har qanday yozuv `SupportTicket` bo'lib **adminga** (Telegram ping + admin ilova chati) boradi.
  Mavzu so'ralmaydi, restoran bu yozuvlarni umuman ko'rmaydi.
- **Baholash** (`OrderRating`): yetkazilgan buyurtmaga 24 soat ichida 1–5 yulduz, 1–3 yulduzda sabab teglari + 200 belgilik izoh.
  Restoran ilovasida "Baholar" bo'limi bor (`GET /api/v1/restaurant/ratings`), mijoz kimligi ko'rinmaydi. Bu bir tomonlama: restoran javob bera olmaydi.

Demak yangi narsa: **taom haqidagi yozuvlar uchun alohida yo'l** — mijoz <-> restoran, admin aralashmaydi.

## Taklif qilinayotgan oqim

Mijoz "Yangi murojaat yozish" yoki "Buyurtma haqida yozish" bosadi -> birinchi savol:

> **Nima haqida yozmoqchisiz?**
> - 🍲 **Taom haqida** (mazasi, sovuq, kam/noto'g'ri solingan, qadoq) -> **restoranga**
> - 📱 **Ilova, yetkazish yoki to'lov haqida** -> **DS jamoasiga** (hozirgidek)

"Taom haqida" tanlansa: buyurtma tanlanadi (faqat oxirgi 3 kundagi **yetkazilgan** buyurtmalar), keyin xabar yoziladi.
Restoran ilovasida yangi **"Fikrlar"** ro'yxati paydo bo'ladi, restoran o'qiydi va javob yozadi, javob mijozning shu chatida ko'rinadi.

## Egasining qarorlari (2026-12-22)

Maket: https://claude.ai/artifact/Lw91PRHzxprMSkQCty9jwt — restoran tomoni 9-bo'lim, mijoz tomoni "Mijoz tomoni" sahifasi.

| # | Qaror |
|---|---|
| 1 | Ha: restoran mijozga chatda javob yozadi |
| 2 | Fikr restoranga, pul so'rovi DSga (mijoz chatida "Pulni qaytarishni so'rash" tugmasi) |
| 3 | Admin faqat o'qiydi, unga xabar kelmaydi |
| 4 | **Yo'q**: 2 soatlik muddat ham, mijozdagi "DS jamoasiga yuborish" tugmasi ham bo'lmaydi |
| 5 | Ha: restoranda "Bu taom haqida emas: DSga yuborish" |
| 6 | Restoran mijoz ismi va raqamini ko'rmaydi |
| 7 | Rasm 1-bosqichda yo'q, keyin qo'shiladi |
| 8 | Yetkazilgan buyurtmalar, 3 kun ichida |
| 9 | **Ha**: buyurtmasiz ham yozsa bo'ladi, mijoz restoranni o'zi tanlaydi |
| 10 | Ha: 1–3 yulduzdan keyin "Restoranga yozish" |

Quyidagi savollar matni tarix uchun qoldirildi; farq bo'lsa, shu jadval to'g'ri.

## Savollar va dastlabki tavsiyalar

Har birida mening tavsiyam birinchi turibdi.

1. **Restoran javob bera oladimi?**
   Tavsiya: **ha, chat** (mijoz <-> restoran). Faqat o'qish bo'lsa, mijoz "javob bermadi" deb baribir DSga yozadi.
2. **"Pul qaytarish kerak" degan taom shikoyati kimga boradi?** (masalan, bir taom solinmagan)
   Tavsiya: restoranga boradi, lekin mijozda **"Pulni qaytarish so'rash"** tugmasi bo'lsin va u **DSga** (mavjud qaytarish oqimiga) o'tsin.
   Sabab: 2026-11-22 qarori — pulni qaytarish admin ishi, restoran faqat rozi bo'ladi yoki rad etadi.
3. **Admin taom yozuvlarini umuman ko'radimi?**
   Tavsiya: **ping ham, Telegram ham yo'q**, lekin admin ilovasida faqat o'qish uchun ro'yxat bo'lsin (nizo, haqorat, restoran javob bermasa).
   Butunlay yashirsa, nizo paytida dalil bo'lmaydi.
4. **Restoran javob bermasa nima bo'ladi?**
   Tavsiya: 2 soat javob bo'lmasa, mijozga **"DS jamoasiga yuborish"** tugmasi chiqadi, yozuv adminga o'tadi (butun yozishma bilan).
   Adminning "Diqqat" ro'yxatiga avtomatik chiqmaydi.
5. **Mijoz noto'g'ri mavzuni tanlasa?**
   Tavsiya: restoranda **"Bu taom haqida emas -> DSga yuborish"** tugmasi bo'lsin; adminda esa teskarisi: **"Restoranga yuborish"**.
6. **Restoran mijozning ismi/telefonini ko'radimi?**
   Tavsiya: **yo'q** (baholardagidek). Restoran faqat buyurtma kodi, taomlar, vaqt va xabarni ko'radi.
   Shunday qilib restoran mijozga to'g'ridan-to'g'ri qo'ng'iroq qilib bosim qila olmaydi.
7. **Rasm yuborish** (sovuq taom, noto'g'ri solingan)?
   Tavsiya: **1-bosqichda yo'q**, keyin qo'shiladi (hajm, saqlash joyi, zararli rasmlar — alohida ish).
8. **Qaysi buyurtmalar haqida yozsa bo'ladi?**
   Tavsiya: yetkazilgan/berilgan buyurtmalar, **3 kun** ichida. Bekor qilingan yoki kelmagan buyurtma — bu taom emas, **DS**ga boradi.
9. **Buyurtmasiz "taom haqida" yozish** (umumiy maqtov yoki taklif)?
   Tavsiya: **yo'q** — buyurtma bo'lmasa, qaysi restoranga borishi noma'lum. Restoran sahifasidan yozish keyingi bosqich bo'lishi mumkin.
10. **Yulduzli baho bilan bog'lash**: 1–3 yulduz qo'ygan mijozga "Restoranga yozish" tugmasi ko'rsatilsinmi?
    Tavsiya: **ha** — eng ko'p taom shikoyati shu yerdan keladi.

## Hisobga olish kerak bo'lgan narsalar

**Eski ilovalar**
- Play Market'da mijoz ilovasining eski versiyasi bor: unda savol yo'q, hamma yozuv avvalgidek **DSga** boradi. Bu xavfsiz.
  Mini App esa server chiqishi bilan darhol yangilanadi.
- **Restoranning eski ilovasi** fikrlarni ko'rmaydi. Agar restoran hali yangi APK o'rnatmagan bo'lsa, taom yozuvi hech kimga yetmay qolishi mumkin.
  Yechim: server restoran ilovasining versiyasini bilishi kerak. Restoran ilovasi eski bo'lsa, "Taom haqida" tanlovi shu restoran uchun ko'rinmasin yoki yozuv DSga borsin.
  Hozir restoran sessiyasida versiya saqlanmaydi, buni qo'shish kerak.

**Restoran telefoni uzilib qolishi** (2026-12-16 voqeasi)
- Fikrlar shoshilinch emas, telefon qayta ulanganda ko'rinadi. Buyurtmadagi kabi qo'ng'iroq chalmaslik kerak, oddiy bildirishnoma va belgi yetadi.
  Aks holda restoran buyurtma qo'ng'irog'i bilan adashtiradi.

**Telegram bot mijozlari**
- Botdagi `/support` hozircha o'zgarmaydi (hammasi DSga). Botga ham savol qo'shish — alohida, keyingi qadam.

**Xavfsizlik va tartib**
- Restoran faqat **o'z** buyurtmalaridagi fikrlarni ko'radi (tekshiruv `restaurantId` sessiyadan, testi bilan).
- Cheklovlar: bitta buyurtmaga bitta ochiq yozuv; buyurtmasiz yozuvda bitta mijoz va bitta restoran orasida bitta ochiq suhbat; mijozdan javobsiz 10 ta xabar; restoran xabari 1000 belgigacha.
- Restoran o'z xabarini o'chira olmaydi (nizoda dalil); admin o'qiy oladi.
- Haqorat yoki tahdid: mijoz yoki restoran **"Shikoyat qilish"** bosadi va yozuv adminga ochiladi.

**Tillar**
- Mijoz ilovasida 3 til (uz / Ўзбекча / ru) — yangi matnlar uchalasiga ham.
- Restoran ilovasi faqat o'zbekcha. Mijoz ruscha yozsa, restoran ruscha o'qiydi (tarjima yo'q).

**Statistika** (keyinroq)
- Restoranga: oyiga nechta fikr, qaysi mavzular (sovuq, kam, mazasi), o'rtacha javob vaqti.

## Texnik yondashuv (tavsiya)

**Alohida jadvallar**, `SupportTicket`ga qo'shimcha maydon emas:
`RestaurantFeedback` (orderId bo'sh bo'lishi mumkin: qaror 9, restaurantId, customerId, status, sabab teglari) + `RestaurantFeedbackMessage` (sender: CUSTOMER | RESTAURANT, text, clientKey).

Sabab: hozirgi `SupportTicket` kodi har joyda adminga ping yuboradi (Telegram, admin ilova, Diqqat). Unga "taom" turini qo'shsak,
har bir so'rovga filtr qo'yish kerak, bittasi unutilsa, taom yozuvi baribir adminga boradi — so'ralgan narsaning aynan teskarisi.
Alohida jadval bu xatoni tuzilishning o'zi bilan yopadi. "DSga yuborish" esa yozishmani nusxalab, yangi `SupportTicket` ochadi.

## Bosqichlar

| Bosqich | Nima | Qayerda |
|---|---|---|
| **F0** | Egasi yuqoridagi 10 savolga javob beradi — **bajarildi 2026-12-22** | — |
| **F1** | Server: jadvallar + migratsiya (faqat qo'shiladi), mijoz API (yaratish, xabar, ro'yxat, o'qildi), restoran API, cheklovlar, testlar. Restoran sessiyasiga ilova versiyasi | `src/modules/restaurant-feedback`, `prisma/` |
| **F2** | Mijoz ilovasi: "Nima haqida?" tanlovi, buyurtma tanlash (3 kun, yetkazilgan) yoki "Buyurtmasiz yozish" (restoran tanlash), chat ekrani (mavjud Ticket ekranidan), 1–3 yulduzdan "Restoranga yozish", 3 til | `apps/customer-miniapp` |
| **F3** | Restoran ilovasi: "Fikrlar" ro'yxati + chat, o'qilmaganlar belgisi, ovozsiz bildirishnoma, "DSga yuborish" tugmasi. `ds-admin-ui` emas, restoran ilovasining uslubi | `apps/restaurant-android` |
| **F4** | DSga o'tkazish: mijozning "Pulni qaytarishni so'rash", restoranning "taom emas", "Shikoyat qilish"; admin ilovasida faqat o'qish uchun ro'yxat | server + admin ilova |
| **F5** | Staging'da telefon bilan sinov (mijoz APK + Mini App + restoran APK), keyin prod: avval server, keyin restoran APK, keyin "Taom haqida" tanlovi yoqiladi (kalit bilan) | `/release` |

**Yoqish tartibi:** "Taom haqida" tanlovi server kaliti bilan yoqiladi (masalan `/feedback`). Barcha restoranlar yangi APK o'rnatmaguncha
o'chiq turadi, shunda hech qanday yozuv yo'qolmaydi.

## Hali ishlatilmagan / ochiq

- Restoran ilovasining hozirgi xatosi: kirish yaroqsiz bo'lsa, `logout`ni sekundiga ~10 marta qayta chaqiradi (2026-12-16, IP 84.54.71.24, 2 soat).
  Shu APK yangilanishiga qo'shib tuzatish kerak.
- Restoran telefoni uzilganda yangi buyurtma haqida restoranning o'ziga Telegram xabari (2026-12-16 taklif) — javob kutilmoqda.
