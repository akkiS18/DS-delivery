---
name: release
description: Ship DS Delivery - deploy the backend + Mini App to production, build and sign the Android apps (customer AAB for Google Play, customer test APK, restaurant / taxi / admin APKs), publish staff APKs and Windows setups to apk.sultonxoja.uz, and write Play release notes (uz/ru/en). Use whenever the owner says "prodga chiqar", "deploy qil", "serverga chiqar", "apk yig", "aab yig", "reliz", "yangi versiya", "restoran/taksi ilovasini yig", "saytga joyla", "release notes yoz", or types /release - even when he names only one of these steps.
---

# DS release

The owner (Uzbek, Latin script; answer him in Uzbek) asks for releases dozens of times a month with short words like "prodga chiqar" or "aab yig". This skill is the one fixed procedure for all of them, so he never has to explain the steps again and nothing is skipped.

Server work: `ssh ds-staging` (user `deploy`). Production lives in `/opt/ds-prod` on that same VPS. Packages go to `/opt/ds-staging/inbox`, staff app files to `/opt/ds-prod/inbox`. Facts that change (last versionCodes, last release id) are in the project memory notes `play-market-plan.md`, `app-update-notice.md`, `staff-downloads-site.md`, `release-process.md`: read them first, they beat anything below.

## 0. Decide what ships

| Owner says | What it means |
|---|---|
| "prodga chiqar", "deploy qil", "serverga chiqar" | Server release (backend + Mini App). Section 1. |
| "aab yig", "play marketga", "yangi versiya playga" | Customer app bundle for Google Play. Section 2 + 3. |
| "test apk", "telefonga o'rnatib ko'raman" | Customer APK with `-TestInstall` (installs next to the Play app as "DS Test"). Section 2. |
| "restoran ilovasini yig", "taksi apk", "admin apk" | Staff APK, then publish to the download site (restoran / taksi). Section 2 + 4. |
| "desktop / windows setup" | Windows installer, publish as `restoran-windows` / `taksi-windows`. Section 4. |
| "release notes yoz" | Section 3 only. |

Many requests combine these ("prodga chiqar, keyin aab yig"). Do them in that order: server first, because the APK talks to the live API and the AAB bundles the Mini App screens of that commit. Ask only when the words really allow two meanings. A plain "prodga chiqar" never means "also build apps".

**Permission.** Production deploys and publishing need the owner's go in this conversation ("prodga chiqar", "ha, chiqar", "deploy qil"). Building files locally does not. An earlier "ok" for another release does not carry over.

## 1. Server release (backend + Mini App)

1. **Clean commit.** `git status --short`. Commit what belongs to the release with a clear message; leave unrelated work out (stash nothing of the owner's without asking). Run the tests that cover the change (`npm test`, the relevant `*.test.ts`, Mini App tests in `apps/customer-miniapp`); say plainly which ones you did not run.
2. **Rollback id.** `ssh ds-staging 'basename "$(readlink -f /opt/ds-prod/current)"'`. This is what you roll back to.
3. **Package from a detached worktree** so untracked files in the main checkout cannot slip in:
   ```bash
   cd /c/Users/Acer/Documents && rm -rf DS-rel-<sha> \
     && git -C DS -c core.autocrlf=true worktree add --detach ../DS-rel-<sha> <sha> \
     && cd DS-rel-<sha> && bash deploy/staging/bin/package-release.sh ../DS-backups/deploy-packages | tail -3
   ```
   Note `PACKAGE_ID` (12 hex). Optional sanity check: diff its `MANIFEST.sha256` with the previous package's to see exactly which files change.
4. **Migrations?** `git diff --stat <rollback REVISION> <sha> -- prisma/migrations`. If there are any, tell the owner before deploying (`release.sh` takes a pre-migration dump automatically, but a migration cannot be undone by rollback).
5. **Upload + verify:**
   ```bash
   cd /c/Users/Acer/Documents/DS-backups/deploy-packages && scp -q ds-staging-<ID>.tar.gz ds-staging:/opt/ds-staging/inbox/ \
     && ssh ds-staging 'sha256sum /opt/ds-staging/inbox/ds-staging-<ID>.tar.gz' && cat ds-staging-<ID>.tar.gz.sha256
   ```
   The two hashes must match.
6. **Deploy:**
   ```bash
   ssh ds-staging 'cd /opt/ds-prod/current && DS_ENV=production DS_CONFIRM_PRODUCTION=<ID> deploy/bin/release.sh deploy /opt/ds-staging/inbox/ds-staging-<ID>.tar.gz <ID> 2>&1 | grep -E "\[release\]|No pending|migrations? (applied|found)|rror" | tail -12'
   ```
   It must end with `backend healthy`. If not: `release.sh logs backend`, and roll back with `DS_ENV=production DS_CONFIRM_PRODUCTION=<rollback id> deploy/bin/release.sh rollback <rollback id>` if the site is broken. Tell the owner either way.
7. **Smoke check:** from outside, `curl -s -o /dev/null -w "%{http_code}\n" https://api.sultonxoja.uz/health/live` and `https://api.sultonxoja.uz/app/` → 200 (`/health/ready` is not public; inside the container: `ssh ds-staging 'docker exec ds-prod-backend-1 node -e "fetch(\"http://127.0.0.1:\"+(process.env.PORT||3000)+\"/health/ready\").then(r=>r.text().then(t=>console.log(r.status,t)))"'`). Then `docker logs --since 2m ds-prod-backend-1 2>&1 | grep -i error | tail` should be empty.
8. **Tag and move main:**
   ```bash
   git worktree remove ../DS-rel-<sha> && git tag prod-<ID> <sha> \
     && git merge-base --is-ancestor main <sha> && git branch -f main <sha> \
     && git push origin main prod-<ID>
   ```
   If `main` is not an ancestor, do not force it: tell the owner.
9. **Data tools that wait for this release** (seed / photo tools in `src/tools`): run the plan first (`docker exec ds-prod-backend-1 node dist/src/tools/<tool>.js`), show the owner the plan in two or three lines, `--apply` on his word.

If the auto-mode classifier refuses a production command, do not look for a way around it. Open a terminal tab (`run_in_terminal`) with the exact command, or give it to the owner in a `powershell` block, and continue once he says it ran.

## 2. Android builds

Script: `scripts/build-release-apks.ps1` (PowerShell). It asks for the keystore password with a hidden prompt, so **start it in a terminal tab** with `run_in_terminal` (cwd `C:\Users\Acer\Documents\DS`, a short title like `AAB 2.3.3`) and tell the owner to type the password there. Never ask for the password in chat, never write it to a file or memory. If he pastes it in chat anyway, do not repeat it anywhere and suggest keeping it out of chats next time.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-release-apks.ps1 -ApiUrl https://api.sultonxoja.uz -VersionCode <N> -VersionName <x.y.z> <flag>
```

| Flag | Builds |
|---|---|
| `-CustomerAab` | customer `.aab` for Google Play only |
| `-TestInstall` | customer APK `com.dsdelivery.customer.test`, name "DS Test" |
| `-OnlyCustomer` | customer APK |
| `-OnlyRestaurant` | restaurant APK |
| `-OnlyAdmin` | admin APK |
| `-OnlyTaxi` | taxi operator APK |
| `-OnlyCourier` | courier APK |
| (none) | all five APKs |

Output: `C:\Users\Acer\Documents\DS-backups\apk\ds-<app>-release-<versionName>.(apk|aab)` + `.sha256`.

**Versions.** Every app has its own versionCode sequence and Play refuses a code it has seen, even in a discarded draft. Take the next code from the memory notes ("Next customer AAB = N") and from the newest file of that app in `DS-backups\apk` (`aapt2 dump badging <apk> | head -1` shows `versionCode`). When memory and files disagree, or the owner may have uploaded something you did not build, ask him what Play Console shows before building. versionName: patch (`2.3.2 → 2.3.3`) for fixes, minor (`2.3 → 2.4.0`) for new features.

**Before building the customer app**, check that the server already runs the same Mini App code (Section 1 done for that commit): the AAB carries its own copy of the screens.

**Verify every file you hand over:**
```powershell
$bt = (Get-ChildItem "$env:LOCALAPPDATA\Android\Sdk\build-tools" | Sort-Object Name | Select-Object -Last 1).FullName
& "$bt\apksigner.bat" verify --print-certs <apk> | Select-String "SHA-256"    # upload/release cert starts 7D:1D:AA:9B
& "$bt\aapt2.exe" dump badging <apk> | Select-Object -First 1                  # package, versionCode, versionName
```
(`JAVA_HOME` = `C:\Program Files\Android\Android Studio\jbr` if apksigner complains.) For an `.aab`, check the file exists, its size and the `.sha256`.

## 3. Release notes (Google Play)

Write them from what changed for the user since the previous build of that app: `git log --oneline <previous build commit>..HEAD -- apps/customer-miniapp src/modules/miniapp` (the commit is in memory or the previous tag). Only changes a customer can notice, in plain words, no technical terms, no promises. Max 500 characters per language. Give them in the exact language tags the Console's own template shows, for example:

```
<uz-UZ>
Kategoriyalar endi rangli kartochkalarda.
Yangi versiya chiqqanda ilova o'zi xabar beradi.
</uz-UZ>
<ru-RU>
…
</ru-RU>
<en-US>
…
</en-US>
```

Uzbek in the spelling the store listing uses. Keep the same facts in every language.

After Play shows the version as available, remind the owner to send `/appversion <versionCode>` in the admin bot, so older installs see the "Yangi versiya bor" strip. A `min` value only for breaking changes.

## 4. Staff download site (apk.sultonxoja.uz)

Restaurant, taxi, courier and admin APKs and the Windows setups go here; the customer app does not (it is on Play). **The restaurant, courier and admin apps read `latest.json` and offer the update by themselves** (code: `apps/shared-android/app-update`), so publishing one of them is a rollout to every phone: only on the owner's word, and only a build already tried on one phone. versionName/versionCode must be exactly those of the APK, or the apps refuse the file.

```bash
A=/c/Users/Acer/Documents/DS-backups/apk/ds-restaurant-release-<ver>.apk
L=$(sha256sum "$A" | cut -c1-64); scp -q "$A" ds-staging:/opt/ds-prod/inbox/ \
  && R=$(ssh ds-staging "sha256sum /opt/ds-prod/inbox/$(basename "$A")" | cut -c1-64) && [ "$L" = "$R" ] \
  && ssh ds-staging "bash /opt/ds-prod/current/deploy/apk/publish.sh restoran /opt/ds-prod/inbox/$(basename "$A") <versionName> <versionCode>"
```
App names: `restoran`, `taksi`, `kuryer`, `admin`, `restoran-windows`, `taksi-windows` (Windows: no versionCode). Then check `curl -s https://apk.sultonxoja.uz/latest.json` shows the new version and the file URL answers 200. The portfolio page reads `latest.json`, nothing to change there.

## 5. Finish

1. Update the memory note of the feature or app: release id, rollback id, tag, versionName/versionCode, file path + short SHA, "next code = N", and what was NOT checked.
2. Answer the owner in Uzbek with a short table, for example:

| | |
|---|---|
| Server | `d51d22f05cab` chiqdi, sog'lom. Orqaga qaytarish: `8a7169b297d9` |
| AAB | `DS-backups\apk\ds-customer-release-2.3.3.aab`, kod 29 |
| Saytda | restoran 1.9.2 (25) |
| Tekshirilmagan | telefonda sinab ko'rilmadi |

Then the one thing he must do next, if any (upload the AAB, paste the notes, `/appversion 29`, install on the restaurant phones). Do not claim "tested" for what only compiled.
