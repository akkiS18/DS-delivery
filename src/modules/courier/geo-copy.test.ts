import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

// DS Kuryer K1: the admin zone editor (apps/customer-miniapp/src/zone-editor) checks shapes with a COPY of geo.ts, so what it lets the
// administrator save is exactly what the server accepts. A change to one file must be copied to the other.
test('the zone editor uses the same geo.ts as the server', async () => {
  const norm = (s: string): string => s.replace(/\r\n/g, '\n');
  const server = await readFile(new URL('./geo.ts', import.meta.url), 'utf8');
  const editor = await readFile(new URL('../../../apps/customer-miniapp/src/zone-editor/geo.ts', import.meta.url), 'utf8');
  assert.equal(norm(editor), norm(server), 'copy src/modules/courier/geo.ts to apps/customer-miniapp/src/zone-editor/geo.ts');
});
