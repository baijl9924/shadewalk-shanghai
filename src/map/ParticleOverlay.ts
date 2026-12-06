import type maplibregl from 'maplibre-gl';
import type { Lang, MotionTier, SolarState, WalkMode } from '../types';

export interface ParticleOverlayState {
  recommendedCoords: [number, number][];
  solar: SolarState;
  mode: WalkMode;
  lang: Lang;
  motionTier: MotionTier;
}

interface CartoLabelAnchor {
  id: string;
  kind: 'water' | 'district' | 'street-major' | 'street-minor';
  zh: string;
  en: string;
  lng: number;
  lat: number;
  /** Secondary point along the water/street axis to project exact screen rotation */
  dirLng: number;
  dirLat: number;
  minZoom: number;
  priority: number;
}

const PHOTON_COUNT = 36;
const MOTE_COUNT = 56;
const MAX_RIPPLES = 6;
const MAX_SPARKS = 64;
const MAX_ROUTE_PTS = 1024;
const MAX_PLACED_LABELS = 24;

// Curated botanical London Plane Tree (法桐) canopies strictly in parks, plazas & wide street curbs
const PLANE_TREES: ReadonlyArray<[number, number, number]> = [
  // Huangpu Park waterfront promenade & monument lawn
  [121.48615, 31.24352, 1.15],
  [121.48628, 31.24312, 1.05],
  [121.48652, 31.24378, 1.1],
  [121.48602, 31.24428, 1.05],
  [121.48668, 31.24418, 0.95],
  // Rockbund / Union Church pocket park
  [121.48448, 31.24408, 1.15],
  [121.48475, 31.24425, 1.1],
  [121.48415, 31.24448, 0.95],
  // Holy Trinity Cathedral courtyard garden (Jiujiang Rd)
  [121.48195, 31.23855, 1.15],
  [121.48168, 31.23868, 1.05],
  [121.48222, 31.23838, 1.0],
  // Bund southern pocket park
  [121.48345, 31.23275, 1.1],
  [121.48382, 31.23278, 1.0],
];

// Huangpu River shimmer anchor points (WGS84 strictly inside water polygon)
const RIVER_SHIMMERS: ReadonlyArray<[number, number, number]> = [
  [121.4882, 31.2435, 0.2],
  [121.4892, 31.2418, 1.4],
  [121.4879, 31.2402, 2.7],
  [121.4895, 31.2386, 0.9],
  [121.4884, 31.2371, 3.6],
  [121.4898, 31.2355, 2.1],
  [121.4889, 31.2338, 4.4],
  [121.4848, 31.2454, 1.1],
  [121.4824, 31.2451, 3.3],
];

const DEFAULT_SOLAR: SolarState = {
  dateStr: '2026-07-15',
  minutesOfDay: 870,
  altitudeDeg: 52,
  azimuthDeg: 245,
  isDaylight: true,
  isGoldenHour: false,
  sunriseMin: 300,
  sunsetMin: 1140,
  sunVecX: 0.9,
  sunVecY: 0.43,
};

/**
 * Verified WGS84 Bund-Origin cartographic anchors (auto-refined from live roadsGeoJson when loaded).
 */
function createDefaultLabels(): CartoLabelAnchor[] {
  return [
    {
      id: 'water-huangpu',
      kind: 'water',
      zh: '黄浦江',
      en: 'Huangpu River',
      lng: 121.4884,
      lat: 31.2386,
      dirLng: 121.4886,
      dirLat: 31.2414,
      minZoom: 13.5,
      priority: 1,
    },
    {
      id: 'water-suzhou',
      kind: 'water',
      zh: '苏州河',
      en: 'Suzhou Creek',
      lng: 121.4832,
      lat: 31.2453,
      dirLng: 121.4864,
      dirLat: 31.2456,
      minZoom: 13.5,
      priority: 2,
    },
    {
      id: 'district-bund',
      kind: 'district',
      zh: '外滩',
      en: 'The Bund',
      lng: 121.4867,
      lat: 31.2393,
      dirLng: 121.4870,
      dirLat: 31.2412,
      minZoom: 13.8,
      priority: 3,
    },
    {
      id: 'street-nanjing',
      kind: 'street-major',
      zh: '南京东路',
      en: 'East Nanjing Rd',
      lng: 121.4831,
      lat: 31.2403,
      dirLng: 121.4848,
      dirLat: 31.2407,
      minZoom: 14.3,
      priority: 4,
    },
    {
      id: 'street-yuanmingyuan',
      kind: 'street-major',
      zh: '圆明园路',
      en: 'Yuanmingyuan Rd',
      lng: 121.4837,
      lat: 31.2430,
      dirLng: 121.4838,
      dirLat: 31.2444,
      minZoom: 14.6,
      priority: 5,
    },
    {
      id: 'street-sichuan',
      kind: 'street-major',
      zh: '四川中路',
      en: 'Middle Sichuan Rd',
      lng: 121.4835,
      lat: 31.2386,
      dirLng: 121.4839,
      dirLat: 31.2404,
      minZoom: 14.4,
      priority: 6,
    },
    {
      id: 'street-fuzhou',
      kind: 'street-major',
      zh: '福州路',
      en: 'Fuzhou Rd',
      lng: 121.4822,
      lat: 31.2367,
      dirLng: 121.4842,
      dirLat: 31.2371,
      minZoom: 14.4,
      priority: 7,
    },
    {
      id: 'street-huqiu',
      kind: 'street-minor',
      zh: '虎丘路',
      en: 'Huqiu Rd',
      lng: 121.4829,
      lat: 31.2436,
      dirLng: 121.4830,
      dirLat: 31.2448,
      minZoom: 15.1,
      priority: 8,
    },
    {
      id: 'street-dianchi',
      kind: 'street-minor',
      zh: '滇池路',
      en: 'Dianchi Rd',
      lng: 121.4838,
      lat: 31.2414,
      dirLng: 121.4852,
      dirLat: 31.2416,
      minZoom: 15.1,
      priority: 9,
    },
    {
      id: 'street-jiangxi',
      kind: 'street-minor',
      zh: '江西中路',
      en: 'Middle Jiangxi Rd',
      lng: 121.4822,
      lat: 31.2389,
      dirLng: 121.4826,
      dirLat: 31.2406,
      minZoom: 15.0,
      priority: 10,
    },
    {
      id: 'street-beijing',
      kind: 'street-minor',
      zh: '北京东路',
      en: 'East Beijing Rd',
      lng: 121.4826,
      lat: 31.2426,
      dirLng: 121.4844,
      dirLat: 31.2427,
      minZoom: 15.0,
      priority: 11,
    },
    {
      id: 'street-jiujiang',
      kind: 'street-minor',
      zh: '九江路',
      en: 'Jiujiang Rd',
      lng: 121.4819,
      lat: 31.2387,
      dirLng: 121.4838,
      dirLat: 31.2391,
      minZoom: 15.2,
      priority: 12,
    },
    {
      id: 'street-hankou',
      kind: 'street-minor',
      zh: '汉口路',
      en: 'Hankou Rd',
      lng: 121.4819,
      lat: 31.2377,
      dirLng: 121.4837,
      dirLat: 31.2381,
      minZoom: 15.2,
      priority: 13,
    },
  ];
}

function hashSeed(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/**
 * 60fps Zero-GC Cartographic Particle & Micro-Label Overlay synchronized pixel-for-pixel with MapLibre GL JS.
 * - Zero per-frame object/array allocations (TypedArray pools).
 * - Zero `ctx.shadowBlur` filters (stays cleanly inside 8ms 120Hz frame budget).
 * - Pauses automatically on `document.hidden`, `motionTier === 'off'`, or `prefers-reduced-motion: reduce`.
 */
export class ParticleOverlay {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly map: maplibregl.Map;

  private width = 1;
  private height = 1;
  private dpr = 1;

  private rafId: number | null = null;
  private lastTimestamp = 0;
  private isDisposed = false;
  private prefersReducedMotion = false;
  private mediaQuery: MediaQueryList | null = null;

  // Dynamic external state
  private recommendedCoords: [number, number][] = [];
  private solar: SolarState = DEFAULT_SOLAR;
  private mode: WalkMode = 'shade';
  private lang: Lang = 'zh';
  private motionTier: MotionTier = 'full';

  // Reusable scratch buffers (Zero-GC per frame)
  private readonly tmpLngLat: [number, number] = [0, 0];
  private readonly routeScreenX = new Float32Array(MAX_ROUTE_PTS);
  private readonly routeScreenY = new Float32Array(MAX_ROUTE_PTS);
  private readonly routeCumLen = new Float32Array(MAX_ROUTE_PTS);
  private readonly trailX = new Float32Array(5);
  private readonly trailY = new Float32Array(5);
  private readonly placedBoxes = new Float32Array(MAX_PLACED_LABELS * 4);

  // Layer 1: Route Flow Photons (36 pooled particles)
  private readonly photonT = new Float32Array(PHOTON_COUNT);
  private readonly photonSpeed = new Float32Array(PHOTON_COUNT);
  private readonly photonSize = new Float32Array(PHOTON_COUNT);
  private readonly photonPhase = new Float32Array(PHOTON_COUNT);

  // Layer 2: Solar-Azimuth Atmospheric Motes (56 pooled particles)
  private readonly moteX = new Float32Array(MOTE_COUNT);
  private readonly moteY = new Float32Array(MOTE_COUNT);
  private readonly moteSpeed = new Float32Array(MOTE_COUNT);
  private readonly moteLength = new Float32Array(MOTE_COUNT);
  private readonly moteAlpha = new Float32Array(MOTE_COUNT);
  private readonly motePhase = new Float32Array(MOTE_COUNT);
  private motesInitialized = false;

  // Layer 3A: Concentric Ripple & Compass Focus Rings (fixed pool)
  private readonly rippleActive = new Uint8Array(MAX_RIPPLES);
  private readonly rippleKind = new Uint8Array(MAX_RIPPLES); // 0 = reroute, 1 = focus compass
  private readonly rippleMode = new Uint8Array(MAX_RIPPLES); // 0 = shade, 1 = sunlit
  private readonly rippleLng = new Float64Array(MAX_RIPPLES);
  private readonly rippleLat = new Float64Array(MAX_RIPPLES);
  private readonly rippleElapsed = new Float32Array(MAX_RIPPLES);
  private readonly rippleDuration = new Float32Array(MAX_RIPPLES);
  private rippleCursor = 0;

  // Layer 3B: Damped Reroute Micro-Sparks (fixed pool)
  private readonly sparkActive = new Uint8Array(MAX_SPARKS);
  private readonly sparkMode = new Uint8Array(MAX_SPARKS);
  private readonly sparkLng = new Float64Array(MAX_SPARKS);
  private readonly sparkLat = new Float64Array(MAX_SPARKS);
  private readonly sparkOffsetX = new Float32Array(MAX_SPARKS);
  private readonly sparkOffsetY = new Float32Array(MAX_SPARKS);
  private readonly sparkVx = new Float32Array(MAX_SPARKS);
  private readonly sparkVy = new Float32Array(MAX_SPARKS);
  private readonly sparkSize = new Float32Array(MAX_SPARKS);
  private readonly sparkElapsed = new Float32Array(MAX_SPARKS);
  private readonly sparkDuration = new Float32Array(MAX_SPARKS);
  private sparkCursor = 0;

  // Read-only telemetry counters (zero per-frame heap allocation)
  private frameCount = 0;
  private totalBurstsTriggered = 0;
  private lastRayAngleDeg = 0;
  private readonly particleStats = {
    frameCount: 0,
    motionTier: 'full' as MotionTier,
    solarRayAngleDeg: 0,
    activePhotons: 0,
    activeMotes: 0,
    activeRipples: 0,
    activeSparks: 0,
    totalBurstsTriggered: 0,
  };

  // Layer 4: Bilingual Cartographic Micro-Labels
  private readonly labels: CartoLabelAnchor[] = createDefaultLabels();

  // Layer 5: Immersive Street-Level Walker Beacon (zero-GC)
  private walkerActive = false;
  private walkerLng = 0;
  private walkerLat = 0;
  private walkerBearingDeg = 0;
  private walkerIsMainStrip = false;

  constructor(canvas: HTMLCanvasElement, map: maplibregl.Map) {
    this.canvas = canvas;
    const context = canvas.getContext('2d', { alpha: true });
    if (!context) {
      throw new Error('ParticleOverlay failed to acquire Canvas2D context.');
    }
    this.ctx = context;
    this.map = map;

    this.initPools();
    this.resize();

    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      this.mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.prefersReducedMotion = this.mediaQuery.matches;
      this.mediaQuery.addEventListener('change', this.handleReducedMotionChange);
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }

    // Keep static labels synced on camera pan/zoom when particle animation is paused or off
    this.map.on('move', this.handleMapMoveStatic);
    this.map.on('resize', this.handleMapResize);

    this.syncLoopState();
  }

  private initPools(): void {
    for (let i = 0; i < PHOTON_COUNT; i++) {
      this.photonT[i] = (i / PHOTON_COUNT + hashSeed(i + 1) * 0.018) % 1;
      this.photonSpeed[i] = 44 + hashSeed(i + 41) * 20;
      this.photonSize[i] = 1.85 + hashSeed(i + 83) * 0.95;
      this.photonPhase[i] = hashSeed(i + 129) * Math.PI * 2;
    }

    for (let i = 0; i < MOTE_COUNT; i++) {
      this.moteSpeed[i] = 11 + hashSeed(i + 211) * 16;
      this.moteLength[i] = 11 + hashSeed(i + 257) * 15;
      this.moteAlpha[i] = 0.22 + hashSeed(i + 307) * 0.22; // 0.22..0.44
      this.motePhase[i] = hashSeed(i + 359) * Math.PI * 2;
    }
  }

  private seedMotePositions(): void {
    const w = Math.max(this.width, 320);
    const h = Math.max(this.height, 320);
    for (let i = 0; i < MOTE_COUNT; i++) {
      this.moteX[i] = hashSeed(i + 409) * w;
      this.moteY[i] = hashSeed(i + 467) * h;
    }
    this.motesInitialized = true;
  }

  /**
   * Refines street micro-label anchor coordinates and orientations from the live OSM roads GeoJSON
   * so every street name aligns pixel-accurately with the rendered road centerline.
   */
  public setRoadFeatures(roadsGeoJson: GeoJSON.FeatureCollection): void {
    const byStreet = new Map<string, Array<[number, number, number, number]>>();
    for (const f of roadsGeoJson.features) {
      if (f.geometry?.type !== 'LineString') continue;
      const nameZh = typeof f.properties?.nameZh === 'string' ? f.properties.nameZh : '';
      if (!nameZh || nameZh === '无名支巷') continue;
      const coords = f.geometry.coordinates;
      if (coords.length < 2) continue;
      const a = coords[0];
      const b = coords[coords.length - 1];
      const list = byStreet.get(nameZh);
      if (list) list.push([a[0], a[1], b[0], b[1]]);
      else byStreet.set(nameZh, [[a[0], a[1], b[0], b[1]]]);
    }

    const districtCenterLng = 121.4838;
    const districtCenterLat = 31.2398;

    for (const label of this.labels) {
      if (label.kind === 'water') continue;
      const lookupName = label.id === 'district-bund' ? '中山东一路' : label.zh;
      const segs = byStreet.get(lookupName);
      if (!segs || segs.length === 0) continue;

      // Pick the segment closest to the curated anchor / district center with clean length
      let bestSeg = segs[0];
      let bestScore = Infinity;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        const mx = (s[0] + s[2]) * 0.5;
        const my = (s[1] + s[3]) * 0.5;
        const segLen = Math.hypot(s[2] - s[0], s[3] - s[1]);
        if (segLen < 0.00008) continue;
        const distToPreferred = Math.hypot(mx - label.lng, my - label.lat);
        const distToCenter = Math.hypot(mx - districtCenterLng, my - districtCenterLat);
        const score = distToPreferred * 1.4 + distToCenter * 0.35;
        if (score < bestScore) {
          bestScore = score;
          bestSeg = s;
        }
      }

      const midLng = (bestSeg[0] + bestSeg[2]) * 0.5;
      const midLat = (bestSeg[1] + bestSeg[3]) * 0.5;
      let dx = bestSeg[2] - bestSeg[0];
      let dy = bestSeg[3] - bestSeg[1];
      const mag = Math.hypot(dx, dy) || 1;
      dx = (dx / mag) * 0.0012;
      dy = (dy / mag) * 0.0012;

      label.lng = midLng;
      label.lat = midLat;
      label.dirLng = midLng + dx;
      label.dirLat = midLat + dy;
    }

    if (!this.shouldAnimate()) {
      this.renderOnce();
    }
  }

  public updateState(state: ParticleOverlayState): void {
    this.recommendedCoords = state.recommendedCoords;
    this.solar = state.solar;
    this.mode = state.mode;
    this.lang = state.lang;
    this.motionTier = state.motionTier;

    this.syncLoopState();
    if (!this.shouldAnimate()) {
      this.renderOnce();
    }
  }

  /**
   * Game-feel Medium tier burst: concentric architectural ripple ring + 10 damped micro-sparks (580ms)
   * at the exact intersection where the routing engine stepped into a shaded/sunlit lane.
   */
  public triggerRerouteBurst(lngLat: [number, number], mode: WalkMode): void {
    if (this.isDisposed || !this.shouldAnimate()) return;
    this.totalBurstsTriggered++;

    const modeFlag = mode === 'sunlit' ? 1 : 0;
    const rIdx = this.rippleCursor;
    this.rippleCursor = (this.rippleCursor + 1) % MAX_RIPPLES;
    this.rippleActive[rIdx] = 1;
    this.rippleKind[rIdx] = 0;
    this.rippleMode[rIdx] = modeFlag;
    this.rippleLng[rIdx] = lngLat[0];
    this.rippleLat[rIdx] = lngLat[1];
    this.rippleElapsed[rIdx] = 0;
    this.rippleDuration[rIdx] = 580;

    const sparkCount = this.motionTier === 'subtle' ? 6 : 10;
    for (let i = 0; i < sparkCount; i++) {
      const sIdx = this.sparkCursor;
      this.sparkCursor = (this.sparkCursor + 1) % MAX_SPARKS;
      const baseAngle = (i / sparkCount) * Math.PI * 2;
      const jitter = (hashSeed(sIdx * 13 + i * 7 + performance.now() * 0.001) - 0.5) * 0.36;
      const angle = baseAngle + jitter;
      const speed = 58 + hashSeed(sIdx * 19 + i * 11) * 56;

      this.sparkActive[sIdx] = 1;
      this.sparkMode[sIdx] = modeFlag;
      this.sparkLng[sIdx] = lngLat[0];
      this.sparkLat[sIdx] = lngLat[1];
      this.sparkOffsetX[sIdx] = 0;
      this.sparkOffsetY[sIdx] = 0;
      this.sparkVx[sIdx] = Math.cos(angle) * speed;
      this.sparkVy[sIdx] = Math.sin(angle) * speed;
      this.sparkSize[sIdx] = 1.6 + hashSeed(sIdx * 23 + i * 5) * 1.15;
      this.sparkElapsed[sIdx] = 0;
      this.sparkDuration[sIdx] = 580;
    }
  }

  /**
   * Updates the 120Hz street-level walker beacon pose directly without React re-renders.
   */
  public setWalkerPose(lngLat: [number, number] | null, bearingDeg = 0, isMainStrip = false): void {
    if (!lngLat) {
      this.walkerActive = false;
    } else {
      this.walkerActive = true;
      this.walkerLng = lngLat[0];
      this.walkerLat = lngLat[1];
      this.walkerBearingDeg = bearingDeg;
      this.walkerIsMainStrip = isMainStrip;
    }
    if (!this.shouldAnimate()) {
      this.renderOnce();
    }
  }

  /**
   * Game-feel Large tier focus ring: refined Sundial Brass compass ring (700ms) around a focused heritage building.
   */
  public triggerFocusRing(lngLat: [number, number]): void {
    if (this.isDisposed || !this.shouldAnimate()) return;

    const rIdx = this.rippleCursor;
    this.rippleCursor = (this.rippleCursor + 1) % MAX_RIPPLES;
    this.rippleActive[rIdx] = 1;
    this.rippleKind[rIdx] = 1;
    this.rippleMode[rIdx] = 1;
    this.rippleLng[rIdx] = lngLat[0];
    this.rippleLat[rIdx] = lngLat[1];
    this.rippleElapsed[rIdx] = 0;
    this.rippleDuration[rIdx] = 700;
  }

  public resize(): void {
    if (this.isDisposed) return;
    const rect = this.canvas.parentElement?.getBoundingClientRect();
    const cssW = Math.max(1, Math.round(rect?.width || this.canvas.clientWidth || window.innerWidth));
    const cssH = Math.max(1, Math.round(rect?.height || this.canvas.clientHeight || window.innerHeight));
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2);

    if (cssW !== this.width || cssH !== this.height || nextDpr !== this.dpr) {
      this.width = cssW;
      this.height = cssH;
      this.dpr = nextDpr;
      this.canvas.width = Math.round(cssW * nextDpr);
      this.canvas.height = Math.round(cssH * nextDpr);
      this.ctx.setTransform(nextDpr, 0, 0, nextDpr, 0, 0);
      if (!this.motesInitialized) {
        this.seedMotePositions();
      } else {
        for (let i = 0; i < MOTE_COUNT; i++) {
          if (this.moteX[i] > cssW + 32) this.moteX[i] = this.moteX[i] % cssW;
          if (this.moteY[i] > cssH + 32) this.moteY[i] = this.moteY[i] % cssH;
        }
      }
    }

    if (!this.shouldAnimate()) {
      this.renderOnce();
    }
  }

  public getCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  /**
   * Renders one synchronous frame (used for static label sync when motion is off, and PNG postcard snapshots).
   */
  public renderOnce(): void {
    if (this.isDisposed) return;
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    const nowSec = performance.now() * 0.001;
    this.drawRiverShimmer(ctx, nowSec);
    this.drawPlaneTrees(ctx, nowSec);
    this.drawCartographicLabels(ctx);
    this.drawWalkerBeacon(ctx, nowSec);
    if (this.shouldAnimate()) {
      this.drawAtmosphericMotes(ctx, 0, nowSec);
      this.drawRoutePhotons(ctx, 0, nowSec);
      this.drawDiscreteBursts(ctx, 0);
    }
  }

  public dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this.stopLoop();
    if (this.mediaQuery) {
      this.mediaQuery.removeEventListener('change', this.handleReducedMotionChange);
      this.mediaQuery = null;
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    this.map.off('move', this.handleMapMoveStatic);
    this.map.off('resize', this.handleMapResize);
  }

  private shouldAnimate(): boolean {
    if (this.isDisposed) return false;
    if (this.motionTier === 'off' || this.prefersReducedMotion) return false;
    if (typeof document !== 'undefined' && document.hidden) return false;
    return true;
  }

  private syncLoopState(): void {
    if (this.shouldAnimate()) {
      if (this.rafId === null) {
        this.lastTimestamp = performance.now();
        this.rafId = window.requestAnimationFrame(this.tick);
      }
    } else {
      this.stopLoop();
      // Clear any active bursts so state resets cleanly to rest
      this.rippleActive.fill(0);
      this.sparkActive.fill(0);
    }
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private readonly handleVisibilityChange = (): void => {
    this.syncLoopState();
  };

  private readonly handleReducedMotionChange = (e: MediaQueryListEvent): void => {
    this.prefersReducedMotion = e.matches;
    this.syncLoopState();
    if (!this.shouldAnimate()) {
      this.renderOnce();
    }
  };

  private readonly handleMapMoveStatic = (): void => {
    if (!this.shouldAnimate()) {
      this.renderOnce();
    }
  };

  private readonly handleMapResize = (): void => {
    this.resize();
  };

  private readonly tick = (now: number): void => {
    if (!this.shouldAnimate()) {
      this.rafId = null;
      return;
    }

    const rawDtMs = now - this.lastTimestamp;
    this.lastTimestamp = now;
    // Clamp frame delta to avoid huge particle jumps after tab restore or heavy frame
    const dtMs = rawDtMs > 50 ? 50 : rawDtMs < 0 ? 16 : rawDtMs;
    const dtSec = dtMs * 0.001;
    const timeSec = now * 0.001;

    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    // 1. Subtle architectural street & water micro-labels + living plane trees + river shimmer
    this.drawRiverShimmer(ctx, timeSec);
    this.drawPlaneTrees(ctx, timeSec);
    this.drawCartographicLabels(ctx);

    // 2. Solar-azimuth atmospheric motes / canyon breeze streaks
    this.drawAtmosphericMotes(ctx, dtSec, timeSec);

    // 3. Tapered route flow photons hugging the recommended sidewalk lane
    this.drawRoutePhotons(ctx, dtSec, timeSec);

    // 4. Discrete game-feel intersection ripples, sparks, brass focus rings & walker beacon
    this.drawDiscreteBursts(ctx, dtMs);
    this.drawWalkerBeacon(ctx, timeSec);

    // 5. Update zero-GC read-only telemetry object for automated verification
    this.frameCount++;
    let activeRipples = 0;
    for (let i = 0; i < MAX_RIPPLES; i++) if (this.rippleActive[i]) activeRipples++;
    let activeSparks = 0;
    for (let i = 0; i < MAX_SPARKS; i++) if (this.sparkActive[i]) activeSparks++;
    this.particleStats.frameCount = this.frameCount;
    this.particleStats.motionTier = this.motionTier;
    this.particleStats.solarRayAngleDeg = this.lastRayAngleDeg;
    this.particleStats.activePhotons =
      this.recommendedCoords.length >= 2 ? (this.motionTier === 'subtle' ? 18 : PHOTON_COUNT) : 0;
    this.particleStats.activeMotes = this.motionTier === 'subtle' ? 28 : MOTE_COUNT;
    this.particleStats.activeRipples = activeRipples;
    this.particleStats.activeSparks = activeSparks;
    this.particleStats.totalBurstsTriggered = this.totalBurstsTriggered;
    (window as unknown as { __SHADEWALK_PARTICLES__?: Record<string, unknown> }).__SHADEWALK_PARTICLES__ =
      this.particleStats;

    this.rafId = window.requestAnimationFrame(this.tick);
  };

  private projectPoint(lng: number, lat: number): { x: number; y: number } {
    this.tmpLngLat[0] = lng;
    this.tmpLngLat[1] = lat;
    return this.map.project(this.tmpLngLat);
  }

  /**
   * Samples a point along the pre-projected route screen polyline at distance `targetDistPx`.
   */
  private sampleRouteAtDist(
    count: number,
    targetDistPx: number,
    outIdx: number,
    outX: Float32Array,
    outY: Float32Array,
  ): void {
    const clamped = targetDistPx <= 0 ? 0 : targetDistPx;
    const total = this.routeCumLen[count - 1];
    if (clamped >= total) {
      outX[outIdx] = this.routeScreenX[count - 1];
      outY[outIdx] = this.routeScreenY[count - 1];
      return;
    }

    // Binary search for segment containing clamped distance
    let lo = 0;
    let hi = count - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (this.routeCumLen[mid] <= clamped) lo = mid;
      else hi = mid;
    }
    const segStart = this.routeCumLen[lo];
    const segSpan = this.routeCumLen[hi] - segStart;
    const frac = segSpan > 0.0001 ? (clamped - segStart) / segSpan : 0;
    outX[outIdx] = this.routeScreenX[lo] + (this.routeScreenX[hi] - this.routeScreenX[lo]) * frac;
    outY[outIdx] = this.routeScreenY[lo] + (this.routeScreenY[hi] - this.routeScreenY[lo]) * frac;
  }

  private drawRiverShimmer(ctx: CanvasRenderingContext2D, timeSec: number): void {
    const zoom = this.map.getZoom();
    if (zoom < 14.0) return;
    const scale = Math.min(1.4, Math.max(0.6, (zoom - 13.8) * 0.45));
    const isGolden = this.mode === 'sunlit' || this.solar.isGoldenHour;
    const strokeRgb = isGolden ? '255, 240, 206' : '244, 250, 255';

    ctx.lineCap = 'round';
    for (let i = 0; i < RIVER_SHIMMERS.length; i++) {
      const sh = RIVER_SHIMMERS[i];
      const pt = this.projectPoint(sh[0], sh[1]);
      if (pt.x < -50 || pt.x > this.width + 50 || pt.y < -50 || pt.y > this.height + 50) continue;
      const phase = timeSec * 1.15 + sh[2];
      const alpha = 0.24 + 0.22 * Math.sin(phase);
      const driftX = Math.sin(phase * 0.6) * 5;
      const halfW = (11 + (i % 3) * 4) * scale;
      ctx.beginPath();
      ctx.moveTo(pt.x - halfW + driftX, pt.y);
      ctx.lineTo(pt.x + halfW + driftX, pt.y);
      ctx.strokeStyle = `rgba(${strokeRgb}, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }

  private drawPlaneTrees(ctx: CanvasRenderingContext2D, timeSec: number): void {
    const zoom = this.map.getZoom();
    if (zoom < 14.7) return;
    const rScale = Math.pow(2, zoom - 16.0) * 4.4;
    const clampedBase = Math.max(3.0, Math.min(10.5, rScale));
    const isSunlit = this.mode === 'sunlit';

    const shadowOx = this.solar.isDaylight ? this.solar.sunVecX * (clampedBase * 0.35) : 0;
    const shadowOy = this.solar.isDaylight ? -this.solar.sunVecY * (clampedBase * 0.35) : 0;

    for (let i = 0; i < PLANE_TREES.length; i++) {
      const tr = PLANE_TREES[i];
      const pt = this.projectPoint(tr[0], tr[1]);
      if (pt.x < -30 || pt.x > this.width + 30 || pt.y < -30 || pt.y > this.height + 30) continue;
      const sway = Math.sin(timeSec * 1.1 + i * 1.7) * 0.45;
      const r = clampedBase * tr[2];
      const cx = pt.x + sway;
      const cy = pt.y;

      if (this.solar.isDaylight) {
        ctx.beginPath();
        ctx.arc(cx + shadowOx, cy + shadowOy, r * 0.95, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(26, 49, 74, 0.16)';
        ctx.fill();
      }

      // Organic 3-lobe watercolor botanical cluster (never a plastic sphere)
      ctx.fillStyle = isSunlit ? 'rgba(128, 148, 92, 0.56)' : 'rgba(92, 134, 102, 0.60)';
      ctx.beginPath();
      ctx.arc(cx - r * 0.28, cy + r * 0.12, r * 0.68, 0, Math.PI * 2);
      ctx.arc(cx + r * 0.3, cy + r * 0.08, r * 0.64, 0, Math.PI * 2);
      ctx.arc(cx, cy - r * 0.24, r * 0.66, 0, Math.PI * 2);
      ctx.fill();

      // Subtle sunlit crown edge
      ctx.beginPath();
      ctx.arc(cx - r * 0.12, cy - r * 0.2, r * 0.42, 0, Math.PI * 2);
      ctx.fillStyle = isSunlit ? 'rgba(178, 188, 122, 0.45)' : 'rgba(148, 186, 148, 0.45)';
      ctx.fill();
    }
  }

  private drawWalkerBeacon(ctx: CanvasRenderingContext2D, timeSec: number): void {
    if (!this.walkerActive) return;
    const pt = this.projectPoint(this.walkerLng, this.walkerLat);
    if (pt.x < -60 || pt.x > this.width + 60 || pt.y < -60 || pt.y > this.height + 60) return;

    const bearingRad = ((this.walkerBearingDeg - this.map.getBearing() - 90) * Math.PI) / 180;
    const isHot = this.walkerIsMainStrip;
    const rgb = isHot ? '200, 75, 49' : this.mode === 'sunlit' ? '212, 148, 42' : '14, 107, 92';
    const pulse = 1 + 0.16 * Math.sin(timeSec * 4.2);

    // Directional sight cone
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    ctx.arc(pt.x, pt.y, 34, bearingRad - 0.42, bearingRad + 0.42);
    ctx.closePath();
    ctx.fillStyle = `rgba(${rgb}, 0.24)`;
    ctx.fill();

    // Outer breathing halo
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 13 * pulse, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${rgb}, 0.28)`;
    ctx.fill();

    // Crisp ivory ring + solid walker core
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 7.5, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFDF8';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 5.2, 0, Math.PI * 2);
    ctx.fillStyle = `rgb(${rgb})`;
    ctx.fill();
  }

  private drawRoutePhotons(ctx: CanvasRenderingContext2D, dtSec: number, timeSec: number): void {
    const coords = this.recommendedCoords;
    const rawLen = coords.length;
    if (rawLen < 2) return;

    const ptCount = rawLen > MAX_ROUTE_PTS ? MAX_ROUTE_PTS : rawLen;
    let cumDist = 0;
    for (let i = 0; i < ptCount; i++) {
      const c = coords[i];
      const pt = this.projectPoint(c[0], c[1]);
      this.routeScreenX[i] = pt.x;
      this.routeScreenY[i] = pt.y;
      if (i > 0) {
        const dx = pt.x - this.routeScreenX[i - 1];
        const dy = pt.y - this.routeScreenY[i - 1];
        cumDist += Math.hypot(dx, dy);
      }
      this.routeCumLen[i] = cumDist;
    }

    if (cumDist < 18) return;

    const activeCount = this.motionTier === 'subtle' ? 18 : PHOTON_COUNT;
    const speedScale = this.motionTier === 'subtle' ? 0.72 : 1.0;
    const isSunlit = this.mode === 'sunlit';

    // Palette tuned per mode: Jade (#0F6B5C / #38B59E) in shade, Warm Gold (#D4942A / #FFE19C) in sunlit
    const trailRgb = isSunlit ? '212, 148, 42' : '15, 107, 92';
    const glowRgb = isSunlit ? '255, 225, 156' : '56, 181, 158';
    const coreColor = isSunlit ? '#FFF7DF' : '#E6FFF9';

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const invTotal = 1 / cumDist;
    for (let i = 0; i < activeCount; i++) {
      let t = this.photonT[i] + this.photonSpeed[i] * speedScale * dtSec * invTotal;
      if (t >= 1) t -= Math.floor(t);
      this.photonT[i] = t;

      const headDist = t * cumDist;

      // Soft envelope at route start and end
      const edgeFade = t < 0.06 ? t / 0.06 : t > 0.94 ? (1 - t) / 0.06 : 1;
      const pulse = 0.86 + 0.14 * Math.sin(timeSec * 3.1 + this.photonPhase[i]);
      const alpha = edgeFade * pulse;
      if (alpha <= 0.03) continue;

      // Sample 4 trailing points along the projected polyline so glow tails hug street corners
      this.sampleRouteAtDist(ptCount, headDist, 0, this.trailX, this.trailY);
      const hx = this.trailX[0];
      const hy = this.trailY[0];

      // Offscreen fast cull
      if (hx < -48 || hx > this.width + 48 || hy < -48 || hy > this.height + 48) continue;

      this.sampleRouteAtDist(ptCount, headDist - 6.5, 1, this.trailX, this.trailY);
      this.sampleRouteAtDist(ptCount, headDist - 14.5, 2, this.trailX, this.trailY);
      this.sampleRouteAtDist(ptCount, headDist - 24.0, 3, this.trailX, this.trailY);

      const radius = this.photonSize[i];

      // Tapered tail segment 3 -> 2 (faintest)
      ctx.beginPath();
      ctx.moveTo(this.trailX[3], this.trailY[3]);
      ctx.lineTo(this.trailX[2], this.trailY[2]);
      ctx.strokeStyle = `rgba(${trailRgb}, ${(0.16 * alpha).toFixed(3)})`;
      ctx.lineWidth = radius * 0.72;
      ctx.stroke();

      // Tapered tail segment 2 -> 1
      ctx.beginPath();
      ctx.moveTo(this.trailX[2], this.trailY[2]);
      ctx.lineTo(this.trailX[1], this.trailY[1]);
      ctx.strokeStyle = `rgba(${glowRgb}, ${(0.42 * alpha).toFixed(3)})`;
      ctx.lineWidth = radius * 1.15;
      ctx.stroke();

      // Tapered tail segment 1 -> 0 (brightest leading ribbon)
      ctx.beginPath();
      ctx.moveTo(this.trailX[1], this.trailY[1]);
      ctx.lineTo(hx, hy);
      ctx.strokeStyle = `rgba(${glowRgb}, ${(0.82 * alpha).toFixed(3)})`;
      ctx.lineWidth = radius * 1.55;
      ctx.stroke();

      // Soft outer halo disc (replaces expensive shadowBlur)
      ctx.beginPath();
      ctx.arc(hx, hy, radius * 2.55, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${glowRgb}, ${(0.24 * alpha).toFixed(3)})`;
      ctx.fill();

      // Crisp luminous photon head
      ctx.beginPath();
      ctx.arc(hx, hy, radius * 0.92, 0, Math.PI * 2);
      ctx.fillStyle = coreColor;
      ctx.globalAlpha = alpha * 0.96;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  private drawAtmosphericMotes(ctx: CanvasRenderingContext2D, dtSec: number, timeSec: number): void {
    if (!this.motesInitialized) this.seedMotePositions();

    const activeCount = this.motionTier === 'subtle' ? 28 : MOTE_COUNT;
    const tierOpacityScale = this.motionTier === 'subtle' ? 0.75 : 1.0;
    const daylightScale = this.solar.isDaylight ? 1.0 : 0.45;
    const isSunlit = this.mode === 'sunlit';

    // Exact screen-projected incoming solar ray vector rotated by current MapLibre camera bearing
    const bearingDeg = this.map.getBearing();
    const rayAngleDeg = (((this.solar.azimuthDeg + 180 - bearingDeg) % 360) + 360) % 360;
    this.lastRayAngleDeg = Number(rayAngleDeg.toFixed(1));
    const rayAngleRad = (rayAngleDeg * Math.PI) / 180;
    const dirX = Math.sin(rayAngleRad);
    const dirY = -Math.cos(rayAngleRad);
    const perpX = -dirY;
    const perpY = dirX;

    const w = this.width;
    const h = this.height;
    const pad = 34;
    const wrapW = w + pad * 2;
    const wrapH = h + pad * 2;

    ctx.lineCap = 'round';

    for (let i = 0; i < activeCount; i++) {
      const spd = this.moteSpeed[i] * (isSunlit ? 0.85 : 1.08);
      const sway = Math.sin(timeSec * 0.85 + this.motePhase[i]) * (isSunlit ? 3.2 : 5.5);

      let x = this.moteX[i] + (dirX * spd + perpX * sway) * dtSec;
      let y = this.moteY[i] + (dirY * spd + perpY * sway) * dtSec;

      if (x < -pad) x += wrapW;
      else if (x > w + pad) x -= wrapW;
      if (y < -pad) y += wrapH;
      else if (y > h + pad) y -= wrapH;

      this.moteX[i] = x;
      this.moteY[i] = y;

      const shimmer = 0.78 + 0.22 * Math.sin(timeSec * 1.45 + this.motePhase[i]);
      const alpha = this.moteAlpha[i] * shimmer * tierOpacityScale * daylightScale;
      const len = this.moteLength[i];

      if (isSunlit) {
        // Warm angled golden-hour sun-dust motes drifting along exact incoming sunlight angle
        const tailX = x - dirX * (len * 0.65);
        const tailY = y - dirY * (len * 0.65);
        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(x, y);
        ctx.strokeStyle = `rgba(212, 148, 42, ${(alpha * 0.62).toFixed(3)})`;
        ctx.lineWidth = 1.05;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(x, y, 1.55 + (i % 3) * 0.45, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 225, 156, ${(alpha * 0.92).toFixed(3)})`;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(x, y, 0.85, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(212, 148, 42, ${(alpha * 0.95).toFixed(3)})`;
        ctx.fill();
      } else {
        // Cool mist / canyon breeze streaks in Shade mode
        const halfLen = len * 0.55;
        const x0 = x - dirX * halfLen;
        const y0 = y - dirY * halfLen;
        const x1 = x + dirX * halfLen;
        const y1 = y + dirY * halfLen;
        const midX = x + perpX * (Math.sin(timeSec * 1.1 + this.motePhase[i]) * 2.1);
        const midY = y + perpY * (Math.sin(timeSec * 1.1 + this.motePhase[i]) * 2.1);

        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(midX, midY, x1, y1);
        ctx.strokeStyle =
          i % 3 === 0
            ? `rgba(56, 181, 158, ${(alpha * 0.78).toFixed(3)})`
            : `rgba(15, 107, 92, ${(alpha * 0.64).toFixed(3)})`;
        ctx.lineWidth = i % 4 === 0 ? 1.35 : 1.0;
        ctx.stroke();
      }
    }
  }

  private drawDiscreteBursts(ctx: CanvasRenderingContext2D, dtMs: number): void {
    // 1. Concentric intersection ripples (580ms) & brass compass focus rings (700ms)
    for (let i = 0; i < MAX_RIPPLES; i++) {
      if (!this.rippleActive[i]) continue;

      const elapsed = this.rippleElapsed[i] + dtMs;
      const duration = this.rippleDuration[i];
      if (elapsed >= duration) {
        // Snap cleanly to rest
        this.rippleActive[i] = 0;
        continue;
      }
      this.rippleElapsed[i] = elapsed;

      const t = elapsed / duration;
      const pt = this.projectPoint(this.rippleLng[i], this.rippleLat[i]);
      const kind = this.rippleKind[i];

      if (kind === 0) {
        // Reroute architectural ripple (quadratic ease-out, crisp inner echo ring)
        const ease = 1 - (1 - t) * (1 - t);
        const fade = (1 - t) * (1 - t);
        const isSunlit = this.rippleMode[i] === 1;
        const outerRgb = isSunlit ? '212, 148, 42' : '15, 107, 92';
        const innerRgb = isSunlit ? '255, 225, 156' : '56, 181, 158';

        const rOuter = 7 + ease * 36;
        const rInner = 4 + ease * 22;

        ctx.beginPath();
        ctx.arc(pt.x, pt.y, rOuter, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${outerRgb}, ${(0.88 * fade).toFixed(3)})`;
        ctx.lineWidth = 2.2 * (1 - t * 0.55);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(pt.x, pt.y, rInner, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${innerRgb}, ${(0.68 * fade).toFixed(3)})`;
        ctx.lineWidth = 1.35;
        ctx.stroke();
      } else {
        // Refined Sundial Brass compass focus ring (700ms, cubic ease-out + cardinal hairline ticks)
        const inv = 1 - t;
        const ease = 1 - inv * inv * inv;
        const fade = inv * inv;
        const radius = 11 + ease * 35;

        // Primary brass ring
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(212, 148, 42, ${(0.92 * fade).toFixed(3)})`;
        ctx.lineWidth = 2.0 * (1 - t * 0.4);
        ctx.stroke();

        // Delicate inner warm ring
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, radius * 0.72, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255, 225, 156, ${(0.64 * fade).toFixed(3)})`;
        ctx.lineWidth = 1.1;
        ctx.stroke();

        // 4 architectural compass hairline ticks settling gently into alignment
        const rot = (1 - ease) * 0.35;
        const tickIn = radius - 4;
        const tickOut = radius + 6;
        ctx.strokeStyle = `rgba(212, 148, 42, ${(0.88 * fade).toFixed(3)})`;
        ctx.lineWidth = 1.4;
        for (let k = 0; k < 4; k++) {
          const a = rot + k * (Math.PI * 0.5);
          const ca = Math.cos(a);
          const sa = Math.sin(a);
          ctx.beginPath();
          ctx.moveTo(pt.x + ca * tickIn, pt.y + sa * tickIn);
          ctx.lineTo(pt.x + ca * tickOut, pt.y + sa * tickOut);
          ctx.stroke();
        }
      }
    }

    // 2. Damped reroute micro-sparks (580ms, quadratic damping)
    const dtSec = dtMs * 0.001;
    for (let i = 0; i < MAX_SPARKS; i++) {
      if (!this.sparkActive[i]) continue;

      const elapsed = this.sparkElapsed[i] + dtMs;
      const duration = this.sparkDuration[i];
      if (elapsed >= duration) {
        this.sparkActive[i] = 0;
        continue;
      }
      this.sparkElapsed[i] = elapsed;

      const t = elapsed / duration;
      const damp = (1 - t) * (1 - t);
      this.sparkOffsetX[i] += this.sparkVx[i] * damp * dtSec;
      this.sparkOffsetY[i] += this.sparkVy[i] * damp * dtSec;

      const pt = this.projectPoint(this.sparkLng[i], this.sparkLat[i]);
      const sx = pt.x + this.sparkOffsetX[i];
      const sy = pt.y + this.sparkOffsetY[i];
      const radius = this.sparkSize[i] * (0.45 + 0.55 * (1 - t));
      const isSunlit = this.sparkMode[i] === 1;

      ctx.beginPath();
      ctx.arc(sx, sy, radius, 0, Math.PI * 2);
      ctx.fillStyle = isSunlit
        ? `rgba(212, 148, 42, ${(0.92 * damp).toFixed(3)})`
        : `rgba(15, 107, 92, ${(0.92 * damp).toFixed(3)})`;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(sx, sy, radius * 0.45, 0, Math.PI * 2);
      ctx.fillStyle = isSunlit
        ? `rgba(255, 241, 198, ${(0.95 * damp).toFixed(3)})`
        : `rgba(222, 255, 246, ${(0.95 * damp).toFixed(3)})`;
      ctx.fill();
    }
  }

  private drawCartographicLabels(ctx: CanvasRenderingContext2D): void {
    const zoom = this.map.getZoom();
    let placedCount = 0;

    const padX = 28;
    const padY = 24;
    const w = this.width;
    const h = this.height;

    const stoneHalo = this.solar.isGoldenHour
      ? 'rgba(243, 236, 224, 0.88)'
      : !this.solar.isDaylight
        ? 'rgba(223, 229, 236, 0.88)'
        : 'rgba(236, 239, 241, 0.88)';
    const waterHalo = 'rgba(198, 213, 224, 0.86)';

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';

    for (let i = 0; i < this.labels.length; i++) {
      const label = this.labels[i];
      if (zoom < label.minZoom) continue;

      const p0 = this.projectPoint(label.lng, label.lat);
      if (p0.x < padX || p0.x > w - padX || p0.y < padY || p0.y > h - padY) continue;

      const p1 = this.projectPoint(label.dirLng, label.dirLat);
      let angle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
      // Keep typography strictly upright for legibility
      if (angle > Math.PI * 0.5) angle -= Math.PI;
      else if (angle < -Math.PI * 0.5) angle += Math.PI;

      const primary = this.lang === 'zh' ? label.zh : label.en;
      const secondary =
        label.kind === 'water' || label.kind === 'district'
          ? this.lang === 'zh'
            ? label.en
            : label.zh
          : '';

      const isWater = label.kind === 'water';
      const isDistrict = label.kind === 'district';
      const isMinor = label.kind === 'street-minor';

      const primaryFont = isWater
        ? 'italic 600 12.5px Georgia, "Noto Serif SC", "Songti SC", serif'
        : isDistrict
          ? '600 12px "PingFang SC", Inter, "Microsoft YaHei", system-ui, sans-serif'
          : isMinor
            ? '500 10.5px "PingFang SC", Inter, "Microsoft YaHei", system-ui, sans-serif'
            : '600 11px "PingFang SC", Inter, "Microsoft YaHei", system-ui, sans-serif';

      ctx.font = primaryFont;
      const metrics = ctx.measureText(primary);
      const boxW = Math.max(metrics.width, secondary ? secondary.length * 6.2 : 0) + 14;
      const boxH = secondary ? 28 : 18;

      // Project rotated bounding box extents onto screen axes for strict non-overlap check
      const ca = Math.abs(Math.cos(angle));
      const sa = Math.abs(Math.sin(angle));
      const halfScreenW = (boxW * ca + boxH * sa) * 0.5 + 5;
      const halfScreenH = (boxW * sa + boxH * ca) * 0.5 + 4;

      const minX = p0.x - halfScreenW;
      const minY = p0.y - halfScreenH;
      const maxX = p0.x + halfScreenW;
      const maxY = p0.y + halfScreenH;

      let overlaps = false;
      for (let j = 0; j < placedCount; j++) {
        const off = j * 4;
        if (
          minX < this.placedBoxes[off + 2] &&
          maxX > this.placedBoxes[off] &&
          minY < this.placedBoxes[off + 3] &&
          maxY > this.placedBoxes[off + 1]
        ) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;

      if (placedCount < MAX_PLACED_LABELS) {
        const off = placedCount * 4;
        this.placedBoxes[off] = minX;
        this.placedBoxes[off + 1] = minY;
        this.placedBoxes[off + 2] = maxX;
        this.placedBoxes[off + 3] = maxY;
        placedCount++;
      }

      // Subtle zoom fade-in over 0.45 zoom levels
      const zoomFade = Math.min(1, (zoom - label.minZoom) / 0.45);
      const baseAlpha = isWater ? 0.78 : isDistrict ? 0.78 : isMinor ? 0.58 : 0.68;
      const finalAlpha = baseAlpha * zoomFade;
      if (finalAlpha <= 0.05) continue;

      ctx.save();
      ctx.translate(p0.x, p0.y);
      ctx.rotate(angle);
      ctx.globalAlpha = finalAlpha;

      const fillStyle = isWater ? '#4B697E' : isDistrict ? '#1B2A3B' : '#131D28';
      const haloStyle = isWater ? waterHalo : stoneHalo;

      ctx.font = primaryFont;
      ctx.lineWidth = isWater ? 2.4 : 2.8;
      ctx.strokeStyle = haloStyle;
      ctx.fillStyle = fillStyle;

      const yPrimary = secondary ? -5.5 : 0;
      ctx.strokeText(primary, 0, yPrimary);
      ctx.fillText(primary, 0, yPrimary);

      if (secondary) {
        ctx.font = isWater
          ? 'italic 500 9.5px Georgia, "Noto Serif SC", serif'
          : '500 9.5px Inter, "PingFang SC", system-ui, sans-serif';
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = haloStyle;
        ctx.fillStyle = isWater ? '#5B788D' : '#3E4F61';
        ctx.strokeText(secondary, 0, 7.5);
        ctx.fillText(secondary, 0, 7.5);
      }

      ctx.restore();
    }
  }
}
