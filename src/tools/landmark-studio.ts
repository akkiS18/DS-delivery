import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DUPLICATE_RADIUS_METERS,
  KIND_LABELS,
  MAX_LANDMARKS,
  TOWN_CENTER,
  parseLandmarkFile,
  validateLandmarkItem,
  type BulkLandmarkInput,
} from '../modules/landmarks/bulk.js';
import { AREA, KINDS, NOTE_RADIUS_METERS, distanceMeters } from '../modules/landmarks/geo.js';
import { buildOverpassQuery, parseOverpassResponse, type OsmCandidate } from '../modules/landmarks/osm.js';

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const OSM_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const ALLOWED_MAPLIBRE_FILES: Record<string, string> = {
  'maplibre-gl.mjs': 'text/javascript; charset=utf-8',
  'maplibre-gl-worker.mjs': 'text/javascript; charset=utf-8',
  'maplibre-gl-shared.mjs': 'text/javascript; charset=utf-8',
  'maplibre-gl.css': 'text/css; charset=utf-8',
};

function defaultHtmlPath(): string {
  const adjacent = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'landmark-studio.html');
  if (existsSync(adjacent)) return adjacent;
  return path.resolve(process.cwd(), 'src/tools/landmark-studio.html');
}

function defaultMaplibreDir(): string {
  return path.resolve(process.cwd(), 'apps/customer-miniapp/node_modules/maplibre-gl/dist');
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function sendText(res: ServerResponse, status: number, contentType: string, body: string | Buffer): void {
  res.writeHead(status, {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

async function readBody(req: IncomingMessage, maxBytes: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;
    req.on('data', (chunk: Buffer) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        settled = true;
        reject(new Error('BODY_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!settled) {
        settled = true;
        resolve(Buffer.concat(chunks).toString('utf8'));
      }
    });
    req.on('error', err => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });
}

async function writeFileAtomic(filePath: string, content: string): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmpPath, content, 'utf8');
  try {
    await rename(tmpPath, filePath);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'EPERM' || code === 'EBUSY' || code === 'EEXIST') {
      await writeFile(filePath, content, 'utf8');
      await unlink(tmpPath).catch(() => {});
      return;
    }
    await unlink(tmpPath).catch(() => {});
    throw err;
  }
}

async function defaultFetchOverpass(query: string): Promise<unknown> {
  let lastErr: unknown;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'User-Agent': 'DS-Delivery-Paxtachi-Studio/1.0',
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: AbortSignal.timeout(25_000),
      });
      if (!res.ok) {
        lastErr = new Error(`OVERPASS_HTTP_${res.status}`);
        continue;
      }
      return await res.json();
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr ?? new Error('OVERPASS_FAILED');
}

interface OsmCacheFile {
  fetchedAt: string;
  pois: OsmCandidate[];
}

async function readOsmCache(cachePath: string): Promise<OsmCacheFile | null> {
  try {
    const raw = await readFile(cachePath, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof (parsed as { fetchedAt?: unknown }).fetchedAt === 'string' &&
      Array.isArray((parsed as { pois?: unknown }).pois)
    ) {
      return parsed as OsmCacheFile;
    }
    return null;
  } catch {
    return null;
  }
}

export interface StudioServerOptions {
  filePath: string;
  htmlPath?: string;
  maplibreDir?: string;
  osmCachePath?: string;
  fetchOverpass?: (query: string) => Promise<unknown>;
}

export function createStudioServer(opts: StudioServerOptions): http.Server {
  const filePath = path.resolve(opts.filePath);
  const htmlPath = path.resolve(opts.htmlPath ?? defaultHtmlPath());
  const maplibreDir = path.resolve(opts.maplibreDir ?? defaultMaplibreDir());
  const osmCachePath = path.resolve(opts.osmCachePath ?? path.join(path.dirname(filePath), '.osm-paxtachi-cache.json'));
  const fetchOverpass = opts.fetchOverpass ?? defaultFetchOverpass;

  return http.createServer(async (req, res) => {
    try {
      const method = req.method ?? 'GET';
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const pathname = url.pathname;

      if (method === 'GET' && pathname === '/') {
        const html = await readFile(htmlPath, 'utf8');
        sendText(res, 200, 'text/html; charset=utf-8', html);
        return;
      }

      if (method === 'GET' && pathname.startsWith('/vendor/maplibre-gl/')) {
        const rawRel = pathname.slice('/vendor/maplibre-gl/'.length);
        let fileName: string;
        try {
          fileName = decodeURIComponent(rawRel);
        } catch {
          sendText(res, 404, 'text/plain; charset=utf-8', 'Not found');
          return;
        }
        const contentType = ALLOWED_MAPLIBRE_FILES[fileName];
        if (!contentType || fileName.includes('/') || fileName.includes('\\')) {
          sendText(res, 404, 'text/plain; charset=utf-8', 'Not found');
          return;
        }
        const fullPath = path.resolve(maplibreDir, fileName);
        if (!fullPath.startsWith(maplibreDir + path.sep)) {
          sendText(res, 404, 'text/plain; charset=utf-8', 'Not found');
          return;
        }
        try {
          const data = await readFile(fullPath);
          sendText(res, 200, contentType, data);
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
            sendText(res, 404, 'text/plain; charset=utf-8', 'Not found');
            return;
          }
          throw err;
        }
        return;
      }

      if (method === 'GET' && pathname === '/api/config') {
        sendJson(res, 200, {
          filePath,
          area: AREA,
          center: TOWN_CENTER,
          kinds: KINDS,
          kindLabels: KIND_LABELS,
          maxLandmarks: MAX_LANDMARKS,
          duplicateRadiusMeters: DUPLICATE_RADIUS_METERS,
          noteRadiusMeters: NOTE_RADIUS_METERS,
        });
        return;
      }

      if (method === 'GET' && pathname === '/api/osm-pois') {
        const refresh = url.searchParams.get('refresh') === '1';
        const cached = await readOsmCache(osmCachePath);
        const cacheTime = cached ? Date.parse(cached.fetchedAt) : NaN;
        const cacheFresh = Boolean(cached && Number.isFinite(cacheTime) && Date.now() - cacheTime < OSM_CACHE_TTL_MS);

        if (cached && cacheFresh && !refresh) {
          sendJson(res, 200, { ok: true, source: 'cache', fetchedAt: cached.fetchedAt, pois: cached.pois });
          return;
        }

        try {
          const rawOverpass = await fetchOverpass(buildOverpassQuery(AREA));
          const pois = parseOverpassResponse(rawOverpass);
          const fetchedAt = new Date().toISOString();
          await writeFileAtomic(osmCachePath, JSON.stringify({ fetchedAt, pois }, null, 2) + '\n');
          sendJson(res, 200, { ok: true, source: 'live', fetchedAt, pois });
        } catch (err) {
          console.warn('[landmark-studio] OSM Overpass xatolik:', err instanceof Error ? err.message : err);
          if (cached) {
            sendJson(res, 200, {
              ok: true,
              source: 'cache',
              stale: true,
              fetchedAt: cached.fetchedAt,
              pois: cached.pois,
            });
            return;
          }
          sendJson(res, 502, {
            error: 'OSM_UNAVAILABLE',
            message: 'OpenStreetMap (Overpass) javob bermadi. Birozdan so‘ng qayta urining.',
          });
        }
        return;
      }

      if (method === 'GET' && pathname === '/api/landmarks') {
        try {
          const raw = await readFile(filePath, 'utf8');
          const parsed = parseLandmarkFile(raw);
          sendJson(res, 200, {
            filePath,
            exists: true,
            landmarks: parsed.items,
            errors: parsed.errors,
            duplicatesInFile: parsed.duplicatesInFile,
          });
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
            sendJson(res, 200, { filePath, exists: false, landmarks: [], errors: [], duplicatesInFile: [] });
            return;
          }
          throw err;
        }
        return;
      }

      if (method === 'PUT' && pathname === '/api/landmarks') {
        let bodyRaw: string;
        try {
          bodyRaw = await readBody(req, MAX_BODY_BYTES);
        } catch (err) {
          if (err instanceof Error && err.message === 'BODY_TOO_LARGE') {
            sendJson(res, 413, { error: 'PAYLOAD_TOO_LARGE', details: [] });
            return;
          }
          throw err;
        }

        let parsedBody: unknown;
        try {
          parsedBody = JSON.parse(bodyRaw);
        } catch {
          sendJson(res, 400, { error: 'JSON_INVALID', details: [] });
          return;
        }

        const list =
          parsedBody && typeof parsedBody === 'object' && Array.isArray((parsedBody as { landmarks?: unknown }).landmarks)
            ? (parsedBody as { landmarks: unknown[] }).landmarks
            : null;
        if (!list) {
          sendJson(res, 400, { error: 'BODY_INVALID', details: ['landmarks massivi kerak'] });
          return;
        }
        if (list.length > MAX_LANDMARKS) {
          sendJson(res, 400, { error: 'LANDMARK_LIMIT', details: [`Maksimal limit: ${MAX_LANDMARKS}`] });
          return;
        }

        const landmarks: BulkLandmarkInput[] = [];
        const details: Array<{ index: number; reason: string }> = [];

        for (let i = 0; i < list.length; i++) {
          const entry = list[i];
          if (!entry || typeof entry !== 'object') {
            details.push({ index: i, reason: 'ROW_INVALID' });
            continue;
          }
          const r = entry as Record<string, unknown>;
          const v = validateLandmarkItem({ name: r.name, kind: r.kind, lat: r.lat, lng: r.lng });
          if (!v.ok) {
            details.push({ index: i, reason: v.reason });
            continue;
          }
          const dup = landmarks.some(
            existing =>
              existing.name.toLowerCase() === v.item.name.toLowerCase() &&
              distanceMeters(existing, v.item) <= DUPLICATE_RADIUS_METERS,
          );
          if (dup) {
            details.push({ index: i, reason: 'LANDMARK_EXISTS' });
            continue;
          }
          landmarks.push(v.item);
        }

        if (details.length > 0) {
          sendJson(res, 400, { error: 'VALIDATION_FAILED', details });
          return;
        }

        const updatedAt = new Date().toISOString();
        const out = JSON.stringify({ version: 1, updatedAt, landmarks }, null, 2) + '\n';
        await writeFileAtomic(filePath, out);
        sendJson(res, 200, { ok: true, count: landmarks.length, updatedAt });
        return;
      }

      sendJson(res, 404, { error: 'NOT_FOUND' });
    } catch (err) {
      console.error('[landmark-studio] request error:', err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: 'INTERNAL_ERROR' });
      } else {
        res.end();
      }
    }
  });
}

function parseCliArgs(argv: string[]): { filePath: string; port: number } {
  let filePath = 'data/paxtachi-landmarks.json';
  let port = 4190;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--file' && argv[i + 1]) {
      filePath = argv[++i]!;
    } else if (a?.startsWith('--file=')) {
      filePath = a.slice('--file='.length);
    } else if (a === '--port' && argv[i + 1]) {
      const p = Number(argv[++i]);
      if (Number.isInteger(p) && p > 0 && p <= 65535) port = p;
    } else if (a?.startsWith('--port=')) {
      const p = Number(a.slice('--port='.length));
      if (Number.isInteger(p) && p > 0 && p <= 65535) port = p;
    }
  }
  return { filePath: path.resolve(process.cwd(), filePath), port };
}

async function listenWithRetry(server: http.Server, startPort: number): Promise<number> {
  for (let offset = 0; offset <= 10; offset++) {
    const port = startPort + offset;
    try {
      await new Promise<void>((resolve, reject) => {
        const onError = (err: NodeJS.ErrnoException) => {
          server.off('listening', onListening);
          reject(err);
        };
        const onListening = () => {
          server.off('error', onError);
          resolve();
        };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(port, '127.0.0.1');
      });
      return port;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EADDRINUSE' && offset < 10) {
        continue;
      }
      throw err;
    }
  }
  throw new Error('NO_FREE_PORT');
}

const isCli = Boolean(process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url));
if (isCli) {
  const { filePath, port } = parseCliArgs(process.argv.slice(2));
  const server = createStudioServer({ filePath });
  listenWithRetry(server, port)
    .then(actualPort => {
      console.log('');
      console.log(`Paxtachi Xarita Studiyasi ishga tushdi: http://127.0.0.1:${actualPort}`);
      console.log(`Fayl: ${filePath}`);
      console.log('Brauzerda yuqoridagi manzilni oching. To‘xtatish uchun Ctrl+C bosing.');
      console.log('');
    })
    .catch(err => {
      console.error('[landmark-studio] ishga tushmadi:', err instanceof Error ? err.message : err);
      process.exitCode = 1;
    });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
