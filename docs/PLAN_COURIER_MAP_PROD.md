# DS Kuryer: O‘z xaritamizda offline marshrut va prodga tayyorlash rejasi

Holat: egasi `/grill-me` suhbatida barcha qarorlarni tasdiqladi (2026-12-12). Asosiy kuryer MVP rejasi: [PLAN_COURIER_APP.md](./PLAN_COURIER_APP.md).

## Egasining qarorlari (2026-12-12)

1. **Marshrut darajasi:** Ko‘chalar bo‘ylab haqiqiy marshrut chizish, jonli kuryer nuqtasi, qolgan masofa/vaqt (ETA) va yo‘ldan chiqsa avtomatik qayta hisoblash (ovozli burilishlarsiz).
2. **Routing dvigateli:** Paxtachi OSM yo‘l grafi (`paxtachi-roads.json`) APK ichiga joylanadi va WebView ichidagi offline A* router orqali ~10 ms da hisoblanadi (VPSga qo‘shimcha servis/RAM kerak emas, tashqi API kalitsiz, 100% internetsiz ishlaydi). OSMda chizilmagan ichki mahalla/hovli uchun eng yaqin yo‘ldan pin nuqtasigacha uzuq chiziq (last-mile) chiziladi.
3. **Interfeys (Yandex Pro uslubi):** `Buyurtmalar` ekrani fonida doimiy xarita, pastda tortiladigan (draggable bottom sheet) panelda taklif va faol buyurtma kartochkalari turadi.
4. **Yandex / Google zaxirasi:** Asosiy navigatsiya o‘z xaritamizda bo‘ladi, lekin har bir manzil yonida kichik zaxira tugma («Boshqa xarita» → Yandex / Google) qoladi.
5. **Xarita tarkibi va taklif:** Yengil vector xarita (`paxtachi.pmtiles`, sputnik va orientir qatlamlarisiz) + 40 soniyalik taklif kelganda ham darhol `Restoran → Mijoz` marshrutini oldindan ko‘rsatish.
6. **2 ta buyurtma birga:** `ASSIGNED` paytda restoranga yo‘l; taom olingach ikkala mijoz pini xaritada ko‘rinadi, avtomatik eng yaqiniga asosiy marshrut chiziladi; kuryer boshqa buyurtma kartasi yoki pinini bossa marshrut darhol o‘shanga almashadi.
7. **Kamera va qayta hisoblash:** 2D shimol-yuqorida avto-kuzatish; kuryer barmog‘i bilan sursa pauza, «Mening joyim» tugmasi bilan qaytadi; marshrutdan **> 45 m** chiqsa avtomatik qayta chiziladi.
8. **Prodga tayyorlash tarkibi:**
   - Release xavfsizligi: `isMinifyEnabled = true`, `isShrinkResources = true`, ProGuard `@JavascriptInterface` va Retrofit/Gson qoidalari.
   - K8 offline trek tuzatishi: ilova internetsiz qayta ochilganda ham faol buyurtma treki (`TrackBuffer`) yozilishda davom etishi (`SessionStore` da faol buyurtma holatini saqlash).
   - Build avtomatizatsiyasi: `scripts/build-release-apks.ps1` kuryer xarita sahifasi + `paxtachi.pmtiles` + `paxtachi-roads.json` bilan signed APK yig‘adi.

## Arxitektura

```text
Compose (MainScreen / OrdersTab)
 ├── Orqa fon: CourierRouteMap WebView (MapLibre GL + paxtachi.pmtiles + paxtachi-roads.json)
 │    ├── Android → JS: window.dsCourierRoute.update(stateJson), recenter(), fitRoute()
 │    └── JS → Android: DSCourierRouteBridge.ready(), failed(), selectDelivery(id), routeStats(json), followChanged(bool)
 ├── Yuqori qatlam: ixcham holat/masofa-vaqt chipi + "Mening joyim" / "Marshrut" tugmalari
 └── Pastki qatlam: Tortiladigan Bottom Sheet (Peek ↔ Expanded)
      ├── Peek: manzil, ETA/masofa, qo‘ng‘iroq, ixcham Yandex/Google zaxira tugmasi, asosiy amal tugmasi
      └── Expanded: to‘liq DeliveryCard / OfferCard, naqd/karta qutisi, 10 daq taymer, K8/readiness bannerlari
```

## Bosqichlar

| # | Bosqich | Asosiy fayllar |
|---|---|---|
| **1** | Paxtachi offline yo‘l grafi va A* router | `scripts/build-paxtachi-roads.mjs`, `apps/customer-miniapp/public/map/paxtachi-roads.json`, `apps/customer-miniapp/src/courier-route/router.ts`, `apps/customer-miniapp/tests/courier-router.test.ts` |
| **2** | Kuryer marshrut veb-sahifasi (MapLibre) | `apps/customer-miniapp/courier-route.html`, `apps/customer-miniapp/src/courier-route/{main.ts,state.ts,courier-route.css}`, `apps/customer-miniapp/vite.config.ts`, `package.json`, `tests/courier-route-state.test.ts` |
| **3** | Android WebView ko‘prigi va Yandex Pro UI | `apps/courier-android/.../ui/{OfflineMapAssets.kt,CourierRouteMap.kt,MainScreen.kt,DeliveryCard.kt,Strings.kt}`, `OfflineMapAssetsTest.kt` |
| **4** | Prodga tayyorlash va build skripti | `SessionStore.kt`, `CourierEngine.kt`, `build.gradle.kts`, `proguard-rules.pro`, `scripts/build-release-apks.ps1`, `docs/PLAN_COURIER_APP.md` |
| **5** | Tekshiruv va sinov | Vitest + `tsc`, `build:courier-map`, Gradle `:app:testReleaseUnitTest`, real telefonda staging sinovi |

## Tekshirish buyruqlari

```powershell
# 1. Yo‘l grafini yangilash (kerak bo‘lsa)
node scripts/build-paxtachi-roads.mjs

# 2. Mini App TypeScript, Vitest va courier-map build
cd apps/customer-miniapp
npx tsc --noEmit
npx vitest run tests/courier-router.test.ts tests/courier-route-state.test.ts
npm run build:courier-map

# 3. Android release unit testlar
$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
apps\customer-miniapp\android\gradlew.bat -p apps\courier-android --offline :app:testReleaseUnitTest

# 4. Signed release APK yig‘ish (egasi kalit parolini kiritadi)
powershell -ExecutionPolicy Bypass -File scripts\build-release-apks.ps1 -ApiUrl https://api.example.uz -VersionCode 2 -VersionName 1.0.1 -OnlyCourier
```

## Real telefonda tekshirilishi kerak (K6/prod oldidan)

- Kuryer xaritasi WebView ichida internetsiz ochilishi (`paxtachi.pmtiles` + `paxtachi-roads.json`).
- 40 soniyalik taklifda `Restoran → Mijoz` marshruti ko‘rinishi.
- `ASSIGNED`, `PICKED_UP`, 2 ta buyurtma pinlari orasida almashish, marshrutdan >45 m chetga chiqqanda qayta chizilish.
- Boshqa xarita (Yandex/Google) zaxira menyusi.
- Ilovani faol buyurtma bilan internetsiz yopib-ochganda GPS treki `TrackBuffer` ga yozilishda davom etishi.
- R8 (`isMinifyEnabled = true`) bilan yig‘ilgan signed release APK da crash yo‘qligi.
