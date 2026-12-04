import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { db } from '../lib/db.js';
import { MAX_LANDMARKS, parseLandmarkFile, planLandmarkImport } from '../modules/landmarks/bulk.js';

function parseArgs(argv: string[]) {
  let exportPath: string | null = null;
  let inputFile: string | null = null;
  let apply = false;
  let skipErrors = false;
  let actor: string | null = null;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--apply') {
      apply = true;
    } else if (a === '--skip-errors') {
      skipErrors = true;
    } else if (a === '--export' && argv[i + 1]) {
      exportPath = argv[++i]!;
    } else if (a.startsWith('--export=')) {
      exportPath = a.slice('--export='.length);
    } else if (a === '--actor' && argv[i + 1]) {
      actor = argv[++i]!;
    } else if (a.startsWith('--actor=')) {
      actor = a.slice('--actor='.length);
    } else if (!a.startsWith('-') && !inputFile) {
      inputFile = a;
    }
  }

  return { exportPath, inputFile, apply, skipErrors, actor };
}

function usage(): void {
  console.error('Foydalanish:');
  console.error('  Tekshirish (dry-run): npm run landmarks:import -- data/paxtachi-landmarks.json');
  console.error('  Bazaga yozish:        npm run landmarks:import -- data/paxtachi-landmarks.json --apply');
  console.error('  Bazadan eksport:      npm run landmarks:import -- --export data/paxtachi-landmarks.json');
}

async function run(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  if (args.exportPath) {
    const outPath = path.resolve(process.cwd(), args.exportPath);
    const rows = await db.landmark.findMany({
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: { name: true, kind: true, lat: true, lng: true, isActive: true },
    });
    await mkdir(path.dirname(outPath), { recursive: true });
    const payload = { version: 1, exportedAt: new Date().toISOString(), landmarks: rows };
    await writeFile(outPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
    console.log(`[EXPORT] ${rows.length} ta joy yozildi -> ${outPath}`);
    return;
  }

  if (!args.inputFile) {
    usage();
    process.exitCode = 1;
    return;
  }

  const inPath = path.resolve(process.cwd(), args.inputFile);
  const raw = await readFile(inPath, 'utf8');
  const parsed = parseLandmarkFile(raw);

  if (parsed.errors.length > 0) {
    console.error(`[XATO] Faylda ${parsed.errors.length} ta noto‘g‘ri qator topildi:`);
    for (const e of parsed.errors.slice(0, 25)) {
      console.error(`  - ${e.row}-qator: ${e.reason}`);
    }
    if (parsed.errors.length > 25) {
      console.error(`  ... va yana ${parsed.errors.length - 25} ta xato.`);
    }
    if (!args.skipErrors) {
      console.error('To‘xtatildi. Xatolarni tuzating yoki --skip-errors bilan o‘tkazib yuboring.');
      process.exitCode = 1;
      return;
    }
  }

  if (parsed.duplicatesInFile.length > 0) {
    console.log(`[INFO] Fayl ichida takroriy (${parsed.duplicatesInFile.length} ta) o‘tkazib yuborildi.`);
  }

  const existing = await db.landmark.findMany({
    select: { id: true, name: true, kind: true, lat: true, lng: true },
  });

  const plan = planLandmarkImport(existing, parsed.items, MAX_LANDMARKS);
  const tag = args.apply ? '[APPLY]' : '[PLAN] ';

  console.log(`${tag} Fayl: ${inPath}`);
  console.log(`${tag} Bazadagi mavjud joylar: ${existing.length} / ${MAX_LANDMARKS}`);
  console.log(`${tag} Fayldagi yaroqli joylar: ${parsed.items.length}`);
  console.log(`${tag} Yangi qo‘shiladi: ${plan.toCreate.length}`);
  console.log(`${tag} Bazada allaqachon bor (150 m ichida): ${plan.skippedExisting.length}`);
  if (plan.skippedDuplicate.length > 0) {
    console.log(`${tag} Takroriy (o‘tkazildi): ${plan.skippedDuplicate.length}`);
  }
  if (plan.limitExceeded.length > 0) {
    console.log(`${tag} Limitdan oshgan (o‘tkazildi): ${plan.limitExceeded.length}`);
  }

  for (const item of plan.toCreate.slice(0, 50)) {
    console.log(`${tag} + ${item.name} [${item.kind}] (${item.lat}, ${item.lng})`);
  }
  if (plan.toCreate.length > 50) {
    console.log(`${tag} ... va yana ${plan.toCreate.length - 50} ta joy.`);
  }

  if (!args.apply) {
    console.log("Hech narsa yozilmadi. Bazaga yozish uchun --apply qo'shing.");
    return;
  }

  if (plan.toCreate.length === 0) {
    console.log('[APPLY] Yangi joy yo‘q, baza o‘zgarmadi.');
    return;
  }

  const actorId = args.actor?.trim() || process.env.SUPPORT_ADMIN_1_TELEGRAM_ID?.trim() || 'owner-landmarks-import';

  const createdCount = await db.$transaction(async tx => {
    let count = 0;
    for (const item of plan.toCreate) {
      const row = await tx.landmark.create({
        data: {
          name: item.name,
          kind: item.kind,
          lat: item.lat,
          lng: item.lng,
          createdBy: actorId,
        },
        select: { id: true },
      });
      await tx.adminAuditEvent.create({
        data: {
          actorId,
          action: 'LANDMARK_CREATED',
          targetType: 'Landmark',
          targetId: row.id,
          details: { name: item.name, kind: item.kind, lat: item.lat, lng: item.lng, source: 'bulk-import' },
        },
      });
      count++;
    }
    return count;
  });

  console.log(`[APPLY] Tayyor: ${createdCount} ta yangi joy bazaga qo‘shildi (actor: ${actorId}).`);
}

try {
  await run();
} catch (err) {
  console.error('[FAILED]', err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
