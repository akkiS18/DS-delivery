import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { BANNER_TONES, cleanLine, hasAlpha, isBannerTone } from './scene.js';

const png = (colourType: number) => { const b = Buffer.alloc(64); Buffer.from('89504e470d0a1a0a', 'hex').copy(b); b[25] = colourType; return b; };

test('a cut-out must be able to be see-through', () => {
  assert.equal(hasAlpha(png(6)), true);
  assert.equal(hasAlpha(png(2)), false, 'RGB only');
  assert.equal(hasAlpha(Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.alloc(60)])), false, 'JPEG');
  assert.equal(hasAlpha(Buffer.alloc(4)), false);
});

test('the six prepared pictures are see-through and small enough to store', () => {
  const dir = 'prisma/seed-assets/banners';
  const files = readdirSync(dir).filter(f => f.startsWith('cut-'));
  assert.equal(files.length, 6);
  for (const f of files) {
    const b = readFileSync(`${dir}/${f}`);
    assert.ok(hasAlpha(b), f);
    assert.ok(b.length < 300 * 1024, f);
  }
});

test('slide text is tidied and never cut; tones are a closed list, the same as in the database', () => {
  assert.equal(cleanLine('  Lavash   1+1 ', 18), 'Lavash 1+1');
  assert.equal(cleanLine('   ', 18), null);
  assert.throws(() => cleanLine('x'.repeat(19), 18), /MATN_UZUN/);
  assert.equal(isBannerTone('BLUE'), true);
  assert.equal(isBannerTone('blue; color:red'), false);
  const sql = readFileSync('prisma/migrations/20261223000700_banner_scene/migration.sql', 'utf8');
  for (const t of BANNER_TONES) assert.ok(sql.includes(`'${t}'`), t);
});
