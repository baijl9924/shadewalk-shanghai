import React from 'react';
import {
  Box,
  CloudRain,
  CloudSun,
  Download,
  ImageDown,
  Languages,
  ShieldCheck,
  Sparkles,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { Lang, LiveWeatherData, MotionTier, WalkMode } from '../types';

export interface TopBarProps {
  lang: Lang;
  mode: WalkMode;
  is3D: boolean;
  motionTier: MotionTier;
  soundEnabled: boolean;
  exportDisabled?: boolean;
  liveWeather?: LiveWeatherData | null;
  onApplyWeatherWeights?: () => void;
  onToggleLang: () => void;
  onToggle3D: () => void;
  onCycleMotionTier: () => void;
  onToggleSound: () => void;
  onExportGpx: () => void;
  onExportPostcard: () => void;
  onOpenTransparency: () => void;
}

const BRAND_MARK_SVG = (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path
      d="M2.5 11.5L13.5 11.5"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinecap="round"
      opacity="0.45"
    />
    <path
      d="M3.5 11.5L8 3.2L12.5 11.5"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinejoin="round"
    />
    <path
      d="M8 3.2L11.8 11.5L8 11.5Z"
      fill="#D4942A"
      opacity="0.92"
    />
    <circle cx="8" cy="3.2" r="1.4" fill="#D4942A" />
  </svg>
);

const MOTION_LABELS: Record<Lang, Record<MotionTier, string>> = {
  zh: {
    full: '粒子: 完整',
    subtle: '粒子: 柔和',
    off: '粒子: 关闭',
  },
  en: {
    full: 'Particles: Full',
    subtle: 'Particles: Subtle',
    off: 'Particles: Off',
  },
};

export const TopBar = React.memo(function TopBar({
  lang,
  mode,
  is3D,
  motionTier,
  soundEnabled,
  exportDisabled = false,
  liveWeather = null,
  onApplyWeatherWeights,
  onToggleLang,
  onToggle3D,
  onCycleMotionTier,
  onToggleSound,
  onExportGpx,
  onExportPostcard,
  onOpenTransparency,
}: TopBarProps) {
  const isSunlit = mode === 'sunlit';

  return (
    <header className="topbar-layer" role="banner">
      <div className="topbar-left-group">
        <div className="topbar-brand drafting-glass">
          <div className="brand-mark">{BRAND_MARK_SVG}</div>
          <div className="brand-text">
            <div className="brand-name-row">
              <span className="brand-title">
                {lang === 'zh' ? '弄影漫游' : 'ShadeWalk Shanghai'}
              </span>
              <span className="brand-en">
                {lang === 'zh' ? 'ShadeWalk Shanghai' : '弄影漫游'}
              </span>
            </div>
            <span className="brand-district">
              {lang === 'zh'
                ? '外滩源 / 四川中路 / 福州路历史街区'
                : 'Bund-Origin / Sichuan Rd / Fuzhou Rd'}
            </span>
          </div>
        </div>

        {liveWeather?.live ? (
          <button
            type="button"
            className={`weather-pill drafting-glass tactile-btn is-${liveWeather.glareLevel}`}
            onClick={onApplyWeatherWeights}
            data-testid="live-weather-pill"
            title={lang === 'zh' ? `${liveWeather.adviceZh}（点击一键同步实时气象调权）` : `${liveWeather.adviceEn} (Click to apply weather weights)`}
          >
            {liveWeather.glareLevel === 'rain' ? (
              <CloudRain size={13.5} strokeWidth={2} />
            ) : liveWeather.glareLevel === 'overcast' ? (
              <CloudSun size={13.5} strokeWidth={2} />
            ) : (
              <Sun size={13.5} strokeWidth={2} />
            )}
            <span className="weather-pill-text tabular-nums">
              {lang === 'zh'
                ? `黄浦 ${liveWeather.tempC ?? '--'}°C ${liveWeather.conditionZh}${liveWeather.directRadiationWm2 != null ? ` · 直射 ${liveWeather.directRadiationWm2}W/m²` : ''}${liveWeather.uvIndex != null ? ` · UV ${liveWeather.uvIndex}` : ''}`
                : `Huangpu ${liveWeather.tempC ?? '--'}°C ${liveWeather.conditionEn}${liveWeather.directRadiationWm2 != null ? ` · ${liveWeather.directRadiationWm2}W/m²` : ''}${liveWeather.uvIndex != null ? ` · UV ${liveWeather.uvIndex}` : ''}`}
            </span>
            <span className="weather-pill-cta">
              {lang === 'zh' ? '同步调权' : 'Sync'}
            </span>
          </button>
        ) : null}
      </div>

      <nav
        className="topbar-tools drafting-glass"
        aria-label={lang === 'zh' ? '视图与导出工具栏' : 'Viewport and export tools'}
      >
        <button
          type="button"
          className="tool-btn tactile-btn"
          onClick={onToggleLang}
          data-testid="toggle-lang"
          title={lang === 'zh' ? '切换语言 (L)' : 'Switch language (L)'}
        >
          <Languages size={14} strokeWidth={1.8} />
          <span>{lang === 'zh' ? 'EN' : '中文'}</span>
        </button>

        <button
          type="button"
          className={`tool-btn tactile-btn ${is3D ? 'is-active' : ''} ${isSunlit ? 'is-sunlit' : ''}`}
          onClick={onToggle3D}
          data-testid="toggle-3d"
          aria-pressed={is3D}
          title={lang === 'zh' ? '切换 2.5D 建筑俯仰视角' : 'Toggle 2.5D building pitch'}
        >
          <Box size={14} strokeWidth={1.8} />
          <span className="tabular-nums">{is3D ? '2.5D' : '2D'}</span>
        </button>

        <button
          type="button"
          className={`tool-btn tactile-btn ${motionTier !== 'off' ? 'is-active' : ''} ${isSunlit ? 'is-sunlit' : ''}`}
          onClick={onCycleMotionTier}
          data-testid="toggle-motion"
          title={lang === 'zh' ? '切换粒子动效档位' : 'Cycle particle motion tier'}
        >
          <Sparkles size={13.5} strokeWidth={1.8} />
          <span className="tool-label-desktop">{MOTION_LABELS[lang][motionTier]}</span>
        </button>

        <button
          type="button"
          className={`tool-btn tool-btn-icon-only tactile-btn ${soundEnabled ? 'is-active' : ''} ${isSunlit ? 'is-sunlit' : ''}`}
          onClick={onToggleSound}
          data-testid="toggle-sound"
          aria-pressed={soundEnabled}
          aria-label={
            lang === 'zh'
              ? soundEnabled
                ? '关闭机械表冠轻音效'
                : '开启机械表冠轻音效'
              : soundEnabled
                ? 'Mute subtle mechanical tick'
                : 'Enable subtle mechanical tick'
          }
          title={
            lang === 'zh'
              ? soundEnabled
                ? '刻度轻音: 开'
                : '刻度轻音: 关'
              : soundEnabled
                ? 'Tick audio: On'
                : 'Tick audio: Off'
          }
        >
          {soundEnabled ? (
            <Volume2 size={14} strokeWidth={1.8} />
          ) : (
            <VolumeX size={14} strokeWidth={1.8} />
          )}
        </button>

        <span className="tool-divider" aria-hidden="true" />

        <button
          type="button"
          className="tool-btn tactile-btn"
          onClick={onExportGpx}
          disabled={exportDisabled}
          data-testid="export-gpx"
          title={lang === 'zh' ? '导出推荐穿巷线 GPX 轨迹文件' : 'Export recommended lane as GPX'}
        >
          <Download size={13.5} strokeWidth={1.8} />
          <span>
            <span className="tool-label-desktop">{lang === 'zh' ? '导出 ' : ''}</span>GPX
          </span>
        </button>

        <button
          type="button"
          className="tool-btn tactile-btn"
          onClick={onExportPostcard}
          disabled={exportDisabled}
          data-testid="export-png"
          title={lang === 'zh' ? '生成双语穿巷明信片 PNG' : 'Export bilingual route postcard PNG'}
        >
          <ImageDown size={13.5} strokeWidth={1.8} />
          <span>
            <span className="tool-label-desktop">{lang === 'zh' ? '明信片 ' : 'Postcard '}</span>PNG
          </span>
        </button>

        <span className="tool-divider" aria-hidden="true" />

        <button
          type="button"
          className="tool-btn tactile-btn"
          onClick={onOpenTransparency}
          data-testid="open-transparency"
          title={lang === 'zh' ? '查看 OSM 数据覆盖率与路由公式' : 'Inspect OSM coverage and routing math'}
        >
          <ShieldCheck size={14} strokeWidth={1.8} />
          <span className="tool-label-desktop">
            {lang === 'zh' ? '数据透明' : 'Data'}
          </span>
        </button>
      </nav>
    </header>
  );
});
