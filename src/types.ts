export type WalkMode = 'shade' | 'sunlit';
export type Lang = 'zh' | 'en';
export type MotionTier = 'full' | 'subtle' | 'off';

export type HeightSource = 'osm_height' | 'osm_levels' | 'footprint_estimated';

export interface BuildingRecord {
  id: string;
  name?: string;
  heightM: number;
  heightSource: HeightSource;
  buildingType: string;
  /** Ring in [lon, lat] WGS84 coordinates */
  ringLngLat: [number, number][];
  /** Pre-projected local ENU meters relative to district origin for sub-15ms shadow math */
  ringMeters: [number, number][];
  /** Bounding box in local meters [minX, minY, maxX, maxY] */
  bboxMeters: [number, number, number, number];
}

export interface GraphNode {
  id: number;
  lon: number;
  lat: number;
  /** Local ENU meters relative to district origin */
  x: number;
  y: number;
}

export interface GraphEdge {
  id: number;
  from: number;
  to: number;
  nameZh: string;
  nameEn: string;
  highway: string;
  lengthM: number;
  /** 0..1 static commercial & crowd risk prior derived strictly from public OSM road class + commercial/landmark density */
  crowdRisk: number;
  /** 0..1 quiet heritage lane charm derived from narrow street type + nearby historic/indie POIs */
  laneCharm: number;
  /** Unit normal vector (nx, ny) in local meters for ±5m left/right sidewalk offset sampling */
  nx: number;
  ny: number;
  /** Three sample anchor points along segment in local meters */
  samplesM: [number, number][];
  /** [lon, lat] polyline endpoints */
  coords: [[number, number], [number, number]];
}

export interface RoadGraphData {
  origin: { lon: number; lat: number };
  meta: {
    districtNameZh: string;
    districtNameEn: string;
    bbox: [number, number, number, number];
    sourceAttribution: string;
    fetchedAt: string;
    totalBuildings: number;
    osmExplicitHeightCount: number;
    osmExplicitHeightPct: number;
    totalNodes: number;
    totalEdges: number;
    namedStreetCount: number;
  };
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface CuratedPoi {
  id: string;
  osmId?: string;
  lon: number;
  lat: number;
  x: number;
  y: number;
  category: 'architecture' | 'bookstore' | 'coffee' | 'culture' | 'landmark';
  yearBuilt?: string;
  nameZh: string;
  nameEn: string;
  streetZh: string;
  streetEn: string;
  storyZh: string;
  storyEn: string;
  viewpointZh: string;
  viewpointEn: string;
  inboundTipZh: string;
  inboundTipEn: string;
  isCrowdTrap?: boolean;
  aliases: string[];
}

export interface CorridorPreset {
  id: string;
  labelZh: string;
  labelEn: string;
  originPoiId: string;
  destPoiId: string;
  defaultPromptZh: string;
  defaultPromptEn: string;
  recommendedMode: WalkMode;
  recommendedMinutes: number;
}

export interface RouteWeights {
  light: number; // 0.2..3.5 (penalty on sun in shade mode, or on shadow in sunlit mode)
  crowd: number; // 0..3.5 (penalty on commercial crowd prior)
  charm: number; // 0..1.8 (reward on quiet historic lanes)
  maxDetourPct: number; // 10..45 (% max length detour over shortest route)
}

export interface SolarState {
  dateStr: string; // YYYY-MM-DD
  minutesOfDay: number; // 420..1140 (07:00..19:00)
  altitudeDeg: number;
  azimuthDeg: number; // clockwise from North (0=N, 90=E, 180=S, 270=W)
  isDaylight: boolean;
  isGoldenHour: boolean;
  sunriseMin: number;
  sunsetMin: number;
  sunVecX: number; // shadow cast direction unit vector in local ENU meters
  sunVecY: number;
}

export interface SidewalkEdgeShadow {
  leftShadow: number; // 0..1
  rightShadow: number; // 0..1
  bestShadow: number; // max in shade mode, min in sunlit mode
  bestSide: 'left' | 'right' | 'center';
}

export interface ComputedRoute {
  nodeIds: number[];
  edgeIds: number[];
  /** Offset-aligned walkable coordinates [lon, lat] */
  coords: [number, number][];
  lengthM: number;
  walkMinutes: number;
  /** Average shadow coverage 0..1 */
  shadowRatio: number;
  /** Average direct sunlight ratio 0..1 (1 - shadowRatio) */
  sunlitRatio: number;
  /** 0..100 crowd risk exposure (lower = quieter) */
  crowdScore: number;
  /** 0..100 heritage lane charm score */
  charmScore: number;
  /** Top street names traversed with cumulative meters */
  streetSegments: Array<{
    nameZh: string;
    nameEn: string;
    lengthM: number;
    shadowRatio: number;
    crowdRisk: number;
    sideHintZh: string;
    sideHintEn: string;
  }>;
  /** Primary sidewalk direction recommendation */
  sidewalkAdviceZh: string;
  sidewalkAdviceEn: string;
}

export interface RouteComparisonResult {
  baseline: ComputedRoute;
  recommended: ComputedRoute;
  /** First intersection [lon, lat] where recommended path diverges from baseline */
  divergencePoint: [number, number] | null;
  shadowDeltaPct: number; // recommended - baseline in percentage points
  sunlitDeltaPct: number;
  crowdReductionPct: number; // % reduction in crowd score
  detourMinutes: number;
  detourPct: number;
  /** 2-3 non-famous curated POIs physically within 65m of recommended lane */
  matchedPois: Array<CuratedPoi & { distanceM: number }>;
  narrativeZh: string;
  narrativeEn: string;
  /** True when winter low-angle buildings cap feasible sunlit gain on this canyon */
  limitedGainWarning?: boolean;
  limitedGainNoteZh?: string;
  limitedGainNoteEn?: string;
  computeMs: number;
  routeSignature: string;
}

export interface AiIntentResponse {
  engine: 'live-llm' | 'offline-semantic';
  modelName?: string;
  latencyMs: number;
  mode: WalkMode;
  dateStr?: string;
  minutesOfDay?: number;
  originPoiId?: string;
  destPoiId?: string;
  weights: RouteWeights;
  interestTags: string[];
  summaryZh: string;
  summaryEn: string;
}

export interface LiveWeatherData {
  live: boolean;
  cached?: boolean;
  fetchedAt: string;
  sources: string[];
  districtZh: string;
  districtEn: string;
  conditionZh: string;
  conditionEn: string;
  tempC: number | null;
  feelsLikeC: number | null;
  humidityPct: number | null;
  windZh: string | null;
  cloudCoverPct: number | null;
  directRadiationWm2: number | null;
  uvIndex: number | null;
  precipitationMm: number | null;
  glareLevel: 'high' | 'moderate' | 'overcast' | 'rain' | 'offline';
  suggestedMode: WalkMode;
  suggestedWeights: RouteWeights;
  adviceZh: string;
  adviceEn: string;
}

export interface LiveAmapShop {
  id: string;
  name: string;
  address: string;
  lon: number;
  lat: number;
  category: 'coffee' | 'bookstore' | 'tea' | 'culture';
  rating: string | null;
  cost: string | null;
  opentimeToday: string | null;
  tags: string[];
  isIndependent: boolean;
  distanceM: number;
}

export interface LiveRouteBriefResponse {
  engine: 'live-llm' | 'offline-template';
  modelName?: string;
  latencyMs: number;
  guideZh: string;
  guideEn: string;
}
