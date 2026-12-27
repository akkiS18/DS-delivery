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
Kod yozilmagan. Hozircha o'rnini botdagi telefon kartalari bosadi (`src/bot/call-cards.ts`, `/telefon`).
