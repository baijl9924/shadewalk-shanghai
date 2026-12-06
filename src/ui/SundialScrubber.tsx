import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { Calendar, Pause, Play } from 'lucide-react';
import { computeSolarState } from '../engine/sunShadow';
import type { Lang, SolarState, WalkMode } from '../types';

export const MIN_MINUTES = 420; // 07:00
export const MAX_MINUTES = 1140; // 19:00
const SPAN_MINUTES = MAX_MINUTES - MIN_MINUTES; // 720
const DETENTS = [540, 750, 870, 990] as const; // 09:00, 12:30, 14:30, 16:30

const ARC_HEIGHT = 24;
const ARC_BASE_Y = 24;

export interface SundialScrubberProps {
  lang: Lang;
  mode: WalkMode;
  dateStr: string;
  minutesOfDay: number;
  solar: SolarState;
  isPlaying: boolean;
  drawerCollapsed: boolean;
  onScrubMinutes: (minutes: number) => void;
  onTogglePlay: () => void;
  onStopPlay: () => void;
  onSelectDate: (dateStr: string) => void;
  onTick?: (kind: 'detent' | 'hour') => void;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function formatClock(minutes: number): string {
  const m = Math.round(clamp(minutes, 0, 1439));
  const hh = Math.floor(m / 60);
  const mm = m % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function formatCompass(azimuthDeg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
  const idx = Math.round((((azimuthDeg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

function shanghaiAltitudeDeg(dateStr: string, minutesOfDay: number): number {
  return computeSolarState(dateStr, minutesOfDay).altitudeDeg;
}

function formatShortDate(dateStr: string, lang: Lang): string {
  const parts = dateStr.split('-').map(Number);
  const m = parts[1] || 7;
  const d = parts[2] || 15;
  if (lang === 'zh') return `${m}月${d}日`;
  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  return `${months[clamp(m - 1, 0, 11)]} ${d}`;
}

interface SolarArcCurve {
  pathD: string;
  fillD: string;
  altSamples: number[]; // sampled every 10 minutes across 420..1140 (73 points)
  maxAlt: number;
}

function buildSolarArc(dateStr: string): SolarArcCurve {
  const steps = 72; // 10 min per step
  const altSamples: number[] = new Array(steps + 1);
  let maxAlt = 10;
  for (let i = 0; i <= steps; i++) {
    const mins = MIN_MINUTES + i * 10;
    const alt = Math.max(0, shanghaiAltitudeDeg(dateStr, mins));
    altSamples[i] = alt;
    if (alt > maxAlt) maxAlt = alt;
  }

  // Normalize against 85 deg so summer high sun visibly arches higher than winter low sun
  const normMax = 85;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const x = (i / steps) * 100;
    const y = ARC_BASE_Y - (altSamples[i] / normMax) * (ARC_HEIGHT - 4);
    pts.push([Number(x.toFixed(2)), Number(y.toFixed(2))]);
  }

  const lineParts = pts.map(([x, y], idx) => `${idx === 0 ? 'M' : 'L'}${x},${y}`);
  const pathD = lineParts.join(' ');
  const fillD = `${pathD} L100,${ARC_BASE_Y} L0,${ARC_BASE_Y} Z`;

  return { pathD, fillD, altSamples, maxAlt };
}

function sampleArcY(curve: SolarArcCurve, minutes: number): number {
  const idxFloat = clamp((minutes - MIN_MINUTES) / 10, 0, curve.altSamples.length - 1);
  const i0 = Math.floor(idxFloat);
  const i1 = Math.min(curve.altSamples.length - 1, i0 + 1);
  const t = idxFloat - i0;
  const alt = curve.altSamples[i0] * (1 - t) + curve.altSamples[i1] * t;
  return ARC_BASE_Y - (alt / 85) * (ARC_HEIGHT - 4);
}

export const SundialScrubber = React.memo(function SundialScrubber({
  lang,
  mode,
  dateStr,
  minutesOfDay,
  solar,
  isPlaying,
  drawerCollapsed,
  onScrubMinutes,
  onTogglePlay,
  onStopPlay,
  onSelectDate,
  onTick,
}: SundialScrubberProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLDivElement | null>(null);
  const fillRef = useRef<HTMLDivElement | null>(null);
  const sunOrbRef = useRef<HTMLDivElement | null>(null);
  const timeLabelRef = useRef<HTMLSpanElement | null>(null);

  // Transient gesture & kinetic inertia refs — NEVER triggers React setState on pointermove
  const isDraggingRef = useRef(false);
  const trackLeftRef = useRef(0);
  const trackWidthRef = useRef(320);
  const liveMinutesRef = useRef(minutesOfDay);
  const lastEmittedRef = useRef(minutesOfDay);
  const velocityRef = useRef(0); // minutes per 16.67ms frame
  const lastMoveXRef = useRef(0);
  const lastMoveTsRef = useRef(0);
  const emitRafRef = useRef<number | null>(null);
  const inertiaRafRef = useRef<number | null>(null);
  const lastDetentHitRef = useRef<number | null>(null);
  const lastHourHitRef = useRef<number>(Math.floor(minutesOfDay / 60));

  const onScrubRef = useRef(onScrubMinutes);
  onScrubRef.current = onScrubMinutes;
  const onTickRef = useRef(onTick);
  onTickRef.current = onTick;

  const solarArc = useMemo(() => buildSolarArc(dateStr), [dateStr]);
  const solarArcRef = useRef(solarArc);
  solarArcRef.current = solarArc;

  const paintImperative = useCallback((mins: number) => {
    const clamped = clamp(mins, MIN_MINUTES, MAX_MINUTES);
    const ratio = (clamped - MIN_MINUTES) / SPAN_MINUTES;
    const width = trackWidthRef.current || 320;
    const px = ratio * width;

    if (thumbRef.current) {
      thumbRef.current.style.transform = `translate3d(${px.toFixed(2)}px, 0, 0)`;
    }
    if (fillRef.current) {
      fillRef.current.style.transform = `scaleX(${ratio.toFixed(4)})`;
    }
    if (sunOrbRef.current) {
      const orbY = sampleArcY(solarArcRef.current, clamped);
      sunOrbRef.current.style.transform = `translate3d(${px.toFixed(2)}px, ${orbY.toFixed(2)}px, 0)`;
    }
    if (timeLabelRef.current) {
      timeLabelRef.current.textContent = formatClock(clamped);
    }
  }, []);

  const checkTactileTicks = useCallback((mins: number) => {
    const rounded = Math.round(mins);
    let hitDetent: number | null = null;
    for (let i = 0; i < DETENTS.length; i++) {
      if (Math.abs(rounded - DETENTS[i]) <= 3) {
        hitDetent = DETENTS[i];
        break;
      }
    }
    if (hitDetent !== null && lastDetentHitRef.current !== hitDetent) {
      lastDetentHitRef.current = hitDetent;
      onTickRef.current?.('detent');
      return;
    }
    if (hitDetent === null) {
      lastDetentHitRef.current = null;
    }
    const hour = Math.floor(rounded / 60);
    if (hour !== lastHourHitRef.current) {
      lastHourHitRef.current = hour;
      onTickRef.current?.('hour');
    }
  }, []);

  const scheduleEmit = useCallback(() => {
    if (emitRafRef.current !== null) return;
    emitRafRef.current = requestAnimationFrame(() => {
      emitRafRef.current = null;
      const rounded = Math.round(clamp(liveMinutesRef.current, MIN_MINUTES, MAX_MINUTES));
      if (rounded !== lastEmittedRef.current) {
        lastEmittedRef.current = rounded;
        onScrubRef.current(rounded);
      }
    });
  }, []);

  const cancelInertia = useCallback(() => {
    if (inertiaRafRef.current !== null) {
      cancelAnimationFrame(inertiaRafRef.current);
      inertiaRafRef.current = null;
    }
  }, []);

  // Measure track width via ResizeObserver (never inside pointermove)
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0) {
        trackWidthRef.current = rect.width;
        paintImperative(liveMinutesRef.current);
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [paintImperative]);

  // Sync external minutesOfDay / dateStr updates when not actively dragging or coasting
  useEffect(() => {
    if (isDraggingRef.current || inertiaRafRef.current !== null) return;
    liveMinutesRef.current = minutesOfDay;
    lastEmittedRef.current = minutesOfDay;
    paintImperative(minutesOfDay);
  }, [minutesOfDay, solarArc, paintImperative]);

  // Cleanup active rAF loops on unmount
  useEffect(() => {
    return () => {
      if (emitRafRef.current !== null) cancelAnimationFrame(emitRafRef.current);
      if (inertiaRafRef.current !== null) cancelAnimationFrame(inertiaRafRef.current);
    };
  }, []);

  const minutesFromClientX = useCallback((clientX: number, applyMagnet: boolean): number => {
    const width = Math.max(1, trackWidthRef.current);
    const ratio = clamp((clientX - trackLeftRef.current) / width, 0, 1);
    let mins = MIN_MINUTES + ratio * SPAN_MINUTES;

    if (applyMagnet) {
      for (let i = 0; i < DETENTS.length; i++) {
        const d = DETENTS[i];
        const dist = mins - d;
        if (Math.abs(dist) < 7) {
          // Subtle magnetic detent pull
          mins = d + dist * 0.35;
          break;
        }
      }
    }
    return clamp(mins, MIN_MINUTES, MAX_MINUTES);
  }, []);

  const startInertia = useCallback(() => {
    cancelInertia();
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = Math.min(32, Math.max(4, now - lastTs));
      lastTs = now;
      const frameScale = dt / 16.667;

      let vel = velocityRef.current;
      let nextMins = liveMinutesRef.current + vel * frameScale;
      vel *= Math.pow(0.91, frameScale);

      if (nextMins <= MIN_MINUTES) {
        nextMins = MIN_MINUTES;
        vel = 0;
      } else if (nextMins >= MAX_MINUTES) {
        nextMins = MAX_MINUTES;
        vel = 0;
      }

      // Gentle magnetic detent capture when slowing down
      let nearestDetent: number | null = null;
      let nearestDist = Infinity;
      for (let i = 0; i < DETENTS.length; i++) {
        const dist = DETENTS[i] - nextMins;
        if (Math.abs(dist) < Math.abs(nearestDist)) {
          nearestDist = dist;
          nearestDetent = DETENTS[i];
        }
      }

      if (nearestDetent !== null && Math.abs(vel) < 0.75 && Math.abs(nearestDist) < 13) {
        nextMins += nearestDist * 0.22 * frameScale;
        if (Math.abs(nearestDetent - nextMins) < 0.35) {
          nextMins = nearestDetent;
          vel = 0;
        }
      }

      velocityRef.current = vel;
      liveMinutesRef.current = nextMins;
      paintImperative(nextMins);
      checkTactileTicks(nextMins);

      const rounded = Math.round(nextMins);
      if (rounded !== lastEmittedRef.current) {
        lastEmittedRef.current = rounded;
        onScrubRef.current(rounded);
      }

      const stillMoving =
        Math.abs(vel) > 0.08 ||
        (nearestDetent !== null && Math.abs(nearestDetent - nextMins) < 13 && Math.abs(nearestDetent - nextMins) >= 0.35);

      if (stillMoving) {
        inertiaRafRef.current = requestAnimationFrame(step);
      } else {
        inertiaRafRef.current = null;
      }
    };

    inertiaRafRef.current = requestAnimationFrame(step);
  }, [cancelInertia, checkTactileTicks, paintImperative]);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      onStopPlay();
      cancelInertia();

      const el = trackRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      trackLeftRef.current = rect.left;
      trackWidthRef.current = Math.max(1, rect.width);

      isDraggingRef.current = true;
      velocityRef.current = 0;
      lastMoveXRef.current = e.clientX;
      lastMoveTsRef.current = performance.now();

      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic events in tests may not carry an active pointerId
      }

      const mins = minutesFromClientX(e.clientX, true);
      liveMinutesRef.current = mins;
      paintImperative(mins);
      checkTactileTicks(mins);
      scheduleEmit();
    },
    [cancelInertia, checkTactileTicks, minutesFromClientX, onStopPlay, paintImperative, scheduleEmit]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isDraggingRef.current) return;
      const now = performance.now();
      const dt = Math.max(1, now - lastMoveTsRef.current);
      const dx = e.clientX - lastMoveXRef.current;
      const minsPerPx = SPAN_MINUTES / Math.max(1, trackWidthRef.current);
      const instVel = (dx * minsPerPx) / (dt / 16.667);

      // Exponential smoothing for buttery inertia release
      velocityRef.current = velocityRef.current * 0.6 + instVel * 0.4;
      lastMoveXRef.current = e.clientX;
      lastMoveTsRef.current = now;

      const mins = minutesFromClientX(e.clientX, true);
      liveMinutesRef.current = mins;
      paintImperative(mins);
      checkTactileTicks(mins);
      scheduleEmit();
    },
    [checkTactileTicks, minutesFromClientX, paintImperative, scheduleEmit]
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isDraggingRef.current) return;
      isDraggingRef.current = false;
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore release errors on synthetic events
      }

      const staleMs = performance.now() - lastMoveTsRef.current;
      if (staleMs > 90) {
        velocityRef.current = 0;
      }

      const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      if (prefersReduced) {
        velocityRef.current = 0;
        const rounded = Math.round(clamp(liveMinutesRef.current, MIN_MINUTES, MAX_MINUTES));
        liveMinutesRef.current = rounded;
        lastEmittedRef.current = rounded;
        paintImperative(rounded);
        onScrubRef.current(rounded);
        return;
      }

      // Clamp max flick speed so it glides gracefully
      velocityRef.current = clamp(velocityRef.current, -24, 24);
      startInertia();
    },
    [startInertia]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const step = e.shiftKey ? 15 : 5;
      let next: number | null = null;
      if (e.key === 'ArrowLeft') next = clamp(liveMinutesRef.current - step, MIN_MINUTES, MAX_MINUTES);
      else if (e.key === 'ArrowRight') next = clamp(liveMinutesRef.current + step, MIN_MINUTES, MAX_MINUTES);
      else if (e.key === 'Home') next = MIN_MINUTES;
      else if (e.key === 'End') next = MAX_MINUTES;

      if (next !== null) {
        e.preventDefault();
        onStopPlay();
        cancelInertia();
        const rounded = Math.round(next);
        liveMinutesRef.current = rounded;
        lastEmittedRef.current = rounded;
        paintImperative(rounded);
        checkTactileTicks(rounded);
        onScrubRef.current(rounded);
      }
    },
    [cancelInertia, checkTactileTicks, onStopPlay, paintImperative]
  );

  // Sunrise / sunset twilight rail spans within 07:00..19:00
  const preSunrisePct = clamp(((solar.sunriseMin - MIN_MINUTES) / SPAN_MINUTES) * 100, 0, 100);
  const postSunsetStartPct = clamp(((solar.sunsetMin - MIN_MINUTES) / SPAN_MINUTES) * 100, 0, 100);
  const postSunsetWidthPct = Math.max(0, 100 - postSunsetStartPct);

  const isSummerPreset = dateStr === '2026-07-15';
  const isWinterPreset = dateStr === '2026-12-15';
  const isCustomDate = !isSummerPreset && !isWinterPreset;
  const isSunlit = mode === 'sunlit';

  return (
    <section
      className={`sundial-dock ${drawerCollapsed ? 'is-centered' : ''}`}
      aria-label={lang === 'zh' ? '日晷光影时间控制器' : 'Sundial solar time scrubber'}
      data-testid="sundial-scrubber"
    >
      <div className="sundial-surface drafting-glass">
        {/* Left: Day-Cycle Timelapse + Season Date Switcher */}
        <div className="sundial-controls-left">
          <button
            type="button"
            className={`sundial-play-btn tactile-btn ${isPlaying ? 'is-playing' : ''} ${isSunlit ? 'is-sunlit' : ''}`}
            onClick={onTogglePlay}
            data-testid="timelapse-toggle"
            aria-label={
              lang === 'zh'
                ? isPlaying
                  ? '暂停全天光影演示'
                  : '播放 6 秒全天光影巡演 (Space)'
                : isPlaying
                  ? 'Pause day-cycle timelapse'
                  : 'Play 6-second day-cycle timelapse (Space)'
            }
            title={
              lang === 'zh'
                ? isPlaying
                  ? '暂停演示 (Space)'
                  : '6 秒全天光影巡演 (Space)'
                : isPlaying
                  ? 'Pause timelapse (Space)'
                  : '6s Day-Cycle Timelapse (Space)'
            }
          >
            {isPlaying ? <Pause size={15} strokeWidth={2.1} /> : <Play size={15} strokeWidth={2.1} />}
          </button>

          <div className="season-picker-group" role="group" aria-label={lang === 'zh' ? '季节日期' : 'Season date'}>
            <button
              type="button"
              className={`season-btn tactile-btn ${isSummerPreset ? 'is-active' : ''}`}
              onClick={() => onSelectDate('2026-07-15')}
              data-testid="date-summer"
            >
              {lang === 'zh' ? '7月15日 盛夏' : 'Jul 15'}
            </button>
            <button
              type="button"
              className={`season-btn tactile-btn ${isWinterPreset ? 'is-active' : ''}`}
              onClick={() => onSelectDate('2026-12-15')}
              data-testid="date-winter"
            >
              {lang === 'zh' ? '12月15日 冬阳' : 'Dec 15'}
            </button>
            <div className="date-popover-wrap">
              <button
                type="button"
                className={`season-btn tactile-btn ${isCustomDate ? 'is-active' : ''}`}
                aria-label={lang === 'zh' ? '选择自定义日期' : 'Choose custom date'}
                title={lang === 'zh' ? '选择任意日期' : 'Pick any date'}
                tabIndex={-1}
              >
                {isCustomDate ? formatShortDate(dateStr, lang) : <Calendar size={12.5} strokeWidth={1.9} />}
              </button>
              <input
                type="date"
                className="date-input-hidden"
                value={dateStr}
                aria-label={lang === 'zh' ? '自定义太阳日期' : 'Custom solar date'}
                onChange={(e) => {
                  if (e.target.value) onSelectDate(e.target.value);
                }}
              />
            </div>
          </div>
        </div>

        {/* Center: Interactive Tactile Sundial Track */}
        <div className="sundial-track-col">
          <div
            ref={trackRef}
            className="sundial-track-stage"
            role="slider"
            tabIndex={0}
            aria-label={lang === 'zh' ? '拖动调节太阳时间' : 'Scrub time of day'}
            aria-valuemin={MIN_MINUTES}
            aria-valuemax={MAX_MINUTES}
            aria-valuenow={Math.round(minutesOfDay)}
            aria-valuetext={formatClock(minutesOfDay)}
            data-testid="sundial-track"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onKeyDown={handleKeyDown}
          >
            {/* Live Solar Elevation Arc SVG */}
            <svg
              className="sundial-arc-svg"
              viewBox="0 0 100 26"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="solarArcFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#D4942A" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#D4942A" stopOpacity="0.01" />
                </linearGradient>
              </defs>
              <path d={solarArc.fillD} fill="url(#solarArcFill)" />
              <path
                d={solarArc.pathD}
                fill="none"
                stroke="#D4942A"
                strokeOpacity="0.58"
                strokeWidth="1.2"
                vectorEffect="non-scaling-stroke"
              />
            </svg>

            {/* Moving sun orb riding the elevation curve (composite div wrapper) */}
            <div ref={sunOrbRef} className="sundial-sun-orb" aria-hidden="true" />

            {/* Base Rail + Twilight Zones + Active Fill */}
            <div className="sundial-rail" aria-hidden="true">
              {preSunrisePct > 0.2 ? (
                <div
                  className="sundial-rail-twilight"
                  style={{ left: 0, width: `${preSunrisePct.toFixed(2)}%` }}
                />
              ) : null}
              {postSunsetWidthPct > 0.2 ? (
                <div
                  className="sundial-rail-twilight"
                  style={{
                    left: `${postSunsetStartPct.toFixed(2)}%`,
                    width: `${postSunsetWidthPct.toFixed(2)}%`,
                  }}
                />
              ) : null}
              <div
                ref={fillRef}
                className={`sundial-rail-fill ${isSunlit ? 'is-sunlit' : ''}`}
              />
            </div>

            {/* 4 Magnetic Brass Detent Notches */}
            {DETENTS.map((detentMin) => {
              const leftPct = ((detentMin - MIN_MINUTES) / SPAN_MINUTES) * 100;
              return (
                <span
                  key={detentMin}
                  className="sundial-detent"
                  style={{ left: `${leftPct.toFixed(2)}%` }}
                  aria-hidden="true"
                />
              );
            })}

            {/* Crisp Brass-Ring Thumb */}
            <div ref={thumbRef} className="sundial-thumb" aria-hidden="true" />
          </div>

          <div className="sundial-ticks-labels tabular-nums">
            <span>07:00</span>
            <span>09:00</span>
            <span>12:30</span>
            <span>14:30</span>
            <span>16:30</span>
            <span>19:00</span>
          </div>
        </div>

        {/* Right: Tabular Clock Readout + Solar Elevation Compass Badge */}
        <div className="sundial-readout tabular-nums">
          <span ref={timeLabelRef} className="sundial-clock" data-testid="sundial-clock">
            {formatClock(minutesOfDay)}
          </span>
          <span
            className={`sundial-solar-badge ${!solar.isDaylight ? 'is-twilight' : ''}`}
            data-testid="sundial-solar-badge"
          >
            {solar.isDaylight
              ? `☉ ${Math.round(solar.altitudeDeg)}° ${formatCompass(solar.azimuthDeg)}`
              : lang === 'zh'
                ? '暮色低照'
                : 'Twilight'}
          </span>
        </div>
      </div>
    </section>
  );
});
