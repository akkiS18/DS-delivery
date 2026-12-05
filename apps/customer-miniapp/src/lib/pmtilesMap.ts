import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { layers, namedFlavor } from '@protomaps/basemaps';
import { PMTiles, Protocol } from 'pmtiles';
import { MAP_FILE } from './mapConfig';
import { BufferSource, loadWholeFile } from './mapSource';
import { isAndroidApp } from './platform';

let protocol: Protocol | null = null;
const archiveCache = new Map<string, Promise<string>>();

export function pmtilesProtocol(): Protocol {
  if (!protocol) {
    maplibregl.setWorkerUrl(new URL(workerUrl, document.baseURI).href);
    protocol = new Protocol();
    maplibregl.addProtocol('pmtiles', protocol.tile);
  }
  return protocol;
}

export const isDarkTheme = (): boolean =>
  typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark';

/** Loads and registers paxtachi.pmtiles once per URL so switching to live tracking reuses the cached archive. */
export function loadPaxtachiArchive(mapFile = MAP_FILE): Promise<string> {
  const url = new URL(mapFile, document.baseURI).href;
  const hit = archiveCache.get(url);
  if (hit) return hit;
  const job = (async () => {
    const archive = isAndroidApp ? new PMTiles(new BufferSource(url, await loadWholeFile(url))) : new PMTiles(url);
    await archive.getHeader();
    pmtilesProtocol().add(archive);
    return url;
  })().catch(err => {
    archiveCache.delete(url);
    throw err;
  });
  archiveCache.set(url, job);
  return job;
}

/** Offline Protomaps vector street map, optionally with hidden Esri satellite raster layer. */
export function buildVectorStyle(key: string, dark: boolean, includeSatellite = false): maplibregl.StyleSpecification {
  const vectorLayers = layers('protomaps', namedFlavor(dark ? 'dark' : 'light'))
    .filter(l => l.type !== 'symbol') as unknown as maplibregl.StyleSpecification['layers'];
  const sources: maplibregl.StyleSpecification['sources'] = {
    protomaps: { type: 'vector', url: `pmtiles://${key}`, attribution: '© OpenStreetMap contributors' },
  };
  const allLayers = [...vectorLayers];
  if (includeSatellite) {
    sources.esri = {
      type: 'raster',
      tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
      tileSize: 256,
      maxzoom: 17,
      attribution: '© Esri, Maxar',
    };
    allLayers.push({ id: 'esri-sat', type: 'raster', source: 'esri', layout: { visibility: 'none' } });
  }
  return { version: 8, sources, layers: allLayers };
}
