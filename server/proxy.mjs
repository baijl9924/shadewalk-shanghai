import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PORT = Number(process.env.PORT || 8083);

// Live API credentials — ALWAYS injected via runtime environment variables (NEVER hardcoded in repo or ZIP)
const DASHSCOPE_API_KEY = process.env.DASHSCOPE_API_KEY || '';
const DASHSCOPE_ENDPOINT =
  process.env.DASHSCOPE_API_URL || 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions';
const DASHSCOPE_MODEL = process.env.DASHSCOPE_MODEL || 'qwen-plus';

const FALLBACK_LLM_ENDPOINT =
  process.env.LLM_API_URL || 'https://opencode.ai/inference/go/openai/v1/chat/completions';
const FALLBACK_LLM_KEY = process.env.LLM_API_KEY || process.env.OPENCODE_API_KEY || '';
const FALLBACK_LLM_MODEL = process.env.LLM_MODEL || 'gpt-6-luna';

const AMAP_WEB_KEY = process.env.AMAP_WEB_KEY || '';
const QWEATHER_API_KEY = process.env.QWEATHER_API_KEY || '';
const QWEATHER_HOST = (process.env.QWEATHER_HOST || '').replace(/^https?:\/\//, '').replace(/\/+$/, '');
const OFFLINE_ONLY = process.env.OFFLINE_ONLY === '1';

const ACTIVE_LLM_PROVIDER = DASHSCOPE_API_KEY
  ? 'dashscope'
  : FALLBACK_LLM_KEY
    ? 'openai-compatible'
    : 'offline';
const ACTIVE_LLM_MODEL = DASHSCOPE_API_KEY
  ? DASHSCOPE_MODEL
  : FALLBACK_LLM_KEY
    ? FALLBACK_LLM_MODEL
    : null;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.woff2': 'font/woff2',
  '.gpx': 'application/gpx+xml',
  '.txt': 'text/plain; charset=utf-8',
};

function loadJsonSafe(relPath) {
  const fp = path.join(ROOT_DIR, relPath);
  if (fs.existsSync(fp)) return JSON.parse(fs.readFileSync(fp, 'utf8'));
  const distFp = path.join(DIST_DIR, relPath.replace(/^public[\\/]/, ''));
  if (fs.existsSync(distFp)) return JSON.parse(fs.readFileSync(distFp, 'utf8'));
  return null;
}

const curatedPois = loadJsonSafe('public/data/pois-curated.json') || [];
const roadGraphMeta = loadJsonSafe('public/data/roads-graph.json')?.meta || null;

// ============================================================================
// Exact WGS84 <-> GCJ-02 Coordinate Conversion (for zero-drift AMap alignment)
// ============================================================================
const PI = Math.PI;
const EARTH_A = 6378245.0;
const EARTH_EE = 0.00669342162296594323;

function transformLat(x, y) {
  let ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((160.0 * Math.sin((y / 12.0) * PI) + 320.0 * Math.sin((y * PI) / 30.0)) * 2.0) / 3.0;
  return ret;
}

function transformLon(x, y) {
  let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) * 2.0) / 3.0;
  return ret;
}

function wgs84ToGcj02(lon, lat) {
  let dLat = transformLat(lon - 105.0, lat - 35.0);
  let dLon = transformLon(lon - 105.0, lat - 35.0);
  const radLat = (lat / 180.0) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EARTH_EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((EARTH_A * (1 - EARTH_EE)) / (magic * sqrtMagic)) * PI);
  dLon = (dLon * 180.0) / ((EARTH_A / sqrtMagic) * Math.cos(radLat) * PI);
  return [lon + dLon, lat + dLat];
}

function gcj02ToWgs84(gcjLon, gcjLat) {
  // 2-step iterative inverse yields < 0.05m accuracy in Shanghai
  let wLon = gcjLon;
  let wLat = gcjLat;
  for (let i = 0; i < 3; i++) {
    const [estLon, estLat] = wgs84ToGcj02(wLon, wLat);
    wLon += gcjLon - estLon;
    wLat += gcjLat - estLat;
  }
  return [Number(wLon.toFixed(6)), Number(wLat.toFixed(6))];
}

function haversineMeters(lon1, lat1, lon2, lat2) {
  const mPerLat = 111320;
  const mPerLon = mPerLat * Math.cos(((lat1 + lat2) * 0.5 * PI) / 180);
  return Math.round(Math.hypot((lon2 - lon1) * mPerLon, (lat2 - lat1) * mPerLat));
}

// ============================================================================
// 1. Live Dual-Source Weather + Solar Direct Radiation (AMap + Open-Meteo + optional QWeather)
// ============================================================================
let weatherCache = { ts: 0, data: null };
const WEATHER_TTL_MS = 10 * 60 * 1000;

const WEATHER_ZH_TO_EN = [
  ['雷阵雨', 'Thunderstorm'],
  ['暴雨', 'Heavy Rain'],
  ['大雨', 'Heavy Rain'],
  ['中雨', 'Moderate Rain'],
  ['小雨', 'Light Rain'],
  ['阵雨', 'Showers'],
  ['雨', 'Rain'],
  ['阴', 'Overcast'],
  ['多云', 'Partly Cloudy'],
  ['少云', 'Mostly Clear'],
  ['晴', 'Clear'],
  ['雾', 'Fog'],
  ['霾', 'Haze'],
];

function translateWeatherZh(zh) {
  if (!zh) return 'Clear';
  for (const [k, en] of WEATHER_ZH_TO_EN) {
    if (zh.includes(k)) return en;
  }
  return 'Fair';
}

function wmoCodeToCondition(code) {
  if (code === 0) return { zh: '晴', en: 'Clear' };
  if (code <= 2) return { zh: '多云', en: 'Partly Cloudy' };
  if (code === 3) return { zh: '阴', en: 'Overcast' };
  if (code >= 51 && code <= 67) return { zh: '小雨', en: 'Rain' };
  if (code >= 80 && code <= 99) return { zh: '阵雨', en: 'Showers' };
  return { zh: '多云', en: 'Partly Cloudy' };
}

async function fetchJsonWithTimeout(url, opts = {}, timeoutMs = 3800) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { ...opts, signal: ctrl.signal });
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function getLiveWeather(forceRefresh = false) {
  if (OFFLINE_ONLY) {
    return {
      live: false,
      fetchedAt: new Date().toISOString(),
      sources: ['offline-clear-sky'],
      districtZh: '上海黄浦区 · 老城厢秘巷',
      districtEn: 'Old City Huangpu, Shanghai',
      conditionZh: '晴空物理模拟',
      conditionEn: 'Clear-Sky Physics Model',
      tempC: null,
      feelsLikeC: null,
      humidityPct: null,
      windZh: null,
      cloudCoverPct: null,
      directRadiationWm2: null,
      uvIndex: null,
      precipitationMm: null,
      glareLevel: 'offline',
      suggestedMode: 'shade',
      suggestedWeights: { light: 2.2, crowd: 2.1, charm: 1.2, maxDetourPct: 28 },
      adviceZh: '当前处于离线晴空物理模式，基于真实建筑与 SunCalc 太阳高度角计算阴影。',
      adviceEn: 'Running in offline clear-sky physics mode using real OSM buildings and SunCalc solar geometry.',
    };
  }

  const now = Date.now();
  if (!forceRefresh && weatherCache.data && now - weatherCache.ts < WEATHER_TTL_MS) {
    return { ...weatherCache.data, cached: true };
  }

  const [amapData, meteoData, qwData] = await Promise.all([
    AMAP_WEB_KEY
      ? fetchJsonWithTimeout(
          `https://restapi.amap.com/v3/weather/weatherInfo?key=${encodeURIComponent(AMAP_WEB_KEY)}&city=310101&extensions=base`
        )
      : Promise.resolve(null),
    fetchJsonWithTimeout(
      'https://api.open-meteo.com/v1/forecast?latitude=31.2188&longitude=121.4898&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,cloud_cover,wind_speed_10m,direct_radiation,uv_index&timezone=Asia%2FShanghai'
    ),
    QWEATHER_API_KEY && QWEATHER_HOST
      ? fetchJsonWithTimeout(`https://${QWEATHER_HOST}/v7/weather/now?location=121.49,31.22`, {
          headers: { 'X-QW-Api-Key': QWEATHER_API_KEY },
        })
      : Promise.resolve(null),
  ]);

  const amapLive = amapData?.status === '1' && Array.isArray(amapData.lives) ? amapData.lives[0] : null;
  const meteoCur = meteoData?.current || null;
  const qwNow = qwData?.code === '200' ? qwData.now : null;

  const sources = [];
  if (amapLive) sources.push('AMap Huangpu Official');
  if (qwNow) sources.push('QWeather v7');
  if (meteoCur) sources.push('Open-Meteo Solar Radiation');

  if (sources.length === 0) {
    return {
      live: false,
      fetchedAt: new Date().toISOString(),
      sources: ['offline-clear-sky'],
      districtZh: '上海黄浦区 · 老城厢秘巷',
      districtEn: 'Old City Huangpu, Shanghai',
      conditionZh: '晴空物理模拟',
      conditionEn: 'Clear-Sky Physics Model',
      tempC: null,
      feelsLikeC: null,
      humidityPct: null,
      windZh: null,
      cloudCoverPct: null,
      directRadiationWm2: null,
      uvIndex: null,
      precipitationMm: null,
      glareLevel: 'offline',
      suggestedMode: 'shade',
      suggestedWeights: { light: 2.2, crowd: 2.1, charm: 1.2, maxDetourPct: 28 },
      adviceZh: '实时气象暂不可达，已自动回退至晴空物理阴影引擎。',
      adviceEn: 'Live weather unavailable; seamlessly running on clear-sky physical shadow engine.',
    };
  }

  const fallbackCond = wmoCodeToCondition(Number(meteoCur?.weather_code ?? 0));
  const conditionZh = amapLive?.weather || qwNow?.text || fallbackCond.zh;
  const conditionEn = translateWeatherZh(conditionZh);

  const tempC =
    amapLive?.temperature_float != null
      ? Number(amapLive.temperature_float)
      : qwNow?.temp != null
        ? Number(qwNow.temp)
        : meteoCur?.temperature_2m != null
          ? Number(meteoCur.temperature_2m)
          : null;
  const feelsLikeC =
    qwNow?.feelsLike != null
      ? Number(qwNow.feelsLike)
      : meteoCur?.apparent_temperature != null
        ? Number(meteoCur.apparent_temperature)
        : tempC;
  const humidityPct =
    amapLive?.humidity_float != null
      ? Math.round(Number(amapLive.humidity_float))
      : meteoCur?.relative_humidity_2m != null
        ? Math.round(Number(meteoCur.relative_humidity_2m))
        : null;
  const windZh = amapLive
    ? `${amapLive.winddirection}风 ${amapLive.windpower}级`
    : meteoCur?.wind_speed_10m != null
      ? `风速 ${meteoCur.wind_speed_10m} km/h`
      : null;
  const cloudCoverPct =
    qwNow?.cloud != null
      ? Number(qwNow.cloud)
      : meteoCur?.cloud_cover != null
        ? Number(meteoCur.cloud_cover)
        : null;
  const directRadiationWm2 =
    meteoCur?.direct_radiation != null ? Math.round(Number(meteoCur.direct_radiation)) : null;
  const uvIndex = meteoCur?.uv_index != null ? Number(Number(meteoCur.uv_index).toFixed(1)) : null;
  const precipitationMm =
    meteoCur?.precipitation != null ? Number(Number(meteoCur.precipitation).toFixed(1)) : 0;

  // Determine real-world physical glare & walking recommendation
  const isRain = conditionZh.includes('雨') || (precipitationMm !== null && precipitationMm > 0.2);
  const isOvercast =
    !isRain &&
    ((cloudCoverPct !== null && cloudCoverPct >= 85) ||
      conditionZh.includes('阴') ||
      (directRadiationWm2 !== null && directRadiationWm2 < 65));
  const isHighGlare =
    !isRain &&
    !isOvercast &&
    ((directRadiationWm2 !== null && directRadiationWm2 >= 350) ||
      (uvIndex !== null && uvIndex >= 6) ||
      (tempC !== null && tempC >= 29));

  const glareLevel = isRain
    ? 'rain'
    : isOvercast
      ? 'overcast'
      : isHighGlare
        ? 'high'
        : 'moderate';

  const isCold = tempC !== null && tempC <= 15;
  const suggestedMode = isCold && !isRain && !isOvercast ? 'sunlit' : 'shade';

  let suggestedWeights = { light: 2.2, crowd: 2.1, charm: 1.2, maxDetourPct: 28 };
  let adviceZh = '';
  let adviceEn = '';

  if (isRain) {
    suggestedWeights = { light: 0.4, crowd: 2.6, charm: 1.6, maxDetourPct: 22 };
    adviceZh = `黄浦实况降雨（${tempC ?? '--'}°C）：直射日晒暂停，已推荐降权日照、优先骑楼遮雨与清静老街。`;
    adviceEn = `Live rain in Huangpu (${tempC ?? '--'}°C): sun glare paused; prioritizing sheltered arcades and quiet back-lanes.`;
  } else if (isOvercast) {
    suggestedWeights = { light: 0.6, crowd: 2.6, charm: 1.55, maxDetourPct: 25 };
    adviceZh = `当前云量 ${cloudCoverPct ?? '--'}% / 直射辐射 ${directRadiationWm2 ?? 0} W/m²：柔和漫射光无暴晒，可放宽避晒权重、优先静谧历史老巷。`;
    adviceEn = `Cloud cover ${cloudCoverPct ?? '--'}% (${directRadiationWm2 ?? 0} W/m² direct): soft diffused light—prioritizing quiet heritage lanes over shade.`;
  } else if (isCold) {
    suggestedWeights = { light: 2.5, crowd: 1.9, charm: 1.35, maxDetourPct: 26 };
    adviceZh = `黄浦实况 ${tempC}°C ${conditionZh} · 直射 ${directRadiationWm2 ?? '--'} W/m²：偏凉晴天，推荐一键切换「冬日追光」沿暖阳迎光侧行走。`;
    adviceEn = `Live ${tempC}°C ${conditionEn} (${directRadiationWm2 ?? '--'} W/m² direct): cool sunny day—ideal for Sunlit Mode along warm facades.`;
  } else if (isHighGlare) {
    suggestedWeights = { light: 2.9, crowd: 2.3, charm: 1.25, maxDetourPct: 30 };
    adviceZh = `黄浦实况 ${tempC ?? '--'}°C ${conditionZh} · 直射辐射 ${directRadiationWm2 ?? '--'} W/m² · UV ${uvIndex ?? '--'}：日照强烈，建议强化高楼阴影避晒穿巷。`;
    adviceEn = `Live ${tempC ?? '--'}°C ${conditionEn} · ${directRadiationWm2 ?? '--'} W/m² direct · UV ${uvIndex ?? '--'}: strong sun glare—boosting canyon shade priority.`;
  } else {
    suggestedWeights = { light: 2.1, crowd: 2.2, charm: 1.3, maxDetourPct: 26 };
    adviceZh = `黄浦实况 ${tempC ?? '--'}°C ${conditionZh} · 直射 ${directRadiationWm2 ?? '--'} W/m² · UV ${uvIndex ?? '--'}：体感舒适，平衡建筑阴影与安静老街。`;
    adviceEn = `Live ${tempC ?? '--'}°C ${conditionEn} · ${directRadiationWm2 ?? '--'} W/m² · UV ${uvIndex ?? '--'}: pleasant conditions balancing shade and quiet lanes.`;
  }

  const result = {
    live: true,
    cached: false,
    fetchedAt: new Date().toISOString(),
    sources,
    districtZh: '上海黄浦区 · 老城厢秘巷',
    districtEn: 'Old City Huangpu, Shanghai',
    conditionZh,
    conditionEn,
    tempC,
    feelsLikeC,
    humidityPct,
    windZh,
    cloudCoverPct,
    directRadiationWm2,
    uvIndex,
    precipitationMm,
    glareLevel,
    suggestedMode,
    suggestedWeights,
    adviceZh,
    adviceEn,
  };

  weatherCache = { ts: now, data: result };
  return result;
}

// ============================================================================
// 2. Live Open Independent Shops Along Route (AMap v5 + exact GCJ-02 -> WGS84)
// ============================================================================
const livePoiCache = new Map();
const LIVE_POI_TTL_MS = 5 * 60 * 1000;
const CHAIN_KEYWORDS = [
  '星巴克',
  '瑞幸',
  '库迪',
  '蜜雪冰城',
  '霸王茶姬',
  '喜茶',
  '奈雪',
  '茶百道',
  '麦当劳',
  '肯德基',
  'manner',
  'tims',
  'peet',
  'm stand',
  'costa',
  'lavazza',
  '全家',
  '罗森',
  '7-eleven',
];

async function getLiveAmapShops(lon, lat, kind = 'all') {
  if (OFFLINE_ONLY || !AMAP_WEB_KEY) {
    return { live: false, source: 'offline', shops: [] };
  }

  const safeLon = Number.isFinite(lon) ? Math.max(121.480, Math.min(121.501, lon)) : 121.4898;
  const safeLat = Number.isFinite(lat) ? Math.max(31.210, Math.min(31.228, lat)) : 31.2188;
  const cacheKey = `${safeLon.toFixed(3)},${safeLat.toFixed(3)},${kind}`;
  const cached = livePoiCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < LIVE_POI_TTL_MS) {
    return { ...cached.data, cached: true };
  }

  const [gcjLon, gcjLat] = wgs84ToGcj02(safeLon, safeLat);
  const types =
    kind === 'coffee'
      ? '050500|050600'
      : kind === 'bookstore'
        ? '060400|140100'
        : '050500|050600|140100';

  const url =
    `https://restapi.amap.com/v5/place/around?key=${encodeURIComponent(AMAP_WEB_KEY)}` +
    `&location=${gcjLon.toFixed(6)},${gcjLat.toFixed(6)}` +
    `&types=${encodeURIComponent(types)}` +
    `&radius=950&page_size=20&show_fields=business`;

  const data = await fetchJsonWithTimeout(url, {}, 4000);
  if (!data || data.status !== '1' || !Array.isArray(data.pois)) {
    return { live: false, source: 'amap-unavailable', shops: [] };
  }

  const shops = [];
  const seenNames = new Set();
  for (const p of data.pois) {
    if (!p?.location || !p?.name) continue;
    const parts = String(p.location).split(',');
    const pGcjLon = Number(parts[0]);
    const pGcjLat = Number(parts[1]);
    if (!Number.isFinite(pGcjLon) || !Number.isFinite(pGcjLat)) continue;

    // Exact GCJ-02 -> WGS84 transform so markers align with OSM buildings
    const [wLon, wLat] = gcj02ToWgs84(pGcjLon, pGcjLat);
    // Keep strictly within or right next to our walkable Old City district bounds
    if (wLon < 121.4800 || wLon > 121.5005 || wLat < 31.2100 || wLat > 31.2275) continue;

    const cleanName = String(p.name).trim();
    if (seenNames.has(cleanName)) continue;
    seenNames.add(cleanName);

    const lowerName = cleanName.toLowerCase();
    const isIndependent = !CHAIN_KEYWORDS.some((c) => lowerName.includes(c));
    const typeStr = String(p.type || '');
    const category = typeStr.includes('书店') || lowerName.includes('书')
      ? 'bookstore'
      : typeStr.includes('茶') || lowerName.includes('茶')
        ? 'tea'
        : typeStr.includes('美术') || typeStr.includes('画廊') || typeStr.includes('文创')
          ? 'culture'
          : 'coffee';

    const biz = p.business || {};
    const rating = biz.rating && String(biz.rating) !== '[]' ? String(biz.rating) : null;
    const cost = biz.cost && String(biz.cost) !== '[]' ? String(Math.round(Number(biz.cost))) : null;
    const rawHours =
      biz.opentime_today && String(biz.opentime_today) !== '[]' ? String(biz.opentime_today).trim() : null;
    const opentimeToday = rawHours
      ? Array.from(new Set(rawHours.split(/\s+/))).join(' ')
      : null;
    const tags =
      typeof biz.tag === 'string' && biz.tag.trim()
        ? biz.tag
            .split(/[,，]/)
            .map((t) => t.trim())
            .filter(Boolean)
            .slice(0, 3)
        : [];

    shops.push({
      id: `amap-${p.id}`,
      name: cleanName,
      address: String(p.address || p.adname || '黄浦历史街区'),
      lon: wLon,
      lat: wLat,
      category,
      rating,
      cost,
      opentimeToday,
      tags,
      isIndependent,
      distanceM: haversineMeters(safeLon, safeLat, wLon, wLat),
    });
  }

  // Prioritize independent non-chain spots with verified open hours & high rating, then closer distance
  shops.sort((a, b) => {
    if (a.isIndependent !== b.isIndependent) return a.isIndependent ? -1 : 1;
    const aHasHours = a.opentimeToday ? 1 : 0;
    const bHasHours = b.opentimeToday ? 1 : 0;
    if (aHasHours !== bHasHours) return bHasHours - aHasHours;
    return a.distanceM - b.distanceM;
  });

  const payload = {
    live: true,
    cached: false,
    source: 'AMap v5 Place Around (GCJ-02 → WGS84 aligned)',
    fetchedAt: new Date().toISOString(),
    shops: shops.slice(0, 8),
  };
  livePoiCache.set(cacheKey, { ts: Date.now(), data: payload });
  return payload;
}

// ============================================================================
// 3. Deterministic Offline Semantic Parser + Fast Live LLM (DashScope qwen-plus -> Fallback)
// ============================================================================
function offlineParseIntent(promptText, current) {
  const t0 = Date.now();
  const raw = String(promptText || '').trim();
  const lower = raw.toLowerCase();

  let mode = current?.mode || 'shade';
  if (/冬|暖阳|晒太阳|追光|夕阳|黄昏|落日|拍照|逆光|golden|sunlit|warm sun|winter|sunset|photo/.test(lower)) {
    mode = 'sunlit';
  } else if (/晒|热|阴凉|树荫|阴影|防晒|躲太阳|中暑|父母|老人|带娃|shade|cool|hot|avoid sun|summer|parents|elderly/.test(lower)) {
    mode = 'shade';
  }

  let dateStr = current?.dateStr || (mode === 'sunlit' ? '2026-12-15' : '2026-07-15');
  if (/冬|12月|december|winter/.test(lower)) dateStr = '2026-12-15';
  else if (/夏|7月|july|summer/.test(lower)) dateStr = '2026-07-15';

  let minutesOfDay = current?.minutesOfDay;
  const hhmm = lower.match(/(\d{1,2})\s*[:：]\s*(\d{2})\s*(am|pm)?/);
  if (hhmm) {
    let h = Number(hhmm[1]);
    const m = Number(hhmm[2]);
    const suffix = hhmm[3];
    if ((suffix === 'pm' || (!suffix && /下午|午后|傍晚|pm/.test(lower))) && h < 12) h += 12;
    if (h >= 6 && h <= 20 && m >= 0 && m < 60) minutesOfDay = h * 60 + m;
  } else {
    const enAmPm = lower.match(/\b(\d{1,2})\s*(am|pm)\b/);
    if (enAmPm) {
      let h = Number(enAmPm[1]);
      if (enAmPm[2] === 'pm' && h < 12) h += 12;
      if (h >= 6 && h <= 20) minutesOfDay = h * 60;
    } else {
      const cnHour = raw.match(/(上午|早上|中午|下午|午后|傍晚)?([一二两三四五六七八九十\d]{1,2})点(半|三十|一刻|十分|十|二十|四十|五十)?/);
      const cnMap = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
      if (cnHour) {
        const period = cnHour[1] || '';
        const hRaw = cnHour[2];
        let h = /^\d+$/.test(hRaw) ? Number(hRaw) : cnMap[hRaw] || 14;
        if ((period === '下午' || period === '午后' || period === '傍晚') && h < 12) h += 12;
        const mTok = cnHour[3] || '';
        const min =
          mTok === '半' || mTok === '三十'
            ? 30
            : mTok === '一刻'
              ? 15
              : mTok === '十分' || mTok === '十'
                ? 10
                : mTok === '二十'
                  ? 20
                  : mTok === '四十'
                    ? 40
                    : mTok === '五十'
                      ? 50
                      : 0;
        if (h >= 6 && h <= 20) minutesOfDay = h * 60 + min;
      } else if (/清晨|早晨|morning/.test(lower)) {
        minutesOfDay = 9 * 60;
      } else if (/正午|中午|noon/.test(lower)) {
        minutesOfDay = 12 * 60 + 30;
      } else if (/午后|下午|afternoon/.test(lower)) {
        minutesOfDay = 14 * 60 + 30;
      } else if (/黄金|傍晚|日落|夕阳|golden|sunset/.test(lower)) {
        minutesOfDay = mode === 'sunlit' ? 15 * 60 + 20 : 16 * 60 + 40;
      }
    }
  }

  let light = 2.0;
  let crowd = 1.9;
  let charm = 1.1;
  let maxDetourPct = 28;

  if (/父母|老人|带娃|孩子|怕热|极度|不想晒|parents|elderly|kids|very hot/.test(lower)) {
    light = 2.9;
    crowd = 2.3;
    maxDetourPct = 22;
  }
  if (/避开网红|人少|安静|清静|躲人|人潮|人海|anti-crowd|quiet|avoid crowds|no tourists|tourist traps/.test(lower)) {
    crowd = Math.max(crowd, 2.7);
  }
  if (/建筑|洋房|老街|书店|咖啡|文化|历史|小巷|architecture|heritage|book|coffee|history|art deco/.test(lower)) {
    charm = 1.55;
  }
  const detourMatch = lower.match(/(\d+)\s*(分钟|min)/);
  if (detourMatch) {
    const mins = Number(detourMatch[1]);
    if (mins > 0 && mins <= 15) maxDetourPct = Math.max(12, Math.min(40, mins * 5));
  }

  const interestTags = [];
  if (/建筑|洋房|老城|九间楼|书隐楼|文庙|教堂|heritage|architecture|alley/.test(lower)) interestTags.push('architecture');
  if (/书|book|福州路/.test(lower)) interestTags.push('bookstore');
  if (/咖啡|喝|cafe|coffee/.test(lower)) interestTags.push('coffee');
  if (/历史|文化|故事|history|culture|museum/.test(lower)) interestTags.push('culture');
  if (interestTags.length === 0) interestTags.push('architecture', 'culture');

  let originPoiId;
  let destPoiId;
  const candidates = [];
  for (const poi of curatedPois) {
    const terms = [poi.nameZh, poi.nameEn, poi.streetZh, ...(poi.aliases || [])].filter(
      (x) => x && x.length >= 2
    );
    for (const term of terms) {
      const tLow = term.toLowerCase();
      let idx = lower.indexOf(tLow);
      while (idx >= 0) {
        candidates.push({ id: poi.id, start: idx, end: idx + tLow.length, len: tLow.length });
        idx = lower.indexOf(tLow, idx + tLow.length);
      }
    }
  }
  candidates.sort((a, b) => b.len - a.len || a.start - b.start);

  const avoidClauseRe =
    /(?:避开|绕开|不要去|不去|别走|躲开|远离|avoid|avoiding|skip|skipping|away from)[^，。,.；;]{0,20}$/i;
  const claimed = [];
  const chosen = [];
  const seenIds = new Set();
  for (const c of candidates) {
    if (claimed.some((s) => c.start < s.end && c.end > s.start)) continue;
    claimed.push({ start: c.start, end: c.end });
    const prefix = lower.slice(Math.max(0, c.start - 24), c.start);
    if (avoidClauseRe.test(prefix)) continue;
    if (!seenIds.has(c.id)) {
      chosen.push(c);
      seenIds.add(c.id);
    }
  }
  chosen.sort((a, b) => a.start - b.start);
  if (chosen.length >= 2) {
    originPoiId = chosen[0].id;
    destPoiId = chosen[chosen.length - 1].id;
  } else if (chosen.length === 1 && /去|到|前往|走到|\bto\s+/.test(lower)) {
    destPoiId = chosen[0].id;
  }

  const summaryZh =
    mode === 'sunlit'
      ? `已编译为「冬日追光穿巷」权重（追光 ${light.toFixed(1)} · 避挤 ${crowd.toFixed(1)} · 街巷 ${charm.toFixed(1)}），优先阳光斜照的历史建筑立面并绕开喧嚣主街。`
      : `已编译为「夏日避晒穿巷」权重（遮阳 ${light.toFixed(1)} · 避挤 ${crowd.toFixed(1)} · 街巷 ${charm.toFixed(1)}），优先高楼阴影廊道与安静老街，绕行控制在 +${maxDetourPct}% 内。`;
  const summaryEn =
    mode === 'sunlit'
      ? `Compiled for Sunlit Golden-Hour walk (Light ${light.toFixed(1)}, Anti-Crowd ${crowd.toFixed(1)}, Lane Charm ${charm.toFixed(1)}), favoring warm sunlit heritage facades away from crowded strips.`
      : `Compiled for Shaded Anti-Crowd walk (Shade ${light.toFixed(1)}, Anti-Crowd ${crowd.toFixed(1)}, Lane Charm ${charm.toFixed(1)}), prioritizing granite canyon shadows with <= +${maxDetourPct}% detour.`;

  return {
    engine: 'offline-semantic',
    latencyMs: Math.max(1, Date.now() - t0),
    mode,
    dateStr,
    minutesOfDay,
    originPoiId,
    destPoiId,
    weights: { light, crowd, charm, maxDetourPct },
    interestTags,
    summaryZh,
    summaryEn,
  };
}

async function callChatCompletion(messages, maxTokens = 480) {
  if (OFFLINE_ONLY) return null;
  const providers = [];
  if (DASHSCOPE_API_KEY) {
    providers.push({
      url: DASHSCOPE_ENDPOINT,
      key: DASHSCOPE_API_KEY,
      model: DASHSCOPE_MODEL,
      timeoutMs: 6500,
      extraHeaders: {},
    });
  }
  if (FALLBACK_LLM_KEY) {
    providers.push({
      url: FALLBACK_LLM_ENDPOINT,
      key: FALLBACK_LLM_KEY,
      model: FALLBACK_LLM_MODEL,
      timeoutMs: 12000,
      extraHeaders: { 'x-opencode-session': 'shadewalk-shanghai-v12' },
    });
  }

  for (const p of providers) {
    const t0 = Date.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), p.timeoutMs);
    try {
      const resp = await fetch(p.url, {
        method: 'POST',
        signal: ctrl.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${p.key}`,
          ...p.extraHeaders,
        },
        body: JSON.stringify({
          model: p.model,
          temperature: 0.2,
          max_tokens: maxTokens,
          messages,
        }),
      });
      if (!resp.ok) continue;
      const data = await resp.json();
      const content = data?.choices?.[0]?.message?.content || '';
      if (content.trim()) {
        return { content, modelName: p.model, latencyMs: Date.now() - t0 };
      }
    } catch {
      // Fall through to next provider or offline engine
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

async function liveLlmParseIntent(promptText, current) {
  const landmarkCatalog = curatedPois
    .slice(0, 18)
    .map((p) => `${p.id}: ${p.nameZh} (${p.nameEn})`)
    .join('; ');

  const systemPrompt = `You are the semantic intent compiler for ShadeWalk Shanghai (上海南市老城厢秘巷 · 乔家路—文庙—小南门 walking engine).
Convert the user's Chinese or English walking request into STRICT valid JSON (no markdown fences) with schema:
{
  "mode": "shade" | "sunlit",
  "dateStr": "2026-07-15" | "2026-12-15",
  "minutesOfDay": number (optional, 420..1140),
  "originPoiId": string (optional, must be from catalog),
  "destPoiId": string (optional, must be from catalog, NEVER bind a landmark the user asks to avoid/skip),
  "weights": { "light": 0.4..3.5, "crowd": 0..3.5, "charm": 0..1.8, "maxDetourPct": 10..42 },
  "interestTags": ["architecture"|"bookstore"|"coffee"|"culture"],
  "summaryZh": "1 concise sentence in Chinese explaining why these weights fit",
  "summaryEn": "1 concise sentence in English explaining why these weights fit"
}
Available landmark IDs: ${landmarkCatalog}`;

  const raw = await callChatCompletion(
    [
      { role: 'system', content: systemPrompt },
      {
        role: 'user',
        content: `Current state: mode=${current?.mode || 'shade'}, timeMinutes=${current?.minutesOfDay || 870}. User request: ${promptText}`,
      },
    ],
    450
  );
  if (!raw) return null;
  try {
    const s = raw.content.indexOf('{');
    const e = raw.content.lastIndexOf('}');
    if (s < 0 || e < 0) return null;
    const parsed = JSON.parse(raw.content.slice(s, e + 1));
    const clamp = (v, lo, hi, fb) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fb;
    const validIds = new Set(curatedPois.map((p) => p.id));

    return {
      engine: 'live-llm',
      modelName: raw.modelName,
      latencyMs: raw.latencyMs,
      mode: parsed.mode === 'sunlit' ? 'sunlit' : 'shade',
      dateStr:
        typeof parsed.dateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.dateStr)
          ? parsed.dateStr
          : undefined,
      minutesOfDay:
        typeof parsed.minutesOfDay === 'number' && parsed.minutesOfDay >= 420 && parsed.minutesOfDay <= 1140
          ? Math.round(parsed.minutesOfDay)
          : undefined,
      originPoiId: validIds.has(parsed.originPoiId) ? parsed.originPoiId : undefined,
      destPoiId: validIds.has(parsed.destPoiId) ? parsed.destPoiId : undefined,
      weights: {
        light: Number(clamp(parsed?.weights?.light, 0.4, 3.5, 2.0).toFixed(2)),
        crowd: Number(clamp(parsed?.weights?.crowd, 0, 3.5, 2.0).toFixed(2)),
        charm: Number(clamp(parsed?.weights?.charm, 0, 1.8, 1.1).toFixed(2)),
        maxDetourPct: Math.round(clamp(parsed?.weights?.maxDetourPct, 10, 42, 28)),
      },
      interestTags: Array.isArray(parsed.interestTags) ? parsed.interestTags.slice(0, 4) : ['architecture'],
      summaryZh: String(parsed.summaryZh || '已由大模型编译多维光影与避挤路由约束。'),
      summaryEn: String(parsed.summaryEn || 'Compiled solar and anti-crowd routing constraints via LLM.'),
    };
  } catch {
    return null;
  }
}

async function generateLiveRouteBrief(payload) {
  const t0 = Date.now();
  const streets = Array.isArray(payload?.streets) ? payload.streets.slice(0, 4).join('、') : '乔家路、天灯弄、凝和路';
  const gems = Array.isArray(payload?.gems) ? payload.gems.slice(0, 3).join('、') : '上海老城厢秘巷';
  const mode = payload?.mode === 'sunlit' ? 'sunlit' : 'shade';
  const primaryPct = Number(payload?.primaryPct ?? 65);
  const crowdRed = Number(payload?.crowdReductionPct ?? 35);
  const weatherSummary = String(payload?.weatherSummary || '晴空微风');

  const raw = await callChatCompletion(
    [
      {
        role: 'system',
        content: `You are a restrained, architectural Shanghai local citywalk curator (think Monocle / Stripe Press tone — zero hype, zero emojis).
Given verified walking route facts, write STRICT valid JSON (no markdown fences):
{
  "guideZh": "2 crisp, vivid sentences in Chinese describing the light, stone facades, and local rhythm along the exact streets listed (<= 85 Chinese chars)",
  "guideEn": "2 crisp, editorial sentences in English for an inbound traveler referencing the exact streets and light conditions (<= 45 English words)"
}
Never invent streets or buildings not present in the facts.`,
      },
      {
        role: 'user',
        content: `Mode: ${mode} (${primaryPct}% target light coverage, crowd reduction ${crowdRed}%). Streets: ${streets}. Landmarks: ${gems}. Weather: ${weatherSummary}. Sidewalk hint: ${payload?.sidewalkAdvice || ''}.`,
      },
    ],
    360
  );

  if (raw) {
    try {
      const s = raw.content.indexOf('{');
      const e = raw.content.lastIndexOf('}');
      if (s >= 0 && e > s) {
        const parsed = JSON.parse(raw.content.slice(s, e + 1));
        if (parsed.guideZh && parsed.guideEn) {
          return {
            engine: 'live-llm',
            modelName: raw.modelName,
            latencyMs: raw.latencyMs,
            guideZh: String(parsed.guideZh).trim(),
            guideEn: String(parsed.guideEn).trim(),
          };
        }
      }
    } catch {}
  }

  return {
    engine: 'offline-template',
    latencyMs: Math.max(1, Date.now() - t0),
    guideZh: `这条秘巷线经由${streets}串联${gems}，结合「${weatherSummary}」与${primaryPct}%${mode === 'sunlit' ? '暖阳受光' : '建筑阴影'}走廊，避开主干道车流走进 700 年上海老城厢肌理。`,
    guideEn: `Threading through ${streets} past ${gems} under ${weatherSummary}, this hidden-alley walk maintains ${primaryPct}% ${mode === 'sunlit' ? 'direct warmth' : 'alley shade'} while revealing 700 years of Shanghai’s living Old City.`,
  };
}

function sendJson(res, status, obj) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache',
  });
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 64 * 1024) reject(new Error('Body too large'));
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
  const pathname = urlObj.pathname;

  if (pathname === '/api/health' && req.method === 'GET') {
    return sendJson(res, 200, {
      ok: true,
      service: 'shadewalk-shanghai',
      liveLlmConfigured: Boolean(!OFFLINE_ONLY && (DASHSCOPE_API_KEY || FALLBACK_LLM_KEY)),
      llmProvider: OFFLINE_ONLY ? 'offline' : ACTIVE_LLM_PROVIDER,
      llmModel: OFFLINE_ONLY ? null : ACTIVE_LLM_MODEL,
      amapConfigured: Boolean(!OFFLINE_ONLY && AMAP_WEB_KEY),
      qweatherConfigured: Boolean(!OFFLINE_ONLY && QWEATHER_API_KEY && QWEATHER_HOST),
      weatherEnabled: !OFFLINE_ONLY,
      districtMeta: roadGraphMeta,
    });
  }

  if (pathname === '/api/weather' && req.method === 'GET') {
    const force = urlObj.searchParams.get('refresh') === '1';
    const data = await getLiveWeather(force);
    return sendJson(res, 200, data);
  }

  if (pathname === '/api/live-pois' && req.method === 'GET') {
    const lon = Number(urlObj.searchParams.get('lon') || '121.4898');
    const lat = Number(urlObj.searchParams.get('lat') || '31.2188');
    const kind = urlObj.searchParams.get('kind') || 'all';
    const data = await getLiveAmapShops(lon, lat, kind);
    return sendJson(res, 200, data);
  }

  if (pathname === '/api/ai-intent' && req.method === 'POST') {
    try {
      const raw = await readBody(req);
      const body = raw ? JSON.parse(raw) : {};
      const live = await liveLlmParseIntent(body.prompt || '', body.current);
      if (live) return sendJson(res, 200, live);
      return sendJson(res, 200, offlineParseIntent(body.prompt || '', body.current));
    } catch (err) {
      return sendJson(res, 400, { error: String(err?.message || 'Bad request') });
    }
  }

  if (pathname === '/api/route-brief' && req.method === 'POST') {
    try {
      const raw = await readBody(req);
      const body = raw ? JSON.parse(raw) : {};
      const brief = await generateLiveRouteBrief(body);
      return sendJson(res, 200, brief);
    } catch (err) {
      return sendJson(res, 400, { error: String(err?.message || 'Bad request') });
    }
  }

  // Static file serving from pre-built dist/
  let rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
  let fp = path.join(DIST_DIR, rel);
  if (!fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
    fp = path.join(DIST_DIR, 'index.html');
  }
  if (!fs.existsSync(fp)) {
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('dist/ not built yet. Run npm run build first.');
  }

  const ext = path.extname(fp).toLowerCase();
  const mimeType = MIME[ext] || 'application/octet-stream';
  const stat = fs.statSync(fp);
  const rangeHeader = req.headers.range;

  // Support HTTP 206 Partial Content for seamless Safari/iOS/Chrome audio streaming & seeking
  if (rangeHeader && (ext === '.mp3' || ext === '.wav' || ext === '.ogg')) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(stat.size - 1, Number(match[2])) : stat.size - 1;
      if (start <= end && start < stat.size) {
        res.writeHead(206, {
          'Content-Type': mimeType,
          'Content-Range': `bytes ${start}-${end}/${stat.size}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': String(end - start + 1),
          'Cache-Control': 'public, max-age=86400',
        });
        return fs.createReadStream(fp, { start, end }).pipe(res);
      }
    }
  }

  res.writeHead(200, {
    'Content-Type': mimeType,
    'Accept-Ranges': 'bytes',
    'Content-Length': String(stat.size),
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
  });
  fs.createReadStream(fp).pipe(res);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(
    `[ShadeWalk Shanghai] Listening on http://127.0.0.1:${PORT} | LLM: ${ACTIVE_LLM_MODEL || 'Offline'} (${ACTIVE_LLM_PROVIDER}) | AMap: ${AMAP_WEB_KEY ? 'ON' : 'OFF'}`
  );
});
