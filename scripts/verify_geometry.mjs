import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import SunCalc from 'suncalc';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'public', 'data');
const DOCS_DIR = path.join(ROOT, 'docs');
fs.mkdirSync(DOCS_DIR, { recursive: true });

const SHANGHAI_LAT = 31.2398;
const SHANGHAI_LON = 121.4836;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const SIDEWALK_OFFSET_M = 5.0;
const MAX_SHADOW_LEN_M = 95.0;
const CELL_SIZE = 50;
const INV_CELL_SIZE = 1 / CELL_SIZE;

function cross2D(o, a, b) {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}

function convexHull(points) {
  const pts = [...points].sort((a, b) => (a[0] === b[0] ? a[1] - b[1] : a[0] - b[0]));
  if (pts.length <= 2) return pts;
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross2D(lower[lower.length - 2], lower[lower.length - 1], p) <= 1e-6) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross2D(upper[upper.length - 2], upper[upper.length - 1], p) <= 1e-6) {
      upper.pop();
    }
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

function pointInPoly(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function cellKey(cx, cy) {
  return `${cx},${cy}`;
}

/**
 * Projects building footprints along the anti-solar ray vector and computes ±5m dual-sidewalk
 * shadow fractions for every edge — exact analytical mirror of src/engine/sunShadow.ts.
 */
function evaluateShadowFieldFromSolar(buildings, edges, altitudeDeg, azimuthDeg, mode) {
  if (altitudeDeg <= 3) {
    return {
      isDaylight: false,
      shadowPolys: [],
      edgeShadows: edges.map((e) => ({
        id: e.id,
        leftShadow: 0,
        rightShadow: 0,
        bestShadow: 0,
        bestSide: 'center',
      })),
    };
  }

  const azRad = azimuthDeg * DEG_TO_RAD;
  // Shadow casts AWAY from the sun azimuth (azimuthDeg measured clockwise from North: 0=N, 90=E, 180=S, 270=W)
  const sunVecX = -Math.sin(azRad);
  const sunVecY = -Math.cos(azRad);
  const invTanAlt = 1 / Math.max(0.0524, Math.tan(altitudeDeg * DEG_TO_RAD));

  const grid = new Map();
  const polys = [];

  for (const b of buildings) {
    const ring = b.ringMeters;
    const len =
      ring.length > 3 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
        ? ring.length - 1
        : ring.length;
    if (len < 3) continue;
    const shadowLen = Math.min(MAX_SHADOW_LEN_M, b.heightM * invTanAlt);
    const dx = sunVecX * shadowLen;
    const dy = sunVecY * shadowLen;
    const pts = [];
    for (let i = 0; i < len; i++) {
      pts.push([ring[i][0], ring[i][1]]);
      pts.push([ring[i][0] + dx, ring[i][1] + dy]);
    }
    const hull = convexHull(pts);
    if (hull.length < 3) continue;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const [hx, hy] of hull) {
      if (hx < minX) minX = hx;
      if (hy < minY) minY = hy;
      if (hx > maxX) maxX = hx;
      if (hy > maxY) maxY = hy;
    }
    const pid = polys.length;
    polys.push({ hull, minX, minY, maxX, maxY, shadowLen });
    for (let cx = Math.floor(minX * INV_CELL_SIZE); cx <= Math.floor(maxX * INV_CELL_SIZE); cx++) {
      for (let cy = Math.floor(minY * INV_CELL_SIZE); cy <= Math.floor(maxY * INV_CELL_SIZE); cy++) {
        const k = cellKey(cx, cy);
        const list = grid.get(k);
        if (list) list.push(pid);
        else grid.set(k, [pid]);
      }
    }
  }

  const isInShadow = (px, py) => {
    const bucket = grid.get(cellKey(Math.floor(px * INV_CELL_SIZE), Math.floor(py * INV_CELL_SIZE)));
    if (!bucket) return false;
    for (const pid of bucket) {
      const p = polys[pid];
      if (px < p.minX || px > p.maxX || py < p.minY || py > p.maxY) continue;
      if (pointInPoly(px, py, p.hull)) return true;
    }
    return false;
  };

  const isShade = mode === 'shade';
  const edgeShadows = edges.map((e) => {
    const ox = e.nx * SIDEWALK_OFFSET_M;
    const oy = e.ny * SIDEWALK_OFFSET_M;
    let lHits = 0;
    let rHits = 0;
    for (const [sx, sy] of e.samplesM) {
      if (isInShadow(sx + ox, sy + oy)) lHits++;
      if (isInShadow(sx - ox, sy - oy)) rHits++;
    }
    const leftShadow = lHits / e.samplesM.length;
    const rightShadow = rHits / e.samplesM.length;
    const diff = leftShadow - rightShadow;
    const bestShadow = isShade ? Math.max(leftShadow, rightShadow) : Math.min(leftShadow, rightShadow);
    const bestSide =
      Math.abs(diff) < 0.05
        ? 'center'
        : isShade
          ? diff > 0
            ? 'left'
            : 'right'
          : diff < 0
            ? 'left'
            : 'right';
    return { id: e.id, leftShadow, rightShadow, bestShadow, bestSide };
  });

  return { isDaylight: true, shadowPolys: polys, edgeShadows, isInShadow };
}

function runAnalyticalUnitTests() {
  const tests = [];

  // Fixture 1: 20m x 20m x 20m cube at x in [-20, 0], y in [-10, 10] under due-West 45 deg sun (az=270, alt=45)
  // Exact analytical ground truth: shadow extends due East (+x) by 20 / tan(45 deg) = 20.00m => x in [-20, +20], y in [-10, 10]
  // North-South street centerline at x = +20m with normal (-1, 0):
  //   Left sidewalk (+5m along normal -> x = +15m) is INSIDE shadow (100%)
  //   Right sidewalk (-5m along normal -> x = +25m) is OUTSIDE shadow (0%)
  const cube20 = [
    {
      id: 'fixture-cube-20m',
      heightM: 20,
      heightSource: 'explicit',
      ringMeters: [
        [-20, -10],
        [0, -10],
        [0, 10],
        [-20, 10],
        [-20, -10],
      ],
    },
  ];
  const nsStreet = [
    {
      id: 0,
      nx: -1,
      ny: 0,
      samplesM: [
        [20, -8],
        [20, -4],
        [20, 0],
        [20, 4],
        [20, 8],
      ],
    },
  ];

  const f1Shade = evaluateShadowFieldFromSolar(cube20, nsStreet, 45, 270, 'shade');
  const f1Sunlit = evaluateShadowFieldFromSolar(cube20, nsStreet, 45, 270, 'sunlit');
  const actualEastEdgeX = f1Shade.shadowPolys[0].maxX;
  const f1Pass =
    Math.abs(actualEastEdgeX - 20.0) < 1e-6 &&
    f1Shade.edgeShadows[0].leftShadow === 1 &&
    f1Shade.edgeShadows[0].rightShadow === 0 &&
    f1Shade.edgeShadows[0].bestSide === 'left' &&
    f1Sunlit.edgeShadows[0].bestSide === 'right';

  tests.push({
    id: 'T1_west_45deg_dual_sidewalk',
    description: '20m cube under 45° due-West sun casts exact 20.00m eastward shadow; ±5m sidewalk splits 100%/0% and flips bestSide between Shade and Sunlit modes',
    expected: { shadowMaxX: 20.0, leftShadow: 1.0, rightShadow: 0.0, shadeBestSide: 'left', sunlitBestSide: 'right' },
    actual: {
      shadowMaxX: Number(actualEastEdgeX.toFixed(6)),
      leftShadow: f1Shade.edgeShadows[0].leftShadow,
      rightShadow: f1Shade.edgeShadows[0].rightShadow,
      shadeBestSide: f1Shade.edgeShadows[0].bestSide,
      sunlitBestSide: f1Sunlit.edgeShadows[0].bestSide,
    },
    passed: f1Pass,
  });

  // Fixture 2: 30m tower at x in [-10, 10], y in [-10, 0] under due-South 30 deg sun (az=180, alt=30)
  // Exact analytical shadow length: 30 / tan(30 deg) = 51.961524m due North (+y) => maxY = 51.961524m
  const tower30 = [
    {
      id: 'fixture-tower-30m',
      heightM: 30,
      heightSource: 'explicit',
      ringMeters: [
        [-10, -10],
        [10, -10],
        [10, 0],
        [-10, 0],
        [-10, -10],
      ],
    },
  ];
  const f2 = evaluateShadowFieldFromSolar(tower30, [], 30, 180, 'shade');
  const expectedMaxY = 30 / Math.tan(30 * DEG_TO_RAD);
  const actualMaxY = f2.shadowPolys[0].maxY;
  const insideAt40 = f2.isInShadow(0, 40);
  const outsideAt55 = f2.isInShadow(0, 55);
  const f2Pass = Math.abs(actualMaxY - expectedMaxY) < 1e-4 && insideAt40 === true && outsideAt55 === false;

  tests.push({
    id: 'T2_south_30deg_shadow_length',
    description: '30m tower under 30° due-South sun casts exact 51.96m northward shadow; probe at +40m shaded, +55m sunlit',
    expected: { shadowMaxY: Number(expectedMaxY.toFixed(4)), shadedAt40m: true, shadedAt55m: false },
    actual: { shadowMaxY: Number(actualMaxY.toFixed(4)), shadedAt40m: insideAt40, shadedAt55m: outsideAt55 },
    passed: f2Pass,
  });

  // Fixture 3: Twilight cutoff (altitude <= 3°) disables shadow projection cleanly
  const f3 = evaluateShadowFieldFromSolar(cube20, nsStreet, 2.5, 285, 'shade');
  const f3Pass =
    f3.isDaylight === false &&
    f3.edgeShadows[0].bestShadow === 0 &&
    f3.edgeShadows[0].bestSide === 'center';

  tests.push({
    id: 'T3_twilight_cutoff_guard',
    description: 'Solar altitude <= 3° cleanly switches isDaylight=false and avoids tan(0) singularity',
    expected: { isDaylight: false, bestShadow: 0, bestSide: 'center' },
    actual: {
      isDaylight: f3.isDaylight,
      bestShadow: f3.edgeShadows[0].bestShadow,
      bestSide: f3.edgeShadows[0].bestSide,
    },
    passed: f3Pass,
  });

  return tests;
}

function getSolar(dateStr, hhmm) {
  const instant = new Date(`${dateStr}T${hhmm}:00+08:00`);
  const pos = SunCalc.getPosition(instant, SHANGHAI_LAT, SHANGHAI_LON);
  const altitudeDeg = pos.altitude * RAD_TO_DEG;
  const azimuthDeg = ((((pos.azimuth + Math.PI) * RAD_TO_DEG) % 360) + 360) % 360;
  return { altitudeDeg: Number(altitudeDeg.toFixed(2)), azimuthDeg: Number(azimuthDeg.toFixed(1)) };
}

function runHeightSourceSensitivity(buildings, graph) {
  const explicitOnly = buildings.filter((b) => b.heightSource !== 'footprint_estimated');
  const estMinus20 = buildings.map((b) =>
    b.heightSource === 'footprint_estimated' ? { ...b, heightM: Number((b.heightM * 0.8).toFixed(2)) } : b
  );
  const estPlus20 = buildings.map((b) =>
    b.heightSource === 'footprint_estimated' ? { ...b, heightM: Number((b.heightM * 1.2).toFixed(2)) } : b
  );

  const scenarios = [
    { id: 'summer_1430_shade', dateStr: '2026-07-15', time: '14:30', mode: 'shade' },
    { id: 'winter_1330_sunlit', dateStr: '2026-12-15', time: '13:30', mode: 'sunlit' },
  ];

  const results = [];
  for (const sc of scenarios) {
    const solar = getSolar(sc.dateStr, sc.time);
    const evalSet = (bList) => {
      const res = evaluateShadowFieldFromSolar(bList, graph.edges, solar.altitudeDeg, solar.azimuthDeg, sc.mode);
      let lenSum = 0;
      let shBest = 0;
      let shCenter = 0;
      let asymmetricEdges = 0;
      for (let i = 0; i < graph.edges.length; i++) {
        const e = graph.edges[i];
        const es = res.edgeShadows[i];
        lenSum += e.lengthM;
        shBest += es.bestShadow * e.lengthM;
        shCenter += ((es.leftShadow + es.rightShadow) * 0.5) * e.lengthM;
        if (Math.abs(es.leftShadow - es.rightShadow) >= 0.1) asymmetricEdges++;
      }
      return {
        networkBestShadowPct: Number(((shBest / lenSum) * 100).toFixed(1)),
        networkMeanShadowPct: Number(((shCenter / lenSum) * 100).toFixed(1)),
        asymmetricSidewalkEdgePct: Number(((asymmetricEdges / graph.edges.length) * 100).toFixed(1)),
        edgeShadows: res.edgeShadows,
      };
    };

    const full = evalSet(buildings);
    const explicit = evalSet(explicitOnly);
    const minus20 = evalSet(estMinus20);
    const plus20 = evalSet(estPlus20);

    // Classify edges by whether they border an explicit-OSM building (within 35m) vs footprint-estimated blocks
    const explicitBboxes = explicitOnly.map((b) => b.bboxMeters);
    const isNearExplicitEdge = graph.edges.map((e) => {
      const mx = e.samplesM[1]?.[0] ?? e.samplesM[0][0];
      const my = e.samplesM[1]?.[1] ?? e.samplesM[0][1];
      for (let k = 0; k < explicitBboxes.length; k++) {
        const bb = explicitBboxes[k];
        if (mx >= bb[0] - 35 && mx <= bb[2] + 35 && my >= bb[1] - 35 && my <= bb[3] + 35) return true;
      }
      return false;
    });

    // Compute overall + grouped MAE across all 2,256 edges when perturbing estimated heights ±20%
    let maeMinus20 = 0;
    let maePlus20 = 0;
    let maeExplicit = 0;
    let expGroupN = 0;
    let expGroupMae20 = 0;
    let estGroupN = 0;
    let estGroupMae20 = 0;
    for (let i = 0; i < graph.edges.length; i++) {
      const dMinus = Math.abs(full.edgeShadows[i].bestShadow - minus20.edgeShadows[i].bestShadow);
      const dPlus = Math.abs(full.edgeShadows[i].bestShadow - plus20.edgeShadows[i].bestShadow);
      const dAvg = (dMinus + dPlus) * 0.5;
      maeMinus20 += dMinus;
      maePlus20 += dPlus;
      maeExplicit += Math.abs(full.edgeShadows[i].bestShadow - explicit.edgeShadows[i].bestShadow);
      if (isNearExplicitEdge[i]) {
        expGroupN++;
        expGroupMae20 += dAvg;
      } else {
        estGroupN++;
        estGroupMae20 += dAvg;
      }
    }
    const n = graph.edges.length;

    results.push({
      scenario: sc.id,
      dateStr: sc.dateStr,
      time: sc.time,
      mode: sc.mode,
      solar,
      networkBestShadowPct_all665: full.networkBestShadowPct,
      networkBestShadowPct_explicit317Only: explicit.networkBestShadowPct,
      networkBestShadowPct_estimatedMinus20Pct: minus20.networkBestShadowPct,
      networkBestShadowPct_estimatedPlus20Pct: plus20.networkBestShadowPct,
      asymmetricSidewalkEdgePct: full.asymmetricSidewalkEdgePct,
      edgeShadowMAE_pp_estimatedMinus20Pct: Number(((maeMinus20 / n) * 100).toFixed(2)),
      edgeShadowMAE_pp_estimatedPlus20Pct: Number(((maePlus20 / n) * 100).toFixed(2)),
      edgeShadowMAE_pp_explicitOnlyVsAll: Number(((maeExplicit / n) * 100).toFixed(2)),
      groupedErrorBreakdown: {
        explicitAdjacentEdgesCount: expGroupN,
        explicitAdjacentEdges_pm20MAE_pp: Number(((expGroupMae20 / Math.max(1, expGroupN)) * 100).toFixed(2)),
        estimatedDominatedEdgesCount: estGroupN,
        estimatedDominatedEdges_pm20MAE_pp: Number(((estGroupMae20 / Math.max(1, estGroupN)) * 100).toFixed(2)),
      },
    });
  }

  return {
    totalBuildings: buildings.length,
    explicitOsmBuildings: explicitOnly.length,
    explicitOsmPct: Number(((explicitOnly.length / buildings.length) * 100).toFixed(1)),
    estimatedFootprintBuildings: buildings.length - explicitOnly.length,
    estimatedFootprintPct: Number((((buildings.length - explicitOnly.length) / buildings.length) * 100).toFixed(1)),
    scenarios: results,
  };
}

function main() {
  const buildings = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'buildings.json'), 'utf8'));
  const graph = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'roads-graph.json'), 'utf8'));

  const unitTests = runAnalyticalUnitTests();
  const allUnitTestsPassed = unitTests.every((t) => t.passed);
  const sensitivity = runHeightSourceSensitivity(buildings, graph);

  const report = {
    generatedAt: new Date().toISOString(),
    allUnitTestsPassed,
    unitTests,
    heightSourceSensitivity: sensitivity,
  };

  const outPath = path.join(DOCS_DIR, 'geometry_verification.json');
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');

  console.log('=== GEOMETRY & HEIGHT-SOURCE VERIFICATION ===');
  for (const t of unitTests) {
    console.log(`  [${t.passed ? 'PASS' : 'FAIL'}] ${t.id}`);
  }
  console.log(
    `  Buildings: ${sensitivity.totalBuildings} total (${sensitivity.explicitOsmBuildings} explicit OSM = ${sensitivity.explicitOsmPct}%, ${sensitivity.estimatedFootprintBuildings} footprint-estimated)`
  );
  for (const sc of sensitivity.scenarios) {
    console.log(
      `  ${sc.scenario}: all665=${sc.networkBestShadowPct_all665}%, explicit317=${sc.networkBestShadowPct_explicit317Only}%, ±20% est MAE=${sc.edgeShadowMAE_pp_estimatedMinus20Pct}/${sc.edgeShadowMAE_pp_estimatedPlus20Pct} pp, asymmetricSidewalks=${sc.asymmetricSidewalkEdgePct}%`
    );
  }
  console.log(`  Saved -> ${outPath}`);

  if (!allUnitTestsPassed) {
    process.exit(1);
  }
}

main();
