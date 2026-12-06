import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type {
  CuratedPoi,
  Lang,
  MotionTier,
  RouteComparisonResult,
  SolarState,
  WalkMode,
} from '../types';
import {
  computeDynamicAtmosphere,
  createOfflineBundStyle,
  EMPTY_FEATURE_COLLECTION,
  MAP_INITIAL_CAMERA,
  MAP_LAYER_IDS,
  MAP_PALETTE,
  MAP_SOURCE_IDS,
} from './mapStyle';
import { ParticleOverlay } from './ParticleOverlay';

export interface MapViewportHandle {
  flyToPoi: (poi: CuratedPoi, streetBearing?: number) => void;
  setWalkCamera: (
    lngLat: [number, number],
    bearingDeg: number,
    pitch?: number,
    zoom?: number,
    durationMs?: number,
  ) => void;
  setWalkerPose: (lngLat: [number, number] | null, bearingDeg?: number, isMainStrip?: boolean) => void;
  resetView: () => void;
  triggerRerouteEffect: (pt: [number, number]) => void;
  getCanvasSnapshot: () => string | null;
}

export interface MapViewportProps {
  buildingsGeoJson: GeoJSON.FeatureCollection;
  roadsGeoJson: GeoJSON.FeatureCollection;
  contextGeoJson: GeoJSON.FeatureCollection;
  shadowGeoJson: GeoJSON.FeatureCollection;
  comparison: RouteComparisonResult | null;
  solar: SolarState;
  mode: WalkMode;
  lang: Lang;
  motionTier: MotionTier;
  is3D: boolean;
  originCoord: [number, number];
  destCoord: [number, number];
  activePoiId: string | null;
  onDragOrigin: (lngLat: [number, number]) => void;
  onDragDest: (lngLat: [number, number]) => void;
  onMapClickPick: (lngLat: [number, number]) => void;
  onSelectPoi: (poi: CuratedPoi) => void;
}

const MARKER_STYLE_ID = 'shadewalk-map-marker-styles';

function ensureMarkerStylesInjected(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(MARKER_STYLE_ID)) return;

  const style = document.createElement('style');
  style.id = MARKER_STYLE_ID;
  style.textContent = `
    .sw-pin-root {
      z-index: 5;
      width: 34px;
      height: 34px;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: grab;
      user-select: none;
      touch-action: none;
      outline: none;
    }
    .sw-pin-root:active {
      cursor: grabbing;
    }
    .sw-pin-body {
      position: relative;
      width: 30px;
      height: 30px;
      border-radius: 9999px;
      display: flex;
      align-items: center;
      justify-content: center;
      border: 2.5px solid #F7F9FA;
      color: #F7F9FA;
      font-family: "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, sans-serif;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.01em;
      box-shadow: 0 3px 10px rgba(19, 29, 40, 0.28);
      transition: transform 150ms cubic-bezier(0.23, 1, 0.32, 1), opacity 150ms ease;
    }
    .sw-pin-root:hover .sw-pin-body,
    .sw-pin-root:focus-visible .sw-pin-body {
      transform: scale(1.1);
    }
    .sw-pin-root:active .sw-pin-body {
      transform: scale(0.96);
    }
    .sw-pin-dest-ring {
      position: absolute;
      inset: 2px;
      border-radius: 9999px;
      border: 1px solid rgba(212, 148, 42, 0.78);
      pointer-events: none;
    }

    .sw-poi-root {
      position: relative;
      z-index: 3;
      width: 32px;
      height: 32px;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      user-select: none;
      outline: none;
    }
    .sw-poi-root:hover,
    .sw-poi-root:focus-visible,
    .sw-poi-root[data-active="true"] {
      z-index: 6;
    }
    .sw-poi-body {
      width: 22px;
      height: 22px;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: 4px;
      border: 2px solid #D4942A;
      background-color: #F7F9FA;
      color: #131D28;
      box-shadow: 0 2px 8px rgba(19, 29, 40, 0.22);
      transform: rotate(45deg) scale(1);
      transition: transform 170ms cubic-bezier(0.23, 1, 0.32, 1), opacity 170ms ease;
    }
    .sw-poi-root:hover .sw-poi-body,
    .sw-poi-root:focus-visible .sw-poi-body {
      transform: rotate(45deg) scale(1.15);
    }
    .sw-poi-root:active .sw-poi-body {
      transform: rotate(45deg) scale(0.95);
    }
    .sw-poi-root[data-active="true"] .sw-poi-body {
      background-color: #D4942A;
      border-color: #131D28;
      color: #F7F9FA;
      transform: rotate(45deg) scale(1.24);
    }
    .sw-poi-num {
      display: block;
      transform: rotate(-45deg);
      font-family: "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, sans-serif;
      font-size: 11px;
      font-weight: 700;
      line-height: 1;
      font-variant-numeric: tabular-nums;
    }
    .sw-poi-label {
      position: absolute;
      left: 50%;
      bottom: calc(100% + 6px);
      max-width: 196px;
      padding: 4px 8px;
      border-radius: 4px;
      border: 1px solid rgba(27, 42, 59, 0.16);
      background: rgba(247, 249, 251, 0.94);
      color: #131D28;
      font-family: "Noto Serif SC", Georgia, serif;
      font-size: 11.5px;
      font-weight: 600;
      line-height: 1.25;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      pointer-events: none;
      box-shadow: 0 3px 10px rgba(19, 29, 40, 0.16);
      opacity: 0;
      transform: translate(-50%, 4px);
      transition: transform 160ms cubic-bezier(0.23, 1, 0.32, 1), opacity 160ms ease;
    }
    .sw-poi-root:hover .sw-poi-label,
    .sw-poi-root:focus-visible .sw-poi-label,
    .sw-poi-root[data-active="true"] .sw-poi-label {
      opacity: 1;
      transform: translate(-50%, 0);
    }

    @media (prefers-reduced-motion: reduce) {
      .sw-pin-body,
      .sw-poi-body,
      .sw-poi-label {
        transition-duration: 0ms !important;
      }
    }
  `;
  document.head.appendChild(style);
}

function coordsToLineCollection(coords?: [number, number][]): GeoJSON.FeatureCollection {
  if (!coords || coords.length < 2) return EMPTY_FEATURE_COLLECTION;
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: coords,
        },
      },
    ],
  };
}

function easeOutCubic(t: number): number {
  const inv = 1 - t;
  return 1 - inv * inv * inv;
}

function normalizeBearingDeg(deg: number): number {
  let b = ((deg % 360) + 360) % 360;
  if (b > 180) b -= 360;
  return b;
}

function angularDiffDeg(a: number, b: number): number {
  const diff = normalizeBearingDeg(a - b);
  return Math.abs(diff);
}

/**
 * Computes the street canyon bearing aligned with the nearest segment of the recommended route to a POI,
 * choosing the direction closest to the current camera bearing so the camera glides without spinning 180 deg.
 */
function inferCanyonBearing(
  poi: CuratedPoi,
  coords: [number, number][] | undefined,
  currentBearing: number,
): number {
  if (!coords || coords.length < 2) return currentBearing;

  let bestIdx = -1;
  let bestDistSq = Infinity;
  const cosLat = Math.cos((poi.lat * Math.PI) / 180);

  for (let i = 0; i < coords.length - 1; i++) {
    const ax = coords[i][0];
    const ay = coords[i][1];
    const bx = coords[i + 1][0];
    const by = coords[i + 1][1];
    const mx = (ax + bx) * 0.5;
    const my = (ay + by) * 0.5;
    const dx = (mx - poi.lon) * cosLat;
    const dy = my - poi.lat;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestIdx = i;
    }
  }

  if (bestIdx < 0) return currentBearing;
  const a = coords[bestIdx];
  const b = coords[bestIdx + 1];
  const dx = (b[0] - a[0]) * cosLat;
  const dy = b[1] - a[1];
  if (Math.hypot(dx, dy) < 1e-7) return currentBearing;

  const forward = normalizeBearingDeg((Math.atan2(dx, dy) * 180) / Math.PI);
  const reverse = normalizeBearingDeg(forward + 180);
  return angularDiffDeg(forward, currentBearing) <= angularDiffDeg(reverse, currentBearing) ? forward : reverse;
}

function isMotionReducedOrOff(motionTier: MotionTier): boolean {
  if (motionTier === 'off') return true;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  return false;
}

export const MapViewport = React.memo(
  forwardRef<MapViewportHandle, MapViewportProps>(function MapViewport(props, ref) {
    const {
      buildingsGeoJson,
      roadsGeoJson,
      contextGeoJson,
      shadowGeoJson,
      comparison,
      solar,
      mode,
      lang,
      motionTier,
      is3D,
      originCoord,
      destCoord,
      activePoiId,
      onDragOrigin,
      onDragDest,
      onMapClickPick,
      onSelectPoi,
    } = props;

    const containerRef = useRef<HTMLDivElement | null>(null);
    const mapCanvasHostRef = useRef<HTMLDivElement | null>(null);
    const particleCanvasRef = useRef<HTMLCanvasElement | null>(null);

    const mapRef = useRef<maplibregl.Map | null>(null);
    const overlayRef = useRef<ParticleOverlay | null>(null);
    const styleLoadedRef = useRef(false);

    // Marker refs
    const originMarkerRef = useRef<maplibregl.Marker | null>(null);
    const originBodyRef = useRef<HTMLDivElement | null>(null);
    const destMarkerRef = useRef<maplibregl.Marker | null>(null);
    const destBodyRef = useRef<HTMLDivElement | null>(null);
    const poiMarkersRef = useRef<maplibregl.Marker[]>([]);
    const isDraggingOriginRef = useRef(false);
    const isDraggingDestRef = useRef(false);
    const hasMountedBaseSourcesRef = useRef(false);
    const hasMounted3DRef = useRef(false);

    // Latest prop refs so MapLibre callbacks & imperative methods never read stale closures
    const callbacksRef = useRef({ onDragOrigin, onDragDest, onMapClickPick, onSelectPoi });
    callbacksRef.current = { onDragOrigin, onDragDest, onMapClickPick, onSelectPoi };

    const latestRef = useRef({
      shadowGeoJson,
      comparison,
      solar,
      mode,
      lang,
      motionTier,
      is3D,
      roadsGeoJson,
      buildingsGeoJson,
      contextGeoJson,
    });
    latestRef.current = {
      shadowGeoJson,
      comparison,
      solar,
      mode,
      lang,
      motionTier,
      is3D,
      roadsGeoJson,
      buildingsGeoJson,
      contextGeoJson,
    };

    const syncDynamicLayers = () => {
      const map = mapRef.current;
      if (!map || !styleLoadedRef.current) return;

      const cur = latestRef.current;
      const shadowsSrc = map.getSource(MAP_SOURCE_IDS.shadows) as maplibregl.GeoJSONSource | undefined;
      if (shadowsSrc) {
        shadowsSrc.setData(cur.shadowGeoJson);
      }

      const baselineSrc = map.getSource(MAP_SOURCE_IDS.routeBaseline) as maplibregl.GeoJSONSource | undefined;
      if (baselineSrc) {
        baselineSrc.setData(coordsToLineCollection(cur.comparison?.baseline.coords));
      }

      const recSrc = map.getSource(MAP_SOURCE_IDS.routeRecommended) as maplibregl.GeoJSONSource | undefined;
      if (recSrc) {
        recSrc.setData(coordsToLineCollection(cur.comparison?.recommended.coords));
      }

      const atm = computeDynamicAtmosphere(cur.solar, cur.mode);
      if (map.getLayer(MAP_LAYER_IDS.background)) {
        map.setPaintProperty(MAP_LAYER_IDS.background, 'background-color', atm.backgroundColor);
      }
      if (map.getLayer(MAP_LAYER_IDS.shadowsFill)) {
        map.setPaintProperty(MAP_LAYER_IDS.shadowsFill, 'fill-color', atm.shadowColor);
        map.setPaintProperty(MAP_LAYER_IDS.shadowsFill, 'fill-opacity', atm.shadowOpacity);
      }
      if (map.getLayer(MAP_LAYER_IDS.routeRecommended)) {
        map.setPaintProperty(MAP_LAYER_IDS.routeRecommended, 'line-color', atm.routeRecommendedColor);
      }
      if (map.getLayer(MAP_LAYER_IDS.buildings3D)) {
        map.setPaintProperty(
          MAP_LAYER_IDS.buildings3D,
          'fill-extrusion-height',
          cur.is3D ? ['coalesce', ['get', 'heightM'], 14] : 0,
        );
        map.setPaintProperty(MAP_LAYER_IDS.buildings3D, 'fill-extrusion-opacity', cur.is3D ? 0.94 : 0);
      }
      map.setLight(atm.light);
    };

    const flyToPoiInternal = (poi: CuratedPoi, streetBearing?: number) => {
      const map = mapRef.current;
      if (!map) return;

      const cur = latestRef.current;
      const targetBearing =
        typeof streetBearing === 'number' && Number.isFinite(streetBearing)
          ? streetBearing
          : inferCanyonBearing(poi, cur.comparison?.recommended.coords, map.getBearing());

      const instant = isMotionReducedOrOff(cur.motionTier);
      map.easeTo({
        center: [poi.lon, poi.lat],
        zoom: Math.max(map.getZoom(), 16.85),
        pitch: cur.is3D ? 56 : 0,
        bearing: targetBearing,
        duration: instant ? 0 : 760,
        easing: easeOutCubic,
      });

      overlayRef.current?.triggerFocusRing([poi.lon, poi.lat]);
    };

    useImperativeHandle(
      ref,
      () => ({
        flyToPoi: (poi: CuratedPoi, streetBearing?: number) => {
          flyToPoiInternal(poi, streetBearing);
        },
        setWalkCamera: (
          lngLat: [number, number],
          bearingDeg: number,
          pitch = 66,
          zoom = 17.85,
          durationMs = 450,
        ) => {
          const map = mapRef.current;
          if (!map) return;
          const cur = latestRef.current;
          const instant = isMotionReducedOrOff(cur.motionTier);
          if (durationMs <= 0 || instant) {
            map.jumpTo({
              center: lngLat,
              bearing: bearingDeg,
              pitch: cur.is3D ? pitch : 0,
              zoom,
            });
          } else {
            map.easeTo({
              center: lngLat,
              bearing: bearingDeg,
              pitch: cur.is3D ? pitch : 0,
              zoom,
              duration: durationMs,
              easing: easeOutCubic,
            });
          }
        },
        setWalkerPose: (lngLat: [number, number] | null, bearingDeg = 0, isMainStrip = false) => {
          overlayRef.current?.setWalkerPose(lngLat, bearingDeg, isMainStrip);
        },
        resetView: () => {
          const map = mapRef.current;
          if (!map) return;
          const cur = latestRef.current;
          const instant = isMotionReducedOrOff(cur.motionTier);
          map.easeTo({
            center: MAP_INITIAL_CAMERA.center,
            zoom: MAP_INITIAL_CAMERA.zoom,
            pitch: cur.is3D ? MAP_INITIAL_CAMERA.pitch : 0,
            bearing: cur.is3D ? MAP_INITIAL_CAMERA.bearing : 0,
            duration: instant ? 0 : 680,
            easing: easeOutCubic,
          });
        },
        triggerRerouteEffect: (pt: [number, number]) => {
          overlayRef.current?.triggerRerouteBurst(pt, latestRef.current.mode);
        },
        getCanvasSnapshot: (): string | null => {
          const map = mapRef.current;
          if (!map) return null;
          try {
            const glCanvas = map.getCanvas();
            const width = glCanvas.width;
            const height = glCanvas.height;
            if (!width || !height) return null;

            const out = document.createElement('canvas');
            out.width = width;
            out.height = height;
            const ctx = out.getContext('2d');
            if (!ctx) return glCanvas.toDataURL('image/png');

            ctx.drawImage(glCanvas, 0, 0, width, height);

            const overlay = overlayRef.current;
            if (overlay) {
              overlay.renderOnce();
              const particleCanvas = overlay.getCanvas();
              if (particleCanvas.width > 0 && particleCanvas.height > 0) {
                ctx.drawImage(particleCanvas, 0, 0, width, height);
              }
            }
            return out.toDataURL('image/png');
          } catch {
            try {
              return map.getCanvas().toDataURL('image/png');
            } catch {
              return null;
            }
          }
        },
      }),
      [],
    );

    // 1. Initialize MapLibre GL JS & ParticleOverlay once on mount
    useEffect(() => {
      ensureMarkerStylesInjected();

      const host = mapCanvasHostRef.current;
      const particleCanvas = particleCanvasRef.current;
      const container = containerRef.current;
      if (!host || !particleCanvas || !container) return;

      const init = latestRef.current;
      const style = createOfflineBundStyle({
        contextGeoJson: init.contextGeoJson,
        roadsGeoJson: init.roadsGeoJson,
        buildingsGeoJson: init.buildingsGeoJson,
        lang: init.lang,
      });

      const map = new maplibregl.Map({
        container: host,
        style,
        center: MAP_INITIAL_CAMERA.center,
        zoom: MAP_INITIAL_CAMERA.zoom,
        pitch: init.is3D ? MAP_INITIAL_CAMERA.pitch : 0,
        bearing: init.is3D ? MAP_INITIAL_CAMERA.bearing : 0,
        minZoom: 13.8,
        maxZoom: 18.8,
        maxPitch: 66,
        preserveDrawingBuffer: true,
        attributionControl: false,
        dragRotate: true,
        touchPitch: true,
      });
      mapRef.current = map;

      const overlay = new ParticleOverlay(particleCanvas, map);
      overlay.setRoadFeatures(init.roadsGeoJson);
      overlay.updateState({
        recommendedCoords: init.comparison?.recommended.coords ?? [],
        solar: init.solar,
        mode: init.mode,
        lang: init.lang,
        motionTier: init.motionTier,
      });
      overlayRef.current = overlay;

      // Draggable Origin architectural pin
      const originRoot = document.createElement('div');
      originRoot.className = 'sw-pin-root';
      originRoot.setAttribute('role', 'button');
      originRoot.setAttribute('tabindex', '0');
      originRoot.setAttribute('aria-label', init.lang === 'zh' ? '起点（可拖拽）' : 'Origin (draggable)');
      const originBody = document.createElement('div');
      originBody.className = 'sw-pin-body';
      originBody.style.backgroundColor = init.mode === 'shade' ? MAP_PALETTE.routeShade : MAP_PALETTE.routeSunlit;
      originBody.textContent = init.lang === 'zh' ? '起' : 'A';
      originRoot.appendChild(originBody);
      originRoot.addEventListener('click', (ev) => ev.stopPropagation());
      originBodyRef.current = originBody;

      const originMarker = new maplibregl.Marker({
        element: originRoot,
        draggable: true,
        anchor: 'center',
      })
        .setLngLat(originCoord)
        .addTo(map);

      originMarker.on('dragstart', () => {
        isDraggingOriginRef.current = true;
      });
      originMarker.on('dragend', () => {
        isDraggingOriginRef.current = false;
        const pos = originMarker.getLngLat();
        callbacksRef.current.onDragOrigin([Number(pos.lng.toFixed(6)), Number(pos.lat.toFixed(6))]);
      });
      originMarkerRef.current = originMarker;

      // Draggable Destination architectural pin
      const destRoot = document.createElement('div');
      destRoot.className = 'sw-pin-root';
      destRoot.setAttribute('role', 'button');
      destRoot.setAttribute('tabindex', '0');
      destRoot.setAttribute('aria-label', init.lang === 'zh' ? '终点（可拖拽）' : 'Destination (draggable)');
      const destBody = document.createElement('div');
      destBody.className = 'sw-pin-body';
      destBody.style.backgroundColor = MAP_PALETTE.inkPrimary;
      const destRing = document.createElement('span');
      destRing.className = 'sw-pin-dest-ring';
      const destGlyph = document.createElement('span');
      destGlyph.textContent = init.lang === 'zh' ? '终' : 'B';
      destBody.appendChild(destRing);
      destBody.appendChild(destGlyph);
      destRoot.appendChild(destBody);
      destRoot.addEventListener('click', (ev) => ev.stopPropagation());
      destBodyRef.current = destBody;

      const destMarker = new maplibregl.Marker({
        element: destRoot,
        draggable: true,
        anchor: 'center',
      })
        .setLngLat(destCoord)
        .addTo(map);

      destMarker.on('dragstart', () => {
        isDraggingDestRef.current = true;
      });
      destMarker.on('dragend', () => {
        isDraggingDestRef.current = false;
        const pos = destMarker.getLngLat();
        callbacksRef.current.onDragDest([Number(pos.lng.toFixed(6)), Number(pos.lat.toFixed(6))]);
      });
      destMarkerRef.current = destMarker;

      map.on('load', () => {
        styleLoadedRef.current = true;
        syncDynamicLayers();
        overlay.resize();
        overlay.renderOnce();
      });

      map.on('click', (e: maplibregl.MapMouseEvent) => {
        const target = e.originalEvent?.target as HTMLElement | null;
        if (target && target.closest('.maplibregl-marker')) return;
        callbacksRef.current.onMapClickPick([
          Number(e.lngLat.lng.toFixed(6)),
          Number(e.lngLat.lat.toFixed(6)),
        ]);
      });

      const ro = new ResizeObserver(() => {
        map.resize();
        overlay.resize();
      });
      ro.observe(container);

      return () => {
        ro.disconnect();
        styleLoadedRef.current = false;

        for (const m of poiMarkersRef.current) {
          m.remove();
        }
        poiMarkersRef.current = [];

        originMarkerRef.current?.remove();
        originMarkerRef.current = null;
        originBodyRef.current = null;

        destMarkerRef.current?.remove();
        destMarkerRef.current = null;
        destBodyRef.current = null;

        overlay.dispose();
        overlayRef.current = null;

        map.remove();
        mapRef.current = null;
      };
      // Map initializes once; subsequent updates sync via lightweight source/paint/marker effects below
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // 2. Sync base static GeoJSON sources if asynchronously updated after mount
    useEffect(() => {
      if (!hasMountedBaseSourcesRef.current) {
        hasMountedBaseSourcesRef.current = true;
        return;
      }
      const map = mapRef.current;
      overlayRef.current?.setRoadFeatures(roadsGeoJson);
      if (!map || !styleLoadedRef.current) return;

      const ctxSrc = map.getSource(MAP_SOURCE_IDS.context) as maplibregl.GeoJSONSource | undefined;
      ctxSrc?.setData(contextGeoJson);

      const roadsSrc = map.getSource(MAP_SOURCE_IDS.roads) as maplibregl.GeoJSONSource | undefined;
      roadsSrc?.setData(roadsGeoJson);

      const bldSrc = map.getSource(MAP_SOURCE_IDS.buildings) as maplibregl.GeoJSONSource | undefined;
      bldSrc?.setData(buildingsGeoJson);
    }, [contextGeoJson, roadsGeoJson, buildingsGeoJson]);

    // 3. Sync real-time shadows GeoJSON
    useEffect(() => {
      const map = mapRef.current;
      if (!map || !styleLoadedRef.current) return;
      const src = map.getSource(MAP_SOURCE_IDS.shadows) as maplibregl.GeoJSONSource | undefined;
      src?.setData(shadowGeoJson);
    }, [shadowGeoJson]);

    // 4. Sync routes GeoJSON + ParticleOverlay state
    useEffect(() => {
      const map = mapRef.current;
      if (map && styleLoadedRef.current) {
        const baselineSrc = map.getSource(MAP_SOURCE_IDS.routeBaseline) as maplibregl.GeoJSONSource | undefined;
        baselineSrc?.setData(coordsToLineCollection(comparison?.baseline.coords));

        const recSrc = map.getSource(MAP_SOURCE_IDS.routeRecommended) as maplibregl.GeoJSONSource | undefined;
        recSrc?.setData(coordsToLineCollection(comparison?.recommended.coords));
      }

      overlayRef.current?.updateState({
        recommendedCoords: comparison?.recommended.coords ?? [],
        solar,
        mode,
        lang,
        motionTier,
      });
    }, [comparison, solar, mode, lang, motionTier]);

    // 5. Sync dynamic atmosphere, shadow tint, directional 3D light, and route accent color
    useEffect(() => {
      const map = mapRef.current;
      if (map && styleLoadedRef.current) {
        const atm = computeDynamicAtmosphere(solar, mode);
        if (map.getLayer(MAP_LAYER_IDS.background)) {
          map.setPaintProperty(MAP_LAYER_IDS.background, 'background-color', atm.backgroundColor);
        }
        if (map.getLayer(MAP_LAYER_IDS.shadowsFill)) {
          map.setPaintProperty(MAP_LAYER_IDS.shadowsFill, 'fill-color', atm.shadowColor);
          map.setPaintProperty(MAP_LAYER_IDS.shadowsFill, 'fill-opacity', atm.shadowOpacity);
        }
        if (map.getLayer(MAP_LAYER_IDS.routeRecommended)) {
          map.setPaintProperty(MAP_LAYER_IDS.routeRecommended, 'line-color', atm.routeRecommendedColor);
        }
        map.setLight(atm.light);
      }

      if (originBodyRef.current) {
        originBodyRef.current.style.backgroundColor =
          mode === 'shade' ? MAP_PALETTE.routeShade : MAP_PALETTE.routeSunlit;
      }
    }, [solar, mode]);

    // 6. Sync 2.5D <-> 2D camera pitch and extrusion heights smoothly
    useEffect(() => {
      if (!hasMounted3DRef.current) {
        hasMounted3DRef.current = true;
        return;
      }
      const map = mapRef.current;
      if (!map) return;

      if (styleLoadedRef.current && map.getLayer(MAP_LAYER_IDS.buildings3D)) {
        map.setPaintProperty(
          MAP_LAYER_IDS.buildings3D,
          'fill-extrusion-height',
          is3D ? ['coalesce', ['get', 'heightM'], 14] : 0,
        );
        map.setPaintProperty(MAP_LAYER_IDS.buildings3D, 'fill-extrusion-opacity', is3D ? 0.94 : 0);
      }

      const instant = isMotionReducedOrOff(latestRef.current.motionTier);
      map.easeTo({
        pitch: is3D ? MAP_INITIAL_CAMERA.pitch : 0,
        bearing: is3D ? (Math.abs(map.getBearing()) < 1 ? MAP_INITIAL_CAMERA.bearing : map.getBearing()) : 0,
        duration: instant ? 0 : 520,
        easing: easeOutCubic,
      });
    }, [is3D]);

    // 7. Sync Origin & Destination marker coordinates and bilingual glyphs
    useEffect(() => {
      if (originMarkerRef.current && !isDraggingOriginRef.current) {
        originMarkerRef.current.setLngLat(originCoord);
      }
    }, [originCoord]);

    useEffect(() => {
      if (destMarkerRef.current && !isDraggingDestRef.current) {
        destMarkerRef.current.setLngLat(destCoord);
      }
    }, [destCoord]);

    useEffect(() => {
      if (originBodyRef.current) {
        originBodyRef.current.textContent = lang === 'zh' ? '起' : 'A';
        originBodyRef.current.parentElement?.setAttribute(
          'aria-label',
          lang === 'zh' ? '起点（可拖拽）' : 'Origin (draggable)',
        );
      }
      if (destBodyRef.current) {
        const glyph = destBodyRef.current.querySelector('span:last-child');
        if (glyph) glyph.textContent = lang === 'zh' ? '终' : 'B';
        destBodyRef.current.parentElement?.setAttribute(
          'aria-label',
          lang === 'zh' ? '终点（可拖拽）' : 'Destination (draggable)',
        );
      }
    }, [lang]);

    // 8. Sync 2-3 brass architectural diamond markers for comparison.matchedPois
    useEffect(() => {
      const map = mapRef.current;
      if (!map) return;

      for (const marker of poiMarkersRef.current) {
        marker.remove();
      }
      poiMarkersRef.current = [];

      const matched = comparison?.matchedPois ?? [];
      for (let idx = 0; idx < matched.length; idx++) {
        const poi = matched[idx];
        const isActive = poi.id === activePoiId;

        const root = document.createElement('div');
        root.className = 'sw-poi-root';
        root.dataset.active = isActive ? 'true' : 'false';
        root.dataset.poiId = poi.id;
        root.setAttribute('role', 'button');
        root.setAttribute('tabindex', '0');
        root.setAttribute('aria-label', lang === 'zh' ? poi.nameZh : poi.nameEn);

        const body = document.createElement('div');
        body.className = 'sw-poi-body';
        const num = document.createElement('span');
        num.className = 'sw-poi-num';
        num.textContent = String(idx + 1);
        body.appendChild(num);

        const label = document.createElement('div');
        label.className = 'sw-poi-label';
        label.textContent = lang === 'zh' ? poi.nameZh : poi.nameEn;

        root.appendChild(label);
        root.appendChild(body);

        const handleActivate = (ev: Event) => {
          ev.stopPropagation();
          callbacksRef.current.onSelectPoi(poi);
          flyToPoiInternal(poi);
        };
        root.addEventListener('click', handleActivate);
        root.addEventListener('keydown', (ev: KeyboardEvent) => {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            handleActivate(ev);
          }
        });

        const marker = new maplibregl.Marker({
          element: root,
          anchor: 'center',
        })
          .setLngLat([poi.lon, poi.lat])
          .addTo(map);

        poiMarkersRef.current.push(marker);
      }
    }, [comparison?.matchedPois, activePoiId, lang]);

    return (
      <div
        ref={containerRef}
        style={{
          position: 'relative',
          width: '100%',
          height: '100%',
          overflow: 'hidden',
          backgroundColor: MAP_PALETTE.stoneMap,
        }}
      >
        <div
          ref={mapCanvasHostRef}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
          }}
        />
        <canvas
          ref={particleCanvasRef}
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            pointerEvents: 'none',
            zIndex: 2,
          }}
        />
      </div>
    );
  }),
);

export default MapViewport;
