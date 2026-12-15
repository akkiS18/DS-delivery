import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { miniAppDistDir } from '../miniapp/static.js';
import { WalkingMap, type RoadGraph } from './walking.js';

/**
 * The streets and footpaths of Paxtachi (OpenStreetMap, built by scripts/build-paxtachi-roads.mjs). One file for the courier map and for this: the
 * Mini App build carries it (public/map), so it is already in the server image. Read once, on first need.
 */
const FILE = path.join('map', 'paxtachi-roads.json');
async function read(): Promise<RoadGraph | null> {
  for (const dir of [miniAppDistDir(), path.join(process.cwd(), 'apps', 'customer-miniapp', 'public')]) { // the second: a developer without a build
    let text: string;
    try { text = await readFile(path.join(dir, FILE), 'utf8'); } catch { continue; }
    try { return JSON.parse(text) as RoadGraph; } catch (err) { console.error('[ROAD MAP] unreadable:', err instanceof Error ? err.message : err); }
  }
  console.error('[ROAD MAP] paxtachi-roads.json is missing: no customer is treated as near, no distance is shown');
  return null;
}

let graph: Promise<RoadGraph | null> | null = null;
/** The road file itself; also read by driving.ts. */
export const roadGraph = (): Promise<RoadGraph | null> => (graph ??= read());

let loading: Promise<WalkingMap | null> | null = null;
/** null = no map: nobody is "near" then, and checkout works as for any other distance. */
export const walkingMap = (): Promise<WalkingMap | null> => (loading ??= roadGraph().then(g => g && new WalkingMap(g)));
