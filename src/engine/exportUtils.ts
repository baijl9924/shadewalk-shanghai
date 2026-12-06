import type {
  BuildingRecord,
  Lang,
  RouteComparisonResult,
  SolarState,
  WalkMode,
} from '../types';

const SHANGHAI_ORIGIN = { lon: 121.4855, lat: 31.2380 };
const M_PER_LAT = 111320;
const M_PER_LON = M_PER_LAT * Math.cos((SHANGHAI_ORIGIN.lat * Math.PI) / 180);

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatClock(minutesOfDay: number): string {
  const clamped = Math.max(0, Math.min(1439, Math.round(minutesOfDay)));
  const hh = String(Math.floor(clamped / 60)).padStart(2, '0');
  const mm = String(clamped % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Exports the recommended sidewalk-aligned walking route and matched lane micro-stories
 * as a standards-compliant GPX 1.1 file.
 */
export function exportRouteGpx(
  comparison: RouteComparisonResult,
  mode: WalkMode,
  dateStr: string,
  minutesOfDay: number
): Blob {
  const clock = formatClock(minutesOfDay);
  const isoTime = `${dateStr}T${clock}:00+08:00`;
  const rec = comparison.recommended;
  const modeLabel = mode === 'shade' ? 'Shade Mode (夏日避晒)' : 'Sunlit Mode (冬日追光)';
  const shadePct = Math.round(rec.shadowRatio * 100);
  const sunlitPct = Math.round(rec.sunlitRatio * 100);

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="ShadeWalk Shanghai (弄影漫游)" xmlns="http://www.topografix.com/GPX/1/1">',
    '  <metadata>',
    `    <name>${escapeXml(`ShadeWalk Shanghai · ${modeLabel} · ${dateStr} ${clock}`)}</name>`,
    `    <desc>${escapeXml(`${comparison.narrativeZh} | ${comparison.narrativeEn} | Data © OpenStreetMap contributors (ODbL)`)}</desc>`,
    `    <time>${escapeXml(isoTime)}</time>`,
    '  </metadata>',
  ];

  if (rec.coords.length > 0) {
    const start = rec.coords[0];
    const end = rec.coords[rec.coords.length - 1];
    lines.push(
      `  <wpt lat="${start[1].toFixed(6)}" lon="${start[0].toFixed(6)}">`,
      '    <name>Origin (起点)</name>',
      '  </wpt>',
      `  <wpt lat="${end[1].toFixed(6)}" lon="${end[0].toFixed(6)}">`,
      '    <name>Destination (终点)</name>',
      '  </wpt>'
    );
  }

  for (let i = 0; i < comparison.matchedPois.length; i++) {
    const poi = comparison.matchedPois[i];
    lines.push(
      `  <wpt lat="${poi.lat.toFixed(6)}" lon="${poi.lon.toFixed(6)}">`,
      `    <name>${escapeXml(`${i + 1}. ${poi.nameZh} / ${poi.nameEn}`)}</name>`,
      `    <desc>${escapeXml(`${poi.storyZh} | ${poi.storyEn} | Tip: ${poi.inboundTipEn}`)}</desc>`,
      '  </wpt>'
    );
  }

  lines.push(
    '  <trk>',
    `    <name>${escapeXml(`Recommended Corridor (${rec.lengthM}m, ${rec.walkMinutes}min, Shade ${shadePct}%, Sunlit ${sunlitPct}%)`)}</name>`,
    `    <desc>${escapeXml(rec.sidewalkAdviceZh)}</desc>`,
    '    <trkseg>'
  );

  for (let i = 0; i < rec.coords.length; i++) {
    const pt = rec.coords[i];
    lines.push(`      <trkpt lat="${pt[1].toFixed(6)}" lon="${pt[0].toFixed(6)}" />`);
  }

  lines.push('    </trkseg>', '  </trk>', '</gpx>');

  return new Blob([lines.join('\n')], { type: 'application/gpx+xml;charset=utf-8' });
}

/**
 * Triggers a clean browser file download for any generated Blob.
 */
export function triggerDownload(blob: Blob, filename: string): void {
  if (typeof document === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Wraps mixed CJK and Latin text cleanly to fit a given pixel width on Canvas 2D.
 */
function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\n') {
      lines.push(current);
      current = '';
      if (lines.length >= maxLines) break;
      continue;
    }
    const candidate = current + ch;
    if (ctx.measureText(candidate).width > maxWidth && current.length > 0) {
      // Avoid breaking inside an ASCII word when a space exists nearby
      const lastSpace = current.lastIndexOf(' ');
      const isAsciiChar = ch.charCodeAt(0) < 128 && ch !== ' ';
      if (isAsciiChar && lastSpace > current.length * 0.45) {
        lines.push(current.slice(0, lastSpace));
        current = current.slice(lastSpace + 1) + ch;
      } else {
        lines.push(current);
        current = ch === ' ' ? '' : ch;
      }
      if (lines.length >= maxLines) {
        const lastIdx = lines.length - 1;
        let trimmed = lines[lastIdx];
        while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
          trimmed = trimmed.slice(0, -1);
        }
        lines[lastIdx] = `${trimmed}…`;
        return lines;
      }
    } else {
      current = candidate;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/**
 * Renders a 1200×760 Suzhou-granite architectural editorial postcard PNG on an offscreen Canvas.
 */
export async function exportPostcardPng(args: {
  comparison: RouteComparisonResult;
  solar: SolarState;
  mode: WalkMode;
  lang: Lang;
  buildings: BuildingRecord[];
}): Promise<Blob> {
  const { comparison, solar, mode, lang, buildings } = args;
  const W = 1200;
  const H = 760;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable for postcard rendering');
  }

  const isShade = mode === 'shade';
  const isZh = lang === 'zh';
  const clock = formatClock(solar.minutesOfDay);
  const accentColor = isShade ? '#0F6B5C' : '#B97817';
  const accentSoft = isShade ? 'rgba(15, 107, 92, 0.11)' : 'rgba(212, 148, 42, 0.15)';
  const bgTone = solar.isGoldenHour || !isShade ? '#F1ECE2' : '#ECEFF1';

  const sansFont = '"PingFang SC", "Microsoft YaHei", "Inter", system-ui, sans-serif';
  const serifFont = '"Noto Serif SC", "Songti SC", Georgia, serif';

  // 1. Base Suzhou-granite archival paper backdrop + crisp editorial frame
  ctx.fillStyle = bgTone;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = '#C7D0D8';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(20, 20, W - 40, H - 40);

  // Subtle top brass/jade rule
  ctx.fillStyle = accentColor;
  ctx.fillRect(20, 20, W - 40, 4);

  // 2. Editorial Header
  ctx.fillStyle = '#131D28';
  ctx.font = `700 28px ${serifFont}`;
  ctx.fillText(isZh ? '弄影漫游 · ShadeWalk Shanghai' : 'ShadeWalk Shanghai · 弄影漫游', 44, 68);

  ctx.fillStyle = '#4B5B6B';
  ctx.font = `500 13px ${sansFont}`;
  ctx.fillText(
    isZh
      ? '上海南市老城厢秘巷（乔家路—文庙—小南门）· 非知名古巷日照光影步行明信片'
      : 'Hidden Old City Shanghai (Qiaojia · Wenmiao · Xiaonanmen) · Solar Shade Walk Postcard',
    44,
    92
  );

  // Mode & Solar Badge (top-right)
  const badgeText = isShade
    ? isZh
      ? `夏日避晒 · ${solar.dateStr} ${clock} · 太阳高度 ${solar.altitudeDeg.toFixed(1)}°`
      : `Shade Mode · ${solar.dateStr} ${clock} CST · Alt ${solar.altitudeDeg.toFixed(1)}°`
    : isZh
      ? `冬日追光 · ${solar.dateStr} ${clock} · 太阳高度 ${solar.altitudeDeg.toFixed(1)}°`
      : `Sunlit Mode · ${solar.dateStr} ${clock} CST · Alt ${solar.altitudeDeg.toFixed(1)}°`;
  ctx.font = `600 13px ${sansFont}`;
  const badgeW = Math.min(460, ctx.measureText(badgeText).width + 32);
  drawRoundedRect(ctx, W - 44 - badgeW, 46, badgeW, 34, 6);
  ctx.fillStyle = accentSoft;
  ctx.fill();
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = accentColor;
  ctx.fillText(badgeText, W - 44 - badgeW + 16, 68);

  // Header divider
  ctx.strokeStyle = '#D2DAE1';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(44, 108);
  ctx.lineTo(W - 44, 108);
  ctx.stroke();

  // 3. Left Column: Architectural Mini-Map Silhouette (x: 44..654, y: 126..692)
  const mapX = 44;
  const mapY = 126;
  const mapW = 610;
  const mapH = 564;

  drawRoundedRect(ctx, mapX, mapY, mapW, mapH, 8);
  ctx.fillStyle = '#E5EAEE';
  ctx.fill();
  ctx.strokeStyle = '#C4CED6';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Compute map viewport bounds in local meters enclosing both routes + matched POIs
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const includeLngLat = (lon: number, lat: number): void => {
    const mx = (lon - SHANGHAI_ORIGIN.lon) * M_PER_LON;
    const my = (lat - SHANGHAI_ORIGIN.lat) * M_PER_LAT;
    if (mx < minX) minX = mx;
    if (my < minY) minY = my;
    if (mx > maxX) maxX = mx;
    if (my > maxY) maxY = my;
  };

  for (const pt of comparison.baseline.coords) includeLngLat(pt[0], pt[1]);
  for (const pt of comparison.recommended.coords) includeLngLat(pt[0], pt[1]);
  for (const poi of comparison.matchedPois) includeLngLat(poi.lon, poi.lat);

  if (!Number.isFinite(minX)) {
    minX = -350;
    maxX = 450;
    minY = -450;
    maxY = 550;
  }

  const padM = 110;
  minX -= padM;
  maxX += padM;
  minY -= padM;
  maxY += padM;

  const spanX = Math.max(200, maxX - minX);
  const spanY = Math.max(200, maxY - minY);
  const scale = Math.min((mapW - 44) / spanX, (mapH - 44) / spanY);
  const cxM = (minX + maxX) * 0.5;
  const cyM = (minY + maxY) * 0.5;
  const mapCenterX = mapX + mapW * 0.5;
  const mapCenterY = mapY + mapH * 0.5;

  const toCanvasX = (mx: number): number => mapCenterX + (mx - cxM) * scale;
  const toCanvasY = (my: number): number => mapCenterY - (my - cyM) * scale;

  ctx.save();
  drawRoundedRect(ctx, mapX + 1, mapY + 1, mapW - 2, mapH - 2, 7);
  ctx.clip();

  // Subtle architectural grid lines every 100m
  ctx.strokeStyle = 'rgba(27, 42, 59, 0.06)';
  ctx.lineWidth = 1;
  const gridStartX = Math.floor(minX / 100) * 100;
  for (let gx = gridStartX; gx <= maxX + 100; gx += 100) {
    const px = toCanvasX(gx);
    ctx.beginPath();
    ctx.moveTo(px, mapY);
    ctx.lineTo(px, mapY + mapH);
    ctx.stroke();
  }
  const gridStartY = Math.floor(minY / 100) * 100;
  for (let gy = gridStartY; gy <= maxY + 100; gy += 100) {
    const py = toCanvasY(gy);
    ctx.beginPath();
    ctx.moveTo(mapX, py);
    ctx.lineTo(mapX + mapW, py);
    ctx.stroke();
  }

  // Render cast building shadows (Prussian blue-grey) when daylight
  if (solar.isDaylight) {
    const invTan = 1 / Math.max(0.0524, Math.tan((solar.altitudeDeg * Math.PI) / 180));
    ctx.fillStyle = 'rgba(27, 42, 59, 0.24)';
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      const [bx0, by0, bx1, by1] = b.bboxMeters;
      if (bx1 < minX - 100 || bx0 > maxX + 100 || by1 < minY - 100 || by0 > maxY + 100) continue;
      const shLen = Math.min(95, b.heightM * invTan);
      const dx = solar.sunVecX * shLen;
      const dy = solar.sunVecY * shLen;
      const ring = b.ringMeters;
      if (ring.length < 3) continue;

      ctx.beginPath();
      ctx.moveTo(toCanvasX(ring[0][0] + dx), toCanvasY(ring[0][1] + dy));
      for (let k = 1; k < ring.length; k++) {
        ctx.lineTo(toCanvasX(ring[k][0] + dx), toCanvasY(ring[k][1] + dy));
      }
      ctx.closePath();
      ctx.fill();
    }
  }

  // Render crisp granite building footprints
  ctx.fillStyle = '#D5DCE2';
  ctx.strokeStyle = '#B7C2CC';
  ctx.lineWidth = 0.75;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const [bx0, by0, bx1, by1] = b.bboxMeters;
    if (bx1 < minX - 60 || bx0 > maxX + 60 || by1 < minY - 60 || by0 > maxY + 60) continue;
    const ring = b.ringMeters;
    if (ring.length < 3) continue;

    ctx.beginPath();
    ctx.moveTo(toCanvasX(ring[0][0]), toCanvasY(ring[0][1]));
    for (let k = 1; k < ring.length; k++) {
      ctx.lineTo(toCanvasX(ring[k][0]), toCanvasY(ring[k][1]));
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Draw Baseline Route (crimson-rust dashed)
  const baseCoords = comparison.baseline.coords;
  if (baseCoords.length >= 2) {
    ctx.save();
    ctx.strokeStyle = '#C84B31';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    for (let i = 0; i < baseCoords.length; i++) {
      const mx = (baseCoords[i][0] - SHANGHAI_ORIGIN.lon) * M_PER_LON;
      const my = (baseCoords[i][1] - SHANGHAI_ORIGIN.lat) * M_PER_LAT;
      if (i === 0) ctx.moveTo(toCanvasX(mx), toCanvasY(my));
      else ctx.lineTo(toCanvasX(mx), toCanvasY(my));
    }
    ctx.stroke();
    ctx.restore();
  }

  // Draw Recommended Route (casing + solid jade/brass)
  const recCoords = comparison.recommended.coords;
  if (recCoords.length >= 2) {
    const traceRec = (): void => {
      ctx.beginPath();
      for (let i = 0; i < recCoords.length; i++) {
        const mx = (recCoords[i][0] - SHANGHAI_ORIGIN.lon) * M_PER_LON;
        const my = (recCoords[i][1] - SHANGHAI_ORIGIN.lat) * M_PER_LAT;
        if (i === 0) ctx.moveTo(toCanvasX(mx), toCanvasY(my));
        else ctx.lineTo(toCanvasX(mx), toCanvasY(my));
      }
    };
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 7.5;
    traceRec();
    ctx.stroke();

    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 4.5;
    traceRec();
    ctx.stroke();
  }

  // Draw Matched POI brass markers
  for (let i = 0; i < comparison.matchedPois.length; i++) {
    const poi = comparison.matchedPois[i];
    const px = toCanvasX(poi.x);
    const py = toCanvasY(poi.y);
    ctx.beginPath();
    ctx.arc(px, py, 10, 0, Math.PI * 2);
    ctx.fillStyle = '#D4942A';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 11px ${sansFont}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), px, py + 0.5);
  }

  // Draw Origin A & Destination B pins
  const drawPin = (lon: number, lat: number, label: string, fill: string): void => {
    const mx = (lon - SHANGHAI_ORIGIN.lon) * M_PER_LON;
    const my = (lat - SHANGHAI_ORIGIN.lat) * M_PER_LAT;
    const px = toCanvasX(mx);
    const py = toCanvasY(my);
    ctx.beginPath();
    ctx.arc(px, py, 12, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 12px ${sansFont}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, px, py + 0.5);
  };

  if (recCoords.length >= 2) {
    drawPin(recCoords[0][0], recCoords[0][1], 'A', '#131D28');
    drawPin(
      recCoords[recCoords.length - 1][0],
      recCoords[recCoords.length - 1][1],
      'B',
      accentColor
    );
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  // Legend overlay (bottom-left of map frame)
  drawRoundedRect(ctx, mapX + 14, mapY + mapH - 54, 340, 40, 6);
  ctx.fillStyle = 'rgba(247, 249, 251, 0.92)';
  ctx.fill();
  ctx.strokeStyle = '#CBD4DC';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(mapX + 28, mapY + mapH - 34);
  ctx.lineTo(mapX + 52, mapY + mapH - 34);
  ctx.stroke();

  ctx.fillStyle = '#131D28';
  ctx.font = `600 11.5px ${sansFont}`;
  ctx.fillText(isZh ? '光影穿巷推荐' : 'ShadeWalk Lane', mapX + 58, mapY + mapH - 30);

  ctx.save();
  ctx.strokeStyle = '#C84B31';
  ctx.lineWidth = 2.5;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(mapX + 178, mapY + mapH - 34);
  ctx.lineTo(mapX + 202, mapY + mapH - 34);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#4B5B6B';
  ctx.fillText(isZh ? '常规暴晒主街' : 'Crowded Baseline', mapX + 208, mapY + mapH - 30);

  // Solar compass indicator (top-right inside map frame)
  const compX = mapX + mapW - 44;
  const compY = mapY + 44;
  ctx.beginPath();
  ctx.arc(compX, compY, 24, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(247, 249, 251, 0.9)';
  ctx.fill();
  ctx.strokeStyle = '#B8C4CE';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#4B5B6B';
  ctx.font = `700 10px ${sansFont}`;
  ctx.textAlign = 'center';
  ctx.fillText('N', compX, compY - 12);
  if (solar.isDaylight) {
    // Draw sun-to-shadow direction arrow
    ctx.strokeStyle = '#D4942A';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(compX - solar.sunVecX * 14, compY + solar.sunVecY * 14);
    ctx.lineTo(compX + solar.sunVecX * 14, compY - solar.sunVecY * 14);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(compX - solar.sunVecX * 14, compY + solar.sunVecY * 14, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = '#D4942A';
    ctx.fill();
  }
  ctx.textAlign = 'left';
  ctx.restore();

  // 4. Right Column: Metrics, Sidewalk Advice, Narrative, and Curated Micro-Stories
  const rightX = 678;
  const rightW = W - rightX - 44;
  let curY = 126;

  // 3 KPI Metric Cards
  const cardGap = 10;
  const cardW = (rightW - cardGap * 2) / 3;
  const cardH = 82;

  const primaryRatioPct = isShade
    ? Math.round(comparison.recommended.shadowRatio * 100)
    : Math.round(comparison.recommended.sunlitRatio * 100);
  const primaryDelta = isShade ? comparison.shadowDeltaPct : comparison.sunlitDeltaPct;
  const primaryDeltaLabel = `${primaryDelta >= 0 ? '+' : ''}${Math.round(primaryDelta)}%`;

  const kpis = [
    {
      label: isShade
        ? isZh
          ? '建筑阴影覆盖'
          : 'Shade Coverage'
        : isZh
          ? '直射暖阳覆盖'
          : 'Sunlit Coverage',
      value: `${primaryRatioPct}%`,
      delta: primaryDeltaLabel,
      color: accentColor,
    },
    {
      label: isZh ? '商业喧嚣指数' : 'Crowd Exposure',
      value: `${comparison.recommended.crowdScore}`,
      delta:
        comparison.crowdReductionPct >= 1
          ? `-${Math.round(comparison.crowdReductionPct)}%`
          : isZh
            ? '低喧嚣'
            : 'Calm',
      color: '#1B2A3B',
    },
    {
      label: isZh ? '步行时长' : 'Walk Duration',
      value: `${comparison.recommended.walkMinutes.toFixed(1)}m`,
      delta:
        comparison.detourMinutes > 0.1
          ? `+${comparison.detourMinutes.toFixed(1)}m`
          : isZh
            ? '无绕行'
            : 'Direct',
      color: '#344759',
    },
  ];

  for (let i = 0; i < kpis.length; i++) {
    const k = kpis[i];
    const cx = rightX + i * (cardW + cardGap);
    drawRoundedRect(ctx, cx, curY, cardW, cardH, 6);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.fill();
    ctx.strokeStyle = '#CFD8DF';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#536475';
    ctx.font = `500 11.5px ${sansFont}`;
    ctx.fillText(k.label, cx + 12, curY + 23);

    ctx.fillStyle = k.color;
    ctx.font = `700 24px ${sansFont}`;
    ctx.fillText(k.value, cx + 12, curY + 55);

    ctx.fillStyle = i === 0 ? accentColor : '#4D6072';
    ctx.font = `600 12px ${sansFont}`;
    ctx.fillText(k.delta, cx + 12, curY + 73);
  }
  curY += cardH + 14;

  // Sidewalk Guidance Strip
  drawRoundedRect(ctx, rightX, curY, rightW, 44, 6);
  ctx.fillStyle = accentSoft;
  ctx.fill();
  ctx.fillStyle = accentColor;
  ctx.fillRect(rightX, curY, 4, 44);

  ctx.fillStyle = '#131D28';
  ctx.font = `600 13px ${sansFont}`;
  const adviceText = isZh
    ? comparison.recommended.sidewalkAdviceZh
    : comparison.recommended.sidewalkAdviceEn;
  const adviceLines = wrapCanvasText(ctx, adviceText, rightW - 24, 2);
  ctx.fillText(adviceLines[0] || '', rightX + 14, adviceLines.length > 1 ? curY + 19 : curY + 27);
  if (adviceLines[1]) {
    ctx.fillText(adviceLines[1], rightX + 14, curY + 36);
  }
  curY += 56;

  // Route Decision Narrative
  ctx.fillStyle = '#243444';
  ctx.font = `400 13px ${sansFont}`;
  const narrativeText = isZh ? comparison.narrativeZh : comparison.narrativeEn;
  const narrativeLines = wrapCanvasText(ctx, narrativeText, rightW, 3);
  for (let i = 0; i < narrativeLines.length; i++) {
    ctx.fillText(narrativeLines[i], rightX, curY + 15 + i * 20);
  }
  curY += narrativeLines.length * 20 + 18;

  // Curated Micro-Stories Header
  ctx.fillStyle = '#131D28';
  ctx.font = `700 14px ${serifFont}`;
  ctx.fillText(
    isZh ? '沿途小巷双语微彩蛋 · Lane Micro-Stories' : 'Curated Lane Micro-Stories',
    rightX,
    curY
  );
  curY += 12;

  const poisToDraw = comparison.matchedPois.slice(0, 3);
  const availH = 690 - curY;
  const storyH = poisToDraw.length > 0 ? Math.min(116, Math.floor((availH - (poisToDraw.length - 1) * 10) / poisToDraw.length)) : 100;

  if (poisToDraw.length === 0) {
    drawRoundedRect(ctx, rightX, curY, rightW, 86, 6);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.fill();
    ctx.strokeStyle = '#CFD8DF';
    ctx.stroke();
    ctx.fillStyle = '#536475';
    ctx.font = `400 12.5px ${sansFont}`;
    ctx.fillText(
      isZh
        ? '此段路径较短，拖动起终点探索更多外滩源百年历史建筑彩蛋。'
        : 'Short corridor—move pins further apart to uncover more Rockbund heritage stories.',
      rightX + 14,
      curY + 46
    );
  } else {
    for (let i = 0; i < poisToDraw.length; i++) {
      const poi = poisToDraw[i];
      drawRoundedRect(ctx, rightX, curY, rightW, storyH, 6);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
      ctx.fill();
      ctx.strokeStyle = '#CFD8DF';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Number badge
      ctx.beginPath();
      ctx.arc(rightX + 20, curY + 23, 10, 0, Math.PI * 2);
      ctx.fillStyle = '#D4942A';
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 11px ${sansFont}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), rightX + 20, curY + 23.5);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';

      const title = isZh ? poi.nameZh : poi.nameEn;
      const meta = `${poi.yearBuilt ? `${poi.yearBuilt} · ` : ''}${isZh ? poi.streetZh : poi.streetEn} · ${poi.distanceM}m`;

      ctx.fillStyle = '#131D28';
      ctx.font = `700 13.5px ${serifFont}`;
      const titleLine = wrapCanvasText(ctx, title, rightW - 48, 1)[0] || title;
      ctx.fillText(titleLine, rightX + 38, curY + 27);

      ctx.fillStyle = '#5D6E7F';
      ctx.font = `500 11px ${sansFont}`;
      ctx.fillText(meta, rightX + 38, curY + 44);

      ctx.fillStyle = '#2B3B4B';
      ctx.font = `400 12px ${sansFont}`;
      const excerpt = isZh ? poi.storyZh : poi.storyEn;
      const storyLines = wrapCanvasText(ctx, excerpt, rightW - 28, storyH >= 104 ? 3 : 2);
      for (let ln = 0; ln < storyLines.length; ln++) {
        ctx.fillText(storyLines[ln], rightX + 14, curY + 64 + ln * 17);
      }

      curY += storyH + 10;
    }
  }

  // 5. Footer Attribution
  ctx.strokeStyle = '#D2DAE1';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(44, H - 52);
  ctx.lineTo(W - 44, H - 52);
  ctx.stroke();

  ctx.fillStyle = '#536475';
  ctx.font = `500 11.5px ${sansFont}`;
  ctx.fillText(
    '© OpenStreetMap contributors (ODbL) · Solar Geometry via SunCalc · Dual-Sidewalk ±5m Shadow Engine',
    44,
    H - 31
  );
  ctx.textAlign = 'right';
  ctx.fillStyle = '#131D28';
  ctx.font = `600 11.5px ${sansFont}`;
  ctx.fillText(
    `${comparison.recommended.lengthM} m · ${comparison.computeMs.toFixed(1)} ms local compute`,
    W - 44,
    H - 31
  );
  ctx.textAlign = 'left';

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to encode postcard PNG blob'));
    }, 'image/png');
  });
}
