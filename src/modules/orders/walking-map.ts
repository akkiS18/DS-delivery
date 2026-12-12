import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { miniAppDistDir } from '../miniapp/static.js';
import { WalkingMap, type RoadGraph } from './walking.js';

/**
 * The streets and footpaths of Paxtachi (OpenStreetMap, built by scripts/build-paxtachi-roads.mjs). One file for the courier map and for this: the
 * Mini App build carries it (public/map), so it is already in the server image. Read once, on the first checkout that needs it.
 */
const FILE = path.join('map', 'paxtachi-roads.json');
let loading: Promise<WalkingMap | null> | null = null;

async function load(): Promise<WalkingMap | null> {
  for (const dir of [miniAppDistDir(), path.join(process.cwd(), 'apps', 'customer-miniapp', 'public')]) { // the second: a developer without a build
    let text: string;
    try { text = await readFile(path.join(dir, FILE), 'utf8'); } catch { continue; }
    try { return new WalkingMap(JSON.parse(text) as RoadGraph); } catch (err) { console.error('[WALKING MAP] unreadable:', err instanceof Error ? err.message : err); }
  }
  console.error('[WALKING MAP] paxtachi-roads.json is missing: no customer is treated as near');
  return null;
}

/** null = no map: nobody is "near" then, and checkout works as for any other distance. */
export const walkingMap = (): Promise<WalkingMap | null> => (loading ??= load());
