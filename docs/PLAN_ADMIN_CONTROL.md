# DS Admin: to'liq boshqaruv rejasi (2026-12-16)

Holat: **egasi tasdiqladi (2026-12-16), tartib A → C → B → D. A, C va B serveri prod ga deploy qilindi (2026-12-17, paket `4ba88578a3d1`, commit `f123f07`, teg `prod-4ba88578a3d1`, orqaga qaytarish `bfb610f1bc4f`). Admin APK 2.9.0 (versionCode 36) imzolanmagan holda yig'ildi, egasi imzolaydi. C va B Android kodi commit qilinmagan. Keyingisi: D.**

Egasining javoblari (2026-12-16):
- 1 o'chirilgan xabar mijozda butunlay yo'qoladi, adminda xira "o'chirildi" — **ha**.
- 4 pulni admin faqat bank xabari bo'lsa tasdiqlaydi — **ha**.
- 5 "Pulni men oldim" varianti yo'q — tushuntirildi (pastda), birinchi versiyada yo'q.
- 6 naqd admin buyurtmasini mijoz botda tasdiqlaydi — **ha**.
- 7 admin restoran narxini yozadi, DS ulushi qo'shiladi — **ha**.
- **Yangi qaror (A2):** bizning xabar matni **faqat ilova / Mini App chatida**. Telegram botdan matn ketmaydi, faqat matnsiz qisqa eslatma: "💬 DS yordam sizga yozdi" + "Chatni ochish" tugmasi, mijoz chatni ochguncha bitta. 48 soat muammosi shu bilan yo'qoladi.
- 2, 3, 8, 9: tavsiyalarim bo'yicha (tahrirlash keyin; "Yetkazildi"da sabab majburiy; faqat mavjud mijozlar; kuryer naqd buyurtmasi keyin).

Egasining so'rovi (2026-12-16):
1. Yozgan xabarimizni o'chira olish.
2. Restorandan mijoz uyigacha mashina yo'li km admin ilovada ham ko'rinsin.
3. Sana bo'yicha filtr LinePOS dagidek qulay bo'lsin (hozir faqat Bugun / 7 kun / 30 kun / Hammasi).
4. Buyurtma jarayonini admin boshqara olsin: restoran o'rniga qabul qilish, "Tayyor", taksi o'rniga "Yetkazildi"...
5. Admin mijoz uchun buyurtma yarata olsin: menyuda yo'q narsani qo'lda yozib, narxini o'zi qo'yib.

## Nega hozir cheklangan

Kamchilik emas, avvalgi qarorlar shunday qurgan:

- Admin ilova 2026-10-30 da **kuzatuv** ilovasi sifatida boshlangan: "Diqqat" ro'yxati, qo'ng'iroq, pul. Buyurtma qadamlari (qabul, tayyor, yetkazildi) ataylab faqat restoran, taksi va kuryer ilovalarida qoldirilgan, toki har qadamni o'sha joydagi odam tasdiqlasin.
- Taksida admin faqat "qayta yuborish / boshqa kompaniya / haydovchi yuborildi" qila oladi (`src/modules/taxi/recovery.ts`).
- 2026-11-29 dagi qaror: "Yetkazildi"ni **faqat taksi operatori** bosadi (`completeDelivery`).
- Chat xabari mijozga yuborilgach uning Telegram dagi raqami saqlanmaydi, shuning uchun hozir o'chirib bo'lmaydi.
- Buyurtma faqat mijozning o'zi Mini App / bot / APK dan yaratadi.

Endi egasi bularni o'zgartiryapti. Shuning uchun yangi har bir admin tugmasi **o'sha xizmat funksiyalarining o'zidan** o'tadi (holat mashinasi, to'lov tekshiruvi, "eskirgan holat" himoyasi). Yangilari faqat "kim bosdi = ADMIN" va sababni yozib qo'yadi. Hech qanday tugma holatni to'g'ridan-to'g'ri yozmaydi.

## Bosqichlar

| # | Nima | Server | Admin ilova | Hajmi |
|---|---|---|---|---|
| A | Km admin kartasida + xabarni o'chirish | Ha (1 migratsiya) | Ha | kichik |
| B | LinePOS uslubidagi sana tanlash + Hisobot ekrani | Ha | Ha | o'rta |
| C | Buyurtmani admin boshqaradi | Ha | Ha | katta |
| D | Admin mijoz uchun buyurtma yaratadi | Ha (1 migratsiya) + restoran va mijoz ko'rinishi | Ha | katta |

Tartib: A → C → B → D. C birinchi, chunki restoran ilovasi ishlamay qolsa hozir eng ko'p shu kerak. Har bosqich alohida chiqariladi: server, keyin admin APK.

### A1. Mashina yo'li km admin ilovada

- Server: `mapOrderRows` (`src/modules/admin-today/orders.ts`) `delivery.roadM` qo'shadi. Taksi va kuryerdagi `drivingMeters` dan foydalanadi: restoran nuqtasidan mijoz nuqtasigacha. Natija keshda turadi.
- Ilova: buyurtma kartasida manzil ostida "🚗 10.3 km mashina yo'lida", batafsil oynada ham.
- Tekshiruv: unit test (null nuqta, keshdan), `admin-today` DB testi.

### A2. Yozgan xabarni o'chirish (va keyin tahrirlash)

- Migratsiya (faqat qo'shish): `SupportTicketMessage.customerMessageId Int?` (bot yuborgan xabar raqami), `deletedAt`, `deletedBy`.
- Yuboruvchi (`src/bot/support-notify.ts`) mijozga yuborganda Telegram qaytargan `message_id` ni saqlaydi.
- `POST /tickets/:id/messages/:msgId/delete`: faqat ADMIN yozgan xabar.
  - Hali yuborilmagan bo'lsa, yuborish to'xtatiladi.
  - Telegram dan bot `deleteMessage` bilan o'chiradi. Telegram buni 48 soat ichida ruxsat beradi; kechroq bo'lsa admin "Telegramda qoldi, ilovada yashirildi" xabarini ko'radi.
  - Mijozning Mini App / APK chatida xabar yashiriladi.
  - Bazada matn **saqlanadi** (audit): admin ilovada xira "o'chirildi" deb ko'rinadi.
- Ilova: o'z xabaringizni bosib turing → "O'chirish" (ActionSheet, tasdiq bilan).
- Keyingi qadam (A2b): "Tahrirlash", Telegram `editMessageText` bilan (o'sha 48 soat qoidasi).
- Eski xabarlar (bu o'zgarishdan oldin yuborilganlar): raqami yo'q, faqat ilovadagi chatdan yashiriladi.

### B. Sana tanlash va hisobotlar (LinePOS desktop uslubida)

LinePOS desktop (`POS/desktop/.../Views/ReportsView.xaml`) dan olinadigan narsalar:
- bitta "Sana" tugmasi, bosilganda oyna: **TEZ TANLOV** (Bugun, Kecha, Oxirgi 7 kun, Shu oy, O'tgan oy, Hammasi) + oy kalendari, kun bosiladi: boshlanish → tugash, "Qo'llash" va "Tozalash";
- tanlangan oraliq tugmada yoziladi: "1–15 dek";
- tepada katta raqamlar, keyin soatlar bo'yicha ustunlar, keyin eng ko'p sotilganlar, pastda ro'yxat;
- Excel ga yuklash.

DS da:
- **B1 server**: `/orders` ga `from` / `to` (Toshkent kuni, `YYYY-MM-DD`) va `restaurantId`, `payment` (karta / naqd), `delivery` (taksi / kuryer / o'zi / olib ketish) filtrlar. Eski `period` qoladi (eski APK lar ishlaydi). Oraliq ko'pi bilan 366 kun.
- **B2 server**: `GET /reports?from&to&restaurantId`, bitta so'rovda:
  - buyurtmalar soni, yetkazilgan, bekor qilingan (sabablari bilan);
  - aylanma (taom puli), DS ulushi (xizmat haqi), karta / naqd;
  - o'rtacha chek;
  - **o'tgan shunday davr bilan solishtirish** (+12 % / −5 %);
  - restoranlar jadvali (soni, summa, bekor, o'rtacha tayyorlash vaqti);
  - soatlar bo'yicha (0–23) va kunlar bo'yicha ustunlar;
  - eng ko'p sotilgan taomlar (top 10);
  - yetkazish turlari, o'rtacha "buyurtma → yetkazildi" vaqti;
  - yangi va qaytgan mijozlar.

  Sinov, demo va test to'lovli buyurtmalar kirmaydi (hozirgi qoida).
- **B3 ilova**: umumiy `DateRangeSheet` (ds-admin-ui kit ga qo'shiladi). Buyurtmalar, Hisobot va Pul ekranlarida bir xil. Tugma yonida ‹ › strelkalar: o'sha uzunlikdagi oldingi / keyingi davr.
- **B4 ilova**: yangi "Hisobot" ekrani (Bosh sahifadan yoki pastki menyudan), yuqoridagi B2 bo'limlari bilan.
- **B5**: "Excel" tugmasi: server CSV qaytaradi, telefon "Ulashish" orqali yuboradi.

**Qilingani (2026-12-17):**
- **B1 server**: `/api/v1/admin/orders` ga `from`, `to` (Toshkent kuni `YYYY-MM-DD`, ko'pi bilan 366 kun), `restaurantId`, `payment` (`ALL|CARD|CASH`), `delivery` (`ALL|TAXI|COURIER|SELF|PICKUP`) qo'shildi; eski `period` saqlangan (`src/modules/admin-today/{history-query,service}.ts`). `/api/v1/admin/payouts` ga ixtiyoriy `from`/`to` qo'shildi (`src/modules/admin-payouts/{routes,service}.ts`).
- **B2 va B5 server**: `src/modules/admin-reports/{query,aggregate,csv,service,routes}.ts`, `GET /api/v1/admin/reports` (jami, yetkazilgan, bekor sabablari, aylanma, DS ulushi, karta/naqd, o'rtacha chek, o'tgan davr bilan solishtirish, restoranlar jadvali va o'rtacha tayyorlash vaqti, 0–23 soatlar, kunlar, top 10 taom, yetkazish turlari va vaqti, yangi/qaytgan mijozlar) va `GET /api/v1/admin/reports/export.csv` (UTF-8 BOM, Excel formula himoyasi). Sinov/demo/test buyurtmalar chiqarib tashlanadi.
- **B3–B5 Android** (commit qilinmagan, APK yig'ilmagan): umumiy `DateRangeBar` + `DateRangeSheet` (`ui/kit/{DateRange,DateRangeSheet}.kt` — Tez tanlov, oy kalendari, ‹ › strelkalar); `OrdersHistoryPane` va `PayoutsPane` shu tanlagichga va yangi filtrlarga ulandi; yangi `ReportsPane` + `ReportModel` (`MoreItem.REPORTS` va Bosh sahifadagi tezkor qator orqali) va `FileProvider` bilan CSV/Excel ulashish qo'shildi.
- **Testlar**: `src/modules/admin-today/history-query.test.ts` (4), `src/modules/admin-reports/reports.test.ts` (4), `src/tests/admin-reports.db.test.ts`, Android `DateRangeTest.kt` va `ReportModelTest.kt`.

### C. Admin buyurtmani boshqaradi

Buyurtma batafsil oynasida yangi **"Boshqarish"** tugmasi. U faqat o'sha paytda mumkin bo'lgan amallarni ko'rsatadi:

| Buyurtma holati | Admin tugmasi | Qaysi funksiya orqali |
|---|---|---|
| Restoran javobini kutyapti (naqd) | Restoran o'rniga qabul qilish (tayyorlash vaqti bilan), Rad etish (sabab bilan) | `acceptCashOrder` / `rejectCashOrder` |
| Karta, pul mos keldi, tasdiqlanmagan | Pulni tasdiqlash (**faqat bank xabari bor bo'lsa**) | `takeStaffAction(VERIFY_PAYMENT)` |
| Pul tasdiqlangan | Tayyorlashni boshlash | `START_PREPARING` |
| Tayyorlanmoqda | Tayyor | `MARK_READY` |
| Tayyor, taksi | Haydovchi yuborildi (bor), **Yetkazildi** | `adminRecoverDispatch`, `completeDelivery` (admin varianti) |
| Tayyor, restoran o'zi / olib ketish | Yetkazildi / Olib ketdi | `SELF_DELIVERED` / `PICKED_UP` |
| Tayyor, DS kuryer | Yetkazildi (avval faqat karta to'lovli; naqd kuryer pulini hisoblash alohida) | kuryer servisi |
| Istalgan ochiq holat | Bekor qilish (pul qaytarish oqimi bilan, bor) | admin refunds |

Qoidalar:
- Server: `POST /admin/orders/:code/act { action, expectedStatus, prepMinutes?, reason, clientKey }`.
- `performOrderAction` ichidagi "kim bosdi" restoran sessiyasidan ajratiladi: `actor = RESTAURANT | ADMIN`. Hamma tekshiruvlar o'sha-o'sha qoladi.
- Har bosishda: tasdiq oynasi, qisqa sabab tanlash ("Restoran ilovasi ishlamayapti", "Telefonda gaplashdim", "Taksi aytdi", "Boshqa"), `OrderEvent(actorType ADMIN)` + `AdminAuditEvent`. `clientKey` ikki marta bosishni bir marta qiladi.
- Restoran va taksi ilovalari o'zgarishni o'zlari ko'radi. Restoran kartasida "Admin qabul qildi" yozuvi chiqadi. Mijozga oddiy xabarlar ketadi, xuddi restoran bosgandek.
- Admin va restoran bir vaqtda bossa, bittasi o'tadi, ikkinchisi "Holat o'zgardi" ko'radi (test bilan).
- Rad etilgan / bekor qilingan / yetkazilgan buyurtmani qayta ochish **yo'q** (birinchi versiyada).

Testlar: admin + restoran bir vaqtda (`Promise.all`), noto'g'ri holat, admin bo'lmagan sessiya (401/404), bank xabarisiz pulni tasdiqlash rad etiladi, taksi "Yetkazildi" adminda ishlaydi, operatorda avvalgidek.

**Qilingani (2026-12-16):**
- Server: `src/modules/admin-orders/{actions,service,routes}.ts`, `POST /api/v1/admin/orders/:code/act { action, expectedStatus, reason, note?, rejectReason? }`. Har buyurtma kartasida `adminActions` (qaysi tugmalar hozir mumkin).
- Restoran tomoni `allowedActions()` dan olinadi (ACCEPT, REJECT, VERIFY_PAYMENT, START_PREPARING, MARK_READY, SELF_DELIVERED, PICKED_UP) va `performOrderAction(..., { adminTelegramId })` orqali o'tadi; yorliq `admin:<id>`, `actorType ADMIN`.
- Taksi tomoni oxirgi dispatch bo'yicha: REQUESTED → TAXI_ACCEPT, ACCEPTED/NEEDS_HELP/CANCELLATION_PENDING → TAXI_SENT, ASSIGNED + READY + pul tasdiqlangan + qaytarish yo'q → TAXI_DELIVERED (`respondToTaxi` / `completeDelivery`, `actorAdminId`).
- Rejadan farqi: `clientKey` o'rniga `expectedStatus` + xizmatning o'z holat tekshiruvi (ikkinchi bosish 409, hech narsa o'zgarmaydi). Tayyorlash vaqti restoranning odatiy vaqti.
- Qasddan yo'q: "Shirin" (CARD_MANUAL) tasdiq/rad (bankni faqat restoran ko'radi), bekor qilish va pul qaytarish (alohida oqim), DS kuryer yetkazishi (kuryer puli), naqd kuryer.
- Testlar: `src/modules/admin-orders/actions.test.ts` (3), `src/tests/admin-orders.db.test.ts` (4: ruxsat/eski holat, Tayyor + audit, admin va restoran bir vaqtda, taksi uch qadam). Naqd buyurtmani admin qabul qilishi DB testida yo'q (restoranniki bilan bir xil yo'l).
- Android (commit qilinmagan, APK yig'ilmagan): `ui/OrderManage.kt` (Boshqarish varag'i: amal, sabab, izoh), `OrderCard(onManaged)`, `ManageTextsTest`.

### D. Admin mijoz uchun buyurtma yaratadi

Admin ilovada "+ Yangi buyurtma", 5 qadam:
1. **Mijoz**: telefon yoki ism bo'yicha qidirish (mavjud mijozlar). Mijozning oxirgi manzillari va chati ko'rinadi.
2. **Restoran.**
3. **Mahsulotlar**: menyudan tanlash (soni bilan) **va/yoki** "Qo'lda qo'shish": nom, narx, soni. Qo'lda qo'shilganlar faqat shu buyurtma uchun, menyuga qo'shilmaydi.
4. **Manzil va yetkazish**: oxirgi manzil yoki xaritada nuqta; taksi / kuryer / restoran o'zi / olib ketish. Km va yetkazish haqi darhol ko'rinadi.
5. **To'lov va tekshirish**: jami summa, DS ulushi, mijoz qancha to'laydi. "Yaratish".

Server:
- Migratsiya (faqat qo'shish): `Order.createdByAdminTelegramId String?`, `OrderItem.custom Boolean @default(false)`. `OrderItem.productId` allaqachon bo'sh bo'la oladi.
- `POST /admin/orders`: oddiy buyurtma yaratish yo'lidan o'tadi (narx, xizmat haqi, kod, to'lov). Narxni server qayta hisoblaydi, ilova yuborgan "jami"ga ishonmaydi. Qo'lda qatorning narxi 1 000–5 000 000 so'm, ko'pi bilan 30 qator.
- Mijozga bot / ilovada: "Siz uchun buyurtma tayyorlandi: … Jami …" va oddiy to'lov tugmasi (karta raqami va taymer) yoki naqd uchun "Tasdiqlayman".
- Restoranga mijoz to'lagach / tasdiqlagach oddiy buyurtma bo'lib boradi. "Admin buyurtmasi" belgisi va qo'lda qatorlar ajratib ko'rsatiladi.
- Hisobotda "Admin yaratgan" filtri.

## Qarorlar (egasi javob beradi, har birida tavsiyam)

1. O'chirilgan xabar mijozda: **butunlay yo'qoladi** (tavsiya) yoki "Xabar o'chirildi" deb qoladi?
2. Tahrirlash ham kerakmi? Tavsiya: ha, A2 dan keyin.
3. Admin "Yetkazildi"ni bosishi uchun sabab tanlash majburiymi? Tavsiya: ha, bitta bosish bilan tanlanadi.
4. Admin pulni tasdiqlashi: **faqat bank xabari mos kelgan bo'lsa** (tavsiya). Bank xabarisiz "pul keldi" deyish yo'q: kechikkan pulni bog'lash tugmasi bor.
5. Admin yaratgan buyurtmada to'lov: **naqd yoki oddiy karta to'lovi** (tavsiya). "Pulni men oldim, to'langan" varianti birinchi versiyada yo'q.
6. Naqd admin buyurtmasini mijoz botda "Tasdiqlayman" deb tasdiqlashi kerakmi? Tavsiya: ha (soxta buyurtma va "men buyurtma bermaganman" bahsidan himoya).
7. Qo'lda yozilgan narx: admin **restoran narxini** yozadi, ilova DS ulushini hozirgi qoidadek qo'shib mijoz narxini ko'rsatadi (tavsiya). Yoki admin to'g'ridan-to'g'ri mijoz narxini yozadimi?
8. Telegram/ilovasi yo'q yangi mijoz (faqat telefon raqami): birinchi versiyada **yo'q** (tavsiya), chunki unga to'lov va holat xabari yetib bormaydi.
9. DS kuryer naqd buyurtmasini admin "Yetkazildi" qilsa, kuryerdagi naqd pul qanday hisoblanadi? Tavsiya: birinchi versiyada faqat karta to'lovli kuryer buyurtmalari.

## Tekshirilmaydigan / ochiq narsalar

- Telefonda sinov egasida (admin APK har bosqichda yangi versiya).
- Telegram 48 soatdan eski xabarni o'chirmaydi: bu Telegram qoidasi, chetlab o'tib bo'lmaydi.
- Eski mijoz ilovalari (Play dagi 2.2.0) o'chirilgan xabarni server javobidan olib tashlangani uchun ko'rmaydi, yangilash shart emas.

## Davom ettirish uchun

- Fayllar: `src/modules/admin-today/*`, `src/modules/admin-support/*`, `src/modules/support/*`, `src/bot/support-notify.ts`, `src/modules/restaurant-orders/service.ts` (`performOrderAction`), `src/modules/restaurant/service.ts` (`takeStaffAction`), `src/modules/taxi/service.ts` (`completeDelivery`), `src/modules/taxi/recovery.ts`; Android `apps/admin-android/app/src/main/java/com/dsdelivery/admin/ui/{OrderCard,TodayOrders,OrdersHistoryPane,OrderChat,SupportPane}.kt`.
- Qoidalar: `.claude/skills/ds-backend-safety`, `.claude/skills/ds-admin-ui`, yangi alifbo tekshiruvi `node scripts/uz-new-alphabet.mjs apps/admin-android/app/src`.
- LinePOS manbasi: `C:\Users\Acer\Documents\POS\desktop\PosElectro.Desktop\Views\ReportsView.xaml` va `ViewModels/ReportsViewModel.cs`.
