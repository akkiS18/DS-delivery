import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import Fastify from 'fastify';
import { registerMiniAppStatic } from './static.js';

test('pmtiles static hosting returns strong ETag, handles 304 on full GET, and preserves 206 Range', async () => {
  const prevEnabled = process.env.MINIAPP_ENABLED;
  process.env.MINIAPP_ENABLED = 'true';
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ds-pmtiles-'));
  await mkdir(path.join(dir, 'map'));
  await writeFile(path.join(dir, 'map', 'x.pmtiles'), Buffer.from('0123456789abcdefghij'));

  const web = Fastify();
  await registerMiniAppStatic(web, dir);
  try {
    const whole = await web.inject({ method: 'GET', url: '/app/map/x.pmtiles' });
    assert.equal(whole.statusCode, 200);
    assert.equal(whole.body, '0123456789abcdefghij');
    assert.equal(whole.headers['accept-ranges'], 'bytes');
    assert.ok(!String(whole.headers['cache-control']).includes('immutable'));

    const etag = String(whole.headers.etag ?? '');
    assert.ok(etag.startsWith('"') && etag.endsWith('"') && !etag.startsWith('W/'), `expected strong ETag, got: ${etag}`);

    const notModified = await web.inject({
      method: 'GET',
      url: '/app/map/x.pmtiles',
      headers: { 'if-none-match': etag },
    });
    assert.equal(notModified.statusCode, 304);
    assert.equal(notModified.body, '');
    assert.equal(notModified.headers.etag, etag);

    const piece = await web.inject({
      method: 'GET',
      url: '/app/map/x.pmtiles',
      headers: { range: 'bytes=2-5', 'if-none-match': etag },
    });
    assert.equal(piece.statusCode, 206);
    assert.equal(piece.body, '2345');
    assert.equal(piece.headers['content-range'], 'bytes 2-5/20');
    assert.equal(piece.headers.etag, etag);

    const badRange = await web.inject({
      method: 'GET',
      url: '/app/map/x.pmtiles',
      headers: { range: 'bytes=99-' },
    });
    assert.equal(badRange.statusCode, 416);
  } finally {
    await web.close();
    await rm(dir, { recursive: true, force: true });
    if (prevEnabled === undefined) delete process.env.MINIAPP_ENABLED;
    else process.env.MINIAPP_ENABLED = prevEnabled;
  }
});
