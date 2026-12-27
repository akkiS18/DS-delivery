# Production Release Status & Android APK Hold

> **Backend + Telegram Mini App Status: LIVE ON PRODUCTION** (`a110f174539d`, tag `prod-a110f174539d`, commit `d2df3262a6911e00ac023a53344712f89e73a201`, deployed 2026-12-18; previous rollback ID: `30cca20beb2a`).  
> **DS Dostavka Android APK Release Status: HELD — DO NOT BUILD RELEASE APK YET.**  
> Owner decision (2026-12-18): verify Skeletons, Full-Screen Map Picker, and Winter Snowflakes in the Telegram bot Mini App first, then build the Android APK release once the owner explicitly says `"reliz yig"`.

---

## 1. Deployed to Production (`30cca20beb2a`)

### A. Skeleton Loading & Smooth Image Reveal (`apps/customer-miniapp` — Mini App LIVE; Android APK pending release build)
Replaces bare spinners, generic `78px` `.skeleton` bars, and layout-jumping banner/image loads with DS-branded mint shimmer skeletons (`390×844` Figma reference: `https://www.figma.com/design/I3RMe3lOP6viYgy1C10b0L`) and smooth `220ms` image fade-in.
- **Styles & tokens**: `apps/customer-miniapp/src/styles.css` (`--skel-a`, `--skel-b`, `--skel-c` in light & dark theme, `.img-fade`, `.img-shimmer`, layout skeletons, `prefers-reduced-motion`).
- **Components**:
  - `apps/customer-miniapp/src/components/SmoothImage.tsx`
  - `apps/customer-miniapp/src/components/Skeletons.tsx` (`HomeBootSkeleton`, `BannerCarouselSkeleton`, `HomeRestaurantsSkeleton`, `SearchResultsSkeleton`, `MenuCategoriesSkeleton`, `MenuDishesSkeleton`, `OrdersListSkeleton`, `OrderDetailSkeleton`, `CheckoutSkeleton`, `DeliveryTilesSkeleton`, `ProfileSkeleton`, `ListCardsSkeleton`, `ChatThreadSkeleton`)
  - Updated `RestaurantPhoto.tsx` and `BannerCarousel.tsx`.
- **Screens updated**: `App.tsx`, `Home.tsx`, `Menu.tsx`, `Orders.tsx`, `History.tsx`, `Order.tsx`, `Checkout.tsx`, `Profile.tsx`, `Cart.tsx`, `Reserve.tsx`, `Reservations.tsx`, `Reservation.tsx`, `Support.tsx`, `SupportNew.tsx`, `Ticket.tsx`.
- **Tests**: `apps/customer-miniapp/tests/skeletons.test.tsx`.

### B. Option 3 Restaurant Ordering (Backend — LIVE)
Replaces the alphabetical `A → Z` tie-break and `1–2`-rating monopoly with fair, personalized restaurant ordering on `/api/v1/miniapp/restaurants`:
- **Scoring & rotation**: `src/modules/miniapp/restaurant-order.ts` (`haversineKm`, 3-hour deterministic `rotationScore`, favorite boost from completed order history, proximity to saved `CustomerAddress.lat/lng` → `Restaurant.pickupLat/pickupLng`, mature rating bonus only once `count >= minPublic`).
- **Integration**: `src/modules/miniapp/views.ts` (`listRestaurants`, `cardSelect`), `src/modules/miniapp/routes.ts` (passes `owner(request)`).
- **Tests**: `src/modules/miniapp/restaurant-order.test.ts`.

### C. Full-Screen Yandex-Style Map Address Picker (`apps/customer-miniapp` — Mini App LIVE; Android APK pending release build)
Replaces the small inline map + scroll-conflicting form with a 100% full-screen Yandex-style map picker (`390×844` Figma reference: `https://www.figma.com/design/MqhBrAIz8huRSRGEA11Dh4`) featuring a center pin above a fixed floating bottom sheet (search input, manual address input, `Bekor qilish` / `Saqlash` buttons, no `Yaqin joylar` chips) and map-only controls (back, zoom `+`/`−`, satellite layers, GPS locate).
- **Components & screens**:
  - `apps/customer-miniapp/src/components/LocationPicker.tsx` (full-screen loader + `OfflineAddressFallback` sheet)
  - `apps/customer-miniapp/src/components/MapPicker.tsx` (full-screen `.map-overlay`, `map.setPadding({ bottom: sheetHeight })`, `pushBackHandler` + `Escape`)
  - `apps/customer-miniapp/src/screens/Profile.tsx` (opens full-screen `LocationPicker`; `Asosiy qilish` & `O‘chirish` kept on saved address rows)
  - `apps/customer-miniapp/src/screens/Checkout.tsx` (opens full-screen `LocationPicker` on `+ Yangi manzil` / empty saved addresses / `Xaritada belgilash`)
- **Styles & i18n**: `apps/customer-miniapp/src/styles.css` (`.map-overlay`, `.map-bs`, light/dark tokens), `apps/customer-miniapp/src/i18n/ru.ts`.
- **Tests**: `apps/customer-miniapp/tests/map-picker-sheet.test.tsx`.

### D. Winter Season Mode — Snowflake Header Pattern (`apps/customer-miniapp` — Mini App LIVE; Android APK pending release build)
Automatically switches the green header background pattern (`Home`, `Profile`, `Support`, `ReservationTicket`) to crisp crystalline snowflakes (`qor parchalari`) during winter months (December, January, February), returning to cotton bolls in other seasons.
- **Component**: `apps/customer-miniapp/src/components/CottonPattern.tsx` (`isWinterSeason`, `HeaderSeason`, staggered 6-pointed `#dff4ff` snowflakes).
- **Tests**: `apps/customer-miniapp/tests/cotton-pattern.test.tsx`.

---

## 2. Already Live on Production (Deployed `a110f174539d`)

### Dedicated Menu-Header Cover Slot (`RestaurantCover`, 2026-12-18)
Allows a restaurant to keep all 3 visual slots independent: wide Home/Hero card (`RestaurantImage`), 1:1 small squares/circles (`RestaurantLogo`), and 2:1 menu header (`RestaurantCover`, `?slot=cover`), while existing 2-slot restaurants (`Asl Market`, `Turon`, `Tengsiz food`) keep their current behavior unchanged.
- **Migration**: `prisma/migrations/20261218000100_restaurant_cover/migration.sql` (applied on `ds-prod-db-1`).
- **Backend**: `src/modules/restaurant/image.ts`, `src/modules/miniapp/views.ts`, `src/tools/set-restaurant-photo.ts`, `src/modules/restaurant/image-pick.test.ts`.
- **Sifat Food (`slug: sifat-food`)**: `logo.webp` (`RestaurantLogo` v1, 1:1 `SF` monogram) and `cover.webp` (`RestaurantCover` v1, 2:1 green-and-yellow fast-food cover) are live on `ds-prod-backend-1` while Home/Hero card keeps its original wide `SIFAT FOOD` logo (`RestaurantImage`).
- **Turon (`slug: turon`)**: `cover.webp` (`RestaurantImage` v1), `logo.webp` (`RestaurantLogo` v1), and home carousel announcement banner (`cmxrfttel0001p4rqan6dwkmc`, position 0) are live on `ds-prod-backend-1`. Seed assets & script committed in repo: `prisma/seed-assets/turon/*`, `src/tools/seed-turon-banner-2026-12.ts`.
- **Tengsiz food (`slug: tengsiz-food`)**: crisp `logo.webp` (`RestaurantLogo` v2) is live on `ds-prod-backend-1`. Seed asset: `prisma/seed-assets/tengsiz-food/logo.webp`.
- **Asl Market (`slug: asl-market`)**: new red graphic `logo.webp` (`RestaurantLogo` v2) and `cover.webp` (`RestaurantImage` v4) are live on `ds-prod-backend-1`. Seed assets: `prisma/seed-assets/asl-market/*`.

---

## Pending (local, not deployed): customer push "taom tayyor" / "kuryer yetib keldi" (2026-12-22)
- **Migration**: `prisma/migrations/20261222000200_customer_push` (4 nullable columns). ALREADY APPLIED on prod with `cf0b0c4d4eae`, together with the taxi action `ARRIVED`; the sending code itself is still not deployed.
- **Firebase is ready (2026-12-23)**: project `ds-delivery-40602` (free, no billing), apps customer / customer.test / restaurant; `google-services.json` is in both app folders (git-ignored). The push-only key is already on prod as `/app/data/gmail/fcm-service-account.json` (dry-run send from the container: 200). Sending code deployed and switched on with `2e9a00799141`; left: customer AAB / DS Test APK with the native push code, phone test, Play Data safety.
- **Server**: `src/modules/push/customer-push.ts`, `PUT /api/v1/miniapp/me/push-token`, taxi action `ARRIVED` (app + Telegram button "Mijoz oldiga yetib keldi"). Off until `FCM_ENABLED=true` and a service account are set; note that this switch also turns on the restaurant app's push.
- **Apps**: customer AAB needs `apps/customer-miniapp/android/app/google-services.json` (package `com.dsdelivery.customer`, git-ignored); taxi APK needs a rebuild for its button; the Windows taxi app has no button yet.
- **Before Play upload**: Data safety and `/legal/privacy` (docs/play-store/CONSOLE_ANSWERS.md).

---

## Deployed `2e9a00799141` (2026-12-23): customer push sending, switched ON
Commit ad076b8, branch `release/customer-push-2026-12-23`, local tag `prod-2e9a00799141`, rollback `cf0b0c4d4eae`, no migration. `FCM_ENABLED=true` is in production.env (backup `production.env.bak-fcm-20261223`). Only "food is ready" / "courier is here"; no phone is registered until an app with the native push code is installed. **The switch is already on: when the restaurant, chat or shortage pushes are released, they start sending at once.** `src/modules/push/restaurant-push.ts` in that branch is a cut-down version; the main checkout has the full one.

## Deployed `cf0b0c4d4eae` (2026-12-23): cart -> delivered redesign + taxi "Mijoz oldiga yetib keldi"
Commit 6fa5316, branch `release/checkout-redesign-2026-12-23` (from prod 24f894f), local tag `prod-cf0b0c4d4eae`, rollback `e57d38f5c97e`. Migration `20261222000200_customer_push` applied (4 nullable columns). Left out on purpose: push sending (`src/modules/push`, `PUT /me/push-token`), dish sale hours, timed pause, restaurant chat, coloured bot buttons. Play app gets the screens with its next AAB; taxi APK needs a rebuild for its own button.

---

## 3. Next Step: When Owner Says "Reliz yig"
1. Sync & build the **DS Dostavka** Android APK (`npm --prefix apps/customer-miniapp run android:sync:release` + `scripts/build-release-apks.ps1`, bumping `versionCode`).
2. Verify on a physical device or Play internal track, then archive/clear this file.

---

## Deployed `73083175ac2a` (2026-12-23): ten new parts of the restaurant app (server side)
Commit 928afaf (feat/stage7c-staging, whole tree), local tag `prod-73083175ac2a`, rollback `2e9a00799141` (customer push). 8 additive migrations: `20261217000100`, `20261220000100`, `20261223000100`-`20261223000600`.
- `ORDER_CARD=false` was added to production.env: the Telegram order card is in the code but stays OFF until the owner sees it. Remove the line and restart to switch it on.
- New and ON: Telegram backup alert to restaurant staff when their app is silent for 2 minutes with an order waiting (`RESTAURANT_OFFLINE_ALERT_SECONDS`).
- Not set: `SUPPORT_PHONE` (no call button in the restaurant app).
- Still to build: DS Admin (next code 40), DS Kuryer (next code 6), customer AAB (shortage + feedback screens).

---

## DEPLOYED 2026-12-25 (prod 26ac1112deb1, commit 10e3f5c, rollback 5832e5fcc703): "Nega bekor qilyapsiz?" sheet; still open: next Play AAB
An unpaid order asks why it is cancelled and offers a way out: cash, pickup, call the restaurant, dishes back to the basket. Mockup approved by the owner.
- **No migration.** The answer is in `OrderEvent.details` (`CANCEL_UNPAID`: `reasonCode`, `note`); `Order.cancelReason` stays `CUSTOMER_UNPAID`.
- **Server**: `src/modules/orders/replace.ts` (`GET /orders/:id/cancel-offers`, `POST /orders/:id/replace {to: CASH|PICKUP}`): the unpaid order is closed (`ORDER_REPLACED`) and the same dishes are ordered again in one transaction, so the order gets a NEW code. DS Admin shows the answer in the order and in Hisobot without a new APK.
- **Order of release**: server first, then the apps (an older server refuses the new reason codes with 400). The Mini App ships with the server; the Play app needs its next AAB.
- **Known**: DS Admin "Bugun" still counts a replaced order among the cancelled ones (labelled); Hisobot leaves it out.
- **Tests**: `node --env-file=.env --import tsx --test src/tests/cancel-offers.db.test.ts`, `npm run test:miniapp:db`, `npx vitest run tests/cancel-sheet.test.tsx` (in `apps/customer-miniapp`).

## Phone cards for the owner's iPhone: server LIVE on prod `f8d11918552d` (2026-12-27, commit f3f62b3, rollback `26ac1112deb1`); courier settings button waits for admin APK 2.14.0 (42)
- **Server**: `src/bot/call-cards.ts`. Every live order (cash, or card once paid) sends ONE Telegram message with the restaurant / customer / courier numbers, address and map links to `SUPPORT_ADMIN_1_TELEGRAM_ID` only; it is edited as the order moves. Order alerts to the same person get the numbers appended. `/telefon` = running orders now + on/off; kill switch `ADMIN_CALL_CARDS=false`. No migration.
- **Admin Android**: home screen strip "Kuryer sozlamalari" opens Kuryerlar > Sozlama > Umumiy in one tap. Needs a new admin APK; no server release needed for it.
- Tests: `npm run test:bot:call`, `npm run test:bot:call:db`. Not checked: a real iPhone, a real phone for the admin app.

## Pending (local, not committed, not deployed): map pin and "same way" check (2026-12-27)
- Mini App `MapPicker.tsx`: the town centre is never saved for an unmoved pin; the written address is looked up among the landmarks (`lib/addressSearch.ts`) and confirmed by a second press; not found = the "Joylashuvim" button is pointed out. The map no longer stops half-way when the sheet changes its height.
- Server: a saved centre point is given to the apps as "no point"; courier / taxi text says the place is not marked; no "suspicious" flag from such a point; a courier's second order must lie on the way (at most 1 km more, `courier/same-way.ts`). No migration.
- Play customers get the map part only with the next AAB. `routes.ts`, `static.ts`, `Home.tsx` and others in the same tree belong to the iPhone web app work: commit these separately.
- To test on a phone: GPS button after "Bu joyni topa olmadik", GPS refused, keyboard open + save.

---

## DEPLOYED 2026-12-27 (`028d022ad17a`, commit d93e009, rollback `f8d11918552d`): customer web app for iPhone at ds.sultonxoja.uz
- **What**: the customer app opens in a plain browser as a guest (HttpOnly cookie) and shows how to put it on the iPhone's home screen. Switched on in production.env (`WEB_APP_ORIGIN`) and edge.env (`WEB_DOMAIN`); no migration. Plan: `docs/PLAN_ADMIN_IPHONE.md`.
- **Release steps, 1-5 done, 6 open**: (1) owner adds the DNS A record `ds.sultonxoja.uz` -> the same address as the API; (2) deploy backend + Mini App with `WEB_APP_ORIGIN` still unset; (3) check the built `web.html` in the image: links to `webapp/manifest.webmanifest` and `webapp/icon-180.png` must be relative and answer 200 under `/app/`; (4) on the server `caddy validate` with the new Caddyfile, then `edge.sh set WEB_DOMAIN ds.sultonxoja.uz` and `edge.sh up` (recreates the shared proxy: a few seconds for ALL sites); (5) `WEB_APP_ORIGIN=https://ds.sultonxoja.uz` in production.env, restart the backend; (6) real iPhone: open, order as a guest, install, open from the icon.
- **Switch off**: remove `WEB_APP_ORIGIN` and restart: every web call answers 404, Telegram and the APKs are not touched.
- **Tests**: `src/tests/web-app.db.test.ts`, `apps/customer-miniapp/tests/web-session.test.ts`, `tests/install.test.tsx`, `src/lib/config-check.test.ts`.
- **Checked live** with a simulated iPhone: sign-in, menu, profile, guide, account deletion. **Not checked**: a real iPhone, a real order from the web app.
