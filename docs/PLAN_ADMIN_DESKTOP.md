# DS Admin desktop (Windows): reja (2026-12-31)

Holat: **4 bosqichning hammasi yozildi (2027-01-01), commit qilinmagan, serverga chiqmagan, haqiqiy serverda sinalmagan.** Maket: https://claude.ai/artifact/SvB9oMZ9FQr7Vq58SDDGmx

## Maqsad
Telefondagi DS Admin bildirishnoma uchun qoladi. Kompyuterda to'liq boshqaruv: buyurtma, chat, pul, kuryer, restoran, hisobot, sozlama. Oddiy dashboard emas, kun bo'yi ochiq turadigan ish quroli.

## Egasining qarorlari (2026-12-30, savol-javob)
| # | Savol | Qaror |
|---|---|---|
| 1 | Asosiy ekran | Katta xarita, ro'yxat va ma'lumot uning ustida |
| 2 | Buyurtma bosilganda | O'ngda panel ochiladi, xarita o'rtada qoladi |
| 3 | Kim ishlatadi | Egasi va Dilmurod; "Dilmurod qarayapti" belgisi, har amal kim bosgani bilan yoziladi |
| 4 | Menyu muharriri | Kerak emas |
| 5 | Admin mijoz uchun buyurtma yaratadi | Birinchi versiyada (PLAN_ADMIN_CONTROL.md, D bosqichi) |
| 6 | Ovoz | Ovozsiz, yondan chiqadigan bildirishnoma yetarli |
| 7 | Qo'ng'iroq | Raqam bosilganda QR kod chiqadi; SIM keyinchalik Android'da bo'ladi, QR ikkalasida ham ishlaydi |
| 8 | Ko'rinish | Faqat och |
| 9 | Qulf | PIN kerak emas (kirish Telegram kodi bilan) |
| 10 | Hajmi | Hamma bo'lim, 4 bosqichda |

## Topilgan faktlar
- Ish kompyuterining ekrani 1920x1200, Windows masshtabi 150%: ilovaga 1280x800 joy qoladi. Hamma ekran 1280x760 da sig'ishi shart, kattaroq monitorda xarita va jadvallar kengayadi.
- Server yo'llari (`/api/v1/admin/*`) deyarli tayyor. Yangi kerak bo'ladiganlari: buyurtma yaratish (D), "kim qarayapti" belgisi.
- Taksi haydovchisining joyi bizga kelmaydi: xaritada faqat DS kuryeri jonli ko'rinadi.

## Texnologiya (egasi 2026-12-31 da yig'ishni boshlashga ruxsat berdi)
Oyna: .NET 8 WPF, ichida WebView2; ekranlar: React + TypeScript + MapLibre (mijoz ilovasi bilan bir xil).
- Sabab: asosiy ekranda panellar jonli xarita USTIDA turadi. Oddiy WebView2 ustiga WPF elementini qo'yib bo'lmaydi, shuning uchun butun ekran bitta veb-sahifa bo'lgani to'g'ri.
- Ekranlar exe ichida turadi. O'sha kod keyin iPhone uchun veb-ilovaga asos bo'ladi (PLAN_ADMIN_IPHONE.md).
- Token Windows DPAPI da saqlanadi (DS Restoran exe dagidek).

## Bosqichlar
| # | Nima | Tayyor degani |
|---|---|---|
| 1 | Oyna, kirish, xarita, buyurtmalar, o'ng panel, "Boshqarish", QR, bildirishnoma, tezkor qidiruv | Egasi bir kun faqat desktopda ishlab ko'radi |
| 2 | Murojaatlar, tarix, mijozlar, yangi buyurtma (server D) | Telefon orqali buyurtma restoran ilovasiga tushadi |
| 3 | Pul va hisobot | Bir kunlik o'tkazmalar desktopda yopiladi |
| 4 | Kuryerlar, restoranlar, aksiya, sozlamalar, zona va joylar muharriri | Telefondagi hamma imkoniyat desktopda bor |

## Birinchi versiyaga kirmaydi
Menyu muharriri, to'q ko'rinish, PIN, ovoz, operator rollari, kompyuterdan qo'ng'iroq.

## Ochiq xavflar
- PIN yo'q: kompyuter ochiq qolsa, pul bo'limi ham ochiq. Kamida Windows qulfi (Win+L) odat bo'lishi kerak.
- Ilova pulni o'zi o'tkazmaydi, faqat belgilaydi (telefondagidek).
- Kompyuter o'chiq yoki uxlab qolsa bildirishnoma chiqmaydi: telefon asosiy signal bo'lib qoladi.

## Egasidan kutilyapti
- 1-bosqich nusxasini o'z kompyuterida sinash.

## Maketga qo'shilgan ichki bo'limlar (2026-12-31)

Maketda endi 33 ta ekran. Qo'shildi: kirish; Pul (o'tkazmalar tarixi, qaytarishlar, komissiya, kartalar, kuryerlar puli); Kuryerlar (yetkazishlar, narxlar, statistika, taksi kompaniyalari); Chat (restoranlar, tarix); restoranni tahrirlash; Sozlamalar (kuryer va taksi, restoran reytingi, bildirishnoma, adminlar va qurilmalar); xarita (joylar, nuqtalar).

Shu ekranlar uchun serverda hali yo'q narsalar (yozishdan oldin yana bir bor tekshiriladi):
- kirgan qurilmalar ro'yxati va bittasini chiqarish (hozir faqat o'zini yoki hammasini chiqarish bor);
- "Kim nima qildi" umumiy jurnali;
- restoran o'rnini ro'yxatda qotirish tugmasi (hozir faqat server sozlamasi).

**Restoranni vaqtincha yopish (egasi so'radi, 2026-12-31):** 34-ekran `RestoranYopish`: bir nechta restoran birdan, sababi, qaysi kuni ochilishi, mijoz ko'radigan yozuv. Serverda bitta restoran uchun yozilgan (`PUT /restaurants/:id/pause`), desktop har biri uchun alohida chaqiradi.

## Holat: 1-bosqich yozildi (2027-01-01, commit qilinmagan)

- Ekranlar: `apps/customer-miniapp/src/admin-desktop/` (`core/` = mantiq, `ui/` = ekran, `demo.ts` = namuna ma'lumot, exe ga kirmaydi). Kirish fayli `admin-desktop.html`, vite rejimi `admin-desktop`.
- Oyna: `apps/admin-windows/` (`DsAdmin.Core` = server eshigi, xabarlar; `DsAdmin.App` = WPF + WebView2, soat yonidagi belgi, yon kartochka). Sahifa tokenni ko'rmaydi: token faqat DPAPI faylida.
- Ko'rib ishlash: `npm --prefix apps/customer-miniapp run dev -- --mode admin-desktop --port 5179`, keyin `/admin-desktop.html` (`?login=1`, `?empty=1`, `?long=1`, `?offline=1`; kod 111111).
- Yig'ish: `powershell -File apps/admin-windows/scripts/build.ps1 -Setup` -> `installer/Output/DsAdminSetup.exe`.
- Testlar: `npx vitest run tests/admin-desktop.test.ts` (Mini App papkasida), `dotnet test apps/admin-windows/tests/DsAdmin.Core.Tests`.
- Exe ni soxta mahalliy serverga ulash (faqat Debug): `DS_TEST_DATA`, `DS_TEST_API`.

## Holat: 2-bosqich yozildi (2027-01-01, commit qilinmagan, serverga chiqmagan)

- Ekranlar: `ui/Chats.tsx` (mijoz va restoran suhbatlari, tarix), `ui/History.tsx` (buyurtmalar tarixi, Excel), `ui/Customers.tsx`, `ui/NewOrder.tsx`; mantiq `core/{chats,outbox,history,csv,newOrder}.ts`; namuna ma'lumot `demoMore.ts` (`?old=1` = yangilanmagan server).
- Sahifalar bir ochilgach tirik qoladi: yarim yozilgan xabar yoki buyurtma xaritaga qarab qaytganda ham turadi.
- Server (yangi): `src/modules/admin-new-order/`, `src/modules/admin-customers/directory.ts`, migratsiya `20270101000100_admin_made_orders`, `src/bot/prepared-orders.ts`. Naqd buyurtma avval mijozga boradi, u tasdiqlagach restoranga o'tadi; karta buyurtmasi darrov ochiladi va mijoz to'laydi.
- Server chiqmaguncha exe da: yangi buyurtma ishlamaydi (o'zi yozib turadi), mijozlar sonlarsiz; chatlar va tarix hozirgi server bilan ishlaydi.
- Testlar: `tests/admin-desktop.test.ts`, `tests/admin-desktop-work.test.ts`, `src/tests/admin-new-order.db.test.ts`.
- Ochiq: restoran ilovalarida "Admin buyurtmasi" belgisi yo'q; Play'dagi eski ilova tasdiqlash kartasini ko'rsatmaydi (keyingi AAB kerak, Telegram orqali ishlaydi); qo'lda yozilgan qatorli buyurtmada taom almashtirish yopiq.

## Holat: 3-bosqich yozildi (2027-01-01, commit qilinmagan, serverga chiqmagan)

- Pul (`ui/Money.tsx`, `MoneyPay.tsx`, `MoneyIn.tsx`, `MoneyCards.tsx`, `moneyParts.tsx`; mantiq `core/money.ts`, `core/period.ts`): Navbat (kun ishi bitta ro'yxatda: avval shoshilinch, keyin siz o'tkazasiz, keyin sizga berishadi), O'tkazmalar tarixi, Qaytarishlar, Komissiya, Kartalar, Kuryerlar puli. Belgilash ikki bosishda (Enter, Enter), keyin navbatdagisi o'zi ochiladi.
- Hisobot (`ui/Reports.tsx`, `core/report.ts`): davr, restoran, oldingi davr bilan solishtirish, ustunli grafik, bekor sabablari, restoranlar jadvali, soat / taom / yetkazish / mijoz.
- Ilova pul o'tkazmaydi, faqat belgilaydi. Ekrandagi summa so'rov bilan birga boradi: o'zgargan bo'lsa server rad etadi. Excel fayllarida karta raqamining faqat oxirgi 4 ta raqami.
- Xaritadagi "Boshqa ishlar" dagi pul masalasi endi shu yerda ochiladi ("Pul bo'limida hal qilish").
- Server (qo'shimcha, migratsiyasiz): o'tkazmani kim belgilagani (`paid.byName`), hisobotda restoran bahosi va oldingi davrning bekor / yetkazish vaqti; `/pool/collect` qo'lda tasdiqlash rejimidagi restoranga endi 409 `MANUAL_MODE` beradi (avval "bajarildi" deb javob berardi). Server chiqmaguncha bular bo'sh turadi, qolgani hozirgi server bilan ishlashi kerak.
- Namuna ma'lumot `demoMoney.ts` (`?mute=1` = har belgilash javobsiz qoladi).
- Testlar: `tests/admin-desktop-money.test.ts`, `src/tests/admin-{money,payouts,reports}.db.test.ts`, `src/modules/admin-reports/reports.test.ts`.

## Holat: 4-bosqich yozildi (2027-01-01, commit qilinmagan)

Serverga o'zgarish kerak bo'lmadi: hamma yo'llar telefondagi DS Admin ishlatadigan yo'llar. Mantiq `core/control.ts`, umumiy qismlar `ui/ctlParts.tsx`, namuna ma'lumot `demoControl.ts`.

- Kuryerlar (`ui/Couriers.tsx`, `Prices.tsx`, `Taxi.tsx`): kuryerlar (qo'shish, tahrirlash, rasm, yangi parol, ogohlantirish va blok), yetkazishlar (biriktirish, kuryer yo'qoldi), narxlar (ortiqcha yuklama, km tarifi), statistika, taksi kompaniyalari va muammoli taksi buyurtmalari.
- Restoranlar (`ui/Restaurants.tsx`): ro'yxat, telefon va manzil, parol, moliya kodi, rasm, Telegram xodimi, to'xtatish, arxivlash, mijozlar bahosi. **Vaqtincha yopish bir nechta joyga birdan** (sabab, ochilish kuni) va bir nechtasini birdan ochish; har joy serverga alohida so'rov bo'lib ketadi, o'tmaganlari nomi bilan aytiladi.
- Aksiya (`ui/Promo.tsx`): slaydlar (surib tartiblash, rasm, fonsiz rasm, yozuv, rang), 1+1 aksiyalar va taom tanlash.
- Sozlamalar (`ui/Settings.tsx`): to'lov va platforma haqi, kuryer va taksi, jim soatlar, shu kompyuter.
- Zona va joylar (`ui/MapEditor.tsx`, `editMap.ts`; qoidalar umumiy `src/zone-editor`): zona chizish (qo'shni chegaraga yopishadi, Del, Ctrl Z), restoran nuqtasi, mo'ljal joylar, istalgan manzilga narxni tekshirish.
- Windows tomonda: `ApiDoor` ga PATCH, rasm yuborish va olish (faqat JPG, PNG, WebP, 3 MB gacha).
- Testlar: `tests/admin-desktop-control.test.ts` (narx formulalari serverning o'z formulasi bilan solishtiriladi), `CoreTests.cs`.
- Serverda yo'li yo'q, shuning uchun yo'q: restoran turi va ish vaqtini o'zgartirish, kirgan qurilmalar ro'yxati, "kim nima qildi" jurnali, restoranlar tartibini qo'lda qo'yish.

## 1-bosqichdan qolganlar
1-bosqichda yo'q: "kim qarayapti" belgisi (serverda yo'li yo'q), o'zini o'zi yangilash.
Tekshirilmagan: haqiqiy server va haqiqiy kirish, ikkinchi monitor, oynani tepa chiziqdan sudrash, o'rnatuvchini ishga tushirish.
