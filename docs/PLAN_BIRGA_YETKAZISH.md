# Birga yetkazish: bir yo'ldagi buyurtmalar bitta kuryerga

Yozilgan sana: 2026-12-27. Holat: **REJA, egasi hali tasdiqlamagan.** Faqat B0 va masofa tekshiruvi yozildi (egasi "oldin xatolarni tuzat" dedi); prodga chiqarilmagan.

**2026-12-28:** "bir mijoz, bir joy, bir restoran" holati (B1) boshqacha hal qilindi: ikkinchi naqd buyurtma alohida safar emas, birinchisining ichiga qo'shiladi (egasi tasdiqladi). Server kodi va testlar yozildi, prodga chiqarilmagan, o'chirgich `/birga` (boshida o'chiq). Tafsilot: docs/PENDING_PROD_RELEASE.md. B2-B4 hali reja.

## 1. Bugun nima bo'ldi

Mijoz Tengsiz fooddan ketma-ket ikkita naqd buyurtma berdi, manzil ham, telefon ham bir xil.

| | #KR96H | #896H6 |
|---|---|---|
| Buyurtma berildi | 14:45:18 | 14:48:48 |
| Mijoz tanlagan usul | "restoran piyoda olib kelsa ham mayli" | kuryer |
| Kuryer qidiruvi boshlandi | **15:05:57** (faqat "Tayyor"dan keyin) | 14:49:16 |
| Kuryer oldi | 15:06:15 | 14:49:24 |
| "Taomni oldim" | 15:11:47 | 15:11:42 |
| "Yetkazildi" | 15:27:32 | 15:27:29 |
| Yo'l haqi | 12 000 | 12 000 |

Kuryer bitta edi va u ikkala taomni bir yo'la olib bordi. Lekin tizim buni ikki alohida safar deb hisobladi:

- mijozdan bitta yo'l uchun 24 000 so'm hisoblandi, aslida 12 000 bo'lishi kerak edi;
- kuryerga ikkita alohida taklif keldi, oralig'i 17 daqiqa;
- kuryer hisobiga 20 000 yozildi, bitta safar uchun 10 000 bo'lishi kerak edi (DS ulushi 2 000 emas, 4 000 bo'ldi).

### Sabablari

1. **Narx har buyurtma uchun alohida hisoblanadi.** `orders/service.ts` mijozning shu manzilga ketayotgan boshqa buyurtmasi borligiga qaramaydi.
2. **Taqsimlagich buyurtmalarni bittadan ko'radi.** `courier/dispatch.ts` da "safar" tushunchasi yo'q.
3. **"Piyoda ham mayli" buyurtma kuryerni faqat "Tayyor"da chaqiradi**, shuning uchun birinchi buyurtma ikkinchisidan 17 daqiqa kech taklif qilindi.
4. **Ikkinchi buyurtma qoidasi masofaga qaramaydi.** `canTakeAnotherDelivery` faqat restoran bir xilligini tekshiradi: shaharning ikki chetidagi ikki mijozni ham bitta kuryerga beradi, qo'shni restorandagi buyurtmani esa hech qachon bermaydi.

### Yo'l-yo'lakay topilgan xato: xaritadagi belgi

Bu ikki buyurtmaning nuqtasi `40.0304, 65.6672`, ya'ni xarita ochilganda turadigan **shahar markazi**. Mijoz belgini surmagan, faqat manzilni yozgan. `MapPicker.tsx:361` bunday holda markazni mijozning uyi deb saqlab yuboradi.

Bugun buni **ikki xil mijoz** qildi (11:25 va 14:45 da). Oqibati:
- yo'l haqi noto'g'ri joygacha hisoblanadi;
- kuryer xaritada noto'g'ri joyni ko'radi va "Yetkazildi" shubhali deb belgilanadi (bugun ikkalasi ham 722 m bilan belgilandi);
- birga yetkazishda **ikki begona mijoz "bir joyda" deb qo'shilib ketadi**.

Shuning uchun u birinchi bo'lib tuzatiladi (B0).

### Bunday holat qanchalik ko'p

Oxirgi 23 kunda (5-27 dekabr) 46 ta yetkazish yakunlangan. Ulardan 4 juftligi 40 daqiqa ichida tushgan:

| Juftlik | Oralig'i | Natija |
|---|---|---|
| KR96H + 896H6 | 3 daq | bir mijoz, bir joy: qo'shilishi kerak edi |
| NPVTD + S3F95 | 25 daq | bir restoran, yo'l 73 m ga uzayadi: ikkalasi bir vaqtda tayyor bo'lsa qo'shiladi |
| 9CNYN + CFC2K | 4 daq | bir restoran, lekin ikkinchi mijozga yo'l kamida 5,3 km uzayadi: **qo'shilmasligi kerak**. Hozirgi qoida qo'shib yuborishi mumkin |
| GDQ2D + 6BWR6 | 16 daq | restoranlar ham, mijozlar ham uzoq: qo'shilmaydi |

Xulosa: bugungi foyda asosan **bir mijozning buyurtmalarida**. Begona mijozlarni birlashtirish buyurtmalar ko'payganda ishlaydi, shuning uchun u oxirgi bosqichda turadi.

## 2. Asosiy qoidalar

Birga ketadigan buyurtmalar **safar** deyiladi. Safarda bitta kuryer bo'ladi.

1. **Mijoz narxni buyurtmadan oldin ko'radi va u keyin hech qachon oshmaydi.** Tizim uni faqat kamaytirishi mumkin. (Mijoz manzilni o'zi o'zgartirsa, hozirgi "Manzil o'zgardi" qoidasi ishlaydi.)
2. **Yo'l haqi bir mijozdan bitta safar uchun bir marta olinadi.**
3. **Hech qaysi taom ataylab kuttirilmaydi.** Birlashtirish faqat taom pishayotgan vaqt ichida bo'ladi.
4. **Shubha bo'lsa, qo'shilmaydi.** Nuqta noaniq, yo'l noma'lum yoki vaqt mos kelmasa, buyurtma hozirgidek alohida ketadi.
5. **Har buyurtma o'z holicha qoladi**: o'z to'lovi, restorani, bekor qilinishi, qaytarilishi, bahosi. Safar faqat kuryer va yo'l haqini bog'laydi.

## 3. Kim qachon qo'shiladi

| | A. Bir mijoz, bir joy, bir restoran | B. Bir mijoz, bir joy, har xil restoran | C. Har xil mijoz |
|---|---|---|---|
| Misol | bugungi holat | Sifatdan lavash, Asl Marketdan ichimlik | bitta restorandan qo'shni uylarga; bitta ishxonaga ikki restorandan |
| "Bir joy" | nuqtalar orasi 60 m gacha, **yoki** manzil matni aynan bir xil | xuddi shunday | nuqtalar aniq bo'lishi shart |
| Tayyor bo'lish farqi | 10 daqiqagacha | 10 daqiqagacha | 10 daqiqagacha |
| Yo'l cheklovi | yo'q | restoranlar orasi mashina yo'li bilan 2,5 km gacha | har mijozga alohida borishdan ko'pi bilan **8 daqiqa** kech |
| Taom yo'lda | – | 35 daqiqagacha | 35 daqiqagacha |
| Kuryer rad etadimi | yo'q, o'zi qo'shiladi | yo'q, o'zi qo'shiladi | ha, jarimasiz |
| Qachon hal bo'ladi | checkoutda | checkoutda | taqsimlashda |

Umumiy cheklovlar:
- bitta safarda ko'pi bilan **3 buyurtma, 2 restoran, 2 manzil**;
- kuryer "Taomni oldim"ni bosgandan keyin yangi buyurtma qo'shilmaydi;
- birinchi buyurtma restoran tomonidan **qabul qilingan** bo'lishi kerak (qabul qilinmagani bekor bo'lib ketishi mumkin);
- shahar markazi nuqtasi (`40.0304, 65.6672`) hech qachon "aniq joy" hisoblanmaydi. Bunda faqat bir mijoz va aynan bir xil manzil matni bo'lsa qo'shiladi.

8 daqiqa **kuryer transportiga** qarab hisoblanadi: piyoda 5 km/soat, velosiped 12, moto va mashina 25. Hozir yagona kuryer tizimda "piyoda" deb yozilgan, bugun esa o'rtacha 13 km/soat yurgan. C bosqichidan oldin uning transportini to'g'rilash kerak.

## 4. Narx

### A. Bir mijoz, bir joy, bir restoran
Ikkinchi va uchinchi buyurtmaning yo'l haqi **0 so'm**.

### B. Bir mijoz, bir joy, har xil restoran
Butun yo'l bitta safar sifatida hisoblanadi: `restoran 1 → restoran 2 → mijoz` (yoki teskarisi, qaysi biri qisqa bo'lsa). Minimal narx bir marta olinadi.

`ikkinchi buyurtma yo'l haqi = safar narxi − birinchisining yakka narxi`

U 0 dan kam va o'zining yakka narxidan ko'p bo'lmaydi. Hozirgi tarif (km 5 000, minimal 10 000, +20% yoqilg'i) va haqiqiy yo'llar bo'yicha, bir xil mijoz nuqtasiga:

| Restoranlar | Hozir jami | Safar bo'lib | Mijoz tejaydi |
|---|---|---|---|
| Asl Market + Sifat food (yonma-yon) | 24 000 | **12 000** | 12 000 |
| Tengsiz food + Sifat food | 24 000 | **12 000** | 12 000 |
| Muslima + Sifat food (3,7 km safar) | 24 500 | **22 000** | 2 500 |

### C. Har xil mijoz
Har kim checkoutda ko'rgan o'z narxini to'laydi. **Kuryer ikkala yo'l haqini ham oladi.** Shu sabab unga ikkinchi manzilga kirish foydali. Mijozga chegirma va'da qilinmaydi, chunki birga ketish-ketmasligi buyurtma paytida hali noma'lum.

### Kuryer va DS ulushi
- A: kuryer bitta safar haqini oladi (12 000 dan 10 000). Qo'shimcha yo'l yurmaydi.
- B: qo'shimcha yo'l narxga kirgan, kuryer shunga yarasha ko'proq oladi.
- DS ulushi safar narxidan bir marta yaxlitlanadi, har buyurtmadan alohida emas.

### Farqni kim ko'taradi
Mijozga 0 so'm va'da qilingan, lekin birinchi buyurtma bekor bo'lgan yoki restoran ikkinchisini juda kechiktirgan bo'lsa, mijoz narxi o'zgarmaydi. **Kuryer safar haqini DSdan oladi** va admin xabar oladi. Bu hozirgi hisobda bor yo'l bilan yoziladi (`feeCashSom = 0`, haq kuryer balansiga tushadi), yangi pul mexanizmi kerak emas.

## 5. Har kim nimani ko'radi

**Mijoz (checkout):** "Kuryer: **0 so'm**. #KR96H bilan birga keladi, yo'l haqi bir marta olinadi." B holatida: "Kuryer: +10 000 so'm. Kuryer yo'lda ikkinchi restoranga ham kiradi."

**Mijoz (birinchi buyurtma qabul qilingach):** "Yana biror narsa kerakmi? Hozir buyurtma bersangiz, yo'l haqi qayta olinmaydi." Bu ikkinchi buyurtmani ko'paytiradigan joy.

**Kuryer:**
- bitta taklif: "2 ta buyurtma, 1 manzil. Sizga 10 000 so'm";
- bitta karta: restoranda ikkala buyurtma raqami, eshik oldida **bitta jami summa** (bugungi misolda 45 000 + 40 000 + 12 000 = 97 000);
- "Taomni oldim", "Yetib keldim" va "Yetkazildi" bir joydagi hamma buyurtmaga **bir marta** bosiladi;
- C holatida bekatlar tartibi va mijozlar alohida ko'rinadi, har eshikda faqat o'sha mijozning summasi;
- olib bo'lingan safarga buyurtma qo'shilsa: ovoz va "#KR96H qo'shildi" yozuvi.

**Restoran:** ikkala buyurtmada "Bitta kuryer olib ketadi: #KR96H + #896H6" belgisi va bitta umumiy topshirish kodi.

**Admin:** kuryerlar ro'yxatida safar bitta guruh bo'lib turadi, "Safardan ajratish" tugmasi bor.

## 6. Qiyin holatlar

| Holat | Nima bo'ladi |
|---|---|
| Birinchi buyurtma "piyoda ham mayli", ikkinchisi kuryer (bugungi holat) | Kuryer aniq bo'lgani uchun birinchisi ham darhol safarga qo'shiladi, "Tayyor" kutilmaydi. Yo'l haqi bitta |
| Ikkinchi buyurtma "piyoda ham mayli", kuryer allaqachon kelyapti | 0 so'm bilan safarga qo'shiladi |
| Ikkala buyurtma deyarli bir vaqtda berildi, birinchisi hali qabul qilinmagan | Checkoutda to'liq narx ko'rinadi. Ikkalasi qabul qilingach, naqd yo'l haqi 0 ga tushadi. Kartada to'langan bo'lsa, ortiqcha summa adminga qaytarish uchun chiqadi |
| Kuryer hali topilmagan | Hammasi bitta taklifda ketadi |
| Kuryer olgan, taomni hali olmagan | A va B: o'zi qo'shiladi. C: avval shu kuryerga taklif, 40 soniya |
| Kuryer yo'lga chiqib bo'lgan | Yangi safar, to'liq narx (checkout buni oldindan ko'rsatadi) |
| Checkoutda 0 ko'rindi, lekin o'sha soniyada kuryer yo'lga chiqdi | Alohida kuryer, mijozga baribir 0, haqni DS to'laydi |
| Restoran ikkinchi taomga kutilganidan uzoq vaqt qo'ydi | Farq 10 daqiqadan oshsa, safar ajraladi va birinchisi kutmaydi |
| Bittasi tayyor, ikkinchisi yo'q, kuryer restoranda | Ilova: "Yana 1 ta buyurtma 4 daqiqada tayyor". 10 daqiqadan keyin tayyorini olib ketishi mumkin |
| Bitta buyurtma bekor qilindi yoki qaytarildi | U safardan chiqadi, qolgani davom etadi. Yo'l haqi o'sha buyurtmada bo'lsa, DS ko'taradi |
| Mijoz eshikda yo'q | Bir mijozning hamma buyurtmasi "Mijoz olmadi" bo'ladi. Ogohlantirish **bitta** yoziladi, buyurtmalar soniga qarab emas |
| Manzil o'zgardi | A va B: hamma buyurtma birga ko'chadi, narx bir marta qayta hisoblanadi. C: faqat o'sha mijozniki |
| Naqd pul yetmaydi (kuryer ikki buyurtmaga restoranga o'zi to'laydi) | Kuryer "Pulim yetmaydi" deydi, admin safarni ajratadi |
| Kuryer almashtirildi yoki yo'qoldi | Butun safar birga yangi kuryerga o'tadi |
| "Taksi zaxira" yoqilgan bo'lsa | Safar taksiga o'zi ketmaydi, admin xabar oladi. (Hozir zaxira o'chiq) |
| Eski mijoz ilovasi (to'liq narx yuboradi) | Server arzonroq narx bilan qabul qiladi, xato bermaydi |
| Eski kuryer ilovasi | Taklifda jami haq ko'rinadi, qabul qilsa hamma buyurtma ro'yxatda chiqadi, bittalab bosadi |

Suiiste'mol xavfi kichik: 0 so'mli yo'l haqi faqat o'sha safarda ishlaydi, ochiq naqd buyurtma esa hozirgidek ko'pi bilan 2 ta.

## 7. Texnik yechim

**Baza (faqat qo'shiladi, hech narsa o'chirilmaydi):**
- `DeliveryTrip`: `id, status (OPEN | ON_WAY | DONE | CANCELLED), courierId?, createdAt, closedAt?`;
- `CourierDelivery.tripId?`, `stopNo?`, `joinKind? (SAME_CUSTOMER | SAME_PLACE | NEARBY)`;
- `CourierOffer.tripId?`: bitta taklif butun safarga;
- `Order.tripWithOrderId?` (checkoutdagi va'da) va `Order.courierFeeFullSom?` (qo'shilmasa qancha bo'lardi: hisobot va DS xarajati uchun).
- Mavjud `courierFeeSom >= 0` va `deliveryFeeSom >= 0` cheklovlari 0 so'mga ruxsat beradi.

**Yangi fayllar:**
- `src/modules/courier/trip-rules.ts`: bazasiz sof qoidalar. "Bir joy" tekshiruvi, transport tezligi, bekatlar tartibini tanlash (ko'pi bilan 4 bekat, hamma variant tekshiriladi), narx farqi;
- `src/modules/courier/trip.ts`: `findJoinable` (checkout), `joinTripTx`, `leaveTripTx`, `splitLateTrip`;
- `src/modules/courier/trip-settings.ts`: ikki alohida o'chirgich, standart holatda **o'chiq**: `trip_same_customer`, `trip_other_customers`.

**O'zgaradigan joylar:**
- `orders/service.ts`, `miniapp` `/quote` va `courier/quote.ts`: narx yagona `priceTrip` orqali, ikkalasida bir xil. Kutilgan narx servernikidan **yuqori** bo'lsa qabul qilinadi, past bo'lsa hozirgidek `NARX_OZGARGAN`;
- `courier/dispatch.ts`: qidiruv safar bo'yicha; `scheduleCourierForOrder` avval mavjud safarga qo'shadi; yo'lga yaqin band kuryer bo'sh kuryerdan oldin turadi;
- `courier/runtime-rules.ts` `canTakeAnotherDelivery`: o'rniga safar qoidasi (masofa tekshiruvi bilan);
- `courier/runtime.ts`: qabul qilish butun safarni oladi; safar uchun olish, yetib kelish va topshirish. Ular har buyurtmani mavjud `completeCourierDelivery` orqali yopadi, pul yo'li o'zgarmaydi;
- `courier/address-change.ts`, `admin.ts` (biriktirish, yo'qoldi), `watchdog.ts` (kech qolish safar bo'yicha), `customer-strikes` (bir safar = bitta ogohlantirish).

**Bir vaqtda bosilganda:** mijoz bo'yicha yangi qulf (7055), keyin mavjud kuryer qulfi (7054), keyin safar qatori, keyin buyurtmalar `id` tartibida. Hamma joyda shu tartib, aks holda ikki jarayon bir-birini kutib qoladi.

## 8. Bosqichlar

Har bosqich alohida commit. O'chirgich o'chiq turganda tizim aynan hozirgidek ishlaydi.

**B0. Xarita belgisi — YOZILDI 2026-12-27, prodga chiqarilmagan**
- Joy ko'rsatilmagan bo'lsa saqlanmaydi. Yozilgan manzil mo'ljallar ichidan qidiriladi (`lib/addressSearch.ts`): topilsa belgi o'sha yerga boradi va mijoz tasdiqlaydi; topilmasa "Joylashuvim" tugmasi ajratib ko'rsatiladi.
- Server markaz nuqtasini "noaniq" deb biladi. Buyurtma to'xtatilmaydi, lekin kuryer va taksi manzil ostida "Joy xaritada aniq belgilanmagan: mijozga qo'ng'iroq qiling" yozuvini ko'radi. Adminda bu yozuv hali yo'q.
- Markaz nuqtasi bilan saqlangan 2 ta manzil keyingi buyurtmada qayta belgilanadi.
- *Tayyor:* belgini surmasdan manzil saqlab bo'lmaydi.

**B1. Bir mijoz, bir joy, bir restoran (server)**
- Migratsiya, `trip-rules`, checkout narxi, avtomatik qo'shish, "piyoda ham mayli" holati, bitta taklif.
- *Tayyor:* bugungi ikki buyurtma testda aynan takrorlanadi: bitta kuryer, bitta taklif, yo'l haqi 12 000, kuryerga 10 000, DSga 2 000.

**B2. Ilovalar**
- Kuryer ilovasi (bitta karta, jami summa, bitta tugma), mijoz matnlari (uz, ўз, ru), restoran belgisi va umumiy kod, admin guruhi.
- *Tayyor:* kuryer ikki buyurtmani bitta "Yetkazildi" bilan yopadi.
- Shundan keyin `trip_same_customer` yoqiladi.

**B3. Bir mijoz, har xil restoran**
- Safar narxi, ikki restoranli bekatlar, tayyor bo'lish vaqtlarini solishtirish.
- *Tayyor:* 4-bo'limdagi uch misol testda aynan shu narxlarni beradi.
- Bu `docs/PLAN_MULTI_RESTAURANT_ORDERS.md` ning taksi qismini almashtiradi. Umumiy savat keyin faqat ekran ishi bo'lib qoladi.

**B4. Har xil mijozlar**
- Bekatlarni tanlash, 8 daqiqa qoidasi, "Yo'lingizda: +10 000 so'm" taklifi, jarimasiz rad etish.
- *Tayyor:* 1-bo'limdagi 4 juftlik testda to'g'ri hal bo'ladi (9CNYN + CFC2K qo'shilmaydi).
- `trip_other_customers` kuniga 10 dan ko'p yetkazish bo'lganda yoqiladi. Undan oldin foydasi deyarli yo'q.

**Tuzatildi (2026-12-27, `courier/same-way.ts`, prodga chiqarilmagan):** ikkinchi buyurtma masofaga qaramay bitta kuryerga tushishi. Bu B4 ni kutmaydi: bir restorandan boshqa mijozning buyurtmasi faqat yo'l 1 km gacha uzaysa beriladi.

## 9. Tekshiruvlar

- Sof qoidalar: bir joy, markaz nuqtasi, vaqt farqi, tezlik, bekatlar tartibi, narx chegaralari (0 dan kam va yakka narxdan ko'p emas).
- Baza: bir vaqtda ikki checkout; checkout va "Taomni oldim" bir vaqtda; taklif qabul qilinayotganda qo'shilish; ikki marta bosish; bekor qilish, mijoz olmadi, manzil o'zgarishi.
- Pul: kuryer hisobi, DS ulushi, restoranga to'lov va komissiya. Har buyurtmada bir martadan, safar yig'indisi mos.
- O'chirgich o'chiq: mavjud kuryer testlari (`courier-k0…k8`, `old-app-courier`, `fare-card`, `address`) o'zgarishsiz o'tadi.
- Telefonda (egasi): ikkita naqd buyurtma, karta + naqd, "piyoda ham mayli" + kuryer, bittasini bekor qilish.

## 10. Egasi tasdiqlaydigan qarorlar

Har birida tavsiyam reja ichiga yozilgan. "Ha" desangiz, shu bo'yicha qilinadi.

1. **Bir mijoz, bir restoran:** ikkinchi buyurtma yo'l haqi 0, kuryer bitta safar haqini oladi (12 000 dan 10 000).
2. **Bir mijoz, ikki restoran:** faqat qo'shimcha yo'l uchun to'laydi, minimal narx ikkinchi marta olinmaydi.
3. **Qo'shni mijozlar:** har kim o'z narxini to'laydi, kuryer ikkalasini oladi.
4. **Va'da buzilib qolsa** (bekor qilish, restoran kechikishi): farqni mijoz emas, DS ko'taradi.
5. **Cheklovlar:** 3 buyurtma, 2 restoran, 2 manzil; 10 daqiqa tayyorlik farqi; begona mijozga ko'pi bilan 8 daqiqa kechikish.
