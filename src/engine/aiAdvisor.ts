import type { AiIntentResponse, CuratedPoi, WalkMode } from '../types';

// Hoisted RegExp patterns (`js-hoist-regexp`)
const RE_SUNLIT =
  /冬|暖阳|晒太阳|追光|夕阳|黄昏|落日|拍照|逆光|golden|sunlit|warm sun|winter|sunset|photo/;
const RE_SHADE =
  /晒|热|阴凉|树荫|阴影|防晒|躲太阳|中暑|shade|cool|hot|avoid sun|summer/;
const RE_WINTER_DATE = /冬|12月|december|winter/;
const RE_SUMMER_DATE = /夏|7月|july|summer/;
const RE_HHMM = /(\d{1,2})\s*[:：]\s*(\d{2})\s*(am|pm)?/;
const RE_EN_AMPM = /\b(\d{1,2})\s*(am|pm)\b/;
const RE_PM_HINT = /下午|午后|傍晚|pm/;
const RE_CN_HOUR = /(上午|早上|中午|下午|午后|傍晚)?([一二两三四五六七八九十\d]{1,2})点(半|三十|一刻|十分|十|二十|四十|五十)?/;
const RE_MORNING = /清晨|早晨|morning/;
const RE_NOON = /正午|中午|noon/;
const RE_AFTERNOON = /午后|下午|afternoon/;
const RE_GOLDEN = /黄金|傍晚|日落|夕阳|golden|sunset/;
const RE_SENSITIVE =
  /父母|老人|带娃|孩子|怕热|极度|不想晒|parents|elderly|kids|very hot|heat-sensitive/;
const RE_ANTI_CROWD =
  /避开网红|人少|安静|清静|躲人|人海|人潮|anti-crowd|quiet|avoid crowds|no tourists|tourist traps/;
const RE_CHARM =
  /建筑|洋房|老街|书店|咖啡|文化|历史|小巷|穿巷|architecture|heritage|book|coffee|history|lane|art deco/;
const RE_DETOUR_MIN = /(?:不超过|别超|别多走超过|最多|max\s*|under\s*)?(\d+)\s*(分钟|min)/;
const RE_TO_HINT = /去|到|前往|走到|to\s+/;

const RE_TAG_ARCH = /建筑|洋房|外滩|heritage|architecture|art deco/;
const RE_TAG_BOOK = /书|book|福州路/;
const RE_TAG_COFFEE = /咖啡|喝|cafe|coffee/;
const RE_TAG_CULTURE = /历史|文化|故事|history|culture|museum/;
const RE_AVOID_PREFIX =
  /(?:避开|绕开|不要走|不要去|不去|别走|躲开|远离|avoid|avoiding|skip|skipping|away from)[^，。,.；;]{0,20}$/;

const CN_NUM_MAP: Record<string, number> = {
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10,
};

function clamp(v: unknown, lo: number, hi: number, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback;
}

/**
 * Deterministic client-side bilingual semantic intent parser matching `server/proxy.mjs`.
 * Matches longer landmark aliases first so overlapping substrings (e.g. "外滩源" vs "外滩")
 * resolve cleanly to the exact curated POI.
 */
export function parseIntentOffline(
  promptText: string,
  current: { mode: WalkMode; dateStr: string; minutesOfDay: number },
  pois: CuratedPoi[]
): AiIntentResponse {
  const t0 = performance.now();
  const raw = String(promptText || '').trim();
  const lower = raw.toLowerCase();

  let mode: WalkMode = current.mode || 'shade';
  if (RE_SUNLIT.test(lower)) {
    mode = 'sunlit';
  } else if (RE_SHADE.test(lower)) {
    mode = 'shade';
  }

  let dateStr = current.dateStr || (mode === 'sunlit' ? '2026-12-15' : '2026-07-15');
  if (RE_WINTER_DATE.test(lower)) dateStr = '2026-12-15';
  else if (RE_SUMMER_DATE.test(lower)) dateStr = '2026-07-15';

  let minutesOfDay: number | undefined = current.minutesOfDay;
  const hhmm = lower.match(RE_HHMM);
  if (hhmm) {
    let h = Number(hhmm[1]);
    const m = Number(hhmm[2]);
    const suffix = hhmm[3];
    if ((suffix === 'pm' || (!suffix && RE_PM_HINT.test(lower))) && h < 12) {
      h += 12;
    }
    if (h >= 6 && h <= 20 && m >= 0 && m < 60) {
      minutesOfDay = h * 60 + m;
    }
  } else {
    const enAmPm = lower.match(RE_EN_AMPM);
    if (enAmPm) {
      let h = Number(enAmPm[1]);
      if (enAmPm[2] === 'pm' && h < 12) h += 12;
      if (h >= 6 && h <= 20) minutesOfDay = h * 60;
    } else {
      const cnHour = raw.match(RE_CN_HOUR);
      if (cnHour) {
        const period = cnHour[1] || '';
        const hRaw = cnHour[2];
        let h = /^\d+$/.test(hRaw) ? Number(hRaw) : CN_NUM_MAP[hRaw] || 14;
        if ((period === '下午' || period === '午后' || period === '傍晚') && h < 12) h += 12;
        const mToken = cnHour[3] || '';
        const min =
          mToken === '半' || mToken === '三十'
            ? 30
            : mToken === '一刻'
              ? 15
              : mToken === '十分' || mToken === '十'
                ? 10
                : mToken === '二十'
                  ? 20
                  : mToken === '四十'
                    ? 40
                    : mToken === '五十'
                      ? 50
                      : 0;
        if (h >= 6 && h <= 20) minutesOfDay = h * 60 + min;
      } else if (RE_MORNING.test(lower)) {
        minutesOfDay = 9 * 60;
      } else if (RE_NOON.test(lower)) {
        minutesOfDay = 12 * 60 + 30;
      } else if (RE_AFTERNOON.test(lower)) {
        minutesOfDay = 14 * 60 + 30;
      } else if (RE_GOLDEN.test(lower)) {
        minutesOfDay = mode === 'sunlit' ? 15 * 60 + 20 : 16 * 60 + 40;
      }
    }
  }

  let light = 2.0;
  let crowd = 1.9;
  let charm = 1.1;
  let maxDetourPct = 28;

  if (RE_SENSITIVE.test(lower)) {
    light = 2.9;
    crowd = 2.3;
    maxDetourPct = 22;
  }
  if (RE_ANTI_CROWD.test(lower)) {
    crowd = Math.max(crowd, 2.7);
  }
  if (RE_CHARM.test(lower)) {
    charm = 1.55;
  }

  const detourMatch = lower.match(RE_DETOUR_MIN);
  if (detourMatch) {
    const mins = Number(detourMatch[1]);
    if (mins > 0 && mins <= 15) {
      maxDetourPct = Math.max(12, Math.min(40, mins * 5));
    }
  }

  const interestTags: string[] = [];
  if (RE_TAG_ARCH.test(lower)) interestTags.push('architecture');
  if (RE_TAG_BOOK.test(lower)) interestTags.push('bookstore');
  if (RE_TAG_COFFEE.test(lower)) interestTags.push('coffee');
  if (RE_TAG_CULTURE.test(lower)) interestTags.push('culture');
  if (interestTags.length === 0) interestTags.push('architecture', 'culture');

  // Match landmarks prioritizing longest non-overlapping alias spans
  interface MatchSpan {
    id: string;
    start: number;
    end: number;
    len: number;
  }
  const candidates: MatchSpan[] = [];
  for (let i = 0; i < pois.length; i++) {
    const poi = pois[i];
    const terms = [poi.nameZh, poi.nameEn, poi.streetZh, ...poi.aliases];
    for (let j = 0; j < terms.length; j++) {
      const term = terms[j];
      if (!term) continue;
      const tLow = term.toLowerCase();
      const pos = lower.indexOf(tLow);
      if (pos >= 0) {
        candidates.push({
          id: poi.id,
          start: pos,
          end: pos + tLow.length,
          len: tLow.length,
        });
      }
    }
  }
  // Prefer longer terms first to avoid "外滩" shadowing "外滩源"
  candidates.sort((a, b) => b.len - a.len || a.start - b.start);

  const chosenSpans: MatchSpan[] = [];
  const claimedSpans: Array<{ start: number; end: number }> = [];
  const seenPoiIds = new Set<string>();
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    let overlaps = false;
    for (let k = 0; k < claimedSpans.length; k++) {
      const s = claimedSpans[k];
      if (c.start < s.end && c.end > s.start) {
        overlaps = true;
        break;
      }
    }
    if (overlaps) continue;
    // Claim text interval even if POI was already matched (prevents "外滩" matching inside "外滩源")
    claimedSpans.push({ start: c.start, end: c.end });

    // Ignore landmarks preceded by avoidance verbs (e.g., "避开南京东路和外滩")
    const prefix = lower.slice(Math.max(0, c.start - 24), c.start);
    if (RE_AVOID_PREFIX.test(prefix)) continue;

    if (!seenPoiIds.has(c.id)) {
      chosenSpans.push(c);
      seenPoiIds.add(c.id);
    }
  }
  chosenSpans.sort((a, b) => a.start - b.start);

  let originPoiId: string | undefined;
  let destPoiId: string | undefined;
  if (chosenSpans.length >= 2) {
    originPoiId = chosenSpans[0].id;
    destPoiId = chosenSpans[chosenSpans.length - 1].id;
  } else if (chosenSpans.length === 1 && RE_TO_HINT.test(lower)) {
    destPoiId = chosenSpans[0].id;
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
    latencyMs: Math.max(1, Math.round(performance.now() - t0)),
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

/**
 * Compiles natural-language walking preferences (Chinese or English) into structured
 * solar-shadow and anti-crowd routing constraints via `/api/ai-intent` (5s timeout),
 * falling back seamlessly to the local deterministic semantic parser offline.
 */
export async function compileWalkingIntent(
  prompt: string,
  current: { mode: WalkMode; dateStr: string; minutesOfDay: number },
  pois: CuratedPoi[],
  signal?: AbortSignal
): Promise<AiIntentResponse> {
  if (signal?.aborted) {
    return parseIntentOffline(prompt, current, pois);
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 14500);
  const onExternalAbort = (): void => controller.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const resp = await fetch('/api/ai-intent', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ prompt, current }),
    });

    if (!resp.ok) {
      return parseIntentOffline(prompt, current, pois);
    }

    const data = (await resp.json()) as Partial<AiIntentResponse>;
    if (!data || typeof data !== 'object' || !data.weights) {
      return parseIntentOffline(prompt, current, pois);
    }

    const validPoiIds = new Set(pois.map((p) => p.id));
    const parsedMode: WalkMode = data.mode === 'sunlit' ? 'sunlit' : 'shade';

    return {
      engine: data.engine === 'live-llm' ? 'live-llm' : 'offline-semantic',
      modelName: typeof data.modelName === 'string' ? data.modelName : undefined,
      latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : 1,
      mode: parsedMode,
      dateStr:
        typeof data.dateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.dateStr)
          ? data.dateStr
          : undefined,
      minutesOfDay:
        typeof data.minutesOfDay === 'number' &&
        data.minutesOfDay >= 420 &&
        data.minutesOfDay <= 1140
          ? Math.round(data.minutesOfDay)
          : undefined,
      originPoiId:
        typeof data.originPoiId === 'string' && validPoiIds.has(data.originPoiId)
          ? data.originPoiId
          : undefined,
      destPoiId:
        typeof data.destPoiId === 'string' && validPoiIds.has(data.destPoiId)
          ? data.destPoiId
          : undefined,
      weights: {
        light: Math.round(clamp(data.weights.light, 0.2, 3.5, 2.0) * 100) / 100,
        crowd: Math.round(clamp(data.weights.crowd, 0, 3.5, 2.0) * 100) / 100,
        charm: Math.round(clamp(data.weights.charm, 0, 1.8, 1.1) * 100) / 100,
        maxDetourPct: Math.round(clamp(data.weights.maxDetourPct, 10, 45, 28)),
      },
      interestTags: Array.isArray(data.interestTags)
        ? data.interestTags.filter((t): t is string => typeof t === 'string').slice(0, 4)
        : ['architecture'],
      summaryZh:
        typeof data.summaryZh === 'string' && data.summaryZh.trim()
          ? data.summaryZh
          : '已编译多维光影与避挤穿巷约束。',
      summaryEn:
        typeof data.summaryEn === 'string' && data.summaryEn.trim()
          ? data.summaryEn
          : 'Compiled solar and anti-crowd lane routing constraints.',
    };
  } catch {
    return parseIntentOffline(prompt, current, pois);
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}
