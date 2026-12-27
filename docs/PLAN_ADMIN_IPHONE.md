# DS Admin iPhone'da: reja (2026-12-27)

Sabab: egasining SIM kartasi iPhone'da, DS Admin esa faqat Android'da ishlaydi. Unga telefon qilish, buyurtmani ko'rish va boshqarish kerak.

## Yo'llar
| Yo'l | Nima kerak | Xulosa |
|---|---|---|
| Haqiqiy iOS ilova (Swift) | Apple Developer Program (yiliga 99 USD) va Xcode uchun Mac; bepul hisobda ilova 7 kunda eskiradi | Hozir emas: ish kompyuteri Windows, ekranlar noldan yoziladi |
| **Veb-ilova, Bosh ekranga qo'shiladi** | Hech narsa sotib olinmaydi. iOS 16.4+ da Bosh ekrandagi veb-ilova bildirishnoma ham oladi | **Tavsiya** |

Veb-ilova mavjud `/api/v1/admin/*` API bilan ishlaydi (Android ilovaniki bilan bir xil), kirish ham o'sha: Telegram kodi.
Cheklov: iPhone fonda "jiringlab turadigan" signalni bermaydi, faqat oddiy bildirishnoma. Shoshilinch xabarlar Telegram botda ham qoladi.

## Bosqichlar
1. **Kirish + Bugun**: Telegram kodi, faol buyurtmalar, har birida restoran / mijoz / kuryerga qo'ng'iroq tugmasi (`tel:`), xarita, Diqqat ro'yxati.
2. **Boshqarish**: buyurtma tugmalari (Android'dagi "Boshqarish"), kuryer biriktirish, kuryer sozlamalari (taksi zaxira, narxlar, yuklama).
3. **Murojaatlar** (chat) va bildirishnoma (web push).
4. **Pul**: faqat 1-3 telefonda sinalgandan keyin.

## Xavfsizlik (1-bosqichda hal qilinadi)
- Admin sahifasi internetga ochiladi: qat'iy CSP, boshqa saytdan skript yo'q, `noindex`, iframe taqiqlangan.
- Token `HttpOnly`, `Secure`, `SameSite=Strict` cookie'da bo'lsin (Android'dagi `Bearer` o'zgarmaydi); o'zgartiruvchi so'rovlarda `Origin` tekshiriladi.
- `/logoutall` veb qurilmani ham chiqaradi. Pul ekranlari qo'shilganda PIN kerak bo'ladi.

## Holati
**To'xtatib turilgan** (egasi, 2026-12-27: "hozircha adminniki tgda kelib tursa ham yetadi"). Kod yozilmagan. Hozircha o'rnini botdagi telefon kartalari bosadi (`src/bot/call-cards.ts`, `/telefon`).

## Mijoz web ilovasi (iPhone): maket, 2026-12-27

Maket (10 ekran): https://claude.ai/artifact/NqzRGZMu6aG3CtnvsFDBkh. Egasi tasdiqladi (2026-12-27). **Prodda ishlayapti** (2026-12-27, `028d022ad17a`), haqiqiy iPhone'da sinalmagan.

- Birinchi ekran: menyu darrov ochiladi, sarlavha tagida "O'rnatish" kartasi.
- Ko'rsatma Safari versiyasiga qarab 3 xil: iOS 27 (manzil chapidagi menyu tugmasi), iOS 26 (o'ngdagi uch nuqta), iOS 18 va eskisi (pastdagi "ulashish"). iOS 26/27 da 4 ta bosish, eskisida 3 ta.
- iPhone o'zbekcha emas: tugma nomlari ruscha yoki inglizcha ko'rsatiladi (telefon tiliga qarab, almashtirsa bo'ladi).
- Instagram ichida ochilsa: avval Safari'da ochish, havolani nusxalash, yoki o'rnatmasdan buyurtma.
- Belgi qalpoqsiz: iPhone o'rnatilgan paytdagi rasmni saqlab qoladi.
- Manzil: `ds.sultonxoja.uz` (egasi tanladi). Ishga tushgandan keyin o'zgartirilmaydi: o'rnatilganlar eskisida qoladi.
- Haqiqiy iPhone'da tekshirilmagan: iOS 27 Safari tugmasining joyi, Instagram menyusidagi yozuv.

### Kod qanday ishlaydi
- Server: `src/modules/miniapp/web-session.ts`. Yoqish: `WEB_APP_ORIGIN=https://ds.sultonxoja.uz`; bo'sh bo'lsa hammasi o'chiq (404) va eski "Telegram orqali oching" ekrani qoladi.
- Mijoz APK'dagi kabi mehmon bo'ladi, lekin kalit sahifa kodi o'qiy olmaydigan cookie'da. Faqat shu manzildagi sahifadan qabul qilinadi.
- Sahifa: `apps/customer-miniapp/web.html` (Telegram skriptisiz), belgilar va manifest `public/webapp/`. Mijoz qismi: `lib/webSession.ts`, `lib/install.ts`, `components/InstallCard.tsx`.
- Android telefon brauzerida karta Play Market'ni ochadi. Faol buyurtma bo'lsa karta ko'rinmaydi: belgi ilovaning alohida nusxasini ochishi mumkin va buyurtma "yo'qolgandek" ko'rinadi.
- Profilda "Telegramga bog'lash" web mijozga ham chiqadi: buyurtma xabarlari hozircha faqat shu yo'l bilan keladi.

### Hali yo'q
- iPhone'ga push xabar (keyingi bosqich).
- DS Admin'da web mijoz "ilova" deb ko'rinadi, alohida belgisi yo'q.
- Haqiqiy iPhone'da sinov va web ilovadan haqiqiy buyurtma.
