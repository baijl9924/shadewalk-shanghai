import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PORT = Number(process.env.PORT || 8083);

const LLM_ENDPOINT =
  process.env.LLM_API_URL || 'https://opencode.ai/inference/go/openai/v1/chat/completions';
const LLM_API_KEY = process.env.LLM_API_KEY || process.env.OPENCODE_API_KEY || '';
const LLM_MODEL = process.env.LLM_MODEL || 'gpt-6-luna';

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
  '.woff2': 'font/woff2',
  '.gpx': 'application/gpx+xml',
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

  // Parse explicit clock time (e.g. 14:30, 1:30 PM, 9am, 下午两点半, 16点)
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
  if (/建筑|洋房|外滩|heritage|architecture|art deco/.test(lower)) interestTags.push('architecture');
  if (/书|book|福州路/.test(lower)) interestTags.push('bookstore');
  if (/咖啡|喝|cafe|coffee/.test(lower)) interestTags.push('coffee');
  if (/历史|文化|故事|history|culture|museum/.test(lower)) interestTags.push('culture');
  if (interestTags.length === 0) interestTags.push('architecture', 'culture');

  // Match optional origin / destination landmarks prioritizing longest non-overlapping spans & skipping avoided clauses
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

async function liveLlmParseIntent(promptText, current) {
  if (!LLM_API_KEY) return null;
  const t0 = Date.now();
  const landmarkCatalog = curatedPois
    .slice(0, 18)
    .map((p) => `${p.id}: ${p.nameZh} (${p.nameEn})`)
    .join('; ');

  const systemPrompt = `You are the semantic intent compiler for ShadeWalk Shanghai (外滩源—四川中路—福州路 walking engine).
Convert the user's Chinese or English walking request into STRICT valid JSON (no markdown fences) with schema:
{
  "mode": "shade" | "sunlit",
  "dateStr": "2026-07-15" | "2026-12-15",
  "minutesOfDay": number (optional, 420..1140),
  "originPoiId": string (optional, must be from catalog),
  "destPoiId": string (optional, must be from catalog),
  "weights": { "light": 0.4..3.5, "crowd": 0..3.5, "charm": 0..1.8, "maxDetourPct": 10..42 },
  "interestTags": ["architecture"|"bookstore"|"coffee"|"culture"],
  "summaryZh": "1 concise sentence in Chinese explaining why these weights fit",
  "summaryEn": "1 concise sentence in English explaining why these weights fit"
}
Available landmark IDs: ${landmarkCatalog}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14000);
  try {
    const resp = await fetch(LLM_ENDPOINT, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${LLM_API_KEY}`,
        'x-opencode-session': 'shadewalk-shanghai-intent-v3',
      },
      body: JSON.stringify({
        model: LLM_MODEL,
        temperature: 0.15,
        max_tokens: 550,
        messages: [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: `Current state: mode=${current?.mode || 'shade'}, timeMinutes=${current?.minutesOfDay || 870}. User request: ${promptText}`,
          },
        ],
      }),
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    const content = data?.choices?.[0]?.message?.content || '';
    const s = content.indexOf('{');
    const e = content.lastIndexOf('}');
    if (s < 0 || e < 0) return null;
    const parsed = JSON.parse(content.slice(s, e + 1));
    const clamp = (v, lo, hi, fb) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fb;
    const validIds = new Set(curatedPois.map((p) => p.id));

    return {
      engine: 'live-llm',
      modelName: LLM_MODEL,
      latencyMs: Date.now() - t0,
      mode: parsed.mode === 'sunlit' ? 'sunlit' : 'shade',
      dateStr: typeof parsed.dateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.dateStr) ? parsed.dateStr : undefined,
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
  } finally {
    clearTimeout(timer);
  }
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
      liveLlmConfigured: Boolean(LLM_API_KEY),
      llmModel: LLM_API_KEY ? LLM_MODEL : null,
      districtMeta: roadGraphMeta,
    });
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
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
  });
  fs.createReadStream(fp).pipe(res);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(
    `[ShadeWalk Shanghai] Listening on http://127.0.0.1:${PORT} | Live LLM: ${LLM_API_KEY ? LLM_MODEL : 'Offline Semantic Fallback'}`
  );
});
