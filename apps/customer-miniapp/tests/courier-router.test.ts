import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  estimateEtaMinutes,
  haversineMeters,
  pointToPolylineDistanceM,
  remainingRouteDistanceM,
  RoadIndex,
  type RoadGraph,
} from '../src/courier-route/router';

// Synthetic test graph around Ziyovuddin (~40.03, 65.67):
// 0 (west) --- 1 (corner) --- 2 (north)
//              |
//              3 (east-south)
function makeMiniGraph(): RoadGraph {
  const nodes = [
    40.030, 65.660, // 0
    40.030, 65.670, // 1
    40.035, 65.670, // 2
    40.025, 65.675, // 3
    40.045, 65.690, // 4 (disconnected island)
    40.046, 65.691, // 5 (disconnected island)
  ];
  const d01 = Math.round(haversineMeters({ lat: nodes[0]!, lng: nodes[1]! }, { lat: nodes[2]!, lng: nodes[3]! }));
  const d12 = Math.round(haversineMeters({ lat: nodes[2]!, lng: nodes[3]! }, { lat: nodes[4]!, lng: nodes[5]! }));
  const d13 = Math.round(haversineMeters({ lat: nodes[2]!, lng: nodes[3]! }, { lat: nodes[6]!, lng: nodes[7]! }));
  const d45 = Math.round(haversineMeters({ lat: nodes[8]!, lng: nodes[9]! }, { lat: nodes[10]!, lng: nodes[11]! }));
  // Tier 0 motor+bike+foot = (0 << 3) | 7 = 7; foot-only = 4
  const edges = [
    0, 1, d01, 7,
    1, 0, d01, 7,
    1, 2, d12, 7, // oneway for motor/bike: 1 -> 2 only; 2 -> 1 is foot-only
    2, 1, d12, 4,
    1, 3, d13, 7,
    3, 1, d13, 7,
    4, 5, d45, 7,
    5, 4, d45, 7,
  ];
  return { v: 1, bbox: [65.14, 39.69, 65.85, 40.19], nodes, edges };
}

describe('RoadIndex offline A* router', () => {
  it('routes along street corners rather than cutting straight across', () => {
    const idx = new RoadIndex(makeMiniGraph());
    const r = idx.route({ lat: 40.030, lng: 65.661 }, { lat: 40.0345, lng: 65.670 }, 'CAR');
    expect(r.fallbackStraight).toBe(false);
    expect(r.coords.length).toBeGreaterThanOrEqual(3);
    // Must pass near corner node 1 (65.670, 40.030)
    const hasCorner = r.coords.some(([lng, lat]) => Math.abs(lng - 65.670) < 0.0005 && Math.abs(lat - 40.030) < 0.0005);
    expect(hasCorner).toBe(true);
    expect(r.distanceM).toBeGreaterThan(1000);
    expect(r.etaMin).toBeGreaterThanOrEqual(1);
  });

  it('respects oneway for CAR while allowing FOOT against oneway', () => {
    const idx = new RoadIndex(makeMiniGraph());
    // 2 -> 1 is foot-only; CAR cannot go from node 2 to node 0!
    const car = idx.route({ lat: 40.0348, lng: 65.670 }, { lat: 40.030, lng: 65.661 }, 'CAR');
    expect(car.fallbackStraight).toBe(true);

    const foot = idx.route({ lat: 40.0348, lng: 65.670 }, { lat: 40.030, lng: 65.661 }, 'FOOT');
    expect(foot.fallbackStraight).toBe(false);
    expect(foot.coords.length).toBeGreaterThanOrEqual(3);
  });

  it('projects onto the middle of a long segment without snapping all the way to endpoints', () => {
    const idx = new RoadIndex(makeMiniGraph());
    // Both points lie near the middle of the ~850 m segment 0-1
    const r = idx.route({ lat: 40.030, lng: 65.663 }, { lat: 40.030, lng: 65.667 }, 'MOTO');
    expect(r.fallbackStraight).toBe(false);
    expect(r.coords).toHaveLength(2);
    expect(r.distanceM).toBeGreaterThan(250);
    expect(r.distanceM).toBeLessThan(450);
  });

  it('emits lastMileEnd dashed connector when destination is > 20 m off-road', () => {
    const idx = new RoadIndex(makeMiniGraph());
    const r = idx.route({ lat: 40.030, lng: 65.662 }, { lat: 40.031, lng: 65.666 }, 'MOTO');
    expect(r.fallbackStraight).toBe(false);
    expect(r.lastMileEnd).toBeDefined();
    expect(r.lastMileStart).toBeUndefined();
  });

  it('falls back to straight line for disconnected islands or out-of-bounds points', () => {
    const idx = new RoadIndex(makeMiniGraph());
    const r = idx.route({ lat: 40.030, lng: 65.662 }, { lat: 40.0455, lng: 65.6905 }, 'CAR');
    expect(r.fallbackStraight).toBe(true);
    expect(r.coords).toHaveLength(2);

    const far = idx.route({ lat: 41.3, lng: 69.2 }, { lat: 41.31, lng: 69.21 }, 'CAR');
    expect(far.fallbackStraight).toBe(true);
  });

  it('measures off-route distance (> 45 m) and remaining route distance accurately', () => {
    const line: [number, number][] = [
      [65.660, 40.030],
      [65.670, 40.030],
    ];
    expect(pointToPolylineDistanceM({ lat: 40.0301, lng: 65.665 }, line)).toBeLessThan(20);
    expect(pointToPolylineDistanceM({ lat: 40.0306, lng: 65.665 }, line)).toBeGreaterThan(45);

    const rem = remainingRouteDistanceM({ lat: 40.030, lng: 65.665 }, line);
    expect(rem).toBeGreaterThan(350);
    expect(rem).toBeLessThan(500);
    expect(estimateEtaMinutes(1200, 'CAR')).toBe(2);
  });

  it('routes cleanly on the generated Paxtachi road graph within 50 ms', () => {
    const file = resolve(__dirname, '../public/map/paxtachi-roads.json');
    if (!existsSync(file)) return;
    const graph = JSON.parse(readFileSync(file, 'utf8')) as RoadGraph;
    expect(graph.v).toBe(1);
    expect(graph.nodes.length).toBeGreaterThan(1000);

    const idx = new RoadIndex(graph);
    const t0 = performance.now();
    // Two points in Ziyovuddin center
    const r = idx.route({ lat: 40.0304, lng: 65.6672 }, { lat: 40.0245, lng: 65.6565 }, 'MOTO');
    const ms = performance.now() - t0;
    expect(r.fallbackStraight).toBe(false);
    expect(r.coords.length).toBeGreaterThan(2);
    expect(r.distanceM).toBeGreaterThan(500);
    expect(ms).toBeLessThan(50);
  });
});
