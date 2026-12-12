#!/usr/bin/env node
/**
 * Builds the offline Paxtachi OSM road graph (apps/customer-miniapp/public/map/paxtachi-roads.json)
 * matching MAP_BOUNDS in apps/customer-miniapp/src/lib/mapConfig.ts.
 *
 * Usage:
 *   node scripts/build-paxtachi-roads.mjs
 *   node scripts/build-paxtachi-roads.mjs --input path/to/overpass.json
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_FILE = resolve(ROOT, 'apps/customer-miniapp/public/map/paxtachi-roads.json');

// Matches MAP_BOUNDS = [west, south, east, north] in apps/customer-miniapp/src/lib/mapConfig.ts
const BBOX = [65.14, 39.69, 65.85, 40.19];
const OVERPASS_ENDPOINTS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];

const FLAG_MOTOR = 1;
const FLAG_BIKE = 2;
const FLAG_FOOT = 4;

const HIGHWAY_REGEX =
  '^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|service|living_street|track|road|cycleway|path|footway|pedestrian|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$';

const MOTOR_HIGHWAYS = new Set([
  'motorway',
  'trunk',
  'primary',
  'secondary',
  'tertiary',
  'unclassified',
  'residential',
  'service',
  'living_street',
  'track',
  'road',
  'motorway_link',
  'trunk_link',
  'primary_link',
  'secondary_link',
  'tertiary_link',
]);

const BIKE_ONLY_HIGHWAYS = new Set(['cycleway', 'path']);

function highwayTier(hw) {
  switch (hw) {
    case 'motorway':
    case 'motorway_link':
    case 'trunk':
    case 'trunk_link':
    case 'primary':
    case 'primary_link':
      return 0;
    case 'secondary':
    case 'secondary_link':
    case 'tertiary':
    case 'tertiary_link':
      return 1;
    case 'unclassified':
    case 'residential':
    case 'road':
      return 2;
    case 'service':
    case 'living_street':
      return 3;
    default:
      return 4;
  }
}

const WALK_ONLY_HIGHWAYS = new Set(['footway', 'pedestrian']);
const ALL_ROUTABLE_HIGHWAYS = new Set([
  ...MOTOR_HIGHWAYS,
  ...BIKE_ONLY_HIGHWAYS,
  ...WALK_ONLY_HIGHWAYS,
]);

function wayBaseFlags(hw, tags) {
  if (!ALL_ROUTABLE_HIGHWAYS.has(hw)) return 0;
  let modeBits = 0;
  if (MOTOR_HIGHWAYS.has(hw)) modeBits |= FLAG_MOTOR | FLAG_BIKE;
  if (BIKE_ONLY_HIGHWAYS.has(hw)) modeBits |= FLAG_BIKE;
  if (hw !== 'motorway' && hw !== 'motorway_link') modeBits |= FLAG_FOOT;
  if (tags.motor_vehicle === 'no' || tags.vehicle === 'no') modeBits &= ~FLAG_MOTOR;
  if (tags.bicycle === 'no') modeBits &= ~FLAG_BIKE;
  if (tags.foot === 'no') modeBits &= ~FLAG_FOOT;
  if (modeBits === 0) return 0;
  const tier = highwayTier(hw);
  return (tier << 3) | modeBits;
}

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6_371_000;
  const toRad = d => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

function perpendicularMeters(pLat, pLng, aLat, aLng, bLat, bLng) {
  const cosLat = Math.cos(((aLat + bLat) / 2) * (Math.PI / 180));
  const mPerDegLat = 111_320;
  const mPerDegLng = 111_320 * cosLat;
  const ax = (aLng - pLng) * mPerDegLng;
  const ay = (aLat - pLat) * mPerDegLat;
  const bx = (bLng - pLng) * mPerDegLng;
  const by = (bLat - pLat) * mPerDegLat;
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(ax, ay);
  const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

function round5(n) {
  return Math.round(n * 1e5) / 1e5;
}

function simplifyChain(coords, tolMeters) {
  if (coords.length <= 2) return coords;
  const keep = new Uint8Array(coords.length);
  keep[0] = 1;
  keep[coords.length - 1] = 1;
  const stack = [[0, coords.length - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop();
    if (end - start <= 1) continue;
    const a = coords[start];
    const b = coords[end];
    let maxD = -1;
    let maxIdx = -1;
    for (let i = start + 1; i < end; i++) {
      const p = coords[i];
      const d = perpendicularMeters(p.lat, p.lon, a.lat, a.lon, b.lat, b.lon);
      if (d > maxD) {
        maxD = d;
        maxIdx = i;
      }
    }
    if (maxD > tolMeters && maxIdx !== -1) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }
  const out = [];
  for (let i = 0; i < coords.length; i++) {
    if (keep[i]) out.push(coords[i]);
  }
  return out;
}

async function fetchOverpass() {
  const [west, south, east, north] = BBOX;
  const query = `[out:json][timeout:60];\n(\n  way["highway"](${south},${west},${north},${east});\n);\n(._;>;);\nout body;`;
  let lastErr = null;
  for (const url of OVERPASS_ENDPOINTS) {
    try {
      console.log(`Fetching OSM roads from ${url}...`);
      const headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
      if (!url.includes('maps.mail.ru')) {
        headers['User-Agent'] = 'DSDeliveryOfflineMap/1.0 (https://sultonxoja.uz)';
      }
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: `data=${encodeURIComponent(query)}`,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
      const text = await res.text();
      if (!text.trim().startsWith('{')) throw new Error(`Non-JSON response: ${text.slice(0, 120)}`);
      const json = JSON.parse(text);
      if (json.error) throw new Error(`Overpass error: ${json.error}`);
      if (!Array.isArray(json.elements)) throw new Error('Invalid Overpass JSON (missing elements)');
      return json;
    } catch (err) {
      lastErr = err;
      console.warn(`Failed ${url}: ${err.message}`);
    }
  }
  throw lastErr ?? new Error('Overpass fetch failed');
}

function buildGraph(osm, simplifyTolM = 4) {
  const osmNodes = new Map();
  const ways = [];
  for (const el of osm.elements) {
    if (el.type === 'node' && typeof el.lat === 'number' && typeof el.lon === 'number') {
      osmNodes.set(el.id, { id: el.id, lat: el.lat, lon: el.lon });
    } else if (el.type === 'way' && Array.isArray(el.nodes) && el.nodes.length >= 2 && el.tags?.highway) {
      const flags = wayBaseFlags(el.tags.highway, el.tags);
      if (flags !== 0) ways.push({ id: el.id, nodes: el.nodes, tags: el.tags, flags });
    }
  }

  // Count how many ways reference each OSM node so intersections & endpoints are never simplified away.
  const wayRefCount = new Map();
  for (const w of ways) {
    for (let i = 0; i < w.nodes.length; i++) {
      const nid = w.nodes[i];
      const extra = i === 0 || i === w.nodes.length - 1 ? 2 : 1;
      wayRefCount.set(nid, (wayRefCount.get(nid) ?? 0) + extra);
    }
  }

  const nodeIdxByOsm = new Map();
  const nodesFlat = [];
  const edgesFlat = [];

  function ensureNode(osmNode) {
    let idx = nodeIdxByOsm.get(osmNode.id);
    if (idx !== undefined) return idx;
    idx = nodesFlat.length / 2;
    nodeIdxByOsm.set(osmNode.id, idx);
    nodesFlat.push(round5(osmNode.lat), round5(osmNode.lon));
    return idx;
  }

  function addDirected(u, v, distM, flags) {
    if (u === v || flags === 0) return;
    edgesFlat.push(u, v, Math.max(1, Math.round(distM)), flags);
  }

  for (const w of ways) {
    // Split way at junction nodes so each sub-chain can be Douglas-Peucker simplified safely.
    const rawPts = [];
    for (const nid of w.nodes) {
      const n = osmNodes.get(nid);
      if (n) rawPts.push(n);
    }
    if (rawPts.length < 2) continue;

    let segStart = 0;
    const simplifiedPts = [];
    for (let i = 1; i < rawPts.length; i++) {
      const isJunction = i === rawPts.length - 1 || (wayRefCount.get(rawPts[i].id) ?? 0) > 1;
      if (isJunction) {
        const sub = simplifyChain(rawPts.slice(segStart, i + 1), simplifyTolM);
        if (simplifiedPts.length === 0) simplifiedPts.push(...sub);
        else simplifiedPts.push(...sub.slice(1));
        segStart = i;
      }
    }

    const onewayVal = String(w.tags.oneway ?? '').toLowerCase();
    const isRoundabout = w.tags.junction === 'roundabout' || w.tags.junction === 'circular';
    const onewayForward = onewayVal === 'yes' || onewayVal === '1' || onewayVal === 'true' || isRoundabout;
    const onewayReverse = onewayVal === '-1';
    const footOnlyFlags = (w.flags & FLAG_FOOT) !== 0 ? (w.flags & ~7) | FLAG_FOOT : 0;

    for (let i = 0; i < simplifiedPts.length - 1; i++) {
      const a = simplifiedPts[i];
      const b = simplifiedPts[i + 1];
      const u = ensureNode(a);
      const v = ensureNode(b);
      const distM = haversineMeters(a.lat, a.lon, b.lat, b.lon);

      if (onewayForward) {
        addDirected(u, v, distM, w.flags);
        addDirected(v, u, distM, footOnlyFlags);
      } else if (onewayReverse) {
        addDirected(v, u, distM, w.flags);
        addDirected(u, v, distM, footOnlyFlags);
      } else {
        addDirected(u, v, distM, w.flags);
        addDirected(v, u, distM, w.flags);
      }
    }
  }

  return { v: 1, bbox: BBOX, nodes: nodesFlat, edges: edgesFlat };
}

function largestComponentPct(graph) {
  const n = graph.nodes.length / 2;
  if (n === 0) return 0;
  const adj = Array.from({ length: n }, () => []);
  for (let i = 0; i < graph.edges.length; i += 4) {
    const u = graph.edges[i];
    const v = graph.edges[i + 1];
    adj[u].push(v);
    adj[v].push(u);
  }
  const seen = new Uint8Array(n);
  let best = 0;
  for (let i = 0; i < n; i++) {
    if (seen[i]) continue;
    let count = 0;
    const q = [i];
    seen[i] = 1;
    while (q.length > 0) {
      const cur = q.pop();
      count++;
      for (const nxt of adj[cur]) {
        if (!seen[nxt]) {
          seen[nxt] = 1;
          q.push(nxt);
        }
      }
    }
    if (count > best) best = count;
  }
  return Math.round((best / n) * 1000) / 10;
}

async function main() {
  const inputFlag = process.argv.indexOf('--input');
  let osm;
  if (inputFlag !== -1 && process.argv[inputFlag + 1]) {
    const p = resolve(process.cwd(), process.argv[inputFlag + 1]);
    osm = JSON.parse(readFileSync(p, 'utf8'));
  } else {
    osm = await fetchOverpass();
  }

  let graph = buildGraph(osm, 4);
  let jsonStr = JSON.stringify(graph);
  if (Buffer.byteLength(jsonStr, 'utf8') > 1_500_000) {
    graph = buildGraph(osm, 8);
    jsonStr = JSON.stringify(graph);
  }

  mkdirSync(dirname(OUT_FILE), { recursive: true });
  writeFileSync(OUT_FILE, jsonStr, 'utf8');

  const nodeCount = graph.nodes.length / 2;
  const edgeCount = graph.edges.length / 4;
  const sizeKb = Math.round(Buffer.byteLength(jsonStr, 'utf8') / 1024);
  const compPct = largestComponentPct(graph);
  console.log(`Saved ${OUT_FILE}`);
  console.log(`Nodes: ${nodeCount}, Directed edges: ${edgeCount}, Size: ${sizeKb} KB, Largest component: ${compPct}%`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
