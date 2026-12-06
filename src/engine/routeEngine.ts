import type {
  ComputedRoute,
  CuratedPoi,
  GraphEdge,
  RoadGraphData,
  RouteComparisonResult,
  RouteWeights,
  SidewalkEdgeShadow,
  SolarState,
  WalkMode,
} from '../types';

export interface AdjEdge {
  to: number;
  edgeId: number;
  /** +1 if traversing edge.from -> edge.to, -1 if edge.to -> edge.from */
  dir: 1 | -1;
}

export type AdjList = AdjEdge[][];

const M_PER_LAT = 111320;
const DEG_TO_RAD = Math.PI / 180;
const WALK_SPEED_M_PER_MIN = 78; // ~4.68 km/h comfortable city strolling pace
const VISUAL_SIDEWALK_OFFSET_M = 3.5;

/**
 * Builds an undirected adjacency list indexed by GraphNode.id.
 */
export function buildAdjacency(graph: RoadGraphData): AdjList {
  const n = graph.nodes.length;
  const adj: AdjList = new Array(n);
  for (let i = 0; i < n; i++) {
    adj[i] = [];
  }
  const edges = graph.edges;
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    adj[e.from].push({ to: e.to, edgeId: e.id, dir: 1 });
    adj[e.to].push({ to: e.from, edgeId: e.id, dir: -1 });
  }
  return adj;
}

/**
 * Finds the nearest walkable graph node to a WGS84 [lon, lat] point in O(N) with zero allocations.
 */
export function findNearestNode(graph: RoadGraphData, lon: number, lat: number): number {
  const mPerLon = M_PER_LAT * Math.cos(graph.origin.lat * DEG_TO_RAD);
  const px = (lon - graph.origin.lon) * mPerLon;
  const py = (lat - graph.origin.lat) * M_PER_LAT;

  const nodes = graph.nodes;
  let bestId = 0;
  let bestDistSq = Infinity;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const dx = node.x - px;
    const dy = node.y - py;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestId = node.id;
    }
  }
  return bestId;
}

interface PathResult {
  nodeIds: number[];
  edgeIds: number[];
  lengthM: number;
}

/**
 * Allocation-minimal binary min-heap Dijkstra over the walkable road graph.
 */
function shortestPath(
  nodeCount: number,
  adj: AdjList,
  edges: GraphEdge[],
  originNodeId: number,
  destNodeId: number,
  costFn: (edge: GraphEdge) => number
): PathResult {
  if (originNodeId === destNodeId) {
    return { nodeIds: [originNodeId], edgeIds: [], lengthM: 0 };
  }

  const dist = new Float64Array(nodeCount);
  dist.fill(Infinity);
  const prevNode = new Int32Array(nodeCount);
  prevNode.fill(-1);
  const prevEdge = new Int32Array(nodeCount);
  prevEdge.fill(-1);
  const visited = new Uint8Array(nodeCount);

  // Parallel typed arrays for binary min-heap (grows dynamically if needed)
  let cap = Math.max(256, nodeCount * 2);
  let heapNode = new Int32Array(cap);
  let heapCost = new Float64Array(cap);
  let heapSize = 0;

  const push = (node: number, cost: number): void => {
    if (heapSize >= cap) {
      cap *= 2;
      const nextNode = new Int32Array(cap);
      nextNode.set(heapNode);
      heapNode = nextNode;
      const nextCost = new Float64Array(cap);
      nextCost.set(heapCost);
      heapCost = nextCost;
    }
    let idx = heapSize++;
    heapNode[idx] = node;
    heapCost[idx] = cost;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (heapCost[parent] <= cost) break;
      heapNode[idx] = heapNode[parent];
      heapCost[idx] = heapCost[parent];
      idx = parent;
    }
    heapNode[idx] = node;
    heapCost[idx] = cost;
  };

  dist[originNodeId] = 0;
  push(originNodeId, 0);

  while (heapSize > 0) {
    const u = heapNode[0];
    const d = heapCost[0];
    heapSize--;
    if (heapSize > 0) {
      const lastNode = heapNode[heapSize];
      const lastCost = heapCost[heapSize];
      let idx = 0;
      const half = heapSize >> 1;
      while (idx < half) {
        let child = (idx << 1) + 1;
        const right = child + 1;
        if (right < heapSize && heapCost[right] < heapCost[child]) {
          child = right;
        }
        if (lastCost <= heapCost[child]) break;
        heapNode[idx] = heapNode[child];
        heapCost[idx] = heapCost[child];
        idx = child;
      }
      heapNode[idx] = lastNode;
      heapCost[idx] = lastCost;
    }

    if (visited[u]) continue;
    visited[u] = 1;
    if (u === destNodeId) break;

    const neighbors = adj[u];
    const nLen = neighbors.length;
    for (let i = 0; i < nLen; i++) {
      const nb = neighbors[i];
      const v = nb.to;
      if (visited[v]) continue;
      const edge = edges[nb.edgeId];
      const nextCost = d + costFn(edge);
      if (nextCost < dist[v]) {
        dist[v] = nextCost;
        prevNode[v] = u;
        prevEdge[v] = nb.edgeId;
        push(v, nextCost);
      }
    }
  }

  if (prevNode[destNodeId] === -1) {
    return { nodeIds: [originNodeId, destNodeId], edgeIds: [], lengthM: 0 };
  }

  const revNodes: number[] = [];
  const revEdges: number[] = [];
  let cur = destNodeId;
  let totalLen = 0;
  while (cur !== -1) {
    revNodes.push(cur);
    const eid = prevEdge[cur];
    if (eid !== -1) {
      revEdges.push(eid);
      totalLen += edges[eid].lengthM;
    }
    cur = prevNode[cur];
  }
  revNodes.reverse();
  revEdges.reverse();

  return {
    nodeIds: revNodes,
    edgeIds: revEdges,
    lengthM: totalLen,
  };
}

function compassFromVector(vx: number, vy: number): { zh: string; en: string } | null {
  const mag = Math.hypot(vx, vy);
  if (mag < 1e-4) return null;
  if (Math.abs(vx) >= Math.abs(vy)) {
    return vx > 0
      ? { zh: '东侧人行道', en: 'east sidewalk' }
      : { zh: '西侧人行道', en: 'west sidewalk' };
  }
  return vy > 0
    ? { zh: '北侧人行道', en: 'north sidewalk' }
    : { zh: '南侧人行道', en: 'south sidewalk' };
}

function buildComputedRoute(
  graph: RoadGraphData,
  path: PathResult,
  edgeShadows: SidewalkEdgeShadow[],
  mode: WalkMode,
  solar: SolarState,
  applySidewalkOffset: boolean
): ComputedRoute {
  const { nodes, edges, origin } = graph;
  const { nodeIds, edgeIds, lengthM } = path;
  const edgeCount = edgeIds.length;
  const nodeCount = nodeIds.length;

  const mPerLon = M_PER_LAT * Math.cos(origin.lat * DEG_TO_RAD);
  const invMPerLon = 1 / mPerLon;
  const invMPerLat = 1 / M_PER_LAT;

  // Build offset-aligned coordinates:
  // Baseline stays on street centerline; recommended visually hugs the optimal sidewalk (±3.5m)
  const coords: [number, number][] = new Array(nodeCount);
  if (!applySidewalkOffset || edgeCount === 0 || !solar.isDaylight) {
    for (let i = 0; i < nodeCount; i++) {
      const nd = nodes[nodeIds[i]];
      coords[i] = [nd.lon, nd.lat];
    }
  } else {
    const edgeOffX = new Float64Array(edgeCount);
    const edgeOffY = new Float64Array(edgeCount);
    for (let i = 0; i < edgeCount; i++) {
      const e = edges[edgeIds[i]];
      const es = edgeShadows[e.id];
      const sign = es?.bestSide === 'left' ? 1 : es?.bestSide === 'right' ? -1 : 0;
      edgeOffX[i] = sign * e.nx * VISUAL_SIDEWALK_OFFSET_M;
      edgeOffY[i] = sign * e.ny * VISUAL_SIDEWALK_OFFSET_M;
    }

    for (let i = 0; i < nodeCount; i++) {
      const nd = nodes[nodeIds[i]];
      if (i === 0 || i === nodeCount - 1) {
        coords[i] = [nd.lon, nd.lat];
      } else {
        const ox = (edgeOffX[i - 1] + edgeOffX[i]) * 0.5;
        const oy = (edgeOffY[i - 1] + edgeOffY[i]) * 0.5;
        coords[i] = [
          origin.lon + (nd.x + ox) * invMPerLon,
          origin.lat + (nd.y + oy) * invMPerLat,
        ];
      }
    }
  }

  let weightedShadow = 0;
  let weightedCrowd = 0;
  let weightedCharm = 0;
  let totalSideVx = 0;
  let totalSideVy = 0;

  // Aggregate per-street stats
  const streetMap = new Map<
    string,
    {
      nameZh: string;
      nameEn: string;
      lengthM: number;
      shadowSum: number;
      crowdSum: number;
      sideVx: number;
      sideVy: number;
    }
  >();

  for (let i = 0; i < edgeCount; i++) {
    const e = edges[edgeIds[i]];
    const es = edgeShadows[e.id];
    const len = e.lengthM;
    // Recommended actively picks optimal sidewalk; baseline walker averages both sidewalks
    const effShadow = es
      ? applySidewalkOffset
        ? es.bestShadow
        : (es.leftShadow + es.rightShadow) * 0.5
      : 0;

    weightedShadow += effShadow * len;
    weightedCrowd += e.crowdRisk * len;
    weightedCharm += e.laneCharm * len;

    const sign = es?.bestSide === 'left' ? 1 : es?.bestSide === 'right' ? -1 : 0;
    const svx = sign * e.nx * len;
    const svy = sign * e.ny * len;
    totalSideVx += svx;
    totalSideVy += svy;

    const prev = streetMap.get(e.nameZh);
    if (prev) {
      prev.lengthM += len;
      prev.shadowSum += effShadow * len;
      prev.crowdSum += e.crowdRisk * len;
      prev.sideVx += svx;
      prev.sideVy += svy;
    } else {
      streetMap.set(e.nameZh, {
        nameZh: e.nameZh,
        nameEn: e.nameEn,
        lengthM: len,
        shadowSum: effShadow * len,
        crowdSum: e.crowdRisk * len,
        sideVx: svx,
        sideVy: svy,
      });
    }
  }

  const safeLen = lengthM > 0 ? lengthM : 1;
  const shadowRatio = Math.max(0, Math.min(1, weightedShadow / safeLen));
  const sunlitRatio = solar.isDaylight ? Math.max(0, Math.min(1, 1 - shadowRatio)) : 0;
  const crowdScore = Math.round((weightedCrowd / safeLen) * 100);
  const charmScore = Math.round((weightedCharm / safeLen) * 100);
  const walkMinutes = Math.round((lengthM / WALK_SPEED_M_PER_MIN) * 10) / 10;

  const allStreets = Array.from(streetMap.values()).sort((a, b) => b.lengthM - a.lengthM);
  const streetSegments = allStreets.slice(0, 6).map((st) => {
    const segShadow = st.lengthM > 0 ? st.shadowSum / st.lengthM : 0;
    const segCrowd = st.lengthM > 0 ? st.crowdSum / st.lengthM : 0;
    const compass = solar.isDaylight ? compassFromVector(st.sideVx, st.sideVy) : null;
    return {
      nameZh: st.nameZh,
      nameEn: st.nameEn,
      lengthM: Math.round(st.lengthM),
      shadowRatio: Math.round(segShadow * 1000) / 1000,
      crowdRisk: Math.round(segCrowd * 1000) / 1000,
      sideHintZh: compass ? compass.zh : '两侧均衡',
      sideHintEn: compass ? compass.en : 'either sidewalk',
    };
  });

  // Build crisp sidewalk guidance
  let sidewalkAdviceZh: string;
  let sidewalkAdviceEn: string;

  if (!solar.isDaylight) {
    sidewalkAdviceZh = '暮色低光时段（高度角 ≤ 3°），无直射日晒，沿安静历史街巷通行';
    sidewalkAdviceEn = 'Twilight (altitude ≤ 3°): no direct glare; follow quiet historic sidewalks';
  } else {
    const primaryNamed =
      streetSegments.find((s) => s.nameZh !== '无名支巷' && s.sideHintZh !== '两侧均衡') ||
      streetSegments.find((s) => s.nameZh !== '无名支巷') ||
      streetSegments[0];

    const overallCompass = compassFromVector(totalSideVx, totalSideVy);
    const sideZh =
      primaryNamed && primaryNamed.sideHintZh !== '两侧均衡'
        ? primaryNamed.sideHintZh
        : overallCompass?.zh || null;
    const sideEn =
      primaryNamed && primaryNamed.sideHintEn !== 'either sidewalk'
        ? primaryNamed.sideHintEn
        : overallCompass?.en || null;

    if (primaryNamed && sideZh && sideEn) {
      if (mode === 'shade') {
        const pct = Math.round(primaryNamed.shadowRatio * 100);
        sidewalkAdviceZh = `沿${primaryNamed.nameZh}${sideZh}前行（该段阴影覆盖 ${pct}%）`;
        sidewalkAdviceEn = `Walk the ${sideEn} along ${primaryNamed.nameEn} (${pct}% shaded)`;
      } else {
        const sunPct = Math.round((1 - primaryNamed.shadowRatio) * 100);
        sidewalkAdviceZh = `沿${primaryNamed.nameZh}${sideZh}前行（该段暖阳受光 ${sunPct}%）`;
        sidewalkAdviceEn = `Walk the ${sideEn} along ${primaryNamed.nameEn} (${sunPct}% sunlit)`;
      }
    } else if (primaryNamed) {
      sidewalkAdviceZh = `${primaryNamed.nameZh}两侧光影均衡，优先择树荫与宽石阶一侧漫步`;
      sidewalkAdviceEn = `Balanced light on both sides of ${primaryNamed.nameEn}; either sidewalk works well`;
    } else {
      sidewalkAdviceZh = '沿推荐穿巷路径前行';
      sidewalkAdviceEn = 'Follow the recommended back-lane corridor';
    }
  }

  return {
    nodeIds,
    edgeIds,
    coords,
    lengthM: Math.round(lengthM),
    walkMinutes,
    shadowRatio: Math.round(shadowRatio * 1000) / 1000,
    sunlitRatio: Math.round(sunlitRatio * 1000) / 1000,
    crowdScore,
    charmScore,
    streetSegments,
    sidewalkAdviceZh,
    sidewalkAdviceEn,
  };
}

function hashEdgeSequence(edgeIds: number[]): string {
  let hash = 2166136261;
  for (let i = 0; i < edgeIds.length; i++) {
    hash ^= edgeIds[i];
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function findMatchedPois(
  graph: RoadGraphData,
  recommended: ComputedRoute,
  pois: CuratedPoi[]
): Array<CuratedPoi & { distanceM: number }> {
  const { nodes, edges } = graph;
  const rNodes = recommended.nodeIds;
  const rEdges = recommended.edgeIds;
  if (rNodes.length === 0) return [];

  // Pre-extract route sample points (all nodes + edge midpoints) with linear progress index
  const sampleCount = rNodes.length + rEdges.length;
  const rx = new Float64Array(sampleCount);
  const ry = new Float64Array(sampleCount);
  const rProg = new Float64Array(sampleCount);

  let idx = 0;
  for (let i = 0; i < rNodes.length; i++) {
    const nd = nodes[rNodes[i]];
    rx[idx] = nd.x;
    ry[idx] = nd.y;
    rProg[idx] = i;
    idx++;
  }
  for (let i = 0; i < rEdges.length; i++) {
    const e = edges[rEdges[i]];
    const mid = e.samplesM[1] || e.samplesM[0];
    if (mid) {
      rx[idx] = mid[0];
      ry[idx] = mid[1];
      rProg[idx] = i + 0.5;
      idx++;
    }
  }

  const near65: Array<{ poi: CuratedPoi; distanceM: number; progress: number }> = [];
  const near85: Array<{ poi: CuratedPoi; distanceM: number; progress: number }> = [];

  for (let p = 0; p < pois.length; p++) {
    const poi = pois[p];
    if (poi.isCrowdTrap) continue;

    let minDistSq = Infinity;
    let bestProg = 0;
    for (let s = 0; s < idx; s++) {
      const dx = poi.x - rx[s];
      const dy = poi.y - ry[s];
      const d2 = dx * dx + dy * dy;
      if (d2 < minDistSq) {
        minDistSq = d2;
        bestProg = rProg[s];
      }
    }

    const distM = Math.sqrt(minDistSq);
    if (distM <= 65) {
      near65.push({ poi, distanceM: distM, progress: bestProg });
    } else if (distM <= 85) {
      near85.push({ poi, distanceM: distM, progress: bestProg });
    }
  }

  near65.sort((a, b) => a.distanceM - b.distanceM);
  near85.sort((a, b) => a.distanceM - b.distanceM);

  const selected: Array<{ poi: CuratedPoi; distanceM: number; progress: number }> = [];
  for (let i = 0; i < near65.length && selected.length < 3; i++) {
    selected.push(near65[i]);
  }
  for (let i = 0; i < near85.length && selected.length < 3; i++) {
    selected.push(near85[i]);
  }

  // Present micro-stories in walking progression order along the recommended route
  selected.sort((a, b) => a.progress - b.progress);
  return selected.map((item) => ({
    ...item.poi,
    distanceM: Math.round(item.distanceM),
  }));
}

function buildNarratives(
  baseline: ComputedRoute,
  recommended: ComputedRoute,
  mode: WalkMode,
  solar: SolarState,
  shadowDeltaPct: number,
  sunlitDeltaPct: number,
  crowdReductionPct: number,
  detourMinutes: number
): { narrativeZh: string; narrativeEn: string } {
  const recLenByStreet = new Map<string, number>();
  for (let i = 0; i < recommended.streetSegments.length; i++) {
    const s = recommended.streetSegments[i];
    recLenByStreet.set(s.nameZh, s.lengthM);
  }

  const avoided = baseline.streetSegments
    .filter(
      (s) =>
        s.nameZh !== '无名支巷' &&
        s.crowdRisk >= 0.5 &&
        s.lengthM >= 35 &&
        s.lengthM > (recLenByStreet.get(s.nameZh) ?? 0) + 25
    )
    .slice(0, 2);

  const chosen = recommended.streetSegments
    .filter((s) => s.nameZh !== '无名支巷' && s.lengthM >= 30)
    .sort((a, b) => {
      // Favor quieter heritage corridors with meaningful length
      const scoreA = a.lengthM * (1.2 - a.crowdRisk * 0.7);
      const scoreB = b.lengthM * (1.2 - b.crowdRisk * 0.7);
      return scoreB - scoreA;
    })
    .slice(0, 2);

  const avoidedZh =
    avoided.length > 0 ? avoided.map((s) => s.nameZh).join('、') : '商业喧嚣主干道';
  const avoidedEn =
    avoided.length > 0 ? avoided.map((s) => s.nameEn).join(' & ') : 'busy commercial strips';

  const chosenZh =
    chosen.length > 0 ? chosen.map((s) => s.nameZh).join('与') : '周边历史支巷';
  const chosenEn =
    chosen.length > 0 ? chosen.map((s) => s.nameEn).join(' and ') : 'adjacent heritage lanes';

  const detourZh =
    detourMinutes > 0.2
      ? `仅多走 ${detourMinutes.toFixed(1)} 分钟`
      : '步行时间几乎持平';
  const detourEn =
    detourMinutes > 0.2
      ? `for just +${detourMinutes.toFixed(1)} min extra`
      : 'and virtually zero extra walk time';

  const crowdZh =
    crowdReductionPct >= 3
      ? `商业喧嚣暴露降低 ${Math.round(crowdReductionPct)}%`
      : `商业喧嚣指数控制在 ${recommended.crowdScore}`;
  const crowdEn =
    crowdReductionPct >= 3
      ? `${Math.round(crowdReductionPct)}% lower crowd exposure`
      : `keeping crowd risk at ${recommended.crowdScore}/100`;

  if (!solar.isDaylight) {
    return {
      narrativeZh: `当前为暮色低光时段（太阳高度角 ${solar.altitudeDeg.toFixed(1)}°），引擎已自动停用日照惩罚并绕开${avoidedZh}，改由${chosenZh}静谧老街通行，${crowdZh}，${detourZh}。`,
      narrativeEn: `Twilight conditions (altitude ${solar.altitudeDeg.toFixed(1)}°): shadow penalty paused; routing off ${avoidedEn} onto quiet ${chosenEn}, achieving ${crowdEn} ${detourEn}.`,
    };
  }

  if (mode === 'shade') {
    const recShadePct = Math.round(recommended.shadowRatio * 100);
    const deltaZh =
      shadowDeltaPct >= 1
        ? `较常规路线提升 +${Math.round(shadowDeltaPct)} 个百分点`
        : shadowDeltaPct <= -1
          ? `与常规路线差 ${Math.round(shadowDeltaPct)} 个百分点`
          : '与常规路线相近';
    const deltaEn =
      shadowDeltaPct >= 1
        ? `+${Math.round(shadowDeltaPct)} pp over baseline`
        : shadowDeltaPct <= -1
          ? `${Math.round(shadowDeltaPct)} pp vs baseline`
          : 'comparable to baseline';

    return {
      narrativeZh: `避开${avoidedZh}等暴晒喧嚣路段，转入${chosenZh}高楼阴影廊道；全程阴影覆盖 ${recShadePct}%（${deltaZh}），${crowdZh}，${detourZh}。${recommended.sidewalkAdviceZh}。`,
      narrativeEn: `Steps off sun-exposed ${avoidedEn} into the shaded canyons of ${chosenEn}, reaching ${recShadePct}% shade (${deltaEn}) with ${crowdEn} ${detourEn}. ${recommended.sidewalkAdviceEn}.`,
    };
  }

  const recSunPct = Math.round(recommended.sunlitRatio * 100);
  if (sunlitDeltaPct >= 1) {
    return {
      narrativeZh: `绕开${avoidedZh}人流主街，改由${chosenZh}迎光历史街廓前行；暖阳受光覆盖 ${recSunPct}%（较常规路线提升 +${Math.round(sunlitDeltaPct)} 个百分点），${crowdZh}，${detourZh}。${recommended.sidewalkAdviceZh}。`,
      narrativeEn: `Detours off crowded ${avoidedEn} onto sunlit historic stretches along ${chosenEn}, lifting direct sunlight to ${recSunPct}% (+${Math.round(sunlitDeltaPct)} pp over baseline) with ${crowdEn} ${detourEn}. ${recommended.sidewalkAdviceEn}.`,
    };
  }
  return {
    narrativeZh: `当前低斜角冬季日照受两侧高楼普遍遮挡，推荐线绕开${avoidedZh}改走${chosenZh}，在保持同等受光水平（${recSunPct}%）下${crowdZh}，${detourZh}。${recommended.sidewalkAdviceZh}。`,
    narrativeEn: `At this low winter sun angle surrounding blocks cast long shadows; this route steps off ${avoidedEn} onto ${chosenEn}, maintaining ${recSunPct}% sunlight while achieving ${crowdEn} ${detourEn}. ${recommended.sidewalkAdviceEn}.`,
  };
}

/**
 * Computes baseline vs. anti-crowd solar-aware walking routes with a max-detour guardrail,
 * divergence intersection detection, sidewalk-offset polyline geometry, and nearby curated micro-stories.
 */
export function computeRouteComparison(args: {
  graph: RoadGraphData;
  adj: AdjList;
  originNodeId: number;
  destNodeId: number;
  edgeShadows: SidewalkEdgeShadow[];
  mode: WalkMode;
  weights: RouteWeights;
  pois: CuratedPoi[];
  solar: SolarState;
  shadowComputeMs: number;
}): RouteComparisonResult {
  const t0 = performance.now();
  const {
    graph,
    adj,
    originNodeId,
    destNodeId,
    edgeShadows,
    mode,
    weights,
    pois,
    solar,
    shadowComputeMs,
  } = args;

  const nodeCount = graph.nodes.length;
  const edges = graph.edges;
  const isShade = mode === 'shade';
  const isDaylight = solar.isDaylight;

  // 1. Baseline route: models standard shortest-path navigation favoring commercial main arteries
  const baselinePath = shortestPath(
    nodeCount,
    adj,
    edges,
    originNodeId,
    destNodeId,
    (e) => e.lengthM * (1.0 - 0.14 * e.crowdRisk)
  );

  // 2. Recommended route with solar-shadow & anti-crowd weights
  const makeRecCost = (wLight: number, wCrowd: number, wCharm: number) => {
    const activeLight = isDaylight ? wLight : 0;
    return (e: GraphEdge): number => {
      const es = edgeShadows[e.id];
      const bestShadow = es ? es.bestShadow : 0;
      const lightPenalty = isShade ? 1 - bestShadow : bestShadow;
      const mult = 1 + activeLight * lightPenalty + wCrowd * e.crowdRisk - wCharm * e.laneCharm;
      return e.lengthM * (mult > 0.28 ? mult : 0.28);
    };
  };

  let recPath = shortestPath(
    nodeCount,
    adj,
    edges,
    originNodeId,
    destNodeId,
    makeRecCost(weights.light, weights.crowd, weights.charm)
  );

  // 3. Humane max-detour guardrail: scale weights once by 0.55 if detour exceeds user threshold
  const maxAllowedLen = baselinePath.lengthM * (1 + weights.maxDetourPct / 100);
  if (baselinePath.lengthM > 0 && recPath.lengthM > maxAllowedLen) {
    recPath = shortestPath(
      nodeCount,
      adj,
      edges,
      originNodeId,
      destNodeId,
      makeRecCost(weights.light * 0.55, weights.crowd * 0.55, weights.charm * 0.55)
    );
  }

  let baseline = buildComputedRoute(graph, baselinePath, edgeShadows, mode, solar, false);
  let recommended = buildComputedRoute(graph, recPath, edgeShadows, mode, solar, true);

  // 4. Winter Sunlit Guarantee Pass: ensure sunlit mode never loses sunlight to baseline when a sunnier corridor exists
  if (isDaylight && !isShade && recommended.sunlitRatio < baseline.sunlitRatio + 0.015) {
    const rescueCandidates = [
      shortestPath(
        nodeCount,
        adj,
        edges,
        originNodeId,
        destNodeId,
        makeRecCost(Math.max(3.6, weights.light * 2.2), weights.crowd * 0.45, weights.charm * 0.75)
      ),
      shortestPath(
        nodeCount,
        adj,
        edges,
        originNodeId,
        destNodeId,
        makeRecCost(Math.max(4.5, weights.light * 2.8), weights.crowd * 0.25, weights.charm * 0.45)
      ),
    ];
    for (const candPath of rescueCandidates) {
      if (baselinePath.lengthM > 0 && candPath.lengthM > maxAllowedLen * 1.08) continue;
      const candRoute = buildComputedRoute(graph, candPath, edgeShadows, mode, solar, true);
      if (candRoute.sunlitRatio > recommended.sunlitRatio + 0.01) {
        recPath = candPath;
        recommended = candRoute;
      }
    }
    // Never deliver a strictly sun-inferior winter sunlit route if baseline itself is sunnier and quieter trade-off fails
    if (recommended.sunlitRatio + 0.005 < baseline.sunlitRatio) {
      const balancedPath = shortestPath(
        nodeCount,
        adj,
        edges,
        originNodeId,
        destNodeId,
        (e) => {
          const bestShadow = edgeShadows[e.id]?.bestShadow ?? 0;
          return e.lengthM * (1 + 4.0 * bestShadow + 0.2 * e.crowdRisk);
        }
      );
      const balancedRoute = buildComputedRoute(graph, balancedPath, edgeShadows, mode, solar, true);
      if (balancedRoute.sunlitRatio >= recommended.sunlitRatio) {
        recPath = balancedPath;
        recommended = balancedRoute;
      }
    }
    // Mathematical hard invariant: optimal-sidewalk traversal of baselinePath always satisfies sunlitRatio >= baseline.sunlitRatio
    if (recommended.sunlitRatio < baseline.sunlitRatio) {
      const baselineBestSide = buildComputedRoute(graph, baselinePath, edgeShadows, mode, solar, true);
      if (baselineBestSide.sunlitRatio >= recommended.sunlitRatio) {
        recPath = baselinePath;
        recommended = baselineBestSide;
      }
    }
  }

  // First intersection where recommended diverges from baseline
  let divergencePoint: [number, number] | null = null;
  const minNodes = Math.min(baseline.nodeIds.length, recommended.nodeIds.length);
  for (let i = 0; i < minNodes; i++) {
    if (baseline.nodeIds[i] !== recommended.nodeIds[i]) {
      const divNodeId = recommended.nodeIds[Math.max(0, i - 1)];
      const divNode = graph.nodes[divNodeId];
      if (divNode) {
        divergencePoint = [divNode.lon, divNode.lat];
      }
      break;
    }
  }

  const shadowDeltaPct = Math.round((recommended.shadowRatio - baseline.shadowRatio) * 1000) / 10;
  const sunlitDeltaPct = Math.round((recommended.sunlitRatio - baseline.sunlitRatio) * 1000) / 10;
  const crowdReductionPct =
    baseline.crowdScore > 0
      ? Math.round(((baseline.crowdScore - recommended.crowdScore) / baseline.crowdScore) * 1000) / 10
      : 0;
  const detourMinutes = Math.round((recommended.walkMinutes - baseline.walkMinutes) * 10) / 10;
  const detourPct =
    baseline.lengthM > 0
      ? Math.round(((recommended.lengthM - baseline.lengthM) / baseline.lengthM) * 1000) / 10
      : 0;

  const matchedPois = findMatchedPois(graph, recommended, pois);
  const { narrativeZh, narrativeEn } = buildNarratives(
    baseline,
    recommended,
    mode,
    solar,
    shadowDeltaPct,
    sunlitDeltaPct,
    crowdReductionPct,
    detourMinutes
  );

  const routeSignature = `r-${originNodeId}-${destNodeId}-${hashEdgeSequence(recommended.edgeIds)}`;
  const routeComputeMs = performance.now() - t0;

  const limitedGainWarning =
    isDaylight &&
    !isShade &&
    (recommended.sunlitRatio < 0.28 || sunlitDeltaPct < 5);

  const limitedGainNoteZh = limitedGainWarning
    ? `提示：本段冬季高楼遮挡较重，可行追光增益有限（受光 ${Math.round(recommended.sunlitRatio * 100)}%，+${Math.max(0, Math.round(sunlitDeltaPct))} pp），引擎已确保不劣于常规主路。`
    : undefined;
  const limitedGainNoteEn = limitedGainWarning
    ? `Note: Tall surrounding blocks cap winter direct sun along this canyon (${Math.round(recommended.sunlitRatio * 100)}% sunlit, +${Math.max(0, Math.round(sunlitDeltaPct))} pp); route guarantees no loss vs baseline.`
    : undefined;

  return {
    baseline,
    recommended,
    divergencePoint,
    shadowDeltaPct,
    sunlitDeltaPct,
    crowdReductionPct,
    detourMinutes,
    detourPct,
    matchedPois,
    narrativeZh,
    narrativeEn,
    limitedGainWarning,
    limitedGainNoteZh,
    limitedGainNoteEn,
    computeMs: Math.round((shadowComputeMs + routeComputeMs) * 100) / 100,
    routeSignature,
  };
}
