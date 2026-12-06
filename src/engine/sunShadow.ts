import * as SunCalcNamespace from 'suncalc';
import type {
  BuildingRecord,
  GraphEdge,
  SidewalkEdgeShadow,
  SolarState,
  WalkMode,
} from '../types';

type SunCalcApi = typeof SunCalcNamespace;
const SunCalc: SunCalcApi =
  typeof SunCalcNamespace.getPosition === 'function'
    ? SunCalcNamespace
    : ((SunCalcNamespace as unknown as { default?: SunCalcApi }).default ?? SunCalcNamespace);

const SHANGHAI_LAT = 31.2380;
const SHANGHAI_LON = 121.4855;
const M_PER_LAT = 111320;
const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;
const CELL_SIZE = 50;
const INV_CELL_SIZE = 1 / CELL_SIZE;
const SIDEWALK_OFFSET_M = 5.0;
const MAX_SHADOW_LEN_M = 95.0;
const SHANGHAI_OFFSET_MS = 8 * 3600_000;

export interface ShadowField {
  solar: SolarState;
  shadowGeoJson: GeoJSON.FeatureCollection;
  edgeShadows: SidewalkEdgeShadow[];
  computeMs: number;
}

// Module-level cache for daily sunrise/sunset minutes in Asia/Shanghai (UTC+8)
const sunTimesCache = new Map<string, { sunriseMin: number; sunsetMin: number }>();

// Reusable scratch buffers for Andrew's Monotone Chain convex hull (zero inner-loop allocations)
const MAX_SCRATCH_PTS = 512;
const scratchX = new Float64Array(MAX_SCRATCH_PTS);
const scratchY = new Float64Array(MAX_SCRATCH_PTS);
const scratchOrder = new Int32Array(MAX_SCRATCH_PTS);
const scratchHull = new Int32Array(MAX_SCRATCH_PTS * 2);

function toShanghaiMinutes(d: Date, fallback: number): number {
  const ms = d.getTime();
  if (!Number.isFinite(ms)) return fallback;
  const shifted = new Date(ms + SHANGHAI_OFFSET_MS);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}

function getDailySunTimes(dateStr: string): { sunriseMin: number; sunsetMin: number } {
  const cached = sunTimesCache.get(dateStr);
  if (cached) return cached;

  // Evaluate at Shanghai local noon (+08:00) so Julian cycle always lands on the exact calendar date
  const noonDate = new Date(`${dateStr}T12:00:00+08:00`);
  const times = SunCalc.getTimes(noonDate, SHANGHAI_LAT, SHANGHAI_LON);
  const result = {
    sunriseMin: toShanghaiMinutes(times.sunrise, 360),
    sunsetMin: toShanghaiMinutes(times.sunset, 1080),
  };
  sunTimesCache.set(dateStr, result);
  return result;
}

/**
 * Computes exact Shanghai (UTC+8) solar geometry regardless of client/server machine timezone.
 */
export function computeSolarState(dateStr: string, minutesOfDay: number): SolarState {
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : '2026-07-15';
  const clampedMin = Math.max(0, Math.min(1439, Math.round(minutesOfDay)));
  const hh = String(Math.floor(clampedMin / 60)).padStart(2, '0');
  const mm = String(clampedMin % 60).padStart(2, '0');

  const instant = new Date(`${safeDate}T${hh}:${mm}:00+08:00`);
  const pos = SunCalc.getPosition(instant, SHANGHAI_LAT, SHANGHAI_LON);
  const { sunriseMin, sunsetMin } = getDailySunTimes(safeDate);

  const altitudeDeg = pos.altitude * RAD_TO_DEG;
  // SunCalc azimuth: 0 = South, +PI/2 = West, -PI/2 = East -> convert to clockwise from North
  const azFromNorthRad = pos.azimuth + Math.PI;
  const azimuthDeg = (((azFromNorthRad * RAD_TO_DEG) % 360) + 360) % 360;

  // Sun direction unit vector in local ENU (+X = East, +Y = North)
  const sx = Math.sin(azFromNorthRad);
  const sy = Math.cos(azFromNorthRad);

  // Shadow casts directly opposite the sun
  const sunVecX = -sx;
  const sunVecY = -sy;

  const isDaylight = altitudeDeg > 3;
  const isGoldenHour = isDaylight && altitudeDeg <= 18;

  return {
    dateStr: safeDate,
    minutesOfDay: clampedMin,
    altitudeDeg: Math.round(altitudeDeg * 100) / 100,
    azimuthDeg: Math.round(azimuthDeg * 10) / 10,
    isDaylight,
    isGoldenHour,
    sunriseMin,
    sunsetMin,
    sunVecX,
    sunVecY,
  };
}

/**
 * Packs 2D spatial grid cell coordinates into a single positive 30-bit SMI integer key.
 */
function cellKey(cx: number, cy: number): number {
  return ((cx + 16384) << 15) | (cy + 16384);
}

/**
 * Computes 2D convex hull of `count` points stored in scratchX/scratchY using Andrew's Monotone Chain.
 * Writes ordered vertex indices into `scratchHull[0 .. hullLen - 1]` and returns `hullLen`.
 */
function computeConvexHullCount(count: number): number {
  for (let i = 0; i < count; i++) {
    scratchOrder[i] = i;
  }

  // Insertion sort is faster than Array.prototype.sort for typical building rings (8..48 points)
  for (let i = 1; i < count; i++) {
    const idx = scratchOrder[i];
    const vx = scratchX[idx];
    const vy = scratchY[idx];
    let j = i - 1;
    while (j >= 0) {
      const prev = scratchOrder[j];
      const px = scratchX[prev];
      if (px > vx || (px === vx && scratchY[prev] > vy)) {
        scratchOrder[j + 1] = prev;
        j--;
      } else {
        break;
      }
    }
    scratchOrder[j + 1] = idx;
  }

  let k = 0;
  // Lower hull
  for (let i = 0; i < count; i++) {
    const p = scratchOrder[i];
    const px = scratchX[p];
    const py = scratchY[p];
    while (k >= 2) {
      const o = scratchHull[k - 2];
      const a = scratchHull[k - 1];
      const cross =
        (scratchX[a] - scratchX[o]) * (py - scratchY[o]) -
        (scratchY[a] - scratchY[o]) * (px - scratchX[o]);
      if (cross <= 1e-6) {
        k--;
      } else {
        break;
      }
    }
    scratchHull[k++] = p;
  }

  // Upper hull
  const lowerLen = k + 1;
  for (let i = count - 2; i >= 0; i--) {
    const p = scratchOrder[i];
    const px = scratchX[p];
    const py = scratchY[p];
    while (k >= lowerLen) {
      const o = scratchHull[k - 2];
      const a = scratchHull[k - 1];
      const cross =
        (scratchX[a] - scratchX[o]) * (py - scratchY[o]) -
        (scratchY[a] - scratchY[o]) * (px - scratchX[o]);
      if (cross <= 1e-6) {
        k--;
      } else {
        break;
      }
    }
    scratchHull[k++] = p;
  }

  return k > 1 ? k - 1 : k;
}

/**
 * Ray-casting point-in-polygon check against an interleaved Float32Array [x0, y0, x1, y1, ...].
 */
function pointInPolyFlat(px: number, py: number, coords: Float32Array, vertexCount: number): boolean {
  let inside = false;
  let j = (vertexCount - 1) * 2;
  for (let i = 0; i < vertexCount * 2; i += 2) {
    const xi = coords[i];
    const yi = coords[i + 1];
    const xj = coords[j];
    const yj = coords[j + 1];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
    j = i;
  }
  return inside;
}

/**
 * Real-time solar shadow projection & dual-sidewalk (±5m) shadow sampling over local ENU meters.
 * Uses Andrew's Monotone Chain convex hull + 50m × 50m spatial hash grid for sub-15ms updates.
 */
export function computeShadowField(
  buildings: BuildingRecord[],
  edges: GraphEdge[],
  origin: { lon: number; lat: number },
  dateStr: string,
  minutesOfDay: number,
  mode: WalkMode
): ShadowField {
  const t0 = performance.now();
  const solar = computeSolarState(dateStr, minutesOfDay);

  let maxEdgeId = edges.length - 1;
  for (let i = 0; i < edges.length; i++) {
    const eid = edges[i].id;
    if (eid > maxEdgeId) maxEdgeId = eid;
  }
  const edgeShadows = new Array<SidewalkEdgeShadow>(maxEdgeId + 1);

  if (!solar.isDaylight) {
    const zeroShadow: SidewalkEdgeShadow = {
      leftShadow: 0,
      rightShadow: 0,
      bestShadow: 0,
      bestSide: 'center',
    };
    for (let i = 0; i < edges.length; i++) {
      edgeShadows[edges[i].id] = zeroShadow;
    }
    return {
      solar,
      shadowGeoJson: { type: 'FeatureCollection', features: [] },
      edgeShadows,
      computeMs: Math.round((performance.now() - t0) * 100) / 100,
    };
  }

  const mPerLon = M_PER_LAT * Math.cos(origin.lat * DEG_TO_RAD);
  const invMPerLon = 1 / mPerLon;
  const invMPerLat = 1 / M_PER_LAT;
  const originLon = origin.lon;
  const originLat = origin.lat;

  const tanAlt = Math.tan(solar.altitudeDeg * DEG_TO_RAD);
  const invTanAlt = 1 / Math.max(0.0524, tanAlt);
  const svx = solar.sunVecX;
  const svy = solar.sunVecY;

  const buildingCount = buildings.length;
  const polyCoordsList: Float32Array[] = new Array(buildingCount);
  const polyVertexCounts = new Int32Array(buildingCount);
  const polyBboxes = new Float32Array(buildingCount * 4);
  const features: GeoJSON.Feature<GeoJSON.Polygon>[] = [];
  const grid = new Map<number, number[]>();

  let polyCount = 0;

  for (let bi = 0; bi < buildingCount; bi++) {
    const b = buildings[bi];
    const ring = b.ringMeters;
    let ringLen = ring.length;
    if (ringLen < 3) continue;

    // Exclude duplicate closing vertex if closed
    if (
      ringLen > 3 &&
      ring[0][0] === ring[ringLen - 1][0] &&
      ring[0][1] === ring[ringLen - 1][1]
    ) {
      ringLen--;
    }

    // Clamp overly dense footprints gracefully within scratch capacity
    const maxRingVerts = MAX_SCRATCH_PTS >> 1;
    const stride = ringLen > maxRingVerts ? Math.ceil(ringLen / maxRingVerts) : 1;

    const rawShadowLen = b.heightM * invTanAlt;
    const shadowLen = rawShadowLen < MAX_SHADOW_LEN_M ? rawShadowLen : MAX_SHADOW_LEN_M;
    const dx = svx * shadowLen;
    const dy = svy * shadowLen;

    let ptCount = 0;
    for (let i = 0; i < ringLen; i += stride) {
      const rx = ring[i][0];
      const ry = ring[i][1];
      scratchX[ptCount] = rx;
      scratchY[ptCount] = ry;
      ptCount++;
      scratchX[ptCount] = rx + dx;
      scratchY[ptCount] = ry + dy;
      ptCount++;
    }

    if (ptCount < 3) continue;
    const hullLen = computeConvexHullCount(ptCount);
    if (hullLen < 3) continue;

    const coordsFlat = new Float32Array(hullLen * 2);
    const geoRing: [number, number][] = new Array(hullLen + 1);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (let h = 0; h < hullLen; h++) {
      const idx = scratchHull[h];
      const hx = scratchX[idx];
      const hy = scratchY[idx];
      coordsFlat[h * 2] = hx;
      coordsFlat[h * 2 + 1] = hy;

      if (hx < minX) minX = hx;
      if (hy < minY) minY = hy;
      if (hx > maxX) maxX = hx;
      if (hy > maxY) maxY = hy;

      geoRing[h] = [
        originLon + hx * invMPerLon,
        originLat + hy * invMPerLat,
      ];
    }
    geoRing[hullLen] = geoRing[0];

    const pid = polyCount++;
    polyCoordsList[pid] = coordsFlat;
    polyVertexCounts[pid] = hullLen;
    const bOffset = pid * 4;
    polyBboxes[bOffset] = minX;
    polyBboxes[bOffset + 1] = minY;
    polyBboxes[bOffset + 2] = maxX;
    polyBboxes[bOffset + 3] = maxY;

    // Register shadow polygon bbox into 50m × 50m spatial hash grid
    const cMinX = Math.floor(minX * INV_CELL_SIZE);
    const cMaxX = Math.floor(maxX * INV_CELL_SIZE);
    const cMinY = Math.floor(minY * INV_CELL_SIZE);
    const cMaxY = Math.floor(maxY * INV_CELL_SIZE);
    for (let cx = cMinX; cx <= cMaxX; cx++) {
      for (let cy = cMinY; cy <= cMaxY; cy++) {
        const key = cellKey(cx, cy);
        const bucket = grid.get(key);
        if (bucket) {
          bucket.push(pid);
        } else {
          grid.set(key, [pid]);
        }
      }
    }

    features.push({
      type: 'Feature',
      properties: {
        id: b.id,
        heightM: b.heightM,
      },
      geometry: {
        type: 'Polygon',
        coordinates: [geoRing],
      },
    });
  }

  const isPointInShadow = (px: number, py: number): boolean => {
    const key = cellKey(Math.floor(px * INV_CELL_SIZE), Math.floor(py * INV_CELL_SIZE));
    const bucket = grid.get(key);
    if (!bucket) return false;
    const bLen = bucket.length;
    for (let k = 0; k < bLen; k++) {
      const pid = bucket[k];
      const off = pid * 4;
      if (
        px < polyBboxes[off] ||
        px > polyBboxes[off + 2] ||
        py < polyBboxes[off + 1] ||
        py > polyBboxes[off + 3]
      ) {
        continue;
      }
      if (pointInPolyFlat(px, py, polyCoordsList[pid], polyVertexCounts[pid])) {
        return true;
      }
    }
    return false;
  };

  const isShadeMode = mode === 'shade';
  const edgeCount = edges.length;

  for (let i = 0; i < edgeCount; i++) {
    const e = edges[i];
    const samples = e.samplesM;
    const sCount = samples.length;
    if (sCount === 0) {
      edgeShadows[e.id] = {
        leftShadow: 0,
        rightShadow: 0,
        bestShadow: 0,
        bestSide: 'center',
      };
      continue;
    }

    const ox = e.nx * SIDEWALK_OFFSET_M;
    const oy = e.ny * SIDEWALK_OFFSET_M;
    let leftHits = 0;
    let rightHits = 0;

    for (let s = 0; s < sCount; s++) {
      const sx = samples[s][0];
      const sy = samples[s][1];
      if (isPointInShadow(sx + ox, sy + oy)) leftHits++;
      if (isPointInShadow(sx - ox, sy - oy)) rightHits++;
    }

    const leftShadow = leftHits / sCount;
    const rightShadow = rightHits / sCount;
    const diff = leftShadow - rightShadow;

    let bestShadow: number;
    let bestSide: 'left' | 'right' | 'center';

    if (isShadeMode) {
      bestShadow = leftShadow >= rightShadow ? leftShadow : rightShadow;
      if (Math.abs(diff) < 0.05) {
        bestSide = 'center';
      } else {
        bestSide = diff > 0 ? 'left' : 'right';
      }
    } else {
      bestShadow = leftShadow <= rightShadow ? leftShadow : rightShadow;
      if (Math.abs(diff) < 0.05) {
        bestSide = 'center';
      } else {
        bestSide = diff < 0 ? 'left' : 'right';
      }
    }

    edgeShadows[e.id] = {
      leftShadow,
      rightShadow,
      bestShadow,
      bestSide,
    };
  }

  return {
    solar,
    shadowGeoJson: {
      type: 'FeatureCollection',
      features,
    },
    edgeShadows,
    computeMs: Math.round((performance.now() - t0) * 100) / 100,
  };
}
