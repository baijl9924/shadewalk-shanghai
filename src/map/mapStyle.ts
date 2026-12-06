import type { LightSpecification, StyleSpecification } from 'maplibre-gl';
import type { Lang, SolarState, WalkMode } from '../types';

export const MAP_INITIAL_CAMERA = {
  center: [121.4895, 31.2192] as [number, number],
  zoom: 15.85,
  pitch: 48,
  bearing: -8,
} as const;

export const MAP_PALETTE = {
  stoneMap: '#F1ECE1',
  stoneGolden: '#F7E9CF',
  stoneDusk: '#DCE3EC',
  waterFill: '#B6CEDB',
  waterShoreline: '#7D9EB0',
  parkFill: '#C8DEC9',
  parkOutline: '#A6C6AA',
  roadMinorCasing: '#D5CBB8',
  roadMinorFill: '#FFFDF8',
  roadMajorCasing: '#C4BCB0',
  roadMajorFill: '#E5DFD3',
  canyonShadow: '#1A314A',
  canyonShadowGolden: '#24354F',
  buildingRedBrick: '#C9836D',
  buildingBundGranite: '#EAE0CE',
  buildingAlleyStone: '#F6F1E6',
  buildingTallTower: '#CBD6E0',
  buildingBasePlinth: '#D6CEC0',
  buildingOutline: '#C4B9A7',
  routeBaseline: '#C84B31',
  routeBaselineCasing: '#FFFDF8',
  routeShade: '#0E6B5C',
  routeSunlit: '#C9841A',
  routeRecommendedCasing: '#FFFDF8',
  sundialBrass: '#D4942A',
  inkPrimary: '#131D28',
} as const;

export const MAP_SOURCE_IDS = {
  context: 'context',
  roads: 'roads',
  buildings: 'buildings',
  shadows: 'shadows',
  routeBaseline: 'route-baseline',
  routeRecommended: 'route-recommended',
} as const;

export const MAP_LAYER_IDS = {
  background: 'background',
  waterFill: 'water-fill',
  waterShoreline: 'water-shoreline',
  parkFill: 'park-fill',
  parkOutline: 'park-outline',
  roadsMinorCasing: 'roads-minor-casing',
  roadsMinor: 'roads-minor',
  roadsMajorCasing: 'roads-major-casing',
  roadsMajor: 'roads-major',
  shadowsFill: 'shadows-fill',
  buildingsBase: 'buildings-base',
  buildingsOutline: 'buildings-outline',
  buildings3D: 'buildings-3d',
  routeBaselineCasing: 'route-baseline-casing',
  routeBaseline: 'route-baseline',
  routeRecommendedCasing: 'route-recommended-casing',
  routeRecommended: 'route-recommended',
} as const;

export const EMPTY_FEATURE_COLLECTION: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [],
};

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerpHexColor(hexA: string, hexB: string, t: number): string {
  const k = clamp(t, 0, 1);
  const a = parseInt(hexA.slice(1), 16);
  const b = parseInt(hexB.slice(1), 16);
  const ar = (a >> 16) & 255;
  const ag = (a >> 8) & 255;
  const ab = a & 255;
  const br = (b >> 16) & 255;
  const bg = (b >> 8) & 255;
  const bb = b & 255;
  const rr = Math.round(ar + (br - ar) * k);
  const rg = Math.round(ag + (bg - ag) * k);
  const rb = Math.round(ab + (bb - ab) * k);
  return `#${((1 << 24) | (rr << 16) | (rg << 8) | rb).toString(16).slice(1).toUpperCase()}`;
}

export interface DynamicAtmospherePaint {
  backgroundColor: string;
  shadowColor: string;
  shadowOpacity: number;
  routeRecommendedColor: string;
  light: LightSpecification;
}

/**
 * Computes physically grounded atmosphere & lighting paint values from live solar elevation/azimuth and walk mode.
 * Keeps crisp Suzhou Granite contrast in daytime, warms delicately during Golden Hour, and fades shadows cleanly below 3 deg.
 */
export function computeDynamicAtmosphere(solar: SolarState, mode: WalkMode): DynamicAtmospherePaint {
  const alt = solar.altitudeDeg;
  const daylightFade = solar.isDaylight ? clamp((alt - 3) / 5, 0, 1) : 0;

  // Golden hour warmth peaks softly when sun sits between 4 deg and 20 deg above horizon
  const goldenFactor = solar.isDaylight
    ? solar.isGoldenHour
      ? clamp(1 - Math.abs(alt - 11) / 14, 0.35, 1)
      : alt < 26 && mode === 'sunlit'
        ? clamp((26 - alt) / 26, 0, 0.32)
        : 0
    : 0;

  let backgroundColor: string = MAP_PALETTE.stoneMap;
  if (!solar.isDaylight || alt <= 3) {
    backgroundColor = lerpHexColor(MAP_PALETTE.stoneDusk, MAP_PALETTE.stoneMap, clamp((alt + 4) / 7, 0, 1));
  } else if (goldenFactor > 0) {
    backgroundColor = lerpHexColor(MAP_PALETTE.stoneMap, MAP_PALETTE.stoneGolden, goldenFactor);
  }

  const baseShadowOpacity = mode === 'shade' ? 0.42 : 0.34;
  const shadowOpacity = Number((baseShadowOpacity * daylightFade).toFixed(3));
  const shadowColor =
    goldenFactor > 0.2 || mode === 'sunlit'
      ? lerpHexColor(MAP_PALETTE.canyonShadow, MAP_PALETTE.canyonShadowGolden, Math.max(goldenFactor, mode === 'sunlit' ? 0.45 : 0))
      : MAP_PALETTE.canyonShadow;

  const routeRecommendedColor = mode === 'shade' ? MAP_PALETTE.routeShade : MAP_PALETTE.routeSunlit;

  // Sync MapLibre 3D directional extrusion light directly with real sun azimuth and polar angle
  const azimuthNormalized = ((solar.azimuthDeg % 360) + 360) % 360;
  const polarDeg = clamp(90 - Math.max(alt, 6), 14, 82);
  const lightColor = !solar.isDaylight
    ? '#DCE5F0'
    : mode === 'sunlit'
      ? lerpHexColor('#FFF4DA', '#FFE4B0', Math.max(goldenFactor, 0.45))
      : goldenFactor > 0.15
        ? lerpHexColor('#FFF9EE', '#FFEBC4', goldenFactor)
        : '#FFFDF7';
  const lightIntensity = !solar.isDaylight ? 0.24 : Number((0.46 + 0.18 * daylightFade).toFixed(2));

  const light: LightSpecification = {
    anchor: 'map',
    position: [1.35, azimuthNormalized, polarDeg],
    color: lightColor,
    intensity: lightIntensity,
  };

  return {
    backgroundColor,
    shadowColor,
    shadowOpacity,
    routeRecommendedColor,
    light,
  };
}

/**
 * 100% offline architectural vector cartography style for Shanghai Bund-Origin / Sichuan Rd / Fuzhou Rd.
 * Contains ZERO external tile, sprite, or glyph URLs and ZERO symbol layers so there are zero network requests
 * and zero console warnings. Bilingual labels are rendered via the synchronized Canvas2D cartography overlay.
 */
export function createOfflineBundStyle(args: {
  contextGeoJson: GeoJSON.FeatureCollection;
  roadsGeoJson: GeoJSON.FeatureCollection;
  buildingsGeoJson: GeoJSON.FeatureCollection;
  lang: Lang;
}): StyleSpecification {
  const { contextGeoJson, roadsGeoJson, buildingsGeoJson, lang } = args;

  return {
    version: 8,
    name: lang === 'zh' ? '弄影漫游·上海老城厢秘巷离线制图' : 'ShadeWalk Old City Shanghai Offline Cartography',
    metadata: {
      offline: true,
      lang,
      attribution: '© OpenStreetMap contributors (ODbL)',
    },
    transition: {
      duration: 220,
      delay: 0,
    },
    light: {
      anchor: 'map',
      position: [1.35, 225, 38],
      color: '#FFFFFF',
      intensity: 0.42,
    },
    sources: {
      [MAP_SOURCE_IDS.context]: {
        type: 'geojson',
        data: contextGeoJson,
      },
      [MAP_SOURCE_IDS.roads]: {
        type: 'geojson',
        data: roadsGeoJson,
      },
      [MAP_SOURCE_IDS.buildings]: {
        type: 'geojson',
        data: buildingsGeoJson,
      },
      [MAP_SOURCE_IDS.shadows]: {
        type: 'geojson',
        data: EMPTY_FEATURE_COLLECTION,
      },
      [MAP_SOURCE_IDS.routeBaseline]: {
        type: 'geojson',
        data: EMPTY_FEATURE_COLLECTION,
      },
      [MAP_SOURCE_IDS.routeRecommended]: {
        type: 'geojson',
        data: EMPTY_FEATURE_COLLECTION,
      },
    },
    layers: [
      // 1. Suzhou Granite drafting ground
      {
        id: MAP_LAYER_IDS.background,
        type: 'background',
        paint: {
          'background-color': MAP_PALETTE.stoneMap,
        },
      },

      // 2. Huangpu River & Suzhou Creek calm slate water + crisp shoreline
      {
        id: MAP_LAYER_IDS.waterFill,
        type: 'fill',
        source: MAP_SOURCE_IDS.context,
        filter: ['==', ['get', 'kind'], 'water'],
        paint: {
          'fill-color': MAP_PALETTE.waterFill,
          'fill-antialias': true,
        },
      },
      {
        id: MAP_LAYER_IDS.waterShoreline,
        type: 'line',
        source: MAP_SOURCE_IDS.context,
        filter: ['==', ['get', 'kind'], 'water'],
        paint: {
          'line-color': MAP_PALETTE.waterShoreline,
          'line-width': ['interpolate', ['linear'], ['zoom'], 14, 1.1, 17, 2.0],
        },
      },

      // 3. Muted botanical sage parks & pocket gardens
      {
        id: MAP_LAYER_IDS.parkFill,
        type: 'fill',
        source: MAP_SOURCE_IDS.context,
        filter: ['==', ['get', 'kind'], 'park'],
        paint: {
          'fill-color': MAP_PALETTE.parkFill,
          'fill-antialias': true,
        },
      },
      {
        id: MAP_LAYER_IDS.parkOutline,
        type: 'line',
        source: MAP_SOURCE_IDS.context,
        filter: ['==', ['get', 'kind'], 'park'],
        paint: {
          'line-color': MAP_PALETTE.parkOutline,
          'line-width': 0.9,
        },
      },

      // 4. Minor heritage lanes & drafting side streets (casing + crisp white lane)
      {
        id: MAP_LAYER_IDS.roadsMinorCasing,
        type: 'line',
        source: MAP_SOURCE_IDS.roads,
        filter: ['!=', ['get', 'isMajor'], true],
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': MAP_PALETTE.roadMinorCasing,
          'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 14, 2.4, 16, 6.2, 18, 13.5],
        },
      },
      {
        id: MAP_LAYER_IDS.roadsMinor,
        type: 'line',
        source: MAP_SOURCE_IDS.roads,
        filter: ['!=', ['get', 'isMajor'], true],
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': MAP_PALETTE.roadMinorFill,
          'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 14, 1.5, 16, 4.4, 18, 10.6],
        },
      },

      // 5. Major arterial & commercial streets (warm slate arterial lanes)
      {
        id: MAP_LAYER_IDS.roadsMajorCasing,
        type: 'line',
        source: MAP_SOURCE_IDS.roads,
        filter: ['==', ['get', 'isMajor'], true],
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': MAP_PALETTE.roadMajorCasing,
          'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 14, 4.2, 16, 10.2, 18, 21.0],
        },
      },
      {
        id: MAP_LAYER_IDS.roadsMajor,
        type: 'line',
        source: MAP_SOURCE_IDS.roads,
        filter: ['==', ['get', 'isMajor'], true],
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': MAP_PALETTE.roadMajorFill,
          'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 14, 3.0, 16, 8.0, 18, 17.5],
        },
      },

      // 6. Real-time architectural shadow projection cast directly across streets & blocks
      {
        id: MAP_LAYER_IDS.shadowsFill,
        type: 'fill',
        source: MAP_SOURCE_IDS.shadows,
        paint: {
          'fill-color': MAP_PALETTE.canyonShadow,
          'fill-opacity': 0.36,
          'fill-antialias': true,
        },
      },

      // 7. 2.5D heritage building footprints & granite extrusions
      {
        id: MAP_LAYER_IDS.buildingsBase,
        type: 'fill',
        source: MAP_SOURCE_IDS.buildings,
        paint: {
          'fill-color': MAP_PALETTE.buildingBasePlinth,
          'fill-antialias': true,
        },
      },
      {
        id: MAP_LAYER_IDS.buildingsOutline,
        type: 'line',
        source: MAP_SOURCE_IDS.buildings,
        paint: {
          'line-color': MAP_PALETTE.buildingOutline,
          'line-width': ['interpolate', ['linear'], ['zoom'], 14, 0.5, 17, 1.15],
          'line-opacity': 0.8,
        },
      },
      {
        id: MAP_LAYER_IDS.buildings3D,
        type: 'fill-extrusion',
        source: MAP_SOURCE_IDS.buildings,
        paint: {
          // Authentic Shanghai architectural palette: Terracotta Brick -> Bund Honey Granite -> Cream Stone -> Modern Slate
          'fill-extrusion-color': [
            'match',
            ['get', 'facadeTone'],
            'brick',
            MAP_PALETTE.buildingRedBrick,
            'granite',
            MAP_PALETTE.buildingBundGranite,
            'tower',
            MAP_PALETTE.buildingTallTower,
            MAP_PALETTE.buildingAlleyStone,
          ],
          'fill-extrusion-height': ['coalesce', ['get', 'heightM'], 14],
          'fill-extrusion-base': 0,
          'fill-extrusion-opacity': 0.96,
          'fill-extrusion-vertical-gradient': true,
        },
      },

      // 8. Baseline crowd-exposed shortest route (Signal Rust dashed control line)
      {
        id: MAP_LAYER_IDS.routeBaselineCasing,
        type: 'line',
        source: MAP_SOURCE_IDS.routeBaseline,
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': MAP_PALETTE.routeBaselineCasing,
          'line-width': 5.6,
          'line-opacity': 0.65,
        },
      },
      {
        id: MAP_LAYER_IDS.routeBaseline,
        type: 'line',
        source: MAP_SOURCE_IDS.routeBaseline,
        layout: {
          'line-join': 'round',
          'line-cap': 'butt',
        },
        paint: {
          'line-color': MAP_PALETTE.routeBaseline,
          'line-width': 3.5,
          'line-opacity': 0.85,
          'line-dasharray': [3, 2.2],
        },
      },

      // 9. Recommended ShadeWalk / Sunlit back-lane route (white halo + vibrant Jade or Sundial Brass)
      {
        id: MAP_LAYER_IDS.routeRecommendedCasing,
        type: 'line',
        source: MAP_SOURCE_IDS.routeRecommended,
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': MAP_PALETTE.routeRecommendedCasing,
          'line-width': 8.5,
          'line-opacity': 0.94,
        },
      },
      {
        id: MAP_LAYER_IDS.routeRecommended,
        type: 'line',
        source: MAP_SOURCE_IDS.routeRecommended,
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': MAP_PALETTE.routeShade,
          'line-width': 5.2,
          'line-opacity': 0.98,
        },
      },
    ],
  };
}
