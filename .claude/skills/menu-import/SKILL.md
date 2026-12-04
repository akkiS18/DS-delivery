---
name: menu-import
description: Add or change a restaurant's or shop's menu on DS Delivery production - read dishes and prices from menu photos, a till screenshot or a pasted "Nomi - narxi" list, create categories and dishes, AKSIYA offers with crossed-out prices, dish / category pictures (WebP), restaurant logo and wide banner - and put them live with a plan-first tool. Use whenever the owner sends menu photos, a price list or dish pictures, or says "menyusini qo'sh", "taomlarni joyla", "narxini o'zgartir", "rasmlarini qo'y", "aksiya qo'sh", "logo qo'sh", "yangi restoran qo'shdim", or types /menu-import.
---

# DS menu import

The owner adds restaurants and shops (Sifat Food, Muslima, Dilshod Fayz, Tengsiz food, Asl Market, Bobosher...) and sends their menus as photos of printed menus, till screens, pasted lists and folders of pictures. Each time the same work repeats: read, structure, write a tool, plan, apply, pictures, check. This skill is that routine. Answer him in Uzbek.

Everything here writes to the **production database**, so it always goes: plan → owner sees a short summary → `--apply` on his word ("qo'sh", "prodga chiqar", "ha").

## 1. Collect the input

- **Where:** he says "downloadsda", "ds-backups dagi <slug> papkada" or attaches files. Pictures live in `C:\Users\Acer\Documents\DS-backups\<slug>` (or `<slug>-photos`). Look at the newest files there; if more than one batch is possible, list the file names you will use.
- **Which restaurant:** by slug (`sifat-food`, `muslima`, `dilshod-fayz`, `tengsiz-food`, `asl-market`, ...). A new restaurant is created by the owner in the admin bot first; if the slug is not known yet, ask him for it rather than guessing.
- **Never edit the owner's folders.** Copy pictures to the scratchpad and rename the copies there.

## 2. Read the menu into a table

Transcribe every line into a table (category | name | price | note). Rules learned from earlier imports:

- **Prices** are whole so'm (`34_000`). A price you cannot read (glare, cut edge, handwriting) is never guessed: put it on a "check with the restaurant" list. An item with no price is not imported; list it and ask for the price.
- **Names:** keep the restaurant's own spelling and the apostrophe style already used in its menu (`go‘shtli`); fix only obvious typos (`Gamgurger → Gamburger`) and say so. Weight/size variants become separate dishes with the size in brackets: `File (300 gr)`, `Tovuq qanoti (1 kg)`, `Pitsa Asarti` + description `32 sm`, drinks `Coca-Cola 1,5 L`.
- **Names are unique per restaurant** (DB index). An offer that also stays in its normal category gets its own row named `<name> (aksiya)`. A price change for such an item means changing both rows.
- **AKSIYA:** category named `AKSIYA`, the dish has `oldPriceSom` (the crossed-out price) and a description of what is inside (`3+1: 4 ta donar (1 tasi bonus) va 1 L Coca-Cola`). A home-screen slide opens that category.
- **No alcohol or tobacco** in the customer menu: Google Play policy for this app. Mention skipped items.
- **Category order** follows the printed menu or the owner's word. For shops, order by what sells most if he asks for "ko'p sotiladigan".
- Packaging (soboy idish) and service items: ask how the restaurant charges them before adding.

Show the owner the table only when something is unclear; otherwise a short summary (categories, dish count, items left out and why) is enough.

## 3. Write the tool

Copy the pattern of `src/tools/seed-tengsiz-food-menu-2026-11.ts`: one file `src/tools/seed-<slug>-menu-<YYYY-MM>.ts` with

- a header comment: who asked, when, the source files, and **reading notes** (every guess, every skipped line);
- `const APPLY = process.argv.includes('--apply')`, an `ACTOR` like `owner-menu-import-<yyyymmdd>`, the slug;
- the `MENU` array of categories and `[name, priceSom, description?]` dishes;
- idempotent writes: a category or dish that already exists by name is kept (the restaurant may have changed the price in its app); plan lines prefixed `[PLAN]` / `[APPLY]`; nothing written unless exactly one restaurant has the slug.

For a **price change** or removal, write a small tool of the same shape that names each dish and its old → new price, and refuses when the current price is not the expected old one (so a change the restaurant made itself is not overwritten silently). Archive instead of deleting.

Check it compiles: `npx tsc --noEmit -p tsconfig.json` (or at least `npx esbuild <tool> --format=esm --platform=node --outfile=$TMP/x.js`).

## 4. Run it on production

Data-only tools do not need a release. Use the streamer in this skill (same trick as `scripts/upload-dish-photos.sh`):

```bash
cd /c/Users/Acer/Documents/DS
bash .claude/skills/menu-import/scripts/run-tool-on-prod.sh src/tools/seed-<slug>-menu-<YYYY-MM>.ts           # plan
bash .claude/skills/menu-import/scripts/run-tool-on-prod.sh src/tools/seed-<slug>-menu-<YYYY-MM>.ts --apply   # write, after the owner's go
```

`DRY=1` shows the rewritten JS without touching the server. The tool may only import code that is already deployed (`../lib/db.js`, deployed modules, deployed sibling tools). If it needs new server code (a schema field, a new module), it must go out with `/release` first, and then runs as `docker exec ds-prod-backend-1 node dist/src/tools/<tool>.js [--apply]`.

If the auto-mode classifier blocks a production write, give the owner the exact command in a terminal tab (`run_in_terminal`) and continue when he says it ran. Commit the tool after a successful apply (it is the record of what was written).

## 5. Pictures

**Sources:** the owner's own photos or the Gemini pictures he makes. Internet pictures only with a license that allows it (Wikimedia Commons, then add the author to a `CREDITS.md` next to the assets). Open every picture before using it: a watermark or "©" credit means do not publish, tell him.

**Prepare:** copies in the scratchpad, about 1024 px on the long side, WebP quality ~80 (the server makes the small copies). For example:
```bash
python -c "import sys;from PIL import Image;im=Image.open(sys.argv[1]).convert('RGB');im.thumbnail((1024,1024));im.save(sys.argv[2],'WEBP',quality=80)" in.jpg out.webp
```

**Dish pictures:** file stem = dish name as a slug (`gilak-shorva.webp`; a plain name covers every portion of that dish). Rename the copies to match the menu (`napaleon → napalion-kabob`), then:
```bash
scripts/upload-dish-photos.sh <slug> <scratchpad dir>           # plan: which dish gets which file, which stay without
scripts/upload-dish-photos.sh <slug> <scratchpad dir> --apply
```
It replaces pictures set by our tools, keeps ones the restaurant set itself (unless `--force`), and skips identical files.

**Category pictures:** a typical dish of that category (pattern: `src/tools/seed-category-photos-muslima-dilshod-2026-11-07.ts`); never overwrite one the restaurant set.

**Restaurant logo and banner:** `src/tools/set-restaurant-photo.ts` through the streamer:
```bash
bash .claude/skills/menu-import/scripts/run-tool-on-prod.sh src/tools/set-restaurant-photo.ts --files <dir with logo.webp> -- --restaurant <slug> --file /tmp/ds-tool/files/logo.webp --logo
```
(then the same with `--apply`). Square logo → `--logo`; the wide 2:1 picture for the home card and menu header comes from `scripts/make-icon-banner.mjs` (icon style, the owner preferred it over a stretched logo) or `scripts/make-wide-restaurant-photo.py`. A home slide (banner) is its own tool, pattern `src/tools/seed-sifat-slides-2026-11-09.ts`.

## 6. Check and report

- Second plan run shows nothing new to write (proves the apply landed).
- Open one dish picture URL from the app or `curl -s -o /dev/null -w "%{http_code}"` it → 200.
- Note in project memory: restaurant, tool name + commit, counts, items left out, dishes still without a picture, open questions.

Reply to the owner in Uzbek, short:

> **Tengsiz food menyusi prodda.** 8 kategoriya, 41 taom.
> Qo'shilmadi: Kofe 3v1 (narxi yo'q), "OL…" va "FE…" (rasmda qirqilgan).
> Restoran bilan tekshiring: File 500 gr narxi (43 000 deb oldim).
> Rasmsiz: 12 ta taom (ro'yxati pastda).

and, if the restaurant is still paused (`PAUSED`), remind him that customers will not see it until it is opened.
