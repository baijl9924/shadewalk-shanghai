import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AiIntentResponse,
  BuildingRecord,
  CorridorPreset,
  CuratedPoi,
  Lang,
  LiveAmapShop,
  LiveRouteBriefResponse,
  LiveWeatherData,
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
import { AlleyWalkStage } from './ui/AlleyWalkStage';
import { SoundscapeEngine } from './audio/SoundscapeEngine';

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

const FALLBACK_ORIGIN: [number, number] = [121.4864, 31.2244];
const FALLBACK_DEST: [number, number] = [121.493505, 31.218154];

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
  const [liveWeather, setLiveWeather] = useState<LiveWeatherData | null>(null);
  const [liveShops, setLiveShops] = useState<LiveAmapShop[]>([]);
  const [liveShopsLoading, setLiveShopsLoading] = useState<boolean>(false);
  const [routeBrief, setRouteBrief] = useState<LiveRouteBriefResponse | null>(null);
  const [routeBriefLoading, setRouteBriefLoading] = useState<boolean>(false);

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
  const [activePostcardPoi, setActivePostcardPoi] = useState<CuratedPoi | null>(null);
  const [walkActive, setWalkActive] = useState<boolean>(false);
  const [walkPaused, setWalkPaused] = useState<boolean>(false);
  const [contrastMainStrip, setContrastMainStrip] = useState<boolean>(false);
  const [walkMuted, setWalkMuted] = useState<boolean>(false);
  const [voiceSpeaking, setVoiceSpeaking] = useState<boolean>(false);
  const [voicePoiId, setVoicePoiId] = useState<string | null>(null);
  const [walkStreetName, setWalkStreetName] = useState<string>('滇池路');
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [aiLoading, setAiLoading] = useState<boolean>(false);
  const [aiResponse, setAiResponse] = useState<AiIntentResponse | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const soundscapeRef = useRef<SoundscapeEngine | null>(null);
  const walkProgressBarRef = useRef<HTMLDivElement>(null);
  const walkProgressRef = useRef<number>(0);
  const walkBearingRef = useRef<number>(-14);
  const walkVisitedPoisRef = useRef<Set<string>>(new Set());
  const walkRafRef = useRef<number | null>(null);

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
          weatherData,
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
          fetch('/api/weather')
            .then((r) => (r.ok ? (r.json() as Promise<LiveWeatherData>) : null))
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
        if (weatherData) {
          setLiveWeather(weatherData);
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

  // Cleanup timers, audio engine and pending requests on unmount
  useEffect(() => {
    soundscapeRef.current = new SoundscapeEngine((speaking, pid) => {
      setVoiceSpeaking(speaking);
      setVoicePoiId(speaking ? pid : null);
    });
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      if (walkRafRef.current !== null) cancelAnimationFrame(walkRafRef.current);
      aiAbortRef.current?.abort();
      soundscapeRef.current?.dispose();
      soundscapeRef.current = null;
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
    if (!data) return lang === 'zh' ? '豫园南缘路口' : 'South Yuyuan Edge';
    if (originPoiId) {
      const p = data.poiById.get(originPoiId);
      if (p) return lang === 'zh' ? p.nameZh : p.nameEn;
    }
    return findNearbyLabelForCoord(originCoord, data.pois, data.graph, originNodeId, lang);
  }, [data, originPoiId, originCoord, originNodeId, lang]);

  const destName = useMemo(() => {
    if (!data) return lang === 'zh' ? '小南门警钟楼' : 'Xiaonanmen Bell Tower';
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
      setActivePostcardPoi(poi);
      const bearing = computeLocalStreetBearing(poi, comparison?.recommended.coords);
      mapRef.current?.flyToPoi(poi, bearing);
      playTickSound('focus', soundEnabledRef.current);
    },
    [comparison]
  );

  const handlePlayPoiVoice = useCallback(
    (poi: CuratedPoi) => {
      const engine = soundscapeRef.current;
      if (!engine) return;
      engine.unlockAudioOnGesture();
      if (voiceSpeaking && voicePoiId === poi.id) {
        engine.stopVoice();
        return;
      }
      setWalkMuted(false);
      engine.setMuted(false);
      setSelectedPoiId(poi.id);
      setActivePostcardPoi(poi);
      void engine.playPoiNarration(poi.id, lang);
    },
    [lang, voicePoiId, voiceSpeaking]
  );

  const handleStartAlleyWalk = useCallback(
    (startOnMainStrip = false) => {
      if (!comparison) return;
      const engine = soundscapeRef.current;
      engine?.unlockAudioOnGesture();
      setWalkMuted(false);
      engine?.setMuted(false);
      setIsPlaying(false);
      walkProgressRef.current = 0;
      walkVisitedPoisRef.current.clear();
      setContrastMainStrip(startOnMainStrip);
      setWalkPaused(false);
      setWalkActive(true);

      const initialStreet =
        (lang === 'zh'
          ? comparison.matchedPois[0]?.streetZh
          : comparison.matchedPois[0]?.streetEn) ||
        comparison.recommended.streetSegments[0]?.[lang === 'zh' ? 'nameZh' : 'nameEn'] ||
        (lang === 'zh' ? '乔家路' : 'Qiaojia Rd');
      setWalkStreetName(initialStreet);

      engine?.setScene(startOnMainStrip ? 'sun-crowd' : 'shaded-alley', true);

      if (!startOnMainStrip && comparison.matchedPois[0]) {
        const firstPoi = comparison.matchedPois[0];
        walkVisitedPoisRef.current.add(firstPoi.id);
        setActivePostcardPoi(firstPoi);
        setSelectedPoiId(firstPoi.id);
        void engine?.playPoiNarration(firstPoi.id, lang);
      } else {
        setActivePostcardPoi(null);
      }
    },
    [comparison, lang]
  );

  const handleToggleWalkContrast = useCallback(() => {
    const engine = soundscapeRef.current;
    engine?.unlockAudioOnGesture();
    setContrastMainStrip((prev) => {
      const next = !prev;
      engine?.stopVoice();
      engine?.setScene(next ? 'sun-crowd' : 'shaded-alley', !walkPaused);
      if (next) {
        setActivePostcardPoi(null);
        showToast(
          lang === 'zh'
            ? '已切至暴晒吵闹主路 — 听听区别，再点拐进阴凉老巷'
            : 'Switched to crowded sun-exposed main strip — compare the sound & glare'
        );
      } else {
        showToast(
          lang === 'zh'
            ? '已拐回高楼阴凉老巷，瞬间降温降噪'
            : 'Stepped back into shaded heritage alley — cool & calm'
        );
      }
      return next;
    });
  }, [lang, showToast, walkPaused]);

  const handleToggleWalkPause = useCallback(() => {
    setWalkPaused((prev) => {
      const next = !prev;
      soundscapeRef.current?.setScene(
        contrastMainStrip ? 'sun-crowd' : 'shaded-alley',
        !next
      );
      return next;
    });
  }, [contrastMainStrip]);

  const handleToggleWalkMute = useCallback(() => {
    setWalkMuted((prev) => {
      const next = !prev;
      soundscapeRef.current?.setMuted(next);
      return next;
    });
  }, []);

  const handleExitAlleyWalk = useCallback(() => {
    setWalkActive(false);
    setWalkPaused(false);
    setContrastMainStrip(false);
    setActivePostcardPoi(null);
    soundscapeRef.current?.stopVoice();
    soundscapeRef.current?.setScene('idle', false);
    mapRef.current?.setWalkerPose(null);
    mapRef.current?.resetView();
  }, []);

  const handleNextWalkStop = useCallback(() => {
    if (!comparison || comparison.matchedPois.length === 0) return;
    const pois = comparison.matchedPois;
    const curIdx = activePostcardPoi ? pois.findIndex((p) => p.id === activePostcardPoi.id) : -1;
    const nextPoi = pois[(curIdx + 1) % pois.length];
    if (!nextPoi) return;
    setContrastMainStrip(false);
    soundscapeRef.current?.setScene('shaded-alley', !walkPaused);
    setActivePostcardPoi(nextPoi);
    setSelectedPoiId(nextPoi.id);
    walkVisitedPoisRef.current.add(nextPoi.id);
    const bearing = computeLocalStreetBearing(nextPoi, comparison.recommended.coords) ?? walkBearingRef.current;
    walkBearingRef.current = bearing;
    mapRef.current?.setWalkerPose([nextPoi.lon, nextPoi.lat], bearing, false);
    mapRef.current?.setWalkCamera([nextPoi.lon, nextPoi.lat], bearing, 65, 17.8, 650);
    void soundscapeRef.current?.playPoiNarration(nextPoi.id, lang);
  }, [activePostcardPoi, comparison, lang, walkPaused]);

  // 120Hz Low-Altitude Street-Level Guided Walk rAF Loop (ZERO React setState per frame!)
  useEffect(() => {
    if (!walkActive || !comparison) {
      mapRef.current?.setWalkerPose(null);
      return;
    }

    const coords = contrastMainStrip
      ? comparison.baseline.coords
      : comparison.recommended.coords;
    if (!coords || coords.length < 2) return;

    const segCum = new Float64Array(coords.length);
    const cosLat = Math.cos((31.24 * Math.PI) / 180);
    let totalMeters = 0;
    for (let i = 1; i < coords.length; i++) {
      const dx = (coords[i][0] - coords[i - 1][0]) * 111320 * cosLat;
      const dy = (coords[i][1] - coords[i - 1][1]) * 111320;
      totalMeters += Math.hypot(dx, dy);
      segCum[i] = totalMeters;
    }
    if (totalMeters < 5) return;

    const WALK_DURATION_SEC = 28;
    let lastTs = performance.now();
    let lastCamTs = 0;

    const sampleAt = (frac: number): { lon: number; lat: number; bearing: number } => {
      const dist = Math.max(0, Math.min(1, frac)) * totalMeters;
      let lo = 0;
      let hi = coords.length - 1;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1;
        if (segCum[mid] <= dist) lo = mid;
        else hi = mid;
      }
      const span = Math.max(0.001, segCum[hi] - segCum[lo]);
      const t = (dist - segCum[lo]) / span;
      const lon = coords[lo][0] + (coords[hi][0] - coords[lo][0]) * t;
      const lat = coords[lo][1] + (coords[hi][1] - coords[lo][1]) * t;
      const lookHi = Math.min(coords.length - 1, hi + 1);
      const dLon = (coords[lookHi][0] - coords[lo][0]) * cosLat;
      const dLat = coords[lookHi][1] - coords[lo][1];
      const bearing = ((Math.atan2(dLon, dLat) * 180) / Math.PI + 360) % 360;
      return { lon, lat, bearing };
    };

    // Initial swoop down into the street canyon
    const startSample = sampleAt(walkProgressRef.current);
    walkBearingRef.current = startSample.bearing;
    mapRef.current?.setWalkerPose([startSample.lon, startSample.lat], startSample.bearing, contrastMainStrip);
    mapRef.current?.setWalkCamera([startSample.lon, startSample.lat], startSample.bearing, 65, 17.7, 720);

    const step = (now: number) => {
      const dtSec = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;

      if (!walkPaused) {
        walkProgressRef.current = (walkProgressRef.current + dtSec / WALK_DURATION_SEC) % 1;
        if (walkProgressRef.current < 0.015) {
          walkVisitedPoisRef.current.clear();
        }
      }

      const frac = walkProgressRef.current;
      if (walkProgressBarRef.current) {
        walkProgressBarRef.current.style.transform = `scaleX(${Math.max(0.01, frac)})`;
      }

      const cur = sampleAt(frac);
      // Smooth angular slerp so street turns glide like a Steadicam
      let diff = ((cur.bearing - walkBearingRef.current + 540) % 360) - 180;
      walkBearingRef.current = (walkBearingRef.current + diff * Math.min(1, dtSec * 3.2) + 360) % 360;

      mapRef.current?.setWalkerPose([cur.lon, cur.lat], walkBearingRef.current, contrastMainStrip);

      // Update camera smoothly after initial 720ms swoop completes
      if (!walkPaused && now - lastCamTs >= 40) {
        lastCamTs = now;
        mapRef.current?.setWalkCamera([cur.lon, cur.lat], walkBearingRef.current, 65, 17.7, 0);
      }

      // Check proximity to curated heritage corners along shaded alley (< 58m)
      if (!contrastMainStrip && !walkPaused) {
        for (const poi of comparison.matchedPois) {
          if (walkVisitedPoisRef.current.has(poi.id)) continue;
          const dx = (poi.lon - cur.lon) * 111320 * cosLat;
          const dy = (poi.lat - cur.lat) * 111320;
          if (dx * dx + dy * dy <= 58 * 58) {
            walkVisitedPoisRef.current.add(poi.id);
            setActivePostcardPoi(poi);
            setSelectedPoiId(poi.id);
            setWalkStreetName(lang === 'zh' ? poi.streetZh : poi.streetEn);
            void soundscapeRef.current?.playPoiNarration(poi.id, lang);
            break;
          }
        }
      }

      walkRafRef.current = requestAnimationFrame(step);
    };

    const delayTimer = window.setTimeout(() => {
      lastTs = performance.now();
      walkRafRef.current = requestAnimationFrame(step);
    }, 680);

    return () => {
      window.clearTimeout(delayTimer);
      if (walkRafRef.current !== null) {
        cancelAnimationFrame(walkRafRef.current);
        walkRafRef.current = null;
      }
    };
  }, [walkActive, walkPaused, contrastMainStrip, comparison, lang]);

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

  // Fetch live AMap open independent shops around current route midpoint (server-cached 5min, zero external browser requests)
  const routeMidKey = useMemo(() => {
    const coords = comparison?.recommended.coords;
    if (!coords || coords.length === 0) return null;
    const mid = coords[Math.floor(coords.length / 2)];
    return `${mid[0].toFixed(3)},${mid[1].toFixed(3)}`;
  }, [comparison?.recommended.coords]);

  useEffect(() => {
    if (!routeMidKey) return;
    const [lonStr, latStr] = routeMidKey.split(',');
    let cancelled = false;
    setLiveShopsLoading(true);
    fetch(`/api/live-pois?lon=${lonStr}&lat=${latStr}&kind=all`)
      .then((r) => (r.ok ? r.json() : null))
      .then((res: { live?: boolean; shops?: LiveAmapShop[] } | null) => {
        if (!cancelled && res?.shops) {
          setLiveShops(res.shops);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLiveShopsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [routeMidKey]);

  const handleApplyWeatherWeights = useCallback(() => {
    if (!liveWeather?.live) return;
    setIsPlaying(false);
    setWeights(liveWeather.suggestedWeights);
    if (liveWeather.glareLevel === 'rain' || liveWeather.glareLevel === 'overcast') {
      setMode('shade');
    } else {
      setMode(liveWeather.suggestedMode);
      if (liveWeather.suggestedMode === 'sunlit') {
        setDateStr('2026-12-15');
        setMinutesOfDay(13 * 60 + 30);
      }
    }
    playTickSound('reroute', soundEnabledRef.current);
    showToast(lang === 'zh' ? liveWeather.adviceZh : liveWeather.adviceEn);
  }, [lang, liveWeather, showToast]);

  const handleGenerateRouteBrief = useCallback(async () => {
    if (!comparison || routeBriefLoading) return;
    setRouteBriefLoading(true);
    try {
      const streets = comparison.recommended.streetSegments
        .map((s) => (lang === 'zh' ? s.nameZh : s.nameEn))
        .filter((n) => n && n !== '无名支巷')
        .slice(0, 4);
      const gems = comparison.matchedPois.map((p) => (lang === 'zh' ? p.nameZh : p.nameEn));
      const weatherSummary = liveWeather?.live
        ? `${liveWeather.tempC ?? '--'}°C ${liveWeather.conditionZh}, 直射辐射 ${liveWeather.directRadiationWm2 ?? '--'} W/m², UV ${liveWeather.uvIndex ?? '--'}`
        : mode === 'sunlit'
          ? '冬日晴朗斜阳'
          : '盛夏晴空日照';

      const resp = await fetch('/api/route-brief', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          streets,
          gems,
          primaryPct: Math.round(
            (mode === 'sunlit' ? comparison.recommended.sunlitRatio : comparison.recommended.shadowRatio) *
              100
          ),
          crowdReductionPct: Math.round(comparison.crowdReductionPct),
          weatherSummary,
          sidewalkAdvice:
            lang === 'zh'
              ? comparison.recommended.sidewalkAdviceZh
              : comparison.recommended.sidewalkAdviceEn,
        }),
      });
      if (resp.ok) {
        const brief = (await resp.json()) as LiveRouteBriefResponse;
        setRouteBrief(brief);
        playTickSound('focus', soundEnabledRef.current);
      }
    } catch {
      showToast(lang === 'zh' ? '导览生成失败，请稍后重试' : 'Could not generate live walk brief');
    } finally {
      setRouteBriefLoading(false);
    }
  }, [comparison, lang, liveWeather, mode, routeBriefLoading, showToast]);

  const handleFocusLiveShop = useCallback(
    (shop: LiveAmapShop) => {
      playTickSound('focus', soundEnabledRef.current);
      mapRef.current?.flyToPoi(
        {
          id: shop.id,
          lon: shop.lon,
          lat: shop.lat,
          x: 0,
          y: 0,
          category: 'coffee',
          nameZh: shop.name,
          nameEn: shop.name,
          streetZh: shop.address,
          streetEn: shop.address,
          storyZh: '',
          storyEn: '',
          viewpointZh: '',
          viewpointEn: '',
          inboundTipZh: '',
          inboundTipEn: '',
          aliases: [],
        },
        20
      );
      showToast(
        lang === 'zh'
          ? `已定位实况小店：${shop.name}${shop.opentimeToday ? `（营业 ${shop.opentimeToday}）` : ''}`
          : `Focused live shop: ${shop.name}`
      );
    },
    [lang, showToast]
  );

  const handleSetLiveShopAsDest = useCallback(
    (shop: LiveAmapShop) => {
      if (!data) return;
      const nearest = findNearestNode(data.graph, shop.lon, shop.lat);
      setActivePresetId(null);
      setDestPoiId(null);
      setDestNodeId(nearest);
      playTickSound('reroute', soundEnabledRef.current);
      mapRef.current?.triggerRerouteEffect([shop.lon, shop.lat]);
      showToast(
        lang === 'zh'
          ? `已将「${shop.name}」设为穿巷终点 B`
          : `Set "${shop.name}" as destination B`
      );
    },
    [data, lang, showToast]
  );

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
            setMinutesOfDay(13 * 60 + 30);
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
        liveWeather={liveWeather}
        onApplyWeatherWeights={handleApplyWeatherWeights}
        onToggleLang={handleToggleLang}
        onToggle3D={handleToggle3D}
        onCycleMotionTier={handleCycleMotionTier}
        onToggleSound={handleToggleSound}
        onExportGpx={handleExportGpx}
        onExportPostcard={handleExportPostcard}
        onOpenTransparency={() => setTransparencyOpen(true)}
      />

      {/* Left Editorial Illustrated Walk Card (Auto-collapses cleanly during Immersive Walk) */}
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
        liveWeather={liveWeather}
        liveShops={liveShops}
        liveShopsLoading={liveShopsLoading}
        routeBrief={routeBrief}
        routeBriefLoading={routeBriefLoading}
        walkActive={walkActive}
        voicePoiId={voicePoiId}
        promptInputRef={promptInputRef}
        onToggleCollapsed={() => setDrawerCollapsed((prev) => !prev)}
        onChangeMode={handleChangeMode}
        onSwapEndpoints={handleSwapEndpoints}
        onSelectPreset={handleSelectPreset}
        onSubmitIntent={handleSubmitIntent}
        onChangeWeights={setWeights}
        onResetWeights={handleResetWeights}
        onSelectPoi={handleSelectPoi}
        onStartAlleyWalk={handleStartAlleyWalk}
        onPlayPoiVoice={handlePlayPoiVoice}
        onGenerateRouteBrief={handleGenerateRouteBrief}
        onFocusLiveShop={handleFocusLiveShop}
        onSetLiveShopAsDest={handleSetLiveShopAsDest}
      />

      {/* Illustrated Watercolor Postcard Spotlight + 120Hz Acoustic Alley Walk Dock */}
      <AlleyWalkStage
        lang={lang}
        mode={mode}
        walkActive={walkActive}
        walkPaused={walkPaused}
        contrastMainStrip={contrastMainStrip}
        soundMuted={walkMuted}
        voiceSpeaking={voiceSpeaking}
        activeStoryPoi={activePostcardPoi}
        currentStreetName={walkStreetName}
        progressBarRef={walkProgressBarRef}
        onTogglePause={handleToggleWalkPause}
        onToggleContrast={handleToggleWalkContrast}
        onNextStop={handleNextWalkStop}
        onExitWalk={handleExitAlleyWalk}
        onToggleMute={handleToggleWalkMute}
        onPlayPoiVoice={handlePlayPoiVoice}
        onClosePostcard={() => {
          setActivePostcardPoi(null);
          soundscapeRef.current?.stopVoice();
        }}
      />

      {/* Hero Tactile Sundial Scrubber (cleanly yields bottom center while in Alley Walk) */}
      {!walkActive ? (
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
      ) : null}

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
                  ? '正在载入上海老城厢秘巷三维建筑与步行路网'
                  : 'Loading Hidden Old City Shanghai 3D buildings & alley graph'}
            </h1>
            <p className="app-loading-sub">
              {loadError
                ? loadError
                : lang === 'zh'
                  ? '886 栋真实 OSM 建筑轮廓 / 3,975 条细分老城巷道离线加载中'
                  : '886 real OSM footprints and 3,975 subdivided Old City alley edges'}
            </p>
          </div>
        </div>
      ) : null}
    </main>
  );
}
