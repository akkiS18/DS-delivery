// Builds the data files of the map page (index.html) from the Mini App's own offline map. Run from the repo root: node docs/xarita-belgilash/build-data.mjs
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const app = process.cwd() + '/apps/customer-miniapp/';
const req = createRequire(app + 'package.json');
const load = async n => import(pathToFileURL(req.resolve(n)).href);
const { PMTiles } = await load('pmtiles');
const { VectorTile } = await load('@mapbox/vector-tile');
const pbf = await load('pbf'); const Pbf = pbf.default ?? pbf.PbfReader;
const out = process.cwd() + '/docs/xarita-belgilash/', map = app + 'public/map/';
const file = fs.readFileSync(map + 'paxtachi.pmtiles');
const pm = new PMTiles({ getKey: () => 'f', getBytes: async (o, l) => ({ data: file.buffer.slice(file.byteOffset + o, file.byteOffset + o + l) }) });
const r5 = n => Math.round(n * 1e5) / 1e5;
const tx = (lng, z) => Math.floor((lng + 180) / 360 * 2 ** z), ty = (lat, z) => { const s = Math.sin(lat * Math.PI / 180); return Math.floor((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z); };
const shapes = { rail: [], water: [], building: [] };
async function take(z, box, want) {
  for (let x = tx(box[1], z); x <= tx(box[3], z); x++) for (let y = ty(box[2], z); y <= ty(box[0], z); y++) {
    const t = await pm.getZxy(z, x, y); if (!t) continue;
    const vt = new VectorTile(new Pbf(new Uint8Array(t.data)));
    for (const [layer, key, ok] of want) {
      const l = vt.layers[layer]; if (!l) continue;
      for (let i = 0; i < l.length; i++) {
        const f = l.feature(i); if (!ok(f)) continue;
        const g = f.toGeoJSON(x, y, z).geometry;
        const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' || g.type === 'Polygon' ? g.coordinates : g.type === 'MultiPolygon' ? g.coordinates.flat() : [];
        for (const c of lines) shapes[key].push([f.type === 3 ? 1 : 0, ...c.flatMap(p => [r5(p[1]), r5(p[0])])]);
      }
    }
  }
}
await take(13, [39.9, 65.5, 40.15, 65.84], [['roads', 'rail', f => f.properties.kind === 'rail'], ['water', 'water', f => f.type !== 1]]);
await take(15, [39.99, 65.63, 40.065, 65.72], [['buildings', 'building', f => f.type === 3]]);
fs.writeFileSync(out + 'shapes.json', JSON.stringify(shapes));
fs.copyFileSync(map + 'paxtachi-roads.json', out + 'roads.json');
const places = JSON.parse(fs.readFileSync(map + 'paxtachi-places.json', 'utf8')).places;
fs.writeFileSync(out + 'places.json', '[\n' + places.map(p => JSON.stringify([p.name, p.lat, p.lng, p.tier, p.kind])).join(',\n') + '\n]');
for (const k in shapes) console.log(k, shapes[k].length);
