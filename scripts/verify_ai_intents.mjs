import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(ROOT, 'docs');
fs.mkdirSync(DOCS_DIR, { recursive: true });

const TEST_CASES = [
  {
    id: 'ZH01_parents_summer_avoid_nanjing',
    lang: 'zh',
    prompt: '下午两点半带怕热的父母从外滩陈毅广场去福州路古籍书店，避开南京东路人海，别多走超过5分钟',
    current: { mode: 'shade', dateStr: '2026-07-15', minutesOfDay: 870 },
    expect: { mode: 'shade', minutes: 870, origin: 'bund_chenyi', dest: 'fuzhou_guji', minLight: 2.5, maxDetourCap: 25 },
  },
  {
    id: 'ZH02_winter_golden_rockbund',
    lang: 'zh',
    prompt: '冬日下午一点半从南京东路地铁口去圆明园路外滩源，追着暖阳斜照拍红砖建筑',
    current: { mode: 'shade', dateStr: '2026-07-15', minutesOfDay: 870 },
    expect: { mode: 'sunlit', dateStr: '2026-12-15', minutes: 810, origin: 'nanjing_east_metro', dest: 'rockbund_lyceum' },
  },
  {
    id: 'ZH03_waibaidu_coffee_lanes',
    lang: 'zh',
    prompt: '下午两点从外白渡桥出发去广东路老洋行咖啡，避开网红人潮想看历史小巷',
    current: { mode: 'shade', dateStr: '2026-07-15', minutesOfDay: 870 },
    expect: { mode: 'shade', minutes: 840, origin: 'waibaidu_bridge', dest: 'guangdong_roastery', minCrowd: 2.5 },
  },
  {
    id: 'ZH04_morning_cool_hankou',
    lang: 'zh',
    prompt: '早上九点从外滩去汉口路申报馆，想要树荫阴凉且安静',
    current: { mode: 'shade', dateStr: '2026-07-15', minutesOfDay: 870 },
    expect: { mode: 'shade', minutes: 540, origin: 'bund_chenyi', dest: 'hankou_shunpao' },
  },
  {
    id: 'ZH05_avoid_trap_not_dest',
    lang: 'zh',
    prompt: '去福州路书店，避开南京东路和外滩陈毅广场，越凉快越好',
    current: { mode: 'shade', dateStr: '2026-07-15', minutesOfDay: 870 },
    expect: { mode: 'shade', dest: 'fuzhou_guji', forbidDest: 'nanjing_east_metro' },
  },
  {
    id: 'ZH06_short_detour_elderly',
    lang: 'zh',
    prompt: '带老人中午12:30散步不想晒，最多多走3分钟',
    current: { mode: 'shade', dateStr: '2026-07-15', minutesOfDay: 870 },
    expect: { mode: 'shade', minutes: 750, minLight: 2.5, maxDetourCap: 20 },
  },
  {
    id: 'EN01_inbound_parents_avoid_nanjing',
    lang: 'en',
    prompt: 'Afternoon walk at 14:30 with parents from Bund to Fuzhou bookstore, avoid Nanjing Road crowds, want quiet old architecture',
    current: { mode: 'sunlit', dateStr: '2026-12-15', minutesOfDay: 810 },
    expect: { mode: 'shade', minutes: 870, origin: 'bund_chenyi', dest: 'fuzhou_guji', forbidDest: 'nanjing_east_metro' },
  },
  {
    id: 'EN02_winter_sunlit_photo',
    lang: 'en',
    prompt: 'Winter 1:30 PM sunlit walk from East Nanjing Metro to Rockbund for Art Deco photos away from tourist traps',
    current: { mode: 'shade', dateStr: '2026-07-15', minutesOfDay: 870 },
    expect: { mode: 'sunlit', dateStr: '2026-12-15', minutes: 810, origin: 'nanjing_east_metro', dest: 'rockbund_lyceum' },
  },
  {
    id: 'EN03_morning_shaded_coffee',
    lang: 'en',
    prompt: '9am cool shaded walk from Waibaidu Bridge to Guangdong coffee corner, quiet heritage lanes',
    current: { mode: 'shade', dateStr: '2026-07-15', minutesOfDay: 870 },
    expect: { mode: 'shade', minutes: 540, origin: 'waibaidu_bridge', dest: 'guangdong_roastery' },
  },
  {
    id: 'EN04_sunset_golden_stroll',
    lang: 'en',
    prompt: 'Golden hour warm sun stroll at 15:20 to Rockbund',
    current: { mode: 'shade', dateStr: '2026-07-15', minutesOfDay: 870 },
    expect: { mode: 'sunlit', minutes: 920, dest: 'rockbund_lyceum' },
  },
  {
    id: 'EN05_detour_limit_4min',
    lang: 'en',
    prompt: 'Very hot summer walk at 15:00 to Fuzhou books, avoid crowds, max 4 min detour',
    current: { mode: 'shade', dateStr: '2026-07-15', minutesOfDay: 870 },
    expect: { mode: 'shade', dateStr: '2026-07-15', minutes: 900, dest: 'fuzhou_guji', maxDetourCap: 22 },
  },
  {
    id: 'EDGE01_ambiguous_safe_fallback',
    lang: 'en',
    prompt: 'just strolling around nicely nearby',
    current: { mode: 'shade', dateStr: '2026-07-15', minutesOfDay: 870 },
    expect: { mode: 'shade', validWeightsOnly: true },
  },
];

async function waitForHealth(url, timeoutMs = 10000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return await r.json();
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function checkCase(tc, res) {
  const failures = [];
  const ex = tc.expect;
  if (ex.mode && res.mode !== ex.mode) failures.push(`mode=${res.mode} != ${ex.mode}`);
  if (ex.dateStr && res.dateStr !== ex.dateStr) failures.push(`dateStr=${res.dateStr} != ${ex.dateStr}`);
  if (ex.minutes !== undefined && res.minutesOfDay !== ex.minutes) {
    failures.push(`minutes=${res.minutesOfDay} != ${ex.minutes}`);
  }
  if (ex.origin && res.originPoiId !== ex.origin) failures.push(`origin=${res.originPoiId} != ${ex.origin}`);
  if (ex.dest && res.destPoiId !== ex.dest) failures.push(`dest=${res.destPoiId} != ${ex.dest}`);
  if (ex.forbidDest && res.destPoiId === ex.forbidDest) failures.push(`dest wrongly bound to avoided ${ex.forbidDest}`);
  if (ex.minLight && !(res.weights?.light >= ex.minLight)) failures.push(`light=${res.weights?.light} < ${ex.minLight}`);
  if (ex.minCrowd && !(res.weights?.crowd >= ex.minCrowd)) failures.push(`crowd=${res.weights?.crowd} < ${ex.minCrowd}`);
  if (ex.maxDetourCap && !(res.weights?.maxDetourPct <= ex.maxDetourCap)) {
    failures.push(`maxDetourPct=${res.weights?.maxDetourPct} > ${ex.maxDetourCap}`);
  }
  const w = res.weights || {};
  const validWeights =
    w.light >= 0.2 && w.light <= 3.5 &&
    w.crowd >= 0 && w.crowd <= 3.5 &&
    w.charm >= 0 && w.charm <= 1.8 &&
    w.maxDetourPct >= 10 && w.maxDetourPct <= 45;
  if (!validWeights) failures.push(`invalid weight bounds: ${JSON.stringify(w)}`);
  return { passed: failures.length === 0, failures };
}

async function main() {
  const port = 18291;
  const srv = spawn(process.execPath, ['server/proxy.mjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), OPENCODE_API_KEY: '', LLM_API_KEY: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForHealth(`http://127.0.0.1:${port}/api/health`);
    const results = [];
    for (const tc of TEST_CASES) {
      const r = await fetch(`http://127.0.0.1:${port}/api/ai-intent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: tc.prompt, current: tc.current }),
      });
      const json = await r.json();
      const verdict = checkCase(tc, json);
      results.push({
        id: tc.id,
        lang: tc.lang,
        prompt: tc.prompt,
        engine: json.engine,
        latencyMs: json.latencyMs,
        parsed: {
          mode: json.mode,
          dateStr: json.dateStr,
          minutesOfDay: json.minutesOfDay,
          originPoiId: json.originPoiId ?? null,
          destPoiId: json.destPoiId ?? null,
          weights: json.weights,
        },
        passed: verdict.passed,
        failures: verdict.failures,
      });
    }

    const passedCount = results.filter((r) => r.passed).length;
    const accuracyPct = Number(((passedCount / results.length) * 100).toFixed(1));
    const maxLatencyMs = Math.max(...results.map((r) => r.latencyMs));
    const report = {
      generatedAt: new Date().toISOString(),
      suite: 'bilingual_ai_intent_compiler_offline_12',
      totalCases: results.length,
      passedCases: passedCount,
      failedCases: results.length - passedCount,
      accuracyPct,
      maxLatencyMs,
      cases: results,
    };

    const outPath = path.join(DOCS_DIR, 'ai_intent_verification.json');
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
    console.log(
      `[AI Intent Verify] ${passedCount}/${results.length} passed (${accuracyPct}%), maxLatency=${maxLatencyMs}ms -> ${outPath}`
    );
    for (const r of results) {
      if (!r.passed) console.log(`  [FAIL] ${r.id}: ${r.failures.join('; ')}`);
    }
    if (passedCount < results.length) process.exit(1);
  } finally {
    srv.kill();
  }
}

main();
