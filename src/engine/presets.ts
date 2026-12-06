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
    id: 'bund-to-fuzhou',
    labelZh: '外滩陈毅广场 → 福州路古籍书店',
    labelEn: 'Chen Yi Square → Fuzhou Rd Books',
    originPoiId: 'bund_chenyi',
    destPoiId: 'fuzhou_guji',
    defaultPromptZh: '夏日 14:30 避开外滩与南京东路暴晒人潮，穿滇池路与百年银行阴影峡谷前往福州路古籍书店',
    defaultPromptEn: 'Summer 14:30 shaded back-lane walk from The Bund to Fuzhou Rd bookshops via granite canyons',
    recommendedMode: 'shade',
    recommendedMinutes: 14 * 60 + 30,
  },
  {
    id: 'nanjing-to-rockbund',
    labelZh: '南京东路地铁口 → 圆明园路外滩源',
    labelEn: 'East Nanjing Metro → Rockbund',
    originPoiId: 'nanjing_east_metro',
    destPoiId: 'rockbund_lyceum',
    defaultPromptZh: '冬日 13:30 午后暖阳追光，从南京东路地铁口拐入静谧老街前往圆明园路兰心大楼拍建筑光影',
    defaultPromptEn: 'Winter 13:30 sunlit walk from East Nanjing Metro to Rockbund Lyceum Building',
    recommendedMode: 'sunlit',
    recommendedMinutes: 13 * 60 + 30,
  },
  {
    id: 'waibaidu-to-guangdong',
    labelZh: '外白渡桥南堍 → 广东路洋行咖啡角',
    labelEn: 'Waibaidu Bridge → Guangdong Coffee',
    originPoiId: 'waibaidu_bridge',
    destPoiId: 'guangdong_roastery',
    defaultPromptZh: '午后 14:00 入境游深度穿巷，自外白渡桥沿外滩源与四川中路历史建筑群漫步至广东路社区咖啡角',
    defaultPromptEn: '14:00 deep heritage lane walk from Waibaidu Bridge through Rockbund & Sichuan Rd to Guangdong Rd coffee',
    recommendedMode: 'shade',
    recommendedMinutes: 14 * 60,
  },
];

export const MOOD_CHIPS: MoodChip[] = [
  {
    id: 'parents-shade',
    labelZh: '父母避晒',
    labelEn: 'Parents Shade',
    promptZh: '下午两点半带怕热的父母从外滩陈毅广场走到福州路古籍书店，避开南京东路人海，别多走超过5分钟',
    promptEn: '2:30 PM cool shaded walk with heat-sensitive parents from The Bund to Fuzhou Rd bookshops, avoid crowds, max 5 min detour',
  },
  {
    id: 'winter-golden',
    labelZh: '冬日追光拍照',
    labelEn: 'Winter Sunlit Photo',
    promptZh: '冬日下午一点半从南京东路地铁口去圆明园路外滩源，追着暖阳斜照拍红砖和装饰艺术派建筑，避开喧嚣主街',
    promptEn: 'Winter 1:30 PM sunlit walk from East Nanjing Rd Metro to Rockbund Yuanmingyuan Rd for Art Deco photos away from crowds',
  },
  {
    id: 'inbound-lanes',
    labelZh: '老上海穿巷 45m',
    labelEn: '45m Heritage Walk',
    promptZh: '下午两点从外白渡桥出发去广东路老洋行咖啡，避开网红主街人海，想看百年老建筑故事与安静街巷',
    promptEn: '2:00 PM quiet 45-min local Shanghai lane walk from Waibaidu Bridge to Guangdong Rd corner coffee, skipping tourist traps for heritage architecture',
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
