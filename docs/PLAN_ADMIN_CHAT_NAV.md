# DS Admin: chat, pastki panel va ikonkalar (reja, 2026-12-21)

Holati (2026-12-21): **maket tasdiqlandi, server va ilova kodi yozildi, server prodda (reliz 63c7a6e50427), APK 2.11.0 (38) yig'ilmoqda, telefonda ko'rilmagan.**
Javoblar: ikkinchi administrator Dilmurod (prod env: `SUPPORT_ADMIN_2_NAME=Dilmurod`); hal bo'lmagan shoshilinch bildirishnoma ilova ochilganda ham turadi; faol ro'yxatda oxirgi yozgan tepada.
Buyurtma kartasiga faqat restoran nomi + qo'ng'iroq (yoki raqam qo'shish) qatori qo'shildi. Holat chizig'i o'rniga egasi 20c "Yo'l yoyi"ni tanladi (2026-12-21): kod yozildi (`OrderRoadModel.kt` mantiq, `OrderRoad.kt` chizma), har bosqichning aniq soati "Batafsil" ichida. Qaytarish (refund) kartalarida eski nuqtalar qoldi.
Chiqarish tartibi: avval server, keyin admin APK (kod 38). Maket: https://claude.ai/artifact/KMbUSbVV27cUaJfMieaTEE, "Chat va navigatsiya" sahifasi.
Hammasi bitta admin APK'da chiqadi (keyingi kod 38), telefon/manzil tahriri bilan birga.

## Egasi so'ragani (2026-12-21)

1. Chat Telegramdagidek qulay bo'lsin (stikersiz).
2. Pastki paneldan Kuryer olinadi, "Yana" ichiga o'tadi.
3. Murojaatlardagi qidiruv yozuvi qisqaradi, bitta qatorga sig'adi.
4. Murojaatlar: "Faol" va "Tarix", yonga surib o'tiladi (Pul bo'limidagidek). Tarix 10 tadan, pastga surganda o'zi yuklanadi.
5. Buyurtma kartasida restoranga qo'ng'iroq tugmasi doim ko'rinadi.
6. "Nechanchi buyurtmasi" faqat yetkazilganlarni sanaydi (3 ta yetkazilgan bo'lsa, bunisi 4-buyurtmasi).
7. Pastki panelda faqat ikonka.
8. Bildirishnomalar DS Admin belgisi bilan keladi, ilovaga kirilgandan keyin yo'qoladi.
9. Qo'ng'iroq, qidirish kabi yozuvli tugmalar ikonkaga almashadi.

## Hozirgi kodda topilgan sabablar

| Muammo | Sababi |
|---|---|
| Chatda xabarlar ko'rinmaydi, joy yo'q | Pastki panel klaviatura ustida qoladi; ustiga buyurtma kartasi, izoh va 2 qator tugma qo'shiladi (`SupportPane.kt` `TicketScreen`, `MainScreen.kt` `Scaffold`) |
| "Buyurtma #— • Buyurtmasiz • 0 söm ()" | Buyurtmasiz murojaatga ham buyurtma qatori chiziladi |
| "Admin 5161428826 ga" | Ikkinchi administratorning ismi hali yo'q, server ID'ni ism o'rniga beradi (`adminDisplayName`) |
| Qidiruv 2 qator | Uzun yozuv; `SearchField` kitida matn qirqilmaydi |
| Tarix to'liq emas | Server faqat oxirgi 7 kun va 30 ta hal qilingan murojaatni beradi (`listInbox`) |
| Buyurtma raqami noto'g'ri | `mapOrderRows` hamma buyurtmani sanaydi, holatiga qaramaydi |
| Bildirishnoma qo'ng'iroqcha belgisi bilan keladi | `ic_stat_admin.xml` shunday chizilgan |
| Bildirishnoma ilovaga kirgandan keyin ham turadi | `Notifier.news` xabarlari faqat bosilganda yoki surilganda o'chadi |

## Bosqichlar

**1. Server (qo'shimcha maydonlar, eski ilova buzilmaydi, migratsiya yo'q)**
- `GET /admin/tickets/history?cursor=&q=`: hal qilinganlar, 10 tadan, hamma vaqt uchun, qidiruv bilan.
- Murojaat qatoriga: javobsiz xabarlar soni. Suhbatga: mijoz oxirgi marta qachon ko'rgani (`customerSeenAt`, bazada bor) — ✓✓ uchun.
- `earlierOrders`: faqat yetkazilganlar.
- Yangiliklarga `ticketId`: bildirishnoma bosilsa, aynan o'sha chat ochiladi.
- Testlar: sahifalash (bir xil vaqtli yozuvlar takrorlanmaydi va tushib qolmaydi), qidiruv, yetkazilganlar sanog'i.

**2. Navigatsiya:** 4 ta ikonka (Diqqat, Pul, Murojaat, Yana), Kuryerlar "Yana" ichida. Ekran o'quvchi uchun nomlar qoladi, ikonka bosib turilsa nomi chiqadi.

**3. Murojaatlar ro'yxati va chat**
- Ro'yxat: Faol / Tarix, qidiruv tepadagi ikonkada.
- Chat to'liq ekranda: pastki panel yo'q, tepada mijoz, qo'ng'iroq, ⋮ menyu.
- Yuborilgan xabar darrov ko'rinadi (soat → ✓ → ✓✓). Internet uzilsa, qayta yuborish; bir xabar ikki marta ketmaydi (hozirgi `clientKey` qoladi).
- Bosib turilsa: nusxa olish, öçiriş.

**4. Buyurtma kartasi:** restoran qatori va mijoz qatori, har birida o'z qo'ng'irog'i.

**5. Bildirishnomalar:** DS belgisi; ilova ochilganda yangiliklar tozalanadi; bitta mijoz xabarlari bitta bildirishnomaga yig'iladi.

**6. Ikonkalar:** Restoranlar, Kuryerlar, Mijozlar, Joylar, Kartalar, Qaytarişlar.

## Qoida: qachon ikonka, qachon yozuv

- **Ikonka:** hamma biladigan amal (qo'ng'iroq, chat, qidirish, xarita, nusxa, tahrirlash, qo'shish).
- **⋮ menyu ichida ikonka + yozuv:** kam ishlatiladigan amallar (yangi parol, moliya kodi, Telegram, rasm, öçiriş).
- **Yozuv qoladi:** pul o'tkazish, qaytarish, bekor qilish, o'chirishni tasdiqlash. Bularda adashish qimmat.

## Egasi hal qiladigan savollar (taklifim bilan)

1. **Bildirishnomalar qachon yo'qolsin?** Taklif: ilova ochilishi bilan hammasi. O'qilmagan chatlar soni pastki paneldagi belgida qoladi.
2. **Navbatçilik belgisi.** Ilova fonda ishlashi uchun Android bitta doimiy bildirishnomani talab qiladi, navbatçilik yoqiq paytida u turadi. Faqat belgisi DS ga almashadi.
3. **Hal qilinmagan şoşilinç holat** (jiringlaydigan) ilovaga kirgandan keyin ham tursinmi? Taklif: ha, hal bo'lguncha yoki ovozi o'chirilguncha.
4. **Ikkinchi administrator nomi.** ID o'rniga nima yozilsin?
5. **Faol ro'yxat tartibi.** Taklif: Telegramdagidek, oxirgi yozilgani tepada (hozir eng eskisi tepada).

## Tekshiruv

Telefonda ko'rilishi shart: klaviatura ochiq chat, svayp, 10 tadan yuklash, bildirishnoma belgisi, qorong'i va yorug' ko'rinish.
