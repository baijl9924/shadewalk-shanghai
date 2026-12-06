import type { CorridorPreset, RouteWeights } from '../types';

export interface MoodChip {
  id: string;
  labelZh: string;
  labelEn: string;
  promptZh: string;
  promptEn: string;
}

export const CORRIDOR_PRESETS: CorridorPreset[] = [
  {
    id: 'yuyuan-edge-to-qingxin',
    labelZh: '豫园南缘路口 → 清心堂红砖老教堂',
    labelEn: 'South Yuyuan Edge → Qingxin Church',
    originPoiId: 'henan_fuxing_gate',
    destPoiId: 'qingxin_church',
    defaultPromptZh: '夏日 14:30 跨过暴晒喧嚣的复兴东路与河南南路，穿九间楼、凝和路与先棉祠老弄堂前往大昌街清心堂',
    defaultPromptEn: 'Summer 14:30 cool shaded walk from South Yuyuan Edge through Qiaojia & Ninghe back alleys to 1860 Qingxin Church',
    recommendedMode: 'shade',
    recommendedMinutes: 14 * 60 + 30,
  },
  {
    id: 'xiaonanmen-to-xiaotaoyuan',
    labelZh: '小南门地铁口 → 小桃园清真寺',
    labelEn: 'Xiaonanmen Metro → Xiaotaoyuan Mosque',
    originPoiId: 'xiaonanmen_metro',
    destPoiId: 'xiaotaoyuan_mosque',
    defaultPromptZh: '冬日 13:30 午后暖阳追光，从小南门警钟楼拐入也是园弄、天灯弄书隐楼与乔家路，探访青砖穹顶小桃园清真寺',
    defaultPromptEn: 'Winter 13:30 golden-sunlit lane walk from Xiaonanmen through Yeshiyuan & Shuyinlou alleys to 1917 Xiaotaoyuan Mosque',
    recommendedMode: 'sunlit',
    recommendedMinutes: 13 * 60 + 30,
  },
  {
    id: 'laoximen-to-shuyinlou',
    labelZh: '老西门路口 → 书隐楼 · 天灯弄',
    labelEn: 'Laoximen Gate → Shuyinlou Library',
    originPoiId: 'laoximen_gate',
    destPoiId: 'shuyinlou_tiandeng',
    defaultPromptZh: '午后 14:00 入境游深度秘巷漫步，从老西门穿文庙红墙、梦花街与徐光启九间楼，遁入两米宽天灯弄探访清代书隐楼',
    defaultPromptEn: '14:00 deep inbound lane walk from Laoximen past 1291 Wenmiao & 1562 Xu Guangqi House into hidden 1763 Shuyinlou Alley',
    recommendedMode: 'shade',
    recommendedMinutes: 14 * 60,
  },
];

export const MOOD_CHIPS: MoodChip[] = [
  {
    id: 'parents-shade',
    labelZh: '避晒穿明清秘巷',
    labelEn: 'Cool Ming–Qing Lanes',
    promptZh: '下午两点半带怕热的父母从豫园南缘走到小南门警钟楼，避开复兴东路与中华路暴晒主干道，穿九间楼和安静老弄堂',
    promptEn: '2:30 PM cool shaded walk with parents from South Yuyuan Edge to Xiaonanmen Bell Tower, skipping sunny arteries for Ming-Qing alleys',
  },
  {
    id: 'winter-golden',
    labelZh: '冬阳拍红墙老教堂',
    labelEn: 'Winter Red-Brick Sun',
    promptZh: '冬日下午一点半从老西门出发去清心堂，追着暖阳斜照走梦花街文庙红墙和安静砖巷，避开车多主路',
    promptEn: 'Winter 1:30 PM sunlit walk from Laoximen to Qingxin Church along Wenmiao red walls and sunlit historic brick lanes',
  },
  {
    id: 'inbound-lanes',
    labelZh: '入境游老城茶巷',
    labelEn: 'Inbound Tea & Lanes',
    promptZh: '下午两点带外国朋友从小南门去小桃园清真寺，避开网红主街人海，想看 700 年老城厢历史建筑并在巷口买杯地道茶饮',
    promptEn: '2:00 PM quiet local walk for overseas friends from Xiaonanmen to Xiaotaoyuan Mosque—hidden 700-year lanes & corner tea stop',
  },
];

export const DEFAULT_WEIGHTS: RouteWeights = {
  light: 2.2,
  crowd: 2.1,
  charm: 1.2,
  maxDetourPct: 28,
};

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedAudioCtx) return sharedAudioCtx;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  sharedAudioCtx = new AudioCtx();
  return sharedAudioCtx;
}

/**
 * Ultra-subtle mechanical watch-crown tactile click synthesized via Web Audio API.
 * Duration: 18–45ms, peak gain <= 0.06, safe against autoplay restrictions.
 */
export function playTickSound(kind: 'detent' | 'reroute' | 'focus', enabled: boolean): void {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    filter.type = 'lowpass';
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    if (kind === 'detent') {
      // Crisp 20ms watch-crown tooth click
      const dur = 0.02;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1240, now);
      osc.frequency.exponentialRampToValueAtTime(480, now + dur);
      filter.frequency.setValueAtTime(1900, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.042, now + 0.0025);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.start(now);
      osc.stop(now + dur + 0.005);
    } else if (kind === 'reroute') {
      // Warm 36ms brass escapement shift
      const dur = 0.036;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(720, now);
      osc.frequency.exponentialRampToValueAtTime(980, now + dur);
      filter.frequency.setValueAtTime(2100, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.052, now + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.start(now);
      osc.stop(now + dur + 0.005);
    } else {
      // Muted 44ms compass-focus chime click
      const dur = 0.044;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(600, now);
      osc.frequency.exponentialRampToValueAtTime(430, now + dur);
      filter.frequency.setValueAtTime(1600, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.058, now + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.start(now);
      osc.stop(now + dur + 0.005);
    }
  } catch {
    // Gracefully ignore blocked or unsupported Web Audio environments
  }
}
