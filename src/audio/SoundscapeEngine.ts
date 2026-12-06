/**
 * L4 Acoustic Citywalk Soundscape & Bilingual Narrator Engine
 * Strictly implements project-build-sop Audio Engineering Recipes:
 * - Real licensed Openverse CC0/CC-BY ambient soundscapes (zero synthesized white noise)
 * - Bus graph: Master (DynamicsCompressorNode -6dB soft limiter) <- AmbienceDuck (-11dB smooth ducking) <- [AlleyBreeze, MainCrowd, Footsteps] + VoiceBus
 * - Streaming HTMLAudioElement for long ambient beds + fetch->decodeAudioData AudioBuffer for voice/one-shots (ignores OSS MIME quirks)
 * - Monotonic voicePlayGen lock preventing overlapping narration on rapid clicks
 * - Non-recursive launchIfNeeded() + visibilitychange auto-fade pause
 */

export type AcousticZone = 'idle' | 'shaded-alley' | 'sun-crowd';

const VOICE_IDS = new Set([
  'dianchi_canyon',
  'rockbund_lyceum',
  'holy_trinity',
  'metropole_corner',
  'hankou_shunpao',
  'fuzhou_guji',
  'union_church',
  'guangdong_roastery',
]);

// Map secondary landmarks to their nearest voiced heritage chapter so every stop has rich narration
const VOICE_FALLBACK_MAP: Record<string, string> = {
  rockbund_ras: 'rockbund_lyceum',
  ywca_yuanmingyuan: 'rockbund_lyceum',
  sichuan_xianggang_lane: 'dianchi_canyon',
  peking_east_arcade: 'hankou_shunpao',
  fuzhou_foreign_books: 'fuzhou_guji',
  bund_chenyi: 'dianchi_canyon',
  nanjing_east_metro: 'dianchi_canyon',
  waibaidu_bridge: 'union_church',
};

const SILENT_WAV_DATA_URL =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

function rampParam(param: AudioParam, target: number, ctx: AudioContext, tauSec = 0.22): void {
  const now = ctx.currentTime;
  try {
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
    param.setTargetAtTime(target, now, tauSec);
  } catch {
    param.value = target;
  }
}

export class SoundscapeEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private ambienceDuckGain: GainNode | null = null;
  private voiceBusGain: GainNode | null = null;

  private breezeGain: GainNode | null = null;
  private crowdGain: GainNode | null = null;
  private stepsGain: GainNode | null = null;

  private breezeEl: HTMLAudioElement | null = null;
  private crowdEl: HTMLAudioElement | null = null;
  private stepsEl: HTMLAudioElement | null = null;

  private voiceBufferCache = new Map<string, AudioBuffer>();
  private activeVoiceSource: AudioBufferSourceNode | null = null;
  private voicePlayGen = 0;

  private muted = false;
  private unlocked = false;
  private launching = false;
  private zone: AcousticZone = 'idle';
  private walking = false;
  private voiceSpeaking = false;
  private isDisposed = false;

  private onVoiceStateCb?: (speaking: boolean, poiId: string | null) => void;

  constructor(onVoiceState?: (speaking: boolean, poiId: string | null) => void) {
    this.onVoiceStateCb = onVoiceState;
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  public hasVoiceClip(poiId: string): boolean {
    return VOICE_IDS.has(poiId) || Boolean(VOICE_FALLBACK_MAP[poiId]);
  }

  private resolveVoiceId(poiId: string): string | null {
    if (VOICE_IDS.has(poiId)) return poiId;
    return VOICE_FALLBACK_MAP[poiId] ?? null;
  }

  /**
   * Must be called synchronously inside a user pointer/click handler (iOS Safari / Chrome autoplay policy).
   */
  public unlockAudioOnGesture(): void {
    if (this.isDisposed || typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      // Soft limiter bus (-6 dB threshold, 6:1 ratio, prevents clipping when crowd + voice sum)
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -6;
      comp.knee.value = 12;
      comp.ratio.value = 6;
      comp.attack.value = 0.004;
      comp.release.value = 0.14;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.92;

      const ambDuck = ctx.createGain();
      ambDuck.gain.value = 1.0;

      const voiceBus = ctx.createGain();
      voiceBus.gain.value = 1.0;

      const breezeG = ctx.createGain();
      const crowdG = ctx.createGain();
      const stepsG = ctx.createGain();
      breezeG.gain.value = 0;
      crowdG.gain.value = 0;
      stepsG.gain.value = 0;

      breezeG.connect(ambDuck);
      crowdG.connect(ambDuck);
      stepsG.connect(ambDuck);
      ambDuck.connect(comp);
      voiceBus.connect(comp);
      comp.connect(master);
      master.connect(ctx.destination);

      this.compressor = comp;
      this.masterGain = master;
      this.ambienceDuckGain = ambDuck;
      this.voiceBusGain = voiceBus;
      this.breezeGain = breezeG;
      this.crowdGain = crowdG;
      this.stepsGain = stepsG;

      // Create streaming HTMLAudioElement beds routed into Web Audio mixer buses
      this.breezeEl = this.createLoopElement('/audio/sfx/alley_breeze.mp3', ctx, breezeG);
      this.crowdEl = this.createLoopElement('/audio/sfx/main_crowd.mp3', ctx, crowdG);
      this.stepsEl = this.createLoopElement('/audio/sfx/footsteps.mp3', ctx, stepsG);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }

    // Warm silent WAV synchronously to unlock mobile Safari audio pipeline
    if (!this.unlocked) {
      this.unlocked = true;
      try {
        const primer = new Audio(SILENT_WAV_DATA_URL);
        primer.volume = 0.01;
        void primer.play().catch(() => {});
      } catch {}
    }

    this.launchBedsIfNeeded();
    this.applyMixTargets();
  }

  private createLoopElement(src: string, ctx: AudioContext, dest: GainNode): HTMLAudioElement {
    const el = new Audio();
    el.src = src;
    el.loop = true;
    el.preload = 'none';
    el.crossOrigin = 'anonymous';
    try {
      const node = ctx.createMediaElementSource(el);
      node.connect(dest);
    } catch {
      // Fallback: keep element standalone if already connected
    }
    return el;
  }

  /**
   * Non-recursive bed starter guarded by `launching` flag (prevents onstatechange recursion deadlocks).
   */
  private launchBedsIfNeeded(): void {
    if (this.launching || this.isDisposed || this.muted || this.zone === 'idle') return;
    if (typeof document !== 'undefined' && document.hidden) return;
    this.launching = true;
    try {
      const targets: Array<[HTMLAudioElement | null, boolean]> = [
        [this.breezeEl, this.zone === 'shaded-alley'],
        [this.crowdEl, this.zone === 'sun-crowd'],
        [this.stepsEl, this.walking],
      ];
      for (const [el, active] of targets) {
        if (!el) continue;
        if (active && el.paused) {
          void el.play().catch(() => {});
        }
      }
    } finally {
      this.launching = false;
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.stopVoice();
    } else if (this.ctx?.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    if (this.ctx && this.masterGain) {
      rampParam(this.masterGain.gain, muted ? 0 : 0.92, this.ctx, 0.08);
    }
    if (!muted) {
      this.launchBedsIfNeeded();
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setScene(zone: AcousticZone, walking: boolean): void {
    this.zone = zone;
    this.walking = walking;
    this.launchBedsIfNeeded();
    this.applyMixTargets();
  }

  private applyMixTargets(): void {
    if (!this.ctx || !this.breezeGain || !this.crowdGain || !this.stepsGain || !this.ambienceDuckGain) {
      return;
    }
    const hidden = typeof document !== 'undefined' && document.hidden;
    if (hidden || this.muted || this.zone === 'idle') {
      rampParam(this.breezeGain.gain, 0, this.ctx, 0.2);
      rampParam(this.crowdGain.gain, 0, this.ctx, 0.2);
      rampParam(this.stepsGain.gain, 0, this.ctx, 0.15);
      return;
    }

    const breezeTarget = this.zone === 'shaded-alley' ? 0.34 : 0.04;
    const crowdTarget = this.zone === 'sun-crowd' ? 0.42 : 0.0;
    const stepsTarget = this.walking ? 0.22 : 0.0;

    rampParam(this.breezeGain.gain, breezeTarget, this.ctx, 0.35);
    rampParam(this.crowdGain.gain, crowdTarget, this.ctx, 0.35);
    rampParam(this.stepsGain.gain, stepsTarget, this.ctx, 0.18);

    // Sidechain ducking: drop ambient bed by ~11 dB (0.28x) while human narrator speaks
    rampParam(this.ambienceDuckGain.gain, this.voiceSpeaking ? 0.28 : 1.0, this.ctx, 0.16);
  }

  public stopVoice(): void {
    this.voicePlayGen++;
    if (this.activeVoiceSource) {
      try {
        this.activeVoiceSource.onended = null;
        this.activeVoiceSource.stop();
        this.activeVoiceSource.disconnect();
      } catch {}
      this.activeVoiceSource = null;
    }
    if (this.voiceSpeaking) {
      this.voiceSpeaking = false;
      this.applyMixTargets();
      this.onVoiceStateCb?.(false, null);
    }
  }

  /**
   * Plays neural bilingual Edge-TTS narration via fetch -> AudioContext.decodeAudioData
   * with monotonic voicePlayGen lock and automatic -11 dB ambience ducking.
   */
  public async playPoiNarration(poiId: string, lang: 'zh' | 'en'): Promise<boolean> {
    if (this.isDisposed || this.muted) return false;
    const resolved = this.resolveVoiceId(poiId);
    if (!resolved) return false;

    this.unlockAudioOnGesture();
    const ctx = this.ctx;
    const voiceBus = this.voiceBusGain;
    if (!ctx || !voiceBus) return false;

    // Cancel any previous voice & advance generation lock
    this.stopVoice();
    const gen = ++this.voicePlayGen;
    const cacheKey = `${resolved}_${lang}`;
    const url = `/audio/voice/${cacheKey}.mp3`;

    try {
      let buffer = this.voiceBufferCache.get(cacheKey);
      if (!buffer) {
        const resp = await fetch(url);
        if (!resp.ok) return false;
        const arr = await resp.arrayBuffer();
        if (gen !== this.voicePlayGen || this.isDisposed) return false;
        buffer = await ctx.decodeAudioData(arr);
        this.voiceBufferCache.set(cacheKey, buffer);
      }

      if (gen !== this.voicePlayGen || this.isDisposed || this.muted) return false;

      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }

      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(voiceBus);

      this.activeVoiceSource = src;
      this.voiceSpeaking = true;
      this.applyMixTargets();
      this.onVoiceStateCb?.(true, poiId);

      src.onended = () => {
        if (gen !== this.voicePlayGen) return;
        this.activeVoiceSource = null;
        this.voiceSpeaking = false;
        this.applyMixTargets();
        this.onVoiceStateCb?.(false, null);
      };

      src.start(0);
      return true;
    } catch {
      if (gen === this.voicePlayGen) {
        this.voiceSpeaking = false;
        this.applyMixTargets();
        this.onVoiceStateCb?.(false, null);
      }
      return false;
    }
  }

  private readonly handleVisibilityChange = (): void => {
    if (typeof document === 'undefined') return;
    if (document.hidden) {
      this.applyMixTargets();
      this.breezeEl?.pause();
      this.crowdEl?.pause();
      this.stepsEl?.pause();
    } else if (!this.muted && this.zone !== 'idle') {
      this.launchBedsIfNeeded();
      this.applyMixTargets();
    }
  };

  public dispose(): void {
    this.isDisposed = true;
    this.stopVoice();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    this.breezeEl?.pause();
    this.crowdEl?.pause();
    this.stepsEl?.pause();
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
