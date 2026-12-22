# Reja: har bir taomning o'z soati (avtomatik yoqilib-o'chishi)

Holati: **REJA, kod yozilmagan, migratsiya qilinmagan, prodga hech narsa chiqmagan.** 2026-12-19, egasining so'rovi:
"Xusniddin oshda obedgacha faqat gumma bo'ladi, keyin u yopiladi va 11 dan osh tayyor bo'ladi. Turonda ham obedgacha somsa
bo'lmaydi. Har bir taom alohida yoqilib-o'chadigan bo'lishi kerak."

Egasi 12-bo'limdagi savollarga 2026-12-19 da javob berdi. Restoran ilovasi maketi (telefon va kompyuter, 22 ekran): https://claude.ai/artifact/H3nev21U5QkFummu63moMW Kodlash faqat egasi **maketni ko'rib tasdiqlagandan** keyin boshlanadi.

## 1. Qisqa xulosa

- Har bir taomga **ixtiyoriy sotuv soati** qo'yiladi: "11:00 gacha", "11:00 dan", "09:00–11:00 va 17:00–20:00", kerak bo'lsa hafta kunlari bilan.
  Soat qo'yilmagan taom bugungidek doim sotuvda. Ya'ni chiqarilgan kuni hech bir restoranda hech narsa o'zgarmaydi.
- Soat **bir marta** qo'yiladi, keyin har kuni o'zi ishlaydi. Xodim faqat kutilmagan holatda bosadi: **"Bugun tugadi"** (ertaga o'zi yoqiladi)
  yoki **"Hozir yoqish"** (osh 10:40 da tayyor bo'ldi).
- Mijoz vaqti kelmagan taomni **kulrang ko'radi va "11:00 dan" degan yozuvni o'qiydi**, vaqti tugaganini esa **kulrang "Tugab qoldi"** bilan ko'radi. Ikkalasini ham savatga qo'sha olmaydi.
- Texnik yechim: taomni belgilangan daqiqada yoqib-o'chiradigan fon vazifasi (cron) **yo'q**. Server har so'rovda "bu taom hozir sotuvdami?" deb
  **bitta umumiy qoida** bilan hisoblaydi. Shuning uchun o'tkazib yuborilgan vazifa, qayta ishga tushish yoki qo'lda bosish bilan to'qnashuv bo'lmaydi.

## 2. Hozir qanday ishlaydi (koddan)

| Narsa | Qayerda | Holat |
|---|---|---|
| Taomni yoqish/o'chirish | `Product.isAvailable`, `setAvailability()` ([service.ts](../src/modules/restaurant-catalog/service.ts)) | Faqat qo'lda, muddatsiz. Ertaga o'zi yoqilmaydi |
| Kategoriya | `Category` (`name`, `position`, `version`) | Soat ham, yoqish/o'chirish ham yo'q |
| Restoran ish vaqti | `Restaurant.workingHours` (Json, 7 kun, kuniga bitta oraliq) + `timezone` | `openState()` ([hours.ts](../src/modules/restaurant-operations/hours.ts)) |
| Soat hisoblash | `localTime(now, timezone)` (o'sha fayl) | Hafta kuni va daqiqani restoran vaqtida beradi. **Shuni qayta ishlatamiz** |
| Ish vaqti cheklovi | `workingHoursSchema` | Yopilish ochilishdan keyin bo'lishi shart, yarim tundan o'tolmaydi. Saqlanmagan bo'lsa restoran **doim ochiq** |
| Mijoz menyusi | `restaurantMenu()` ([views.ts](../src/modules/miniapp/views.ts)) | O'chiq taomni ham `isAvailable: false` bilan beradi, ilova "Mavjud emas" deb kulrang ko'rsatadi |
| Savat va checkout | `validateCheckout()` ([orders/service.ts](../src/modules/orders/service.ts)) | Yagona server tekshiruvi. `PRODUCT_UNAVAILABLE` -> `MAHSULOT_MAVJUD_EMAS` |
| Tarix | `CatalogEvent` | Har o'zgarishda avvalgi va keyingi holat yoziladi |

Foydali xulosa: mijoz ilovasi `isAvailable: false` ni allaqachon tushunadi. Server mijozga shu maydonda **hisoblangan** holatni bersa,
Play Market'dagi eski ilova ham to'g'ri ishlaydi, faqat "11:00 dan" o'rniga "Mavjud emas" deydi.

## 3. Boshqa platformalardan nima oldik

Sahifalar 2026-12-19 da o'qilgan. Yulduzcha (*) qo'yilganlar sahifaning o'zidan emas, qidiruv natijasidagi parchadan olingan (sahifa avtomatik o'qishga ruxsat bermadi).

| Platforma | Nima qiladi | Bizga nima kerak |
|---|---|---|
| [Uber Eats Orders](https://merchants.ubereats.com/ie/en/resources/learning-center/uber-eats-orders-app) | Taom "bugunga" yoki "muddatsiz" tugadi deb belgilanadi | **Ikki tugma** g'oyasi |
| [Uber Eats API, taom](https://developer.uber.com/docs/eats/references/api/v2/post-eats-stores-storeid-menus-items-itemid) | `suspend_until`: shu vaqtgacha to'xtatilgan, vaqt o'tsa yana sotuvda | Muddatli belgi **o'zi tugaydi**, hech kim o'chirmaydi |
| [Uber Eats API, menyu](https://developer.uber.com/docs/eats/references/api/v2/put-eats-stores-storeid-menu) | Menyu soati hafta kuni bo'yicha, kuniga bir nechta oraliq, oraliq 23:59 da tugaydi | Kun + oraliqlar ro'yxati |
| [DoorDash](https://help.doordash.com/en-us/merchants/article/temporarily-deactivate-an-item-out-of-stock-using-menu-editor)* | 4 soat / bugun / 1 hafta / boshqa / muddatsiz; alohida taomga "Special hours" | Taom darajasidagi soat bor bo'lgan misol |
| [Toast](https://support.toasttab.com/en/article/Settings-Menu-Availability) | Soat faqat **menyuga** qo'yiladi, taomga emas, menyuga bitta oraliq. Vaqti bo'lmasa menyu ko'rinmaydi. ["Ko'rinsin, lekin buyurtma bo'lmasin" yo'q](https://support.toasttab.com/en/article/Is-there-a-way-to-make-a-menu-item-appear-at-a-specific-time-of-day-in-online-ordering) | Teskari saboq: **taom darajasida** qilamiz va yashirmaymiz |
| [Square](https://squareup.com/help/us/en/article/8495-beta-item-availability) | "Tugadi" belgisi ish kuni oxirida o'zi qaytadi yoki vaqt tanlanadi | "Bugun tugadi" ertaga o'zi qaytadi |
| [Wolt](https://merchant.wolt.com/en/cze/faq) | Taom qo'lda o'chiriladi va qayta yoqilguncha ko'rinmaydi | Unutib qo'yish muammosi: bizda **muddatli** variant birinchi |
| [Yandex Eda](https://yandex.com/support/eda-vendor-ru/ru/menu/create) | Stop-list: ma'lum muddatga yoki "Бессрочно". Soat faqat kategoriyaga, taomga qo'yib bo'lmaydi* | Yana taom darajasi foydasiga dalil |
| [StoreKit](https://storekit.com/docs/guides/menu/availability-snoozing.md) | Vaqtincha to'xtatish ("ertaga 8:00", "muddatsiz"). To'xtatishni bekor qilish kategoriya soatini chetlab o'tmaydi. Mijozga kulrang (standart) yoki yashirin | **Kulrang ko'rsatish** standart bo'lsin |

Hech bir manbada "qo'lda yoqish jadvaldan ustunmi" degan aniq qoida topilmadi. 5-bo'limdagi qoida bizning o'z qarorimiz.

## 4. Ma'lumotlar modeli va migratsiya

`Product` ga uchta ixtiyoriy ustun qo'shiladi. `Category` va `Restaurant` o'zgarmaydi.

```prisma
/// Sotuv soatlari. NULL = restoran ochiq paytda doim. Faqat saleHoursSchema yozadi.
saleHours         Json?
/// Vaqtincha qo'lda qaror: 'ON' (soatidan tashqari ham sotuvda) yoki 'OFF' (bugun tugadi). saleOverrideUntil o'tgach o'zi kuchini yo'qotadi.
saleOverride      String?
saleOverrideUntil DateTime? @db.Timestamptz(3)
```

`saleHours` ko'rinishi:

```json
{ "ranges": [ { "days": [1,2,3,4,5,6,7], "from": "11:00", "to": "24:00" } ] }
```

- `days`: 1 = dushanba ... 7 = yakshanba, `workingHours` dagi kabi. Kamida bitta kun.
- `from` kiradi, `to` kirmaydi: `to: "11:00"` bo'lsa 10:59 da sotuvda, 11:00 da yo'q. `openState()` ham shunday ishlaydi.
- "11:00 gacha" = `from: "00:00", to: "11:00"`. "11:00 dan" = `from: "11:00", to: "24:00"`. Restoran yopilishi baribir `openState()` bilan tekshiriladi.
- `to` `from` dan kichik bo'lsa, oraliq yarim tundan o'tadi va **boshlangan kuniga** tegishli. Teng bo'lsa rad etiladi.
- Bir taomda ko'pi bilan 8 ta oraliq. Bir-biriga tushgan oraliqlar xato emas: birortasi mos kelsa taom sotuvda.
- O'qib bo'lmaydigan yozuv `openState()` dagi kabi "cheklov yo'q" deb olinadi va logga yoziladi.

Migratsiya faqat qo'shadi: uchta `NULL` ustun va CHECK'lar. Eski qatorlar o'zgarmaydi, to'ldirish (backfill) kerak emas.

- `saleOverride` va `saleOverrideUntil` birga `NULL` yoki birga to'ldirilgan; `saleOverride` faqat `'ON'` yoki `'OFF'`.
- `isPackaging = true` bo'lsa uchala ustun ham `NULL` (10-bo'lim).
- Mavjud `Product_archived_unavailable` CHECK o'zgarmaydi.

**Nega kategoriyaga soat saqlamaymiz.** Soat ikki joyda tursa, "qaysi biri ishlayapti?" degan savol chiqadi. Xusniddin oshda kategoriya umuman yo'q
(prod menyusida "Gumma" va "OSh" kategoriyasiz turibdi). Shuning uchun kategoriya bo'yicha qo'yish **nusxalash**: tanlangan kategoriyadagi
hamma taomga bir xil soat yoziladi. Keyin qo'shilgan yangi taom soatni o'zi olmaydi; taom formasi kategoriyaning boshqa taomlaridagi soatni taklif qiladi.

## 5. Yagona qoida: jadval va qo'lda bosish birga

Yangi sof fayl: `src/modules/restaurant-catalog/sale-hours.ts`, bazaga murojaat qilmaydi. `localTime()` dan foydalanadi.
`saleState(taom, restoran, now)` yuqoridan pastga, birinchi mos kelgani ishlaydi:

| # | Shart | Natija | Qachon qaytadi |
|---|---|---|---|
| 1 | `archivedAt` bor | Sotuvda emas | Hech qachon |
| 2 | `isAvailable = false` | Sotuvda emas, `OFF` | Faqat xodim yoqsa |
| 3 | `saleOverride = 'OFF'`, muddati o'tmagan | Sotuvda emas, `SOLD_OUT` | Muddat tugagach keyingi sotuv soatida |
| 4 | `saleOverride = 'ON'`, muddati o'tmagan | **Sotuvda** | Muddat tugagach jadval davom etadi |
| 5 | `saleHours` bor, hozir oraliqda emas | Sotuvda emas, `HOURS` | Keyingi oraliq boshida |
| 6 | Qolgan hamma holat | **Sotuvda** | |

Qisqasi: **qo'lda bosish jadvaldan ustun, lekin muddatli. Muddatsiz faqat "Men yoqmaguncha".** Muddatlar:

- **"Bugun tugadi"** (`OFF`): keyingi ish kuni restoran ochilishigacha. Ish vaqti saqlanmagan restoranda ertasi kuni 06:00 gacha (yarim tunda birdan yoqilib qolmasin).
- **"Hozir yoqish"** (`ON`): shu bugungi keyingi oraliq boshlanguncha (osh 10:40 da yoqilsa, 11:00 dan jadvalning o'zi davom etadi).
  Bugun boshqa oraliq bo'lmasa, kun oxirigacha (gummadan 11:30 da ortib qolgani sotiladi, ertaga yana oddiy tartib).
- Yangi qo'lda bosish eskisini almashtiradi. `setAvailability()` har chaqirilganda `saleOverride` ni tozalaydi, shu jumladan `isAvailable` o'zgarmasa ham
  (hozir bu holatda funksiya erta qaytadi, shu joy tuzatiladi).
- Taom soati o'zgartirilsa `saleOverride` ham tozalanadi: yangi sozlama darhol ko'rinsin.

Funksiya `onSale`, `reason`, `next` (keyingi sotuv vaqti) va `changeAt` (holat keyin qachon o'zgaradi) qaytaradi. `next` taom soati bilan restoran ish vaqtining
**kesishmasidan** olinadi: "Ertaga 00:00 dan" emas, "Ertaga 09:00 dan" chiqsin. Shakli mavjud `opensNext` bilan bir xil (`dayOffset`, `dayOfWeek`, `time`).

### Qoida qo'llanadigan joylar (hammasi)

JSON jadvalni SQL `where` ichida tekshirib bo'lmaydi. Shuning uchun `isAvailable: true` dastlabki filtr bo'lib qoladi, yakuniy javobni `saleState()` beradi.

| Joy | Nima o'zgaradi |
|---|---|
| `src/modules/orders/service.ts` `validateCheckout()` | Asosiy himoya. Vaqti bo'lmagan taom `PRODUCT_UNAVAILABLE` bo'ladi, issue'ga ixtiyoriy `next` qo'shiladi. `now` parametri qo'shiladi (testlar uchun) |
| `src/modules/orders/contract.ts` `quoteCheckout()` | Shu funksiya orqali o'zi oladi |
| `src/modules/miniapp/views.ts` `restaurantMenu()` | `isAvailable` = hisoblangan holat; yangi `saleNext`, `saleEndsAt` va menyu uchun bitta `nextChangeAt` |
| `src/modules/miniapp/search.ts` | Indeks (45 s) jadval maydonlarini saqlaydi, holat **so'rov paytida** hisoblanadi; aks holda soat almashganda eski javob chiqadi |
| `src/modules/promotions/service.ts` `publicBanners()` | 1+1 banneri aksiyada hozir sotiladigan taom bo'lsagina chiqadi. Hozir `take: 1` bilan bittasini oladi, hammasini o'qish kerak |
| `src/modules/catalog/routes.ts` | Ochiq `/restaurants/:slug/menu` ro'yxati |
| `src/bot/client.ts` | `menu`, `productDetails`, `addProduct`, savat, `beginCheckout`, `confirmScreen`. Sahifalash bazada, uni filtrdan keyin xotirada qilish kerak (eng katta menyu 165 taom) |

**Ataylab tegilmaydi:**

- Berilgan buyurtmalar. 10:59 da berilgan gumma 11:05 da to'lansa ham o'z holicha tayyorlanadi.
- `src/modules/restaurant/acceptance.ts` `validateSnapshot()` (eski "avval restoran qabul qiladi" oqimi): buyurtma vaqtida berilgan, keyin jadval tufayli rad etilmasin.
- `src/modules/restaurant-orders/demo.ts`: sinov buyurtmasi kunning istalgan paytida ishlasin.
- Qadoq qatorlari, `src/modules/promotions/admin.ts` ro'yxati va `apps/customer-miniapp/src/lib/reorder.ts` (u menyudagi `isAvailable` ga qaraydi, o'zi to'g'ri ishlaydi).

### Restoran API

Hammasi `/api/v1/restaurant` ostida, restoran sessiyadan olinadi, tana `strict`:

| So'rov | Vazifasi |
|---|---|
| `PUT /products/:id/sale-hours` `{ saleHours, version }` | Bitta taom; `null` = doim |
| `POST /products/sale-hours` `{ productIds, saleHours }` | 1–200 taomga birdan, bitta tranzaksiyada: hammasi yoki hech biri |
| `PUT /products/:id/sale-override` `{ action }` | `SOLD_OUT_TODAY`, `ON_NOW` yoki `CLEAR`. Muddatni **server** hisoblaydi, telefon soatiga ishonilmaydi |

- `productView()` ga `saleHours`, `saleState` va `isPackaging` qo'shiladi. `isAvailable` **xom holicha** (qo'lda kalit) qoladi: eski ilovaning kaliti shu maydonni yozadi,
  hisoblangan holat berilsa bosish hech narsa qilmay qolardi.
- Har o'zgarish `version` ni oshiradi va `CatalogEvent` ga `PRODUCT_SALE_HOURS` yoki `PRODUCT_SALE_OVERRIDE` yozadi; `snap()` yangi maydonlarni ham oladi.
- Narxdan farqli, soatni o'zgartirish uchun restoranni pauza qilish **shart emas**.

## 6. Restoran ilovasi (`apps/restaurant-android`)

### Menyu ro'yxati (`ProductManagementScreen`, `ProductCard`)

Kalit yonidagi "Sotuvda / Sotuvda emas" o'rniga aniq holat:

| Holat | Yozuv | Kalit bosilganda |
|---|---|---|
| Sotuvda, soatsiz | **Sotuvda** | Pastdan ikki katta tugma: **"Bugun tugadi"** (izohi: ertaga o'zi yoqiladi) va "Men yoqmaguncha" |
| Sotuvda, soati bor | **Sotuvda · 11:00 gacha** | Xuddi shunday |
| Vaqti emas | **11:00 da yoqiladi** | "Hozir yoqish", bitta bosish |
| Bugun tugadi | **Bugun tugadi · ertaga yoqiladi** | Bitta bosish, yana sotuvda |
| O'chirilgan | **O'chirilgan** | Bitta bosish, soati bo'lsa soatiga qaytadi |

"Hozir yoqish" va "bugun tugadi" dan keyin pastda qisqa xabar va "Bekor qilish" chiqadi. Ro'yxat eng yaqin `changeAt` da va ilovaga qaytilganda o'zi yangilanadi.

### Soat qo'yish

1. "Toifalar" yonida yangi **"Soat"** tugmasi, bosilganda taomlar yonida belgilash katagi chiqadi.
2. Taomlar belgilanadi. Kategoriya tanlangan bo'lsa yuqorida **"Hammasi"** (faqat shu kategoriya).
3. "Soat qo'yish" oynasi: **Doim** | **... gacha** | **... dan** | **Oraliq**. Vaqt soat tanlagich bilan olinadi, qo'lda yozilmaydi (hozirgi ish vaqti oynasida qo'lda yoziladi).
   Restoranda avval ishlatilgan soatlar tayyor tugma bo'lib turadi ("11:00 dan").
4. Kunlar yashirin, standart "Har kuni". "Yana oraliq qo'shish" ham shu yerda.
5. Saqlashdan oldin bitta gap: "4 ta taom har kuni 11:00 dan sotiladi".

Xusniddin oshda bu ikki taom uchun bir martalik ish, keyin har kuni **nol bosish**. Taom formasida (`ProductFormScreen`) ham "Sotuv soati" qatori bo'ladi, oyna bir xil.
Qadoq (`isPackaging`) soat tanlashda ko'rinmaydi, uning oddiy kaliti qoladi.

Soat qoidasi ilovada qayta yozilmaydi: holat, keyingi vaqt va `changeAt` serverdan keladi, ilova faqat matn yasaydi.

`apps/restaurant-windows` da ham taom kaliti bor. Yangi ekranlari maketda chizilgan (14–20-ekranlar), kodlash alohida 6-bosqich. Ungacha u eski ilova kabi ishlaydi.

## 7. Mijozga ko'rinishi (`apps/customer-miniapp`)

- **Kulrang + vaqt**, yashirilmaydi. Mijoz osh 11 dan bo'lishini biladi va qaytadi; yashirilsa "bu yerda osh yo'q ekan" deb ketadi.
- `Menu.tsx` da "Mavjud emas" o'rniga (egasining 3- va 5-javobi):
  - bugun hali boshlanmagan bo'lsa: **"11:00 dan"**;
  - bugungi vaqti tugagan yoki "Bugun tugadi" bosilgan bo'lsa: **"Tugab qoldi"**;
  - bugun umuman sotilmaydigan kun bo'lsa: "Ertaga 11:00 dan" yoki "Juma 11:00 dan";
  - muddatsiz o'chirilganda: "Mavjud emas" qoladi.
- Tugashiga bir soatdan kam qolganda narx yonida "11:00 gacha".
- Kategoriya ichida sotuvdagilar oldin, vaqti kelmaganlar oxirida. Boshqa tartib o'zgarmaydi.
- `nextChangeAt` kelganda menyu o'zi bir marta qayta yuklanadi: ochiq turgan ekranda 11:00 da osh yonadi, gumma o'chadi.
- `Cart.tsx`: "Bu mahsulot mavjud emas, olib tashlang" yoniga vaqt qo'shiladi: "Gumma tugab qoldi" yoki "OSh 11:00 dan".
- `Home.tsx` qidiruvida ham vaqt ko'rinadi. Matnlar `t()` orqali uz / Ўзбекча / ru da.
- Restoran ochiq, lekin hamma taomining vaqti kelmagan bo'lsa, menyu tepasida bitta qator: "Hozircha taom yo'q, 11:00 dan boshlanadi". Restoran kartasi "Ochiq" bo'lib qoladi.

## 8. Admin boshqaruvi (`apps/admin-android`)

- `RestaurantsPane` da restoran ichida **"Taomlar soati"**: ro'yxat, holat, soat va shu uch amal. Restoran telefonda so'rasa admin o'zi qo'yib beradi.
- Server: `GET /api/v1/admin/restaurants/:id/dishes` va restoran API'dagi amallarning admin nusxasi. Ichida **o'sha servis funksiyalari**, faqat `CatalogEvent` da `admin:<telegramId>` va
  `AdminAuditEvent` yozuvi.
- Ekran `ds-admin-ui` skill qoidalari bilan quriladi. Hozir admin ilovasida restoran taomlari ekrani yo'q (faqat aksiya uchun tanlash ro'yxati bor), shuning uchun bu alohida bosqich.
- Bu ekran chiqquncha soatni admin nomidan bir martalik skript bilan qo'yish mumkin (`menu-import` dagi kabi avval reja, keyin `--apply`).

## 9. Prod holati: ikki restoran uchun misol

2026-12-19 da prodning ochiq menyusidan o'qildi. `?` = soatni **restoranning o'zi** ilovada qo'yadi (egasining 1- va 2-javobi), biz taxmin qilmaymiz.

**Xusniddin osh** (`xusniddin-osh`): kategoriyasiz "Gumma" 3 500 va "OSh" 35 000, ikkita qadoq.

| Taom | Egasi aytgani | Sozlama |
|---|---|---|
| OSh | 11 dan | `{ "ranges": [{ "days": [1,2,3,4,5,6,7], "from": "11:00", "to": "24:00" }] }` |
| Gumma | obedgacha | `{ "ranges": [{ "days": [1,2,3,4,5,6,7], "from": "00:00", "to": "?" }] }` |
| Soboy idish, Katta soboy idish | | Soat qo'yilmaydi |

Muhim: agar Xusniddin oshning **ish vaqti saqlanmagan** bo'lsa, server uni doim ochiq deb biladi va "obedgacha" gumma tunda ham sotuvda bo'ladi.
Soat qo'yishdan oldin restoranning ish vaqti saqlanganini tekshirish kerak (2026-12-11 da uchta restoranda yo'q edi; bu safar tekshirilmadi, ochiq menyuda ko'rinmaydi).

**Turon** (`turon`, hozir pauzada): "Somsa" kategoriyasida 4 taom: Somsa tomchi, Somsa (mol go'shti), Somsa (qo'y go'shti), Kartoshkali somsa.
Egasining gapi "obedgacha somsa **bo'lmaydi**", ya'ni gummaning teskarisi: somsa obeddan **keyin** chiqadi.

| Taom | Egasi aytgani | Sozlama |
|---|---|---|
| "Somsa" kategoriyasi, 4 taom birdan | obeddan keyin | `{ "ranges": [{ "days": [1,2,3,4,5,6,7], "from": "?", "to": "24:00" }] }` |
| "ba'zi boshqa ovqatlar" | nomi aytilmagan | Ro'yxat restorandan olinadi |

## 10. Chekka holatlar

| Holat | Qaror |
|---|---|
| Savatda turganda vaqti tugadi | Savat ochilganda yoki o'zgarganda `quote` taomni belgilaydi. Checkout'da server rad etadi, ilova taomni savatdan olib tashlaydi (hozir ham shunday). Buyurtma yaratilmaydi, pul olinmaydi |
| Aynan 11:00 da checkout | Buyurtma **yaratilgan** payt hal qiladi, server soati bo'yicha. Yengillik (grace) yo'q. To'lov keyin kelishi mumkin, shuning uchun soat "oxirgi buyurtma vaqti" deb tushuntiriladi |
| Bir kunda bir nechta oraliq | `ranges` ro'yxati |
| Hafta kunlari | `days`; "faqat juma" ham mumkin |
| Yarim tundan o'tish | Taom qoidasi qo'llaydi. Restoran ish vaqti esa hozir yarim tundan o'tolmaydi, bu reja uni o'zgartirmaydi |
| Vaqt zonasi | Faqat `Restaurant.timezone`, `localTime()` orqali. Telefon va server zonasi ta'sir qilmaydi |
| Restoran yopiq yoki pauzada | Avvalgidek birinchi tekshiriladi. Taom soati restoranni ochmaydi |
| 1+1 aksiya | Vaqti bo'lmagan taom savatga tushmaydi, bepul birlik ham bermaydi. Banner 5-bo'limda |
| Aksiya narxi (`oldPriceSom`) | Faqat ko'rinish, soatga bog'liq emas |
| Qadoq | Soat qo'yib bo'lmaydi (server va CHECK). Qadoq sotuvda bo'lmasa checkout uni indamay qo'shmaydi; soat qo'yilsa restoran idish pulini yo'qotardi |
| Eski mijoz ilovasi | "Mavjud emas" ko'radi, buyurtma bera olmaydi. To'g'ri, faqat vaqti yozilmaydi |
| Eski restoran ilovasi | Vaqti emas taomni "Sotuvda" deb ko'rsatadi va "Hozir yoqish" yo'q. Shuning uchun soat **yangi APK o'rnatilgandan keyin** qo'yiladi. Eski ilovada taomni tahrirlash soatni o'chirmaydi (`PUT /products/:id` unga tegmaydi) |
| Ikki telefondan birga o'zgartirish | Bitta taomda `version` (409). Guruhda qatorlar `id` tartibida qulflanadi, oxirgi saqlash qoladi, tarixda ikkalasi ham bor |
| Guruhda begona yoki arxiv taom | Butun so'rov rad etiladi, yarim qo'llanmaydi |
| Taom boshqa kategoriyaga ko'chdi | Soati o'zi bilan qoladi |
| Xodim "Bugun tugadi" ni unutdi | Ertaga o'zi yoqiladi, maqsad shu |

## 11. Testlar va bosqichlar

### Testlar

- **Sof qoida** (`src/modules/restaurant-catalog/sale-hours.test.ts`): 5-bo'limdagi olti qator ustunligi; 10:59 / 11:00 chegarasi; ikki oraliq; kun filtri; yakshanbadan dushanbaga o'tadigan oraliq;
  boshqa vaqt zonasi; `ON` va `OFF` muddatining aniq tugashi; ish vaqti saqlangan va saqlanmagan restoran; `next` kesishmasi; buzuq JSON. Fayl `package.json` dagi `test` va `test:catalog` ro'yxatiga qo'shiladi.
- **Baza testlari**: `restaurant-catalog.db.test.ts` (API, begona restoran, `version`, guruh "hammasi yoki hech biri", qadoq, `setAvailability` ning `saleOverride` ni tozalashi),
  `checkout.stage6f.db.test.ts` (vaqti bo'lmagan taom rad, oldin berilgan buyurtma qoladi), `miniapp.db.test.ts` (menyu), `search.db.test.ts` (indeks eskirmasdan holat almashishi), `packaging-promo.db.test.ts` (banner, qadoq).
- **Mini App** (`vitest`): vaqt matni uch tilda, saralash, savat xabari, `nextChangeAt` da bir marta yangilash.
- **Telefonda**: ikki taomga soat qo'yish, chegara daqiqasini kuzatish, "Bugun tugadi", "Hozir yoqish".
- Baza testlari faqat `_test` bilan tugaydigan bazada. To'liq build va to'liq testlar egasi so'raganda.

### Bosqichlar

Har biri mustaqil chiqadi va o'zidan oldingisini buzmaydi.

| # | Nima | Deploy | APK |
|---|---|---|---|
| 1 | Migratsiya, `saleState()`, 5-bo'limdagi hamma joy, restoran API, testlar. Hech bir taomda soat yo'q, ko'rinish o'zgarmaydi | Backend + migratsiya | Yo'q |
| 2 | Mijoz ko'rinishi: "11:00 dan", "11:00 gacha", savat xabari, o'zi yangilanish, tarjimalar | Backend bilan birga Mini App | Mijoz ilovasi keyingi rejadagi AAB bilan. Hozir u egasining qarori bilan to'xtatib turilgan, bu bosqich uni kutmaydi |
| 3 | Restoran ilovasi: holat yozuvlari, "Bugun tugadi", "Hozir yoqish", ko'p taomga soat | Yo'q | **Restoran APK** |
| 4 | Sinov: Xusniddin oshda APK o'rnatiladi, ish vaqti tekshiriladi, ikki taomga soat qo'yiladi, 2–3 kun kuzatiladi. Keyin Turon | Yo'q, faqat sozlama | Yo'q |
| 5 | Admin: "Taomlar soati" | Backend | **Admin APK** |
| 6 | Windows restoran ilovasi (egasi maketda kompyuterni ham so'radi) | Yo'q | Windows o'rnatuvchi |

**Orqaga qaytarish.** Bitta restoran uchun: soatlar "Doim" ga qaytariladi. Kod uchun: avvalgi relizga qaytiladi, ustunlar bazada zararsiz qoladi.
Lekin eski kod soatni ko'rmaydi va hamma soatli taom doim sotuvda bo'lib qoladi; bunday qaytarishda restoranlarga aytish kerak.

Hozir ishchi papkada commit qilinmagan o'zgarishlar ko'p, faqat Androidda emas: `prisma/schema.prisma` (ikki yangi migratsiya bilan), `src/modules/miniapp/views.ts`,
`src/bot/client.ts`, Mini App ekranlari va restoran ilovasi ham shular ichida. Bu reja ham o'sha fayllarga tegadi. Shuning uchun 1-bosqichdan **oldin** ular commit qilinishi
yoki ajratilishi kerak, aks holda begona o'zgarish reliz yoki APK ichiga tasodifan qo'shilib ketadi.

## 12. Egasining javoblari (2026-12-19)

| # | Savol | Javob | Rejaga ta'siri |
|---|---|---|---|
| 1, 2 | Gumma va Turon taomlarining soati | "Restoran ilovasiga qo'yib beramiz, o'zlari hal qilaveradi" | Soatni biz ham, skript ham qo'ymaydi. Restoran ilovasidagi ekran tushunarli bo'lishi shart |
| 3 | Vaqti kelmagan taom ko'rinsinmi | Ha | Kulrang + "11:00 dan" |
| 4 | O'chirganda ikki tugma | Ha | "Bugun tugadi" / "Men yoqmaguncha" |
| 5 | Vaqti o'tganda yengillik | Yo'q, mijozga kulrang "tugab qoldi" bo'lib ko'rinsin | Aniq soatda yopiladi, yozuv "Tugab qoldi" |
| 6 | Soatni kim o'zgartiradi | Restoran o'zi, admin yordam beradi | 5- va 8-bo'limdagidek |
| 7 | Sinov joyi | Faqat Xusniddin osh, 2–3 kun | 4-bosqich |

Quyida javob berilgan savollarning asl matni.

1. **Xusniddin oshda gumma soat nechagacha, restoran nechada ochiladi?**
   Tavsiya: gumma **11:00 gacha**, ya'ni osh boshlangan payt. Oraliqda bo'sh vaqt qolmaydi. Agar hayotda ikkalasi bir muddat birga sotilsa, gummaga kechroq soat ayting.
2. **Turonda somsa soat nechadan, yana qaysi taomlar cheklangan?**
   Tavsiya: soatni biz tanlamaylik. Restorandan "taom, nechadan, nechagacha, qaysi kunlar" ro'yxatini so'rang. Turon pauzada, shoshilinch emas.
3. **Vaqti kelmagan taomni mijoz ko'rsinmi?**
   Tavsiya: **ha, kulrang va "11:00 dan" yozuvi bilan.** Yashirilsa Xusniddin osh ertalab faqat gumma sotadigandek ko'rinadi.
4. **Xodim taomni o'chirganda nima bo'lsin?**
   Tavsiya: **har safar ikki tugma**: "Bugun tugadi" va "Men yoqmaguncha". Hozirgidan bitta ortiq bosish, lekin ertalab yoqishni unutish yo'qoladi.
5. **Savatga 10:55 da solib, 11:02 da buyurtma bergan mijozga gumma sotilsinmi?**
   Tavsiya: **yo'q, aniq soatda yopilsin.** Oshxonada gumma tugagan bo'lishi mumkin. Kerak bo'lsa restoran soatni 10 daqiqa kechroq qo'yadi.
6. **Soatni kim o'zgartiradi?**
   Tavsiya: **restoran o'zi, admin ham yordam bera oladi.** Tasdiq so'ralmaydi, kim va qachon o'zgartirgani tarixda qoladi.
7. **Avval qayerda sinaymiz?**
   Tavsiya: **faqat Xusniddin osh**, yangi restoran APK o'rnatilgandan keyin 2–3 kun. Taomi kam, xato darhol ko'rinadi.
