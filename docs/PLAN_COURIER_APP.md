# DS Kuryer: MVP rejasi

Holat: egasi rejani tasdiqladi (2026-11-29). Qarorlar 2026-11-29 dagi `/grill-me` suhbatidan olindi.

| Bosqich | Holat |
|---|---|
| K0 server asosi | **Commit `8cb92ff` (2026-12-04), push va deploy qilinmagan.** `src/modules/courier/*`, migratsiyalar `20261129000100_courier_foundation` + `20261129000200_courier_point_check_fix` (faqat lokal `ds_delivery_test` ga qo'llangan). Testlar: `src/modules/courier/pricing.test.ts` (5/5), `src/tests/courier-k0.db.test.ts` (10/10). Kuryer API `COURIER_APP_ENABLED=true` bo'lmaguncha 404; kuryer rejimi standart holatda o'chiq |
| K1 admin ilovasi | **Commit `8e595b2` (2026-12-04), push va deploy qilinmagan. Android release kompilyatsiya + unit testlar o'tdi (43/43), telefonda hali ko'rilmagan.** Yana > Kuryerlar: kuryerlar, zonalar, narxlar, nuqtalar, sozlama (`apps/admin-android/.../ui/CouriersPane.kt`, `CourierSettingsSection.kt`, `CourierText.kt`, `ZoneEditorScreen.kt`). Zona muharriri: o'zimizning offline xaritali veb-sahifa `apps/customer-miniapp/zone-editor.html` (MapLibre, `geo.ts` serverdagining aynan nusxasi, `src/modules/courier/geo-copy.test.ts` tekshiradi), admin ilovada WebView ichida ochiladi; qo'shni zona burchagiga 18 px ichida yopishadi. Brauzerda `?demo=1` bilan sinalgan: katta ekranda sichqoncha, 375x812 da sun'iy touch hodisalari (yopishish, surish, orqaga, nuqta, saqlash paytida qulf; xarita siljishi tuzatildi). Haqiqiy telefonda, WebView ichida va production build'da sinalmagan. Testlar: `tests/zone-editor.test.ts` (6/6), DB test HTTP tekshiruvlari bilan (10/10) |
| K2 kuryer ilovasi va runtime API | **Commit `3029c14` (2026-12-04), push va deploy qilinmagan. Server unit (11/11), DB/HTTP (16/16), `tsc --noEmit` va `uz-new-alphabet` (0 o'zgarish) o'tdi; Android Gradle unit testlari va haqiqiy telefonda sinov hali ishlatilmagan.** Server runtime (`src/modules/courier/runtime-rules.ts`, `runtime.ts`, `routes.ts`, `admin.ts`, `customer-strikes/service.ts`), migratsiya `20261204000100_courier_delivery_runtime` (faqat lokal `ds_delivery_test` ga qo'llangan) va Android ilova `apps/courier-android` (kirish, "Ishdaman" + foreground joylashuv, 40 s taklif + ovoz, Olaman → Taomni oldim → Manzilga yetdim → Yetkazildi GPS / Mijoz olmadi 10 daq GPS, Yandex/Google xarita, balans va 24 soat tarix) |
| K3 taqsimlash va zanjir | **Commit `86dbdb1` (2026-12-04), push va deploy qilinmagan. Unit (13/13) va DB/HTTP testlar (`courier-k0` 10/10, `courier-k2` 6/6, `courier-k3` 5/5) + `tsc --noEmit` o'tdi.** Eng yaqin kuryer, 40 s zanjir, 2 ta buyurtma qoidasi, qayta taklif + 10 daqiqada admin ogohlantirishi, `taxiBackup` ("yo'l haqini DS to'laydi" bilan), admin qo'lda biriktirish/almashtirish (`GET /courier-deliveries`, `POST /courier-deliveries/:id/assign`), restoran `offerAt` / `WALK_OK` va checkout `HOZIR_KURYER_YOQ` himoyasi (`src/modules/courier/dispatch-rules.ts`, `dispatch.ts`, `worker.ts`, `server.ts`, `restaurant/service.ts`, `orders/service.ts`, `taxi-app/service.ts`, `taxi/worker.ts`) |
| K4 mijoz va restoran | **Commit `0a877f0` (2026-12-04), push va deploy qilinmagan. Server `tsc --noEmit`, unit (13/13), ketma-ket DB testlar (`courier-k0` 10/10, `courier-k2` 6/6, `courier-k3` 5/5, `courier-k4` 1/1) va Mini App `tsc` + Vitest (63/63) o'tdi; `apps/restaurant-android` Gradle kompilyatsiyasi, mijoz APK va staging sinovi hali ishlatilmagan.** Server checkout/quote (`contract.ts`, `orders/service.ts`, `payment/engine.ts`, `payment/options.ts`, `orders/cash.ts`, `restaurant/service.ts`, `restaurant/manual-payment.ts`), mijoz va restoran viewlari (`miniapp/views.ts`, `restaurant-orders/service.ts`), Customer Mini App (`Checkout.tsx`, `Order.tsx`, `Orders.tsx`, `StatusHero.tsx`, `courierCheckout.ts`, `ru.ts`) va Restaurant Android (`Order.kt`, `OrderDtos.kt`, `OrderComponents.kt`, `OrdersScreen.kt`, `OrderDetailScreen.kt`) |
| K5 pul va hisob-kitob | **Bajarildi va commit qilinmoqda (2026-12-04), push va deploy qilinmagan. Server `tsc --noEmit`, unit (15/15), `uz-new-alphabet` (`apps/admin-android`: 0 o'zgarish) va ketma-ket DB testlar (`courier-k5` 2/2, `admin-payouts` 11/11, `courier-k0` 10/10, `courier-k2` 6/6, `courier-k3` 5/5, `courier-k4` 1/1) o'tdi; `apps/admin-android` Gradle kompilyatsiyasi hali ishlatilmagan.** Append-only `CourierLedgerEntry` + `CourierTaxiFallback` (migratsiya `20261204000200_courier_money_ledger`, faqat lokal `ds_delivery_test` ga qo'llangan), `ledger-rules.ts` + `ledger.ts`, admin "Naqd qabul qildim" / kunlik "To'landi" / DS-taksi zaxira xarajati / barcha restoranlarni platforma kartasiga o'tkazish endpointlari (`admin-routes.ts`), naqd kuryer ovqat pulini `admin-payouts` ga qo'shish + haftalik komissiya hisobidan chiqarish (`commission/settlement.ts`), va `apps/admin-android` ("Pul" bo'limi + platforma kartasi tugmasi) |
| K6-K7 | boshlanmagan |

Davom ettirmoqchi bo'lgan agent avval pastdagi **"Davom ettirish uchun"** bo'limini o'qisin: fayllar ro'yxati, tekshirish buyruqlari, qoidalar va keyingi qadam o'sha yerda.

## Nima uchun

Taksi dispetcheri "Yetkazildi"ni bosmaydi, chunki haydovchi qachon yetkazganini bilmaydi. Shuning uchun 20 daqiqalik avto-yopish qo'yilgan edi va u 2026-11-29 da olib tashlandi (release 99739fa4a8ef). To'g'ri yechim shuki, "Yetkazildi"ni mijoz eshigi oldida turgan, **DS nazorat qiladigan odam** bosishi kerak.

## Kimlar ishlatadi

| Kim | Nima qiladi |
|---|---|
| DS kuryeri (Android, yangi ilova) | Buyurtma oladi, olib boradi, "Yetkazildi"ni GPS bilan bosadi |
| Admin (DS Admin ilovasi) | Kuryer qo'shadi, zona va narxlarni chizadi, naqd pulni qabul qiladi, kun oxirida kuryerlarga to'laydi |
| Restoran (restoran ilovasi) | Kuryer ismini va holatini ko'radi |
| Mijoz (Mini App va APK) | "DS kuryer" narxini, "Kuryer yo'lda" holatini, ismini va qo'ng'iroq tugmasini ko'radi |
| Taksi | Kuryer ilovasi ishga tushgach **kerak emas**. Kod o'chiq "Taksi zaxira" o'chirgichi sifatida qoladi (qaror 28) |

## Egasining qarorlari (31 ta)

**2026-11-29 dagi keyingi qarorlar. Quyidagi eski qarorlardan ustun turadi:**
28. Kuryer ilovasi ishga tushgandan keyin **taksi shart emas**. Birorta kuryer olmasa, buyurtma ish rejimidagi barcha kuryerlarga **qayta-qayta taklif qilinadi**, admin darhol xabar oladi va kuryerni qo'lda biriktira oladi. Mijoz "Kuryer qidirilmoqda"ni ko'radi. Taksi kodi o'chirilmaydi: admin ilovada **"Taksi zaxira"** o'chirgichi bo'ladi va u standart holatda **o'chiq**. U favqulodda holat uchun (kuryer kasal, telefon buzilgan): bir bosishda hammasi taksiga qaytadi. 7, 24 va 25-qarorlardagi taksi qismlari faqat shu o'chirgich yoqilganda ishlaydi.
29. **MVP cho'zilsa ham mayli**, shoshilinch yo'q, taksi hozircha ishlab turibdi. Zona muharriri ham MVPda qoladi.
30. Prodda kuryer rejimi buyurtmalar soni **kamida 1 ta kuryerni kunlik ta'minlaydigan** darajaga chiqqanda yoqiladi (maqsad 2-3 kuryer). Shu paytgacha prod hozirgidek taksi bilan ishlaydi.
31. Kuryer ilovasi **to'liq stagingda sinaladi va stagingda taksi bo'lmaydi**. Prodga chiqishdan oldin barcha oqim (karta, naqd, mijoz olmadi, 2 ta buyurtma, pul topshirish, kun oxiridagi to'lov) stagingda oxirigacha o'tkaziladi.

**Asosiy suhbatdagi qarorlar:**

**Odamlar va pul**
1. Ilovani DS o'z kuryerlari ishlatadi, taksi zaxira bo'lib qoladi.
2. Yandex modeli: naqd buyurtmada pulni kuryer oladi. Karta buyurtmada yetkazish puli DSga tushadi, DS o'z ulushini ushlab qoladi va qolganini kuryerga o'tkazadi. Kuryer pulini har kuni oladi.
3. DSning naqd buyurtmadagi ulushi kuryer balansiga **qarz** bo'lib yoziladi va karta pulidan ushlanadi. Qarz chegaradan oshsa, kuryer naqd buyurtma olmaydi.
4. Naqd buyurtmadagi **ovqat puli DS orqali o'tadi**: kuryer mijozdan oladi va DSga topshiradi, DS esa restoranga kun oxirida to'laydi. Kuryer restoranga o'z cho'ntagidan to'lamaydi.
5. Kuryer naqd pulni **adminga qo'lma-qo'l** beradi, admin admin ilovada "Qabul qildim"ni bosadi.
14. DS ulushi standart holatda **15%**, admin ilovada o'zgartiriladi. Ulush **eng yaqin 1 000 so'mga** yaxlitlanadi (500 va undan ko'pi yuqoriga): 8 000 → 1 200 → 1 000; 12 000 → 1 800 → 2 000.
17. Pul yechish: kuryer so'rov yubormaydi. Har kuni kechqurun admin **"kimga qancha o'tkazish kerak" ro'yxatini** ko'radi, o'z bank ilovasidan o'tkazadi va har bir qatorda "To'landi"ni bosadi.
21. Kuryer qo'lidagi topshirilmagan naqd limiti (ovqat puli va DS ulushi qarzi birga) standart holatda **300 000 so'm**. Admin uni har bir kuryer uchun alohida belgilaydi.
24. Karta buyurtma taksiga o'tsa, **taksi pulini DS to'laydi**: haydovchi mijozdan pul olmaydi, farqni DS ko'taradi.
27. Kuryerlar ishga tushganda **barcha restoranlar platforma kartasi** (DS kartalari) rejimiga o'tadi, shunda karta bilan to'langan yetkazish puli DSga tushadi.

**Narx**
10. Narx zonalar bo'yicha belgilanadi.
11. Zonalar shahar xaritasida chiziladi.
12. Xaritada zona chizish muharriri **birinchi versiyadayoq admin ilovasida** bo'ladi.
13. Narx **"zonadan zonaga" jadvali** bo'yicha hisoblanadi (restoran zonasi × mijoz zonasi). Jadvalni admin to'ldiradi.
25. Zona ichida checkoutda faqat **"DS kuryer: N so'm"** qat'iy narxi ko'rinadi, taksi tanlovi yashiriladi. Zaxira taksini admin belgilaydi. Zonadan tashqarida yoki kuryerlar o'chirilganda hozirgi taksi tanlovi ishlaydi.

**Taqsimlash**
6. Buyurtma GPS bo'yicha **eng yaqin** ish rejimidagi kuryerga avtomatik beriladi.
7. Har kuryerga **40 soniya** beriladi, keyin navbatdagi eng yaqiniga o'tadi. Hech kim olmasa, buyurtma **taksiga** ketadi va admin xabar oladi.
15. Kuryer qachon chaqirilishi admin sozlamasi bilan tanlanadi: **"Qabul qildim"** (standart) yoki **"Tayyor"**.
20. Bir kuryer **bir restorandan 2 tagacha** buyurtmani birga olib keta oladi.
23. Pilot **barcha restoranlarda, 2-3 kuryer** bilan boshlanadi. Admin ilovada umumiy **"Kuryerlar" o'chirgichi** bo'ladi va u o'chirilsa hammasi taksiga qaytadi.

**Yetkazish va isbot**
8. "Yetkazildi" bosilganda kuryerning GPS joyi yoziladi. Mijoz nuqtasidan **300 metrdan** uzoqda bosilsa, admin "shubhali yetkazish" xabarini oladi.
9. Mijoz topilmasa: kuryer ilovadan qo'ng'iroq qiladi. Manzilda **10 daqiqa** kutgandan keyin GPS bilan tekshiriladigan **"Mijoz olmadi"** tugmasi ochiladi. Admin xabar oladi, mijozga strike yoziladi (1 → naqd o'chadi, 5 → blok), kuryer haqini oladi. Naqd buyurtmada ovqat restoranga qaytariladi va kuryer yo'l haqini DSdan oladi.
19. Kuryer ilovasida **3 qadam** bor: "Olaman" → "Taomni oldim" → "Yetkazildi".
18. Mijoz jonli xaritani ko'rmaydi, faqat holat, kuryer ismi va qo'ng'iroq tugmasini ko'radi.

**Ilova**
16. Kuryerni admin yaratadi (ism, telefon, transport, naqd limiti), kuryer telefon va parol bilan kiradi. O'zi ro'yxatdan o'tish yo'q, pasport ilovada saqlanmaydi.
22. Ilova faqat **Android** uchun va **apk.sultonxoja.uz** sahifasidan tarqatiladi, Play Marketga chiqarilmaydi.
26. Restoranning **piyoda yetkazishi qoladi**: mijoz "uyim yaqin, piyoda"ni tanlasa, yetkazish puli olinmaydi va taomni restoran olib boradi.

## Mening standart qoidalarim (egasi o'zgartirishi mumkin)

- **Ish rejimida birorta kuryer yo'q bo'lsa** (masalan kechasi) va "Taksi zaxira" o'chiq bo'lsa, checkout yetkazishni qabul qilmaydi: "Hozir kuryer yo'q", faqat olib ketish va piyoda ishlaydi. Aks holda buyurtma to'lanib, olib boradigan odamsiz qolib ketadi.
- **Qayta taklif:** barcha kuryerlar 40 soniyadan rad etsa yoki javob bermasa, admin xabar oladi va zanjir boshidan yana boshlanadi. 10 daqiqada kuryer topilmasa, admin ikkinchi marta, qattiqroq ogohlantiriladi. Bu buyurtmani admin bekor qilishi mumkin; pulni qaytarish mavjud jarayon orqali bo'ladi.

- **Piyoda rad etilsa:** WALK_OK buyurtmada restoran "Tayyor"da piyoda bormaslikni tanlasa, kuryer chaqiriladi va mijoz yetkazish pulini eshik oldida kuryerga naqd beradi (hozirgi taksi kabi). Bunday buyurtmada kuryer taklifi "Qabul qildim"da emas, "Tayyor"dagi qarordan keyin chiqadi.
- **2 ta buyurtma birga:** ikkinchisi faqat o'sha restorandan va kuryer birinchisida "Taomni oldim"ni bosmasdan oldin taklif qilinadi. Har bir buyurtma alohida, GPS bilan "Yetkazildi" qilinadi, qaysi manzilga birinchi borishni kuryer o'zi tanlaydi.
- **Kim "eng yaqin":** restoran nuqtasigacha to'g'ri chiziq bo'yicha masofa. O'sha restorandan 1 ta buyurtma olib turgan kuryer ham qatnashadi.
- **Kuryer joylashuvi:** faqat "Ishdaman" yoqilganda, ko'rinib turgan bildirishnoma bilan olinadi. Serverda faqat oxirgi joy va har bir tugma bosilgan paytdagi joy saqlanadi; to'liq yo'l tarixi saqlanmaydi. Ilova 2 daqiqa jim qolsa, kuryer avtomatik "ishda emas" bo'ladi.
- **Taklif:** baland qo'ng'iroq ovozi (restoran ilovasidagidek) va 40 soniyalik hisoblagich. "Olaman" yoki "Yo'q" tugmasi.
- **Xarita:** kuryer ilovasida xarita yo'q, faqat "Xaritada ochish" (Yandex/Google) tugmalari bor (`taxi/map-links.ts` qayta ishlatiladi). Admin muharriri uchun bepul, kalitsiz xarita: MapLibre + OpenFreeMap. Yandex yoki Google kalitini olish shart emas.
- **Admin kuryerni almashtirishi:** "Taomni oldim"gacha admin buyurtmani boshqa kuryerga o'tkaza oladi.
- **Kuryer narxi qat'iy:** checkoutdagi narx keyin o'zgarmaydi. Admin narxni o'zgartirsa, u faqat yangi buyurtmalarga ta'sir qiladi.

## MVPga kirmaydi (keyingi versiyalar)

Jonli xarita mijozda · kuryerning o'zi ro'yxatdan o'tishi · iPhone ilovasi · Play Market · kuryer reytingi, jarima va bonus · ikkitadan ortiq buyurtmani yoki turli restoranlardan buyurtmalarni birlashtirish · smena jadvali · bank orqali avtomatik to'lov · kuryer yo'l tarixi va hisobotlar.

## Bosqichlar

Har bir bosqich alohida commit qilinadi va testlar bilan tekshiriladi. Prodga chiqarish faqat egasi ruxsat berganda bo'ladi. K0-K5 tayyor bo'lmaguncha kuryerlar o'chirgichi **o'chiq** turadi va hozirgi taksi oqimi o'zgarmaydi.

| # | Nima | Qachon tayyor deyiladi |
|---|---|---|
| **K0** | Server asosi: `Courier` (login, parol xeshi, transport, naqd limiti, faol yoki yo'q), kuryer sessiyasi, `DeliveryZone` (poligon), `ZonePrice` (zona × zona), sozlamalar (ulush %, chaqirish vaqti, o'chirgich, zaxira taksi, standart limit), restoran koordinatasi (`lat/lng`) | Migratsiya, admin API va DB testlari o'tadi. Mijoz uchun hech narsa o'zgarmaydi |
| **K1** | Admin ilovasi: "Kuryerlar" ekrani (qo'shish, parol, limit, kim ishda), **zona muharriri** (xaritada chizish), **restoran nuqtasi**, narx jadvali, sozlamalar | Admin telefonda zonani chizadi, narxni kiritadi va restoranni belgilaydi |
| **K2** | Kuryer ilovasi (`apps/courier-android`): kirish, "Ishdaman" + joylashuv, taklif (ovoz, 40 s), Olaman → Taomni oldim → Yetkazildi (GPS), qo'ng'iroq, "Xaritada ochish", "Mijoz olmadi" (10 daqiqa), balans va qarz ko'rinishi | Ilova telefonda staging bilan ishlaydi |
| **K3** | Taqsimlash: eng yaqin kuryer, 40 soniyalik zanjir, 2 ta buyurtma qoidasi, qayta taklif va admin tomonidan qo'lda biriktirish, "Taksi zaxira" o'chirgichi (yoqilganda taksiga o'tish, "yo'l haqini DS to'laydi" yozuvi bilan), ish rejimida kuryer yo'q bo'lsa checkout yopilishi, chaqirish vaqti sozlamasi, admin almashtirishi, 300 m "shubhali" xabari, "Mijoz olmadi" va strike | Bir vaqtda kelgan takliflar, rad etish va taksiga o'tish DB testlari o'tadi |
| **K4** | Mijoz va restoran: checkoutda zona narxi (karta jami narxga yetkazish puli qo'shiladi, naqdda kuryerga beriladigan summa ko'rsatiladi), "Kuryer yo'lda", ism va qo'ng'iroq, piyoda qoidalari, restoran ilovasida kuryer ismi va holati | Mini App testlari o'tadi. Mijoz APK va restoran APK qayta quriladi |
| **K5** | Pul: kuryer ledgeri (yetkazish puli − DS ulushi, naqd ovqat puli va ulush qarzi), limit tekshiruvi, admin "Naqd qabul qildim", kun oxiridagi to'lov ro'yxati va "To'landi", DS to'lagan taksi pullari hisobi, naqd ovqat pulining restoran to'loviga qo'shilishi, barcha restoranlarni platforma kartasiga o'tkazish | Har bir so'm uchun ledger DB testlari o'tadi: karta, naqd, mijoz olmadi, taksiga o'tish |
| **K6** | Huquqiy matnlar va staging sinovi: maxfiylik sahifasi (kuryer manzil, telefon va joyni ko'radi), oferta (DS kuryeri, narxlar, mijoz olmadi qoidasi), `PENDING_MANUAL_TESTS` bo'limi. **Stagingda taksisiz to'liq sinov** (qaror 31): karta, naqd, mijoz olmadi, 2 ta buyurtma, qayta taklif, naqd topshirish, kun oxiridagi to'lov | Egasi stagingda har bir oqimni telefonda oxirigacha o'tkazadi |
| **K7** | Prodga chiqarish: kod prodga chiqadi, lekin kuryer rejimi **o'chiq** turadi. Buyurtmalar 1+ kuryerni kunlik ta'minlaganda (qaror 30) egasi barcha restoranlarni platforma kartasiga o'tkazadi va kuryer rejimini yoqadi. "Taksi zaxira" o'chiq bo'ladi | Birinchi haqiqiy kunda har bir buyurtma kuryer orqali yopiladi |

## Xavflar (ochiq aytaman)

- **Naqd pul DS qo'lida.** Kuryer pul bilan yo'qolsa, restoran oldida DS javob beradi. Himoya: 300 000 limit, har bir topshirish admin tasdig'i bilan va kunlik ro'yxat. Kuryer bilan yozma kelishuv bo'lishi kerak (bu egasining vazifasi).
- **Barcha restoranlar platforma kartasiga o'tadi.** Bunda DS kartalari bir vaqtda ko'p to'lov qabul qiladi. Hozirgi pool bitta kartaga bir vaqtda bitta summani beradi, shuning uchun karta soni yetmasa mijoz navbatga tushadi. Ishga tushirishdan oldin buyurtma soniga qarab kartalar sonini hisoblash kerak. "Shirin" rejimidagi restoranlar (o'zi tasdiqlaydigan) bu rejimdan chiqadi.
- **Taksisiz rejimda bitta kuryer.** U kasal bo'lib qolsa yoki telefoni buzilsa, yetkazish to'xtaydi. Himoya: "Taksi zaxira" o'chirgichi. Uni yoqishdan oldin taksi kompaniyasi bilan "karta buyurtmalarning yo'l haqini DS to'laydi" degan kelishuv bo'lishi kerak.
- **Zona muharriri MVPni uzaytiradi.** Egasi buni qabul qildi (qaror 29).
- **GPS aldanishi.** Soxta joylashuv ilovalari bilan 300 m tekshiruvini aldash mumkin. MVPda bu faqat "shubhali" deb belgilaydi, bloklamaydi.
- **Joylashuv va batareya.** Ba'zi telefonlar (Xiaomi, Samsung) fon xizmatini o'ldiradi. Kuryer telefonida batareya tejash sozlamasini o'chirish kerak, ilova buni ko'rsatib beradi.
- **Soliq va huquqiy holat.** Kuryerlarning maqomi (o'zini o'zi band qilgan, YaTT yoki xodim) va DS ularga pul to'lashi soliq masalasi. Bu dasturga emas, egasiga tegishli.

## Egasidan kerak

1. Rejani tasdiqlash yoki o'zgartirish.
2. 2-3 ta kuryer: ismi, telefoni, transporti, Android telefoni.
3. Zona va narx jadvalini admin ilovada o'zi chizadi (K1 dan keyin).
4. Kuryer bilan yozma shartnoma va pul topshirish tartibi (quyida).
5. Faqat "Taksi zaxira"ni yoqmoqchi bo'lsangiz: taksi kompaniyasi bilan "DS to'laydigan yo'l haqi" kelishuvi.
6. Platforma kartalari soni yetarliligi (yuqoridagi xavf).

## Kuryer bilan yozma kelishuv (tavsiya, yuridik maslahat emas)

Matnni ishga tushirishdan oldin yurist ko'rib chiqishi kerak. Tashkiliy tomondan tavsiyam:

1. **Kuryer maqomi.** Eng oddiy yo'l: kuryer **o'zini o'zi band qilgan shaxs** sifatida Soliq ilovasida ro'yxatdan o'tadi va DS u bilan **xizmat ko'rsatish shartnomasi** tuzadi. Yandex va boshqa servislar ham shunday ishlaydi. Kuryerlik bu faoliyat turlari ro'yxatida bormi va soliq qanday bo'lishini soliq idorasi yoki yurist bilan tasdiqlash kerak. Muqobillari: YaTT (kuryer o'zi hisobot topshiradi) yoki **mehnat shartnomasi** (DS ish beruvchi bo'ladi, soliq va badal to'laydi, lekin pulga to'liq moddiy javobgarlik shartnomasini qonuniy tuzish mumkin bo'ladi).
2. **Bitta asosiy shartnoma va ilovalar:**
   - xizmat: nima qiladi, ish rejimi, ilovadan foydalanish majburiyati ("Yetkazildi" faqat mijoz oldida bosiladi, GPS yoqilgan bo'ladi);
   - pul: yetkazish narxi zona jadvali bo'yicha, DS ulushi 15% (yaxlitlash bilan), kunlik to'lov, naqd ulush qarzi karta pulidan ushlanadi;
   - **naqd pul:** mijozdan olingan ovqat puli DSga tegishli va kuryerda faqat omonat sifatida turadi. Uni har kuni (yoki limitga yetganda) adminga topshirish majburiy, limit 300 000;
   - **javobgarlik:** topshirilmagan pul va yo'qolgan yoki buzilgan taom uchun kuryer javob beradi, qarz kunlik to'lovdan ushlanadi;
   - shartnomani bekor qilish: oxirgi hisob-kitob, qarzni qaytarish muddati;
   - shaxsiy ma'lumotlar: mijoz telefoni va manzilini faqat yetkazish uchun ishlatadi, saqlamaydi va tarqatmaydi.
3. **Imzolashda:** pasport nusxasi qog'ozda sizda qoladi (ilovada emas). Telefon raqami ilovadagi login bilan bir xil bo'ladi.
4. **Har bir naqd topshirish iz qoldiradi.** Admin ilovadagi "Naqd qabul qildim" yozuvi (summa, vaqt, kim) dalolatnoma o'rnini bosadi. Shartnomada shunday deb yoziladi: "ilovadagi yozuvlar tomonlar uchun hisob-kitob asosi". Shunda har safar qog'oz imzolash shart bo'lmaydi.
5. **Ishonch bosqichi:** yangi kuryerga birinchi haftada pastroq naqd limit (masalan 100 000) beriladi. Pul vaqtida topshirilsa, 300 000 ga ko'tariladi. Dasturda bu admin limiti bilan qilinadi, alohida kod kerak emas.
6. Xohlasangiz, kuryer garovi (zalog) shartnomaga qo'shiladi. Bu ixtiyoriy va kuryer topishni qiyinlashtiradi.

## K8: kuryer qoidabuzarliklari va yo'l statistikasi (egasi 2026-12-05 da so'radi)

Egasining so'zi: "qolgan holat va tavsiyalaringni qo'sh kodga", "qayerdan qayergacha, qaysi yo'ldan, qanaqa tezlikda, qanaqa ulovda olib borgani" yig'ilsin. Naqd limit kerak emas: kuryer naqd buyurtmada restoranga o'z cho'ntagidan to'laydi (commit 8786c39).

**Aniqlash va avtomatik javob** (server, kuryer ishchi sikli ichida):
- Faol buyurtmasi bor kuryerdan **3 daqiqa** GPS kelmasa, adminga xabar boradi: buyurtma, holat, oxirgi joy (xarita havolasi), kuryer telefoni. Ilova ishlab turib GPS kelmayaptimi yoki ilova bilan umuman aloqa yo'qmi, xabarda ajratiladi. Kuryer qaytsa, "qaytdi" xabari boradi.
- "Olaman"dan keyin (taom hali olinmagan) **5 daqiqa** jim qolsa, admin ikkinchi marta, qattiqroq ogohlantiriladi. Egasi 2026-12-05: avtomatik strike ham, avtomatik qayta biriktirish ham **yo'q**, qarorni admin qiladi: "Kuryerni almashtirish" (ogohlantirishsiz) yoki "Kuryer yo'qoldi" (buyurtma qayta qidiruvga, kuryerga 1 ta ogohlantirish, boshqa faol buyurtmasi bo'lmasa "ishda emas").
- "Taomni oldim"dan keyin **15 daqiqa** jim qolsa, admin ikkinchi marta, qattiqroq ogohlantiriladi va admin ilovasida "Kuryer yo'qoldi" tugmasi taklif qilinadi.
- Taom tayyor bo'lib, kuryer **20 daqiqada** olmasa yoki taom olingandan keyin **40 daqiqada** yetkazilmasa, admin bir marta xabar oladi.
- Kuryer ketma-ket **3 ta** taklifga javob bermasa, u avtomatik "ishda emas" bo'ladi va ilovada sababi ko'rsatiladi (strike yozilmaydi).
- Telefonda soxta joylashuv (mock) aniqlansa, admin soatiga bir martadan ko'p bo'lmagan xabar oladi, shu paytdagi "Yetkazildi" shubhali deb belgilanadi. Strike'ni admin o'zi beradi.

**"Kuryer yo'qoldi" (admin):** olingan taom bilan yo'qolgan kuryer uchun. Yetkazish `LOST` holatiga o'tadi. Kartali buyurtmada taom narxi kuryer qarziga yoziladi (admin summani o'zgartira oladi), naqd buyurtmada qarz yo'q, chunki kuryer restoranga o'zi to'lagan. Kuryer cheksiz bloklanadi. Keyin admin yo tanlaydi: **"Qayta yetkazish"** (restoran qayta tayyorlaydi, yangi kuryer qidiriladi), yo buyurtmani mavjud bekor qilish va pul qaytarish jarayoni orqali yopadi.

**Kuryer strike'lari:** turlari: jim qolib tashlab ketish (avto), yo'qolish, kechikish, shubhali yetkazish, mijoz shikoyati, soxta GPS, boshqa. Oxirgi 30 kunda 2 ta faol strike bo'lsa 24 soat blok, 3 ta bo'lsa admin ochmaguncha blok. Blokda kuryer "Ishdaman"ni yoqa olmaydi va taklif olmaydi, lekin qo'lidagi buyurtmani tugatadi va balansini ko'radi. Admin strike'ni bekor qila oladi va blokdan chiqara oladi.

**Mijozning "Yo'q, olmadim" tugmasi:** "Buyurtmani oldingizmi?" savolida "Ha, oldim" yonida turadi, yetkazilgandan keyin 3 soat davomida. Bosilsa, admin darhol xabar oladi (kuryer, masofa, shubhali belgisi) va admin ilovada belgi chiqadi. Kuryer haqini ushlab turish avtomatik emas, admin hal qiladi.

**Yo'l statistikasi:**
- Kuryer ilovasi faol buyurtma paytida har bir GPS nuqtasini (joy, aniqlik, tezlik, yo'nalish, vaqt, mock belgisi) telefonda yig'adi va 15 soniyada bir to'plam qilib yuboradi. Internet yo'q bo'lsa, nuqtalar telefonda qoladi va aloqa qaytganda yuboriladi. Shu tufayli halol kuryerning yo'li ko'rinadi.
- Server nuqtani faqat kuryerning faol buyurtmasi vaqt oralig'iga tushsa qabul qiladi. Bo'sh vaqtdagi yo'l saqlanmaydi (avvalgi "to'liq yo'l tarixi yo'q" qaroridan faqat shu farq).
- Buyurtma yopilgandan 2 daqiqa o'tib xulosa hisoblanadi: restorangacha va mijozgacha bo'lgan masofa va vaqt, o'rtacha va eng yuqori tezlik, eng uzun aloqa uzilishi, nuqtalar soni, soxta nuqtalar soni, transport turi va ikki bo'lak yo'l chizig'i (siqilgan polyline). Xulosa abadiy saqlanadi, xom nuqtalar **30 kundan** keyin o'chiriladi.
- Admin ilovasida "Statistika": zona → zona va transport bo'yicha soni, mediana vaqt va masofa. Keyinchalik yetkazish vaqtini shu jadvaldan hisoblash mumkin. Mijozga hozircha vaqt ko'rsatilmaydi (2026-10-27 qarori).

## Davom ettirish uchun (yangi agent shu yerdan boshlaydi)

Holat 2026-12-04. Yuqoridagi jadval qaysi bosqich qay holatda ekanini aytadi. Bu bo'lim esa ishni qayerdan va qanday davom ettirishni aytadi.

**0. K8 (2026-12-05): commit qilinmagan, deploy qilinmagan, telefonda ko'rilmagan.** 2026-12-05: `20261205000100_courier_profile_photos` va `20261205000200_courier_watchdog_track` faqat lokal `ds_delivery_test` ga qo'llandi; DB testlar k0/k2/k3/k4/k5/k8 + admin-payouts o'tdi; admin (48), kuryer (10, `TrackBufferTest` bilan) va restoran ilovalari offline Release unit testlari o'tdi (kompilyatsiya bo'ldi). Qoidalar yuqoridagi "K8" bo'limida. Fayllar:
- server yangi: `src/modules/courier/{watchdog-rules.ts,watchdog.ts,strikes.ts,track-stats.ts,track.ts}`, testlar `watchdog-rules.test.ts`, `track-stats.test.ts` (package.json `test` ga qo'shilgan), DB test `src/tests/courier-k8.db.test.ts` (hali ishga tushirilmagan);
- server o'zgargan: `worker.ts` (har siklda watchdog), `dispatch.ts` (bloklangan kuryerga taklif yo'q, 3 ta o'tkazib yuborilgan taklif = ishdan chiqarish), `runtime.ts` (blok, `duty` ma'lumoti, soxta GPS, transport surati), `routes.ts` (`POST /track`, `mock`), `admin.ts` + `admin-routes.ts` ("Kuryer yo'qoldi", strike'lar, blok ochish, `GET /courier-stats`, `GET /courier-deliveries/:id/route`), `ledger-rules.ts` (`LOST_ORDER`), `miniapp/{views.ts,routes.ts}` (`POST /orders/:id/not-received`), `legal/pages.ts` + test;
- migratsiya: `prisma/migrations/20261205000200_courier_watchdog_track/` + `prisma/schema.prisma` (`CourierStrike`, `CourierTrackPoint`, yangi ustunlar);
- kuryer ilova: `core/TrackBuffer.kt` (yangi), `core/{CourierEngine.kt,LocationTracker.kt}`, `data/{Dtos.kt,Repository.kt}`, `CourierApp.kt`, `ui/{Strings.kt,MainScreen.kt}`;
- admin ilova: `ui/CourierStatsSection.kt` (yangi: Statistika + Ogohlantirishlar oynasi), `ui/{CourierDeliveriesSection.kt,CouriersPane.kt,CourierText.kt}`, `data/{Dtos.kt,Repository.kt}`, test `CourierTextTest.kt`;
- restoran ilova: `LOST` holati (`Order.kt`, `OrderComponents.kt`, `OrderDetailScreen.kt`);
- Mini App: "Yo'q, olmadim" (`screens/Order.tsx`, `lib/{api.ts,types.ts}`, `i18n/ru.ts`).
- Kuryerlar xaritasi (egasi 2026-12-05): server `src/modules/courier/{board-rules.ts,board.ts}` + test `board-rules.test.ts`, `GET /api/v1/admin/courier-board`; xarita sahifasi `apps/customer-miniapp/courier-map.html`, `src/courier-map/{main.ts,board.ts,courier-map.css}`, test `tests/courier-map.test.ts`, `vite.config.ts` (web build'ga `courierMap`); admin ilova `ui/CourierBoardSection.kt` (Kuryerlar > Xarita: tepada umumiy xarita, pastda ro'yxat: holati, olib ketayotgan buyurtmalari, GPS yoshi, hisobidagi pul, DS haqi, to'lanadigan summa). Ishda bo'lmagan va buyurtmasiz kuryerning joyi ko'rsatilmaydi (maxfiylik). 5 daqiqada avtomatik strike/qayta biriktirish olib tashlandi: faqat adminga xabar.
Qo'shimcha buyruqlar: `node --import tsx --test src/modules/courier/watchdog-rules.test.ts src/modules/courier/track-stats.test.ts`; migratsiyani lokal `*_test` bazaga qo'llagandan keyin `node --env-file=.env --import tsx --test src/tests/courier-k8.db.test.ts`.
Ochiq: kuryer ilovasi o'chib qayta ochilsa va internet yo'q bo'lsa, birinchi muvaffaqiyatli so'rovgacha yo'l yozilmaydi (faol buyurtmalar soni xotirada); qayta yuborilgan buyurtmada restoranga "qayta tayyorlang" xabari avtomatik emas; mijoz "Yo'q, olmadim" desa kuryer puli avtomatik ushlanmaydi (admin hal qiladi); ETA hali mijozga ko'rsatilmaydi (statistika yig'ilyapti).

**1. Hozir nima qayerda.** Branch `feat/stage7c-staging`, 2026-12-04 da commit qilingan: `0f860b7` (shu reja fayli + AGENTS.md ko'rsatkichi), `8cb92ff` (K0), `8e595b2` (K1), `3029c14` (K2), `86dbdb1` (K3), `0a877f0` (K4), `e5d0b8c` (K5) va hozirgi K6 commit. Push qilinmagan, deploy qilinmagan (`docs/ROADMAP.html` ga tegilmagan). Ishchi papkada qolgan o'zgarishlar ("Joylar", reklama, video) boshqa ishlarniki, ularni kuryer commitlariga qo'shmang. Commitlarga kirgan fayllar quyida.

Faqat kuryerga tegishli yangi fayllar:
- server: `src/modules/courier/` (`geo.ts`, `pricing.ts`, `settings.ts`, `auth.ts`, `admin.ts`, `admin-routes.ts`, `routes.ts`, `runtime-rules.ts`, `runtime.ts`, `dispatch-rules.ts`, `dispatch.ts`, `worker.ts`, `ledger-rules.ts`, `ledger.ts` va testlar `pricing.test.ts`, `geo-copy.test.ts`, `runtime-rules.test.ts`, `dispatch-rules.test.ts`, `ledger-rules.test.ts`), `src/tests/courier-k0.db.test.ts`, `src/tests/courier-k2.db.test.ts`, `src/tests/courier-k3.db.test.ts`, `src/tests/courier-k4.db.test.ts`, `src/tests/courier-k5.db.test.ts`;
- migratsiyalar: `prisma/migrations/20261129000100_courier_foundation/`, `prisma/migrations/20261129000200_courier_point_check_fix/`, `prisma/migrations/20261204000100_courier_delivery_runtime/`, `prisma/migrations/20261204000200_courier_money_ledger/`;
- zona muharriri sahifasi: `apps/customer-miniapp/zone-editor.html`, `apps/customer-miniapp/src/zone-editor/` (`main.ts`, `editor.ts`, `geo.ts`, `zone-editor.css`), `apps/customer-miniapp/tests/zone-editor.test.ts`;
- mijoz Mini App kuryer fayllari: `apps/customer-miniapp/src/lib/courierCheckout.ts`, `apps/customer-miniapp/tests/courier-checkout.test.ts`;
- admin ilova: `apps/admin-android/app/src/main/java/com/dsdelivery/admin/ui/` ichida `CouriersPane.kt`, `CourierMoneySection.kt`, `CourierSettingsSection.kt`, `CourierText.kt`, `ZoneEditorScreen.kt`, test `apps/admin-android/app/src/test/java/com/dsdelivery/admin/ui/CourierTextTest.kt`;
- kuryer ilova: `apps/courier-android/` (`app/build.gradle.kts`, `AndroidManifest.xml`, `CourierApp.kt`, `data/*`, `core/*`, `service/*`, `ui/*`, `res/raw/new_order.mp3`, testlar `OfferTrackerTest.kt`, `FormatTest.kt`);
- `.claude/launch.json` (brauzerda sinash uchun Mini App dev server).

Boshqa ishlar bilan **umumiy** fayllar. Commitlarga faqat kuryer qatorlari kirgan:
- `prisma/schema.prisma`: Restaurant'dagi `pickupLat`/`pickupLng`, `Courier`, `CourierSession`, `DeliveryZone`, `ZonePrice`, `CourierDelivery`, `CourierOffer` va `Order` kuryer maydonlari. Fayl CRLF, `prisma format` ishlatmang (butun faylni qayta tekislaydi);
- `src/app.ts`: `courierAppRoutes` va `adminCourierRoutes` importi va ro'yxatga olinishi;
- `src/lib/features.ts`: `courierAppEnabled`;
- `src/modules/customer-strikes/service.ts`: `COURIER` strike manbasi va `recordStrikeTx`;
- `src/server.ts`, `src/modules/restaurant/service.ts`, `src/modules/restaurant/manual-payment.ts`, `src/modules/orders/contract.ts`, `src/modules/orders/service.ts`, `src/modules/orders/cash.ts`, `src/modules/payment/engine.ts`, `src/modules/payment/options.ts`, `src/modules/miniapp/views.ts`, `src/modules/restaurant-orders/service.ts`, `src/modules/taxi-app/service.ts`, `src/modules/taxi/worker.ts`, `src/modules/admin-payouts/service.ts`, `src/modules/commission/settlement.ts`: K3-K5 kuryer taqsimlash, checkout/quote zona narxi, mijoz/restoran viewlari, kuryer ledger + restoran kunlik to'lovlariga naqd ovqat puli;
- `src/modules/legal/pages.ts`, `src/modules/legal/pages.test.ts`, `docs/PENDING_MANUAL_TESTS.md` (`## P`): K6 maxfiylik/oferta matnlari va taksisiz staging sinov ro'yxati;
- `apps/customer-miniapp/src/`: `lib/{types.ts,api.ts,order.ts,orderList.ts,checkoutErrors.ts}`, `components/StatusHero.tsx`, `screens/{Checkout.tsx,Order.tsx,Orders.tsx}`, `i18n/ru.ts`;
- `apps/restaurant-android/app/src/main/java/com/dsdelivery/restaurant/`: `data/model/Order.kt`, `data/api/dto/OrderDtos.kt`, `ui/components/OrderComponents.kt`, `ui/screens/orders/OrdersScreen.kt`, `ui/screens/orders/detail/OrderDetailScreen.kt`;
- `package.json`: `"test"` skriptidagi `pricing.test.ts` va `geo-copy.test.ts`. Shu fayldagi `landmarks:studio` va `landmarks:import` boshqa ishniki ("Joylar"), kuryerga tegishli emas;
- `apps/customer-miniapp/vite.config.ts`: `rollupOptions.input` (web build'ga `zone-editor.html` qo'shiladi);
- `apps/admin-android/.../data/Dtos.kt` (oxiridagi "DS Kuryer K1" bloki va `ApiErrorBody.zoneName`), `.../data/Repository.kt` (kuryer endpointlari, `json()` yordamchisi), `.../ui/MainScreen.kt` (Yana ro'yxatidagi `COURIERS`), `apps/admin-android/app/proguard-rules.pro` (`@JavascriptInterface`);
- `apps/admin-android/.../ui/LandmarksPane.kt` dagi o'zgarish kuryerga tegishli **emas** ("Joylar" ishi).

**2. Tekshirish buyruqlari** (oxirgi marta hammasi o'tgan):
```
npx tsc --noEmit
node --import tsx --test src/modules/courier/pricing.test.ts src/modules/courier/geo-copy.test.ts src/modules/courier/runtime-rules.test.ts src/modules/courier/dispatch-rules.test.ts src/modules/courier/ledger-rules.test.ts
node --import tsx --test src/modules/legal/pages.test.ts
node --env-file=.env --import tsx --test src/tests/courier-k0.db.test.ts
node --env-file=.env --import tsx --test src/tests/courier-k2.db.test.ts
node --env-file=.env --import tsx --test src/tests/courier-k3.db.test.ts   # faqat *_test bazada ishlaydi, o'zi tekshiradi
node --env-file=.env --import tsx --test src/tests/courier-k4.db.test.ts
node --env-file=.env --import tsx --test src/tests/courier-k5.db.test.ts
node --env-file=.env --import tsx --test src/tests/admin-payouts.db.test.ts
cd apps/customer-miniapp && npx tsc --noEmit && npx vitest run tests/zone-editor.test.ts tests/i18n.test.ts tests/hero-steps.test.ts tests/orders-viewport.test.ts tests/courier-checkout.test.ts
# Android (egasining ruxsati bilan):
JAVA_HOME='C:\Program Files\Android\Android Studio\jbr' ANDROID_HOME="$LOCALAPPDATA/Android/Sdk" apps/customer-miniapp/android/gradlew.bat -p apps/admin-android --offline :app:testReleaseUnitTest
JAVA_HOME='C:\Program Files\Android\Android Studio\jbr' ANDROID_HOME="$LOCALAPPDATA/Android/Sdk" apps/customer-miniapp/android/gradlew.bat -p apps/courier-android --offline :app:testReleaseUnitTest
JAVA_HOME='C:\Program Files\Android\Android Studio\jbr' ANDROID_HOME="$LOCALAPPDATA/Android/Sdk" apps/customer-miniapp/android/gradlew.bat -p apps/restaurant-android --offline :app:testReleaseUnitTest
node scripts/uz-new-alphabet.mjs apps/admin-android/app/src     # "would change 0" bo'lishi kerak
node scripts/uz-new-alphabet.mjs apps/courier-android/app/src   # "would change 0" bo'lishi kerak
```
Zona muharririni brauzerda ko'rish: `npm --prefix apps/customer-miniapp run dev`, keyin `http://localhost:5173/zone-editor.html?demo=1` (yoki `&mode=point`).

**3. Buzmaslik kerak bo'lgan qoidalar.**
- `apps/customer-miniapp/src/zone-editor/geo.ts` serverdagi `src/modules/courier/geo.ts` ning **aynan nusxasi**. Birini o'zgartirsangiz, ikkinchisiga ko'chiring: `geo-copy.test.ts` farqni ushlaydi.
- Qo'shni zonalar chegarasi faqat **bir xil sonlar** bilan ishlaydi. Muharrir burchakni qo'shni zona burchagiga yopishtiradi (18 px ichida). Chiziq o'rtasiga yopishtirish ataylab yo'q.
- Muharrir sahifasi token ko'rmaydi va API'ga murojaat qilmaydi. Ilova bilan aloqa: `DSZoneBridge.ready()/save(json)` va `window.dsZoneEditor.load(json)/setBusy(b)`. Saqlashni admin ilova qiladi, qoidalarni server yana tekshiradi.
- Pastdagi xabar qatorining balandligi doimiy (`.status { height: 4.2em }`). Aks holda xarita barmoq ostida siljiydi.
- Admin ilova matnlari yangi alifboda (Ö, Ğ, Ş, Ç). Inglizcha so'zlarni Kotlin satrlariga yozmang, alifbo skripti ularni ham buzadi.
- `AdminAuditEvent` faqat qo'shiladi (DB trigger): testlar uni o'chirmaydi.
- Kuryer API `COURIER_APP_ENABLED=true` bo'lmaguncha 404 qaytaradi, kuryer rejimi standart holatda o'chiq. Hozirgi taksi oqimi o'zgarmagan.
- Egasi "Leaflet veb-sahifa"ni tanlagan edi. Xuddi shu yo'l (WebView ichida veb-sahifa) MapLibre va o'zimizning offline xaritamiz bilan qilindi, begona xarita serveri ishlatilmaydi.

**4. K1 ichida hali qilinmagan ishlar.**
- Veb-sahifaning production build'i (`npm run build`) sinalmagan.
- Admin APK yig'ilmagan va telefonda ko'rilmagan. WebView ichidagi muharrir umuman ochib ko'rilmagan. Sahifa serverdan (`/app/zone-editor.html`) yuklanadi, shuning uchun avval staging deploy kerak.
- Staging deploy: migratsiyalar, server va Mini App. Deploy ham, prod ham egasining ruxsati bilan.
- Telefondagi barmoq bilan chizish va ikki barmoq bilan kattalashtirish sinalmagan. Brauzerda faqat sun'iy touch hodisalari ishlatilgan.
- 60 belgilik zona nomi bilan pastdagi xabar 3 qatorga sig'maydi, uni surib o'qish kerak bo'ladi.
- `docs/ROADMAP.html` ga kuryer ilovasi hali qo'shilmagan.

**5. Hozirgi holat va keyingi qadamlar (K0–K6 kod/hujjatlar tayyor).** K0–K6 bo'yicha barcha server, Mini App, Android (`admin`, `courier`, `restaurant`), huquqiy matnlar (`src/modules/legal/pages.ts`) va staging sinov ro'yxati (`docs/PENDING_MANUAL_TESTS.md`, `## P`) local `feat/stage7c-staging` branchga commit qilingan (push/deploy qilinmagan). Egasining ruxsati bilan qilinadigan keyingi ishlar:
1. Mini App `npm run build` hamda Android Gradle offline unit testlari va APK yig'ish (`admin`, `courier`, `restaurant`, `customer`).
2. Staging deploy (4 ta kuryer migratsiyasi, backend, Mini App, `COURIER_APP_ENABLED=true`) va telefonda `docs/PENDING_MANUAL_TESTS.md` `## P` bo'yicha taksisiz to'liq sinov (Qaror 31) — K6 ni amalda yopish uchun.
3. **K7 (prodga chiqarish):** avval kuryer rejimi o'chiq holatda prodga chiqariladi; buyurtmalar soni kunlik 1+ kuryerni ta'minlaganda (Qaror 30) barcha restoranlar platforma kartasiga o'tkaziladi va kuryer rejimi yoqiladi (`taxiBackupEnabled` o'chiq qoladi).

## Kod bo'yicha ma'lumot (2026-11-29 dagi holat)

- `src/modules/taxi/service.ts` `completeDelivery`: taksi yetkazishini yopadigan yagona joy. Kuryer uchun yangi, xuddi shunday qulflangan (row-lock) yopish funksiyasi yoziladi.
- `src/modules/orders/self-delivery.ts`: piyoda (SELF) yopilishi. `Order.deliveryMode` TAXI|SELF|PICKUP ga **COURIER** qo'shiladi. DB trigger "SELF/PICKUP taksi olmaydi" qoidasi COURIER uchun ham kengaytiriladi.
- `src/modules/payment/pool.ts`, `Restaurant.collectsToPlatform`: platforma kartasi rejimi mavjud va prodda ishlaydi, lekin hech bir restoranda yoqilmagan.
- `src/modules/admin-payouts`: restoranlarga to'lov ro'yxati mavjud. Naqd ovqat puli shu ro'yxatga qo'shiladi.
- `apps/taxi-android`: kuryer ilovasi uchun eng yaqin namuna (login, so'rov sikli, foreground service).
- Restoranlarda koordinata yo'q, faqat `pickupAddress` matni bor.
- `docs/ROADMAP.html` da kuryer ilovasi yo'q. Reja tasdiqlansa, u yerga ham qo'shiladi.
