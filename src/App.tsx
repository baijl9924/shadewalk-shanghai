import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AiIntentResponse,
  BuildingRecord,
  CorridorPreset,
  CuratedPoi,
  Lang,
  MotionTier,
  RoadGraphData,
  RouteWeights,
  SolarState,
  WalkMode,
} from './types';
import {
  CORRIDOR_PRESETS,
  DEFAULT_WEIGHTS,
  MOOD_CHIPS,
  playTickSound,
} from './engine/presets';
import { computeShadowField, computeSolarState } from './engine/sunShadow';
import {
  buildAdjacency,
  computeRouteComparison,
  findNearestNode,
  type AdjList,
} from './engine/routeEngine';
import { compileWalkingIntent } from './engine/aiAdvisor';
import {
  exportPostcardPng,
  exportRouteGpx,
  triggerDownload,
} from './engine/exportUtils';
import { MapViewport, type MapViewportHandle } from './map/MapViewport';
import { TopBar } from './ui/TopBar';
import { ControlDrawer } from './ui/ControlDrawer';
import { SundialScrubber, formatClock } from './ui/SundialScrubber';
import { TransparencyModal } from './ui/TransparencyModal';

interface LoadedDistrictData {
  graph: RoadGraphData;
  adj: AdjList;
  buildings: BuildingRecord[];
  buildingsGeoJson: GeoJSON.FeatureCollection;
  roadsGeoJson: GeoJSON.FeatureCollection;
  contextGeoJson: GeoJSON.FeatureCollection;
  pois: CuratedPoi[];
  poiById: Map<string, CuratedPoi>;
}

interface HealthResponse {
  ok?: boolean;
  liveLlmConfigured?: boolean;
  llmModel?: string | null;
}

interface ShadewalkTelemetry {
  mode: WalkMode;
  dateStr: string;
  minutesOfDay: number;
  solar: SolarState;
  comparisonSummary: {
    baselineLengthM: number;
    recommendedLengthM: number;
    baselineShadowPct: number;
    recommendedShadowPct: number;
    recommendedSunlitPct: number;
    shadowDeltaPct: number;
    sunlitDeltaPct: number;
    baselineCrowdScore: number;
    recommendedCrowdScore: number;
    crowdReductionPct: number;
    detourMinutes: number;
    detourPct: number;
    routeSignature: string;
    sidewalkAdviceZh: string;
    sidewalkAdviceEn: string;
  } | null;
  matchedPoiIds: string[];
  aiEngine: 'live-llm' | 'offline-semantic';
  shadowComputeMs: number;
  totalComputeMs: number;
  districtMeta: RoadGraphData['meta'] | null;
}

declare global {
  interface Window {
    __SHADEWALK_TELEMETRY__?: Readonly<ShadewalkTelemetry>;
  }
}

const EMPTY_FC: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [],
};

const FALLBACK_ORIGIN: [number, number] = [121.48596, 31.24103];
const FALLBACK_DEST: [number, number] = [121.48075, 31.23645];

function getInitialMotionTier(): MotionTier {
  if (typeof window !== 'undefined' && window.matchMedia) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return 'subtle';
    }
  }
  return 'full';
}

function findNearbyLabelForCoord(
  coord: [number, number],
  pois: CuratedPoi[],
  graph: RoadGraphData,
  nodeId: number,
  lang: Lang
): string {
  // 1. Check if snapped close to any curated POI (< 65 m)
  const mPerLat = 111320;
  const mPerLon = mPerLat * Math.cos((graph.origin.lat * Math.PI) / 180);
  let bestPoi: CuratedPoi | null = null;
  let bestDistSq = 65 * 65;

  for (let i = 0; i < pois.length; i++) {
    const p = pois[i];
    const dx = (p.lon - coord[0]) * mPerLon;
    const dy = (p.lat - coord[1]) * mPerLat;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestPoi = p;
    }
  }
  if (bestPoi) {
    return lang === 'zh' ? bestPoi.nameZh : bestPoi.nameEn;
  }

  // 2. Fallback to an adjacent named street at this node
  for (let i = 0; i < graph.edges.length; i++) {
    const e = graph.edges[i];
    if (e.from === nodeId || e.to === nodeId) {
      const label = lang === 'zh' ? e.nameZh : e.nameEn;
      if (label && label !== '无名街巷' && label !== 'Unnamed Lane') {
        return label;
      }
    }
  }

  return lang === 'zh'
    ? `自选路口 (${coord[1].toFixed(4)}°N)`
    : `Custom Pin (${coord[1].toFixed(4)}°N)`;
}

function computeLocalStreetBearing(
  poi: CuratedPoi,
  coords: [number, number][] | undefined
): number | undefined {
  if (!coords || coords.length < 2) return undefined;
  let bestIdx = 0;
  let bestDistSq = Infinity;
  for (let i = 0; i < coords.length; i++) {
    const dx = coords[i][0] - poi.lon;
    const dy = coords[i][1] - poi.lat;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestIdx = i;
    }
  }
  const a = coords[Math.max(0, bestIdx - 1)];
  const b = coords[Math.min(coords.length - 1, bestIdx + 1)];
  if (!a || !b || (a[0] === b[0] && a[1] === b[1])) return undefined;
  const dLon = (b[0] - a[0]) * Math.cos((poi.lat * Math.PI) / 180);
  const dLat = b[1] - a[1];
  const rad = Math.atan2(dLon, dLat);
  return ((rad * 180) / Math.PI + 360) % 360;
}

export default function App() {
  const mapRef = useRef<MapViewportHandle | null>(null);
  const promptInputRef = useRef<HTMLInputElement>(null);

  const [data, setData] = useState<LoadedDistrictData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [liveLlmConfigured, setLiveLlmConfigured] = useState(false);
  const [llmModel, setLlmModel] = useState<string | null>(null);

  // Core navigation & solar state
  const [mode, setMode] = useState<WalkMode>('shade');
  const [dateStr, setDateStr] = useState<string>('2026-07-15');
  const [minutesOfDay, setMinutesOfDay] = useState<number>(870); // 14:30
  const [lang, setLang] = useState<Lang>('zh');
  const [is3D, setIs3D] = useState<boolean>(true);
  const [motionTier, setMotionTier] = useState<MotionTier>(getInitialMotionTier);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(false);
  const [drawerCollapsed, setDrawerCollapsed] = useState<boolean>(false);
  const [transparencyOpen, setTransparencyOpen] = useState<boolean>(false);

  const [weights, setWeights] = useState<RouteWeights>(DEFAULT_WEIGHTS);
  const [activePresetId, setActivePresetId] = useState<string | null>(CORRIDOR_PRESETS[0].id);
  const [originNodeId, setOriginNodeId] = useState<number>(0);
  const [destNodeId, setDestNodeId] = useState<number>(1);
  const [originPoiId, setOriginPoiId] = useState<string | null>(CORRIDOR_PRESETS[0].originPoiId);
  const [destPoiId, setDestPoiId] = useState<string | null>(CORRIDOR_PRESETS[0].destPoiId);

  const [selectedPoiId, setSelectedPoiId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [aiLoading, setAiLoading] = useState<boolean>(false);
  const [aiResponse, setAiResponse] = useState<AiIntentResponse | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg(null);
      toastTimerRef.current = null;
    }, 2600);
  }, []);

  // Parallel data loading (vercel-react-best-practices: async-parallel)
  useEffect(() => {
    let cancelled = false;

    async function loadAll() {
      try {
        const [
          graphResp,
          buildingsResp,
          buildingsGeoResp,
          roadsGeoResp,
          contextGeoResp,
          poisResp,
          healthData,
        ] = await Promise.all([
          fetch('/data/roads-graph.json'),
          fetch('/data/buildings.json'),
          fetch('/data/buildings.geojson'),
          fetch('/data/roads.geojson'),
          fetch('/data/context.geojson'),
          fetch('/data/pois-curated.json'),
          fetch('/api/health')
            .then((r) => (r.ok ? (r.json() as Promise<HealthResponse>) : null))
            .catch(() => null),
        ]);

        if (
          !graphResp.ok ||
          !buildingsResp.ok ||
          !buildingsGeoResp.ok ||
          !roadsGeoResp.ok ||
          !contextGeoResp.ok ||
          !poisResp.ok
        ) {
          throw new Error('Failed to load bundled Shanghai OSM district datasets');
        }

        const [
          graph,
          buildings,
          buildingsGeoJson,
          roadsGeoJson,
          contextGeoJson,
          pois,
        ] = (await Promise.all([
          graphResp.json(),
          buildingsResp.json(),
          buildingsGeoResp.json(),
          roadsGeoResp.json(),
          contextGeoResp.json(),
          poisResp.json(),
        ])) as [
          RoadGraphData,
          BuildingRecord[],
          GeoJSON.FeatureCollection,
          GeoJSON.FeatureCollection,
          GeoJSON.FeatureCollection,
          CuratedPoi[],
        ];

        if (cancelled) return;

        const adj = buildAdjacency(graph);
        const poiById = new Map<string, CuratedPoi>();
        for (let i = 0; i < pois.length; i++) {
          poiById.set(pois[i].id, pois[i]);
        }

        const initialPreset = CORRIDOR_PRESETS[0];
        const oPoi = poiById.get(initialPreset.originPoiId);
        const dPoi = poiById.get(initialPreset.destPoiId);

        const oNode = oPoi
          ? findNearestNode(graph, oPoi.lon, oPoi.lat)
          : findNearestNode(graph, FALLBACK_ORIGIN[0], FALLBACK_ORIGIN[1]);
        const dNode = dPoi
          ? findNearestNode(graph, dPoi.lon, dPoi.lat)
          : findNearestNode(graph, FALLBACK_DEST[0], FALLBACK_DEST[1]);

        setData({
          graph,
          adj,
          buildings,
          buildingsGeoJson,
          roadsGeoJson,
          contextGeoJson,
          pois,
          poiById,
        });
        setOriginNodeId(oNode);
        setDestNodeId(dNode);
        setOriginPoiId(oPoi ? oPoi.id : null);
        setDestPoiId(dPoi ? dPoi.id : null);

        if (healthData?.liveLlmConfigured) {
          setLiveLlmConfigured(true);
          setLlmModel(healthData.llmModel ?? null);
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Unable to load map data');
        }
      }
    }

    void loadAll();
    return () => {
      cancelled = true;
    };
  }, []);

  // Cleanup timers and pending requests on unmount
  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      aiAbortRef.current?.abort();
    };
  }, []);

  // Sub-15ms real-time shadow projection + dual-sidewalk sampling
  const shadowField = useMemo(() => {
    if (!data) return null;
    return computeShadowField(
      data.buildings,
      data.graph.edges,
      data.graph.origin,
      dateStr,
      minutesOfDay,
      mode
    );
  }, [data, dateStr, minutesOfDay, mode]);

  const fallbackSolar = useMemo(
    () => computeSolarState(dateStr, minutesOfDay),
    [dateStr, minutesOfDay]
  );

  const solar = shadowField?.solar ?? fallbackSolar;

  // Sub-15ms baseline vs anti-crowd solar route comparison
  const comparison = useMemo(() => {
    if (!data || !shadowField) return null;
    return computeRouteComparison({
      graph: data.graph,
      adj: data.adj,
      originNodeId,
      destNodeId,
      edgeShadows: shadowField.edgeShadows,
      mode,
      weights,
      pois: data.pois,
      solar: shadowField.solar,
      shadowComputeMs: shadowField.computeMs,
    });
  }, [data, shadowField, originNodeId, destNodeId, mode, weights]);

  // Trigger map reroute ripple + subtle tick when solar scrubbing shifts routes across lanes
  const prevSigRef = useRef<string | null>(null);
  const prevEndpointsRef = useRef<string>('');

  useEffect(() => {
    if (!comparison) return;
    const epKey = `${originNodeId}-${destNodeId}`;
    const prevSig = prevSigRef.current;
    const sameEndpoints = prevEndpointsRef.current === epKey;

    if (prevSig && prevSig !== comparison.routeSignature && sameEndpoints && comparison.divergencePoint) {
      mapRef.current?.triggerRerouteEffect(comparison.divergencePoint);
      playTickSound('reroute', soundEnabledRef.current);
    }

    prevSigRef.current = comparison.routeSignature;
    prevEndpointsRef.current = epKey;
  }, [comparison, originNodeId, destNodeId]);

  // 6-second Day-Cycle Timelapse playback loop
  useEffect(() => {
    if (!isPlaying) return;
    const startMin = 480; // 08:00
    const endMin = solar.sunsetMin < 1050 ? 975 : 1080; // 16:15 winter / 18:00 summer
    const totalSpan = Math.max(60, endMin - startMin);
    const durationMs = 6000;

    let current = minutesOfDay;
    if (current < startMin || current >= endMin - 5) {
      current = startMin;
      setMinutesOfDay(startMin);
    }

    const initialProgress = (current - startMin) / totalSpan;
    const startWall = performance.now() - initialProgress * durationMs;
    let lastInt = Math.round(current);
    let rafId: number | null = null;

    const frame = (now: number) => {
      const progress = Math.min(1, (now - startWall) / durationMs);
      const nextMin = Math.round(startMin + progress * totalSpan);
      if (nextMin !== lastInt) {
        lastInt = nextMin;
        setMinutesOfDay(nextMin);
      }
      if (progress < 1) {
        rafId = requestAnimationFrame(frame);
      } else {
        setIsPlaying(false);
        rafId = null;
      }
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
    // Intentionally start playback from the current minute snapshot when toggled on
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, solar.sunsetMin]);

  // Expose read-only telemetry for automated Playwright verification & benchmarks
  useEffect(() => {
    const telemetry: ShadewalkTelemetry = {
      mode,
      dateStr,
      minutesOfDay,
      solar,
      comparisonSummary: comparison
        ? {
            baselineLengthM: comparison.baseline.lengthM,
            recommendedLengthM: comparison.recommended.lengthM,
            baselineShadowPct: Math.round(comparison.baseline.shadowRatio * 100),
            recommendedShadowPct: Math.round(comparison.recommended.shadowRatio * 100),
            recommendedSunlitPct: Math.round(comparison.recommended.sunlitRatio * 100),
            shadowDeltaPct: comparison.shadowDeltaPct,
            sunlitDeltaPct: comparison.sunlitDeltaPct,
            baselineCrowdScore: comparison.baseline.crowdScore,
            recommendedCrowdScore: comparison.recommended.crowdScore,
            crowdReductionPct: comparison.crowdReductionPct,
            detourMinutes: comparison.detourMinutes,
            detourPct: comparison.detourPct,
            routeSignature: comparison.routeSignature,
            sidewalkAdviceZh: comparison.recommended.sidewalkAdviceZh,
            sidewalkAdviceEn: comparison.recommended.sidewalkAdviceEn,
          }
        : null,
      matchedPoiIds: comparison ? comparison.matchedPois.map((p) => p.id) : [],
      aiEngine: aiResponse?.engine ?? (liveLlmConfigured ? 'live-llm' : 'offline-semantic'),
      shadowComputeMs: shadowField?.computeMs ?? 0,
      totalComputeMs: comparison?.computeMs ?? 0,
      districtMeta: data?.graph.meta ?? null,
    };

    window.__SHADEWALK_TELEMETRY__ = Object.freeze(telemetry);
  }, [
    mode,
    dateStr,
    minutesOfDay,
    solar,
    comparison,
    aiResponse,
    liveLlmConfigured,
    shadowField,
    data,
  ]);

  // Derived origin / destination coordinates & names
  const originCoord = useMemo<[number, number]>(() => {
    if (!data) return FALLBACK_ORIGIN;
    const node = data.graph.nodes[originNodeId];
    return node ? [node.lon, node.lat] : FALLBACK_ORIGIN;
  }, [data, originNodeId]);

  const destCoord = useMemo<[number, number]>(() => {
    if (!data) return FALLBACK_DEST;
    const node = data.graph.nodes[destNodeId];
    return node ? [node.lon, node.lat] : FALLBACK_DEST;
  }, [data, destNodeId]);

  const originName = useMemo(() => {
    if (!data) return lang === 'zh' ? '外滩陈毅广场' : 'Chen Yi Square';
    if (originPoiId) {
      const p = data.poiById.get(originPoiId);
      if (p) return lang === 'zh' ? p.nameZh : p.nameEn;
    }
    return findNearbyLabelForCoord(originCoord, data.pois, data.graph, originNodeId, lang);
  }, [data, originPoiId, originCoord, originNodeId, lang]);

  const destName = useMemo(() => {
    if (!data) return lang === 'zh' ? '福州路古籍书店' : 'Fuzhou Rd Books';
    if (destPoiId) {
      const p = data.poiById.get(destPoiId);
      if (p) return lang === 'zh' ? p.nameZh : p.nameEn;
    }
    return findNearbyLabelForCoord(destCoord, data.pois, data.graph, destNodeId, lang);
  }, [data, destPoiId, destCoord, destNodeId, lang]);

  // Action handlers
  const handleToggleLang = useCallback(() => {
    setLang((prev) => (prev === 'zh' ? 'en' : 'zh'));
  }, []);

  const handleToggle3D = useCallback(() => {
    setIs3D((prev) => !prev);
  }, []);

  const handleCycleMotionTier = useCallback(() => {
    setMotionTier((prev) => (prev === 'full' ? 'subtle' : prev === 'subtle' ? 'off' : 'full'));
  }, []);

  const handleToggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      if (next) playTickSound('detent', true);
      return next;
    });
  }, []);

  const handleTogglePlay = useCallback(() => {
    setIsPlaying((prev) => !prev);
  }, []);

  const handleStopPlay = useCallback(() => {
    setIsPlaying(false);
  }, []);

  const handleScrubMinutes = useCallback((mins: number) => {
    setMinutesOfDay(mins);
  }, []);

  const handleSundialTick = useCallback((kind: 'detent' | 'hour') => {
    if (kind === 'detent') {
      playTickSound('detent', soundEnabledRef.current);
    }
  }, []);

  const handleSelectDate = useCallback((nextDate: string) => {
    setIsPlaying(false);
    setDateStr(nextDate);
  }, []);

  const handleChangeMode = useCallback((nextMode: WalkMode) => {
    setIsPlaying(false);
    setMode((prev) => {
      if (prev === nextMode) return prev;
      if (nextMode === 'sunlit') {
        setDateStr('2026-12-15');
        setMinutesOfDay(13 * 60 + 30); // 13:30 crisp winter south-southwest sunlight (☉30°)
      } else {
        setDateStr('2026-07-15');
        setMinutesOfDay(14 * 60 + 30); // 14:30 peak summer heat
      }
      playTickSound('detent', soundEnabledRef.current);
      return nextMode;
    });
  }, []);

  const handleSwapEndpoints = useCallback(() => {
    setOriginNodeId(destNodeId);
    setDestNodeId(originNodeId);
    setOriginPoiId(destPoiId);
    setDestPoiId(originPoiId);
    setActivePresetId(null);
    playTickSound('detent', soundEnabledRef.current);
  }, [originNodeId, destNodeId, originPoiId, destPoiId]);

  const handleSelectPreset = useCallback(
    (preset: CorridorPreset) => {
      if (!data) return;
      setIsPlaying(false);
      const oPoi = data.poiById.get(preset.originPoiId);
      const dPoi = data.poiById.get(preset.destPoiId);
      if (oPoi) {
        setOriginNodeId(findNearestNode(data.graph, oPoi.lon, oPoi.lat));
        setOriginPoiId(oPoi.id);
      }
      if (dPoi) {
        setDestNodeId(findNearestNode(data.graph, dPoi.lon, dPoi.lat));
        setDestPoiId(dPoi.id);
      }
      setActivePresetId(preset.id);
      setMode(preset.recommendedMode);
      setDateStr(preset.recommendedMode === 'sunlit' ? '2026-12-15' : '2026-07-15');
      setMinutesOfDay(preset.recommendedMinutes);
      setSelectedPoiId(null);
      mapRef.current?.resetView();
      playTickSound('focus', soundEnabledRef.current);
    },
    [data]
  );

  const handleDragOrigin = useCallback(
    (lngLat: [number, number]) => {
      if (!data) return;
      const nodeId = findNearestNode(data.graph, lngLat[0], lngLat[1]);
      setOriginNodeId(nodeId);
      setOriginPoiId(null);
      setActivePresetId(null);
    },
    [data]
  );

  const handleDragDest = useCallback(
    (lngLat: [number, number]) => {
      if (!data) return;
      const nodeId = findNearestNode(data.graph, lngLat[0], lngLat[1]);
      setDestNodeId(nodeId);
      setDestPoiId(null);
      setActivePresetId(null);
    },
    [data]
  );

  const handleMapClickPick = useCallback(
    (lngLat: [number, number]) => {
      if (!data) return;
      const nodeId = findNearestNode(data.graph, lngLat[0], lngLat[1]);
      if (nodeId === originNodeId) return;
      setDestNodeId(nodeId);
      setDestPoiId(null);
      setActivePresetId(null);
      playTickSound('detent', soundEnabledRef.current);
      showToast(
        lang === 'zh'
          ? '已将终点 B 吸附至最近步行路口'
          : 'Destination B snapped to nearest walkable corner'
      );
    },
    [data, lang, originNodeId, showToast]
  );

  const handleSelectPoi = useCallback(
    (poi: CuratedPoi) => {
      setSelectedPoiId(poi.id);
      const bearing = computeLocalStreetBearing(poi, comparison?.recommended.coords);
      mapRef.current?.flyToPoi(poi, bearing);
      playTickSound('focus', soundEnabledRef.current);
    },
    [comparison]
  );

  const handleSubmitIntent = useCallback(
    async (prompt: string) => {
      if (!data) return;
      setIsPlaying(false);
      aiAbortRef.current?.abort();
      const controller = new AbortController();
      aiAbortRef.current = controller;
      setAiLoading(true);

      try {
        const res = await compileWalkingIntent(
          prompt,
          { mode, dateStr, minutesOfDay },
          data.pois,
          controller.signal
        );
        if (controller.signal.aborted) return;

        setAiResponse(res);
        setMode(res.mode);
        if (res.dateStr) {
          setDateStr(res.dateStr);
        } else {
          setDateStr(res.mode === 'sunlit' ? '2026-12-15' : '2026-07-15');
        }
        if (typeof res.minutesOfDay === 'number') {
          setMinutesOfDay(res.minutesOfDay);
        }
        setWeights(res.weights);

        let updatedEndpoints = false;
        if (res.originPoiId) {
          const oPoi = data.poiById.get(res.originPoiId);
          if (oPoi) {
            setOriginNodeId(findNearestNode(data.graph, oPoi.lon, oPoi.lat));
            setOriginPoiId(oPoi.id);
            updatedEndpoints = true;
          }
        }
        if (res.destPoiId) {
          const dPoi = data.poiById.get(res.destPoiId);
          if (dPoi) {
            setDestNodeId(findNearestNode(data.graph, dPoi.lon, dPoi.lat));
            setDestPoiId(dPoi.id);
            updatedEndpoints = true;
          }
        }
        if (updatedEndpoints) {
          setActivePresetId(null);
        }

        playTickSound('focus', soundEnabledRef.current);
        showToast(
          lang === 'zh'
            ? `已按意图更新穿巷路线 (${res.engine === 'live-llm' ? 'AI 实时编译' : '离线语义引擎'})`
            : `Route updated (${res.engine === 'live-llm' ? 'Live LLM' : 'Offline Semantic'})`
        );
      } finally {
        if (!controller.signal.aborted) {
          setAiLoading(false);
        }
      }
    },
    [data, dateStr, lang, minutesOfDay, mode, showToast]
  );

  const handleResetWeights = useCallback(() => {
    setWeights(DEFAULT_WEIGHTS);
  }, []);

  const handleExportGpx = useCallback(() => {
    if (!comparison) return;
    const blob = exportRouteGpx(comparison, mode, dateStr, minutesOfDay);
    const clockSlug = formatClock(minutesOfDay).replace(':', '');
    triggerDownload(blob, `shadewalk-${mode}-${dateStr}-${clockSlug}.gpx`);
    playTickSound('focus', soundEnabledRef.current);
    showToast(lang === 'zh' ? '已导出 GPX 穿巷步行轨迹' : 'GPX walking track exported');
  }, [comparison, dateStr, lang, minutesOfDay, mode, showToast]);

  const handleExportPostcard = useCallback(async () => {
    if (!comparison || !data) return;
    try {
      const blob = await exportPostcardPng({
        comparison,
        solar,
        mode,
        lang,
        buildings: data.buildings,
      });
      const clockSlug = formatClock(minutesOfDay).replace(':', '');
      triggerDownload(blob, `shadewalk-postcard-${mode}-${dateStr}-${clockSlug}.png`);
      playTickSound('focus', soundEnabledRef.current);
      showToast(lang === 'zh' ? '已生成双语明信片 PNG' : 'Bilingual route postcard PNG saved');
    } catch {
      showToast(lang === 'zh' ? '明信片生成失败，请重试' : 'Could not render postcard PNG');
    }
  }, [comparison, data, dateStr, lang, minutesOfDay, mode, showToast, solar]);

  // Global keyboard shortcuts: Space (timelapse), L (lang), M (mode), Cmd/Ctrl+K (focus intent)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setDrawerCollapsed(false);
        promptInputRef.current?.focus();
        return;
      }

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable ||
        transparencyOpen
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((prev) => !prev);
      } else if (e.key.toLowerCase() === 'l' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setLang((prev) => (prev === 'zh' ? 'en' : 'zh'));
      } else if (e.key.toLowerCase() === 'm' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setIsPlaying(false);
        setMode((prev) => {
          const next: WalkMode = prev === 'shade' ? 'sunlit' : 'shade';
          if (next === 'sunlit') {
            setDateStr('2026-12-15');
            setMinutesOfDay(15 * 60 + 10);
          } else {
            setDateStr('2026-07-15');
            setMinutesOfDay(14 * 60 + 30);
          }
          return next;
        });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [transparencyOpen]);

  return (
    <main className="app-shell">
      {/* Fullscreen 2.5D Architectural Map Viewport */}
      <div className="map-stage">
        {data ? (
          <MapViewport
            ref={mapRef}
            buildingsGeoJson={data.buildingsGeoJson}
            roadsGeoJson={data.roadsGeoJson}
            contextGeoJson={data.contextGeoJson}
            shadowGeoJson={shadowField?.shadowGeoJson ?? EMPTY_FC}
            comparison={comparison}
            solar={solar}
            mode={mode}
            lang={lang}
            motionTier={motionTier}
            is3D={is3D}
            originCoord={originCoord}
            destCoord={destCoord}
            activePoiId={selectedPoiId}
            onDragOrigin={handleDragOrigin}
            onDragDest={handleDragDest}
            onMapClickPick={handleMapClickPick}
            onSelectPoi={handleSelectPoi}
          />
        ) : null}
      </div>

      {/* Floating Minimal TopBar */}
      <TopBar
        lang={lang}
        mode={mode}
        is3D={is3D}
        motionTier={motionTier}
        soundEnabled={soundEnabled}
        exportDisabled={!comparison}
        onToggleLang={handleToggleLang}
        onToggle3D={handleToggle3D}
        onCycleMotionTier={handleCycleMotionTier}
        onToggleSound={handleToggleSound}
        onExportGpx={handleExportGpx}
        onExportPostcard={handleExportPostcard}
        onOpenTransparency={() => setTransparencyOpen(true)}
      />

      {/* Left Precision Drafting Workbench Drawer (Mobile Bottom Sheet) */}
      <ControlDrawer
        lang={lang}
        mode={mode}
        collapsed={drawerCollapsed}
        originName={originName}
        destName={destName}
        activePresetId={activePresetId}
        corridorPresets={CORRIDOR_PRESETS}
        moodChips={MOOD_CHIPS}
        weights={weights}
        comparison={comparison}
        selectedPoiId={selectedPoiId}
        aiLoading={aiLoading}
        aiResponse={aiResponse}
        liveLlmConfigured={liveLlmConfigured}
        promptInputRef={promptInputRef}
        onToggleCollapsed={() => setDrawerCollapsed((prev) => !prev)}
        onChangeMode={handleChangeMode}
        onSwapEndpoints={handleSwapEndpoints}
        onSelectPreset={handleSelectPreset}
        onSubmitIntent={handleSubmitIntent}
        onChangeWeights={setWeights}
        onResetWeights={handleResetWeights}
        onSelectPoi={handleSelectPoi}
      />

      {/* Hero Tactile Sundial Scrubber */}
      <SundialScrubber
        lang={lang}
        mode={mode}
        dateStr={dateStr}
        minutesOfDay={minutesOfDay}
        solar={solar}
        isPlaying={isPlaying}
        drawerCollapsed={drawerCollapsed}
        onScrubMinutes={handleScrubMinutes}
        onTogglePlay={handleTogglePlay}
        onStopPlay={handleStopPlay}
        onSelectDate={handleSelectDate}
        onTick={handleSundialTick}
      />

      {/* Data Provenance & Math Transparency Modal */}
      <TransparencyModal
        open={transparencyOpen}
        lang={lang}
        meta={data?.graph.meta ?? null}
        liveLlmConfigured={liveLlmConfigured}
        llmModel={llmModel}
        onClose={() => setTransparencyOpen(false)}
      />

      {/* Crisp Status Toast */}
      <div
        className={`toast-banner drafting-glass ${toastMsg ? 'is-visible' : ''}`}
        role="status"
        aria-live="polite"
      >
        {toastMsg || ''}
      </div>

      {/* Initial Dataset Loading / Error Veil */}
      {!data ? (
        <div className="app-loading-veil" role="status" aria-live="polite">
          <div className="app-loading-card drafting-glass">
            <h1 className="app-loading-title">
              {loadError
                ? lang === 'zh'
                  ? '街区地理数据加载失败'
                  : 'District dataset failed to load'
                : lang === 'zh'
                  ? '正在载入外滩源历史街区三维建筑与步行路网'
                  : 'Loading Shanghai Bund-Origin 3D buildings & road graph'}
            </h1>
            <p className="app-loading-sub">
              {loadError
                ? loadError
                : lang === 'zh'
                  ? '665 栋真实 OSM 建筑轮廓 / 2,256 条细分人行边离线加载中'
                  : '665 real OSM footprints and 2,256 subdivided pedestrian edges'}
            </p>
          </div>
        </div>
      ) : null}
    </main>
  );
}
