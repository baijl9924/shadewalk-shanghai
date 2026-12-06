import React from 'react';
import {
  Flame,
  Headphones,
  Pause,
  Play,
  SkipForward,
  Trees,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { CuratedPoi, Lang, WalkMode } from '../types';
import { getHeritageMedia } from '../engine/heritageMedia';

export interface AlleyWalkStageProps {
  lang: Lang;
  mode: WalkMode;
  walkActive: boolean;
  walkPaused: boolean;
  contrastMainStrip: boolean;
  soundMuted: boolean;
  voiceSpeaking: boolean;
  activeStoryPoi: CuratedPoi | null;
  currentStreetName: string;
  progressBarRef: React.RefObject<HTMLDivElement>;
  onTogglePause: () => void;
  onToggleContrast: () => void;
  onNextStop: () => void;
  onExitWalk: () => void;
  onToggleMute: () => void;
  onPlayPoiVoice: (poi: CuratedPoi) => void;
  onClosePostcard: () => void;
}

export const AlleyWalkStage = React.memo(function AlleyWalkStage({
  lang,
  mode,
  walkActive,
  walkPaused,
  contrastMainStrip,
  soundMuted,
  voiceSpeaking,
  activeStoryPoi,
  currentStreetName,
  progressBarRef,
  onTogglePause,
  onToggleContrast,
  onNextStop,
  onExitWalk,
  onToggleMute,
  onPlayPoiVoice,
  onClosePostcard,
}: AlleyWalkStageProps) {
  const media = activeStoryPoi ? getHeritageMedia(activeStoryPoi.id) : null;

  return (
    <>
      {/* Subtle sensory atmosphere frame when comparing sun-exposed main strip */}
      <div
        className={`sensory-vignette ${
          walkActive
            ? contrastMainStrip
              ? 'is-sun-glare'
              : mode === 'sunlit'
                ? 'is-warm-gold'
                : 'is-cool-shade'
            : ''
        }`}
        aria-hidden="true"
      />

      {/* Illustrated Watercolor Heritage Postcard Overlay (when a corner is focused or reached during walk) */}
      {activeStoryPoi && media ? (
        <aside
          className="postcard-stage"
          aria-label={lang === 'zh' ? activeStoryPoi.nameZh : activeStoryPoi.nameEn}
          data-testid="watercolor-postcard"
        >
          <div className="postcard-media-wrap">
            <img
              src={media.artUrl}
              alt={lang === 'zh' ? activeStoryPoi.nameZh : activeStoryPoi.nameEn}
              className="postcard-art-img"
              loading="eager"
            />
            <div className="postcard-media-top">
              <span className="postcard-year-stamp tabular-nums">
                {activeStoryPoi.yearBuilt || '1920s'} · {lang === 'zh' ? media.vibeTagZh : media.vibeTagEn}
              </span>
              <button
                type="button"
                className="postcard-close-btn tactile-btn"
                onClick={onClosePostcard}
                aria-label={lang === 'zh' ? '收起画册明信片' : 'Close postcard'}
                data-testid="close-postcard"
              >
                <X size={14} strokeWidth={2} />
              </button>
            </div>
          </div>

          <div className="postcard-body">
            <div className="postcard-head-row">
              <div>
                <h3 className="postcard-title">
                  {lang === 'zh' ? activeStoryPoi.nameZh : activeStoryPoi.nameEn}
                </h3>
                <div className="postcard-sub">
                  {lang === 'zh' ? activeStoryPoi.streetZh : activeStoryPoi.streetEn}
                </div>
              </div>
              <button
                type="button"
                className={`postcard-voice-btn tactile-btn ${voiceSpeaking ? 'is-speaking' : ''}`}
                onClick={() => onPlayPoiVoice(activeStoryPoi)}
                data-testid="play-poi-voice"
              >
                <Headphones size={13} strokeWidth={2} />
                <span>
                  {voiceSpeaking
                    ? lang === 'zh'
                      ? '讲解中'
                      : 'Playing'
                    : lang === 'zh'
                      ? '听讲解'
                      : 'Listen'}
                </span>
              </button>
            </div>

            <p className="postcard-story">
              {lang === 'zh' ? media.spokenZh : media.spokenEn}
            </p>

            <div className="postcard-tips">
              <div className="postcard-tip-line">
                <strong>{lang === 'zh' ? '抬头看' : 'Look up'}</strong>
                <span>{lang === 'zh' ? activeStoryPoi.viewpointZh : activeStoryPoi.viewpointEn}</span>
              </div>
              <div className="postcard-tip-line">
                <strong>{lang === 'zh' ? '顺路提示' : 'Local tip'}</strong>
                <span>{lang === 'zh' ? activeStoryPoi.inboundTipZh : activeStoryPoi.inboundTipEn}</span>
              </div>
            </div>
          </div>
        </aside>
      ) : null}

      {/* Bottom Immersive Alley Walk Dock (active only during Street-Level Guided Walk) */}
      {walkActive ? (
        <section
          className="walk-dock"
          aria-label={lang === 'zh' ? '沉浸穿巷漫游控制条' : 'Immersive alley walk controls'}
          data-testid="alley-walk-dock"
        >
          <div className="walk-dock-surface">
            <div className="walk-progress-track" aria-hidden="true">
              <div
                ref={progressBarRef}
                className={`walk-progress-fill ${contrastMainStrip ? 'is-hot' : mode === 'sunlit' ? 'is-sunlit' : ''}`}
              />
            </div>

            <div className="walk-dock-row">
              <div className="walk-dock-left">
                <button
                  type="button"
                  className="walk-play-btn tactile-btn"
                  onClick={onTogglePause}
                  data-testid="walk-pause-btn"
                  aria-label={walkPaused ? 'Resume walk' : 'Pause walk'}
                >
                  {walkPaused ? <Play size={15} fill="currentColor" /> : <Pause size={15} fill="currentColor" />}
                </button>

                <div className="walk-status-text">
                  <div className="walk-status-title">
                    {contrastMainStrip
                      ? lang === 'zh'
                        ? '正走在暴晒喧嚣主路'
                        : 'On Sun-Exposed Crowded Main Strip'
                      : lang === 'zh'
                        ? `正在穿巷：${currentStreetName}`
                        : `Strolling: ${currentStreetName}`}
                  </div>
                  <div className="walk-status-sub">
                    {contrastMainStrip
                      ? lang === 'zh'
                        ? '无建筑遮阳 · 实时主街嘈杂人声 — 点右侧拐进阴凉老巷'
                        : 'Direct sun glare & street crowd noise — switch right for cool alley shade'
                      : lang === 'zh'
                        ? '林荫微风与石板脚步声 · 抵达转角自动播讲故事'
                        : 'Shaded breeze & stone footsteps · bilingual voice cues at each corner'}
                  </div>
                </div>
              </div>

              <div className="walk-dock-actions">
                <button
                  type="button"
                  className={`walk-contrast-btn tactile-btn ${contrastMainStrip ? 'is-active-hot' : ''}`}
                  onClick={onToggleContrast}
                  data-testid="walk-contrast-toggle"
                >
                  {contrastMainStrip ? (
                    <>
                      <Trees size={13.5} strokeWidth={2} />
                      <span>{lang === 'zh' ? '拐进阴凉老巷' : 'Step Into Shade'}</span>
                    </>
                  ) : (
                    <>
                      <Flame size={13.5} strokeWidth={2} />
                      <span>{lang === 'zh' ? '体验暴晒主路' : 'Try Main Strip'}</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  className="walk-icon-btn tactile-btn"
                  onClick={onNextStop}
                  data-testid="walk-next-stop"
                  title={lang === 'zh' ? '直达下一处老建筑拐角' : 'Jump to next heritage corner'}
                >
                  <SkipForward size={14} strokeWidth={2} />
                </button>

                <button
                  type="button"
                  className="walk-icon-btn tactile-btn"
                  onClick={onToggleMute}
                  data-testid="walk-mute-btn"
                  title={soundMuted ? (lang === 'zh' ? '开启声景与讲解' : 'Unmute soundscape') : (lang === 'zh' ? '静音' : 'Mute')}
                >
                  {soundMuted ? <VolumeX size={14} strokeWidth={2} /> : <Volume2 size={14} strokeWidth={2} />}
                </button>

                <button
                  type="button"
                  className="walk-exit-btn tactile-btn"
                  onClick={onExitWalk}
                  data-testid="walk-exit-btn"
                >
                  <X size={13.5} strokeWidth={2} />
                  <span>{lang === 'zh' ? '退出漫游' : 'Exit'}</span>
                </button>
              </div>
            </div>
          </div>
        </section>
      ) : null}
    </>
  );
});
