import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Coffee,
  Compass,
  Eye,
  Globe,
  Loader2,
  MapPin,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Umbrella,
} from 'lucide-react';
import type {
  AiIntentResponse,
  CorridorPreset,
  CuratedPoi,
  Lang,
  LiveAmapShop,
  LiveRouteBriefResponse,
  LiveWeatherData,
  RouteComparisonResult,
  RouteWeights,
  WalkMode,
} from '../types';

export interface MoodChipItem {
  id: string;
  labelZh: string;
  labelEn: string;
  promptZh: string;
  promptEn: string;
}

export interface ControlDrawerProps {
  lang: Lang;
  mode: WalkMode;
  collapsed: boolean;
  originName: string;
  destName: string;
  activePresetId: string | null;
  corridorPresets: ReadonlyArray<CorridorPreset>;
  moodChips: ReadonlyArray<MoodChipItem>;
  weights: RouteWeights;
  comparison: RouteComparisonResult | null;
  selectedPoiId: string | null;
  aiLoading: boolean;
  aiResponse: AiIntentResponse | null;
  liveLlmConfigured: boolean;
  liveWeather?: LiveWeatherData | null;
  liveShops?: ReadonlyArray<LiveAmapShop>;
  liveShopsLoading?: boolean;
  routeBrief?: LiveRouteBriefResponse | null;
  routeBriefLoading?: boolean;
  promptInputRef?: React.RefObject<HTMLInputElement>;
  onToggleCollapsed: () => void;
  onChangeMode: (mode: WalkMode) => void;
  onSwapEndpoints: () => void;
  onSelectPreset: (preset: CorridorPreset) => void;
  onSubmitIntent: (prompt: string) => void;
  onChangeWeights: (next: RouteWeights) => void;
  onResetWeights: () => void;
  onSelectPoi: (poi: CuratedPoi) => void;
  onGenerateRouteBrief?: () => void;
  onFocusLiveShop?: (shop: LiveAmapShop) => void;
  onSetLiveShopAsDest?: (shop: LiveAmapShop) => void;
}

/**
 * Smooth rAF integer counter that writes directly to a DOM ref
 * so smooth metric transitions never cause per-frame React re-renders.
 */
const SmoothInt = React.memo(function SmoothInt({
  value,
  suffix = '',
}: {
  value: number;
  suffix?: string;
}) {
  const spanRef = useRef<HTMLSpanElement | null>(null);
  const currentRef = useRef(value);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const startVal = currentRef.current;
    const targetVal = value;
    if (Math.abs(targetVal - startVal) < 0.5) {
      currentRef.current = targetVal;
      if (spanRef.current) spanRef.current.textContent = `${Math.round(targetVal)}${suffix}`;
      return;
    }

    const startTs = performance.now();
    const duration = 220;

    const tick = (now: number) => {
      const t = Math.min(1, (now - startTs) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = startVal + (targetVal - startVal) * eased;
      currentRef.current = next;
      if (spanRef.current) {
        spanRef.current.textContent = `${Math.round(next)}${suffix}`;
      }
      if (t < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
      }
    };

    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [value, suffix]);

  return (
    <span ref={spanRef} className="metric-value tabular-nums">
      {Math.round(value)}
      {suffix}
    </span>
  );
});

const COMPACT_PRESET_LABELS: Record<string, { zh: string; en: string }> = {
  'bund-to-fuzhou': { zh: '外滩至福州路', en: 'Bund / Fuzhou' },
  'nanjing-to-rockbund': { zh: '南京路至外滩源', en: 'Nanjing / Rockbund' },
  'waibaidu-to-guangdong': { zh: '外白渡至广东路', en: 'Bridge / Guangdong' },
};

function formatPresetTabLabel(preset: CorridorPreset, lang: Lang): string {
  const compact = COMPACT_PRESET_LABELS[preset.id];
  if (compact) return lang === 'zh' ? compact.zh : compact.en;
  return (lang === 'zh' ? preset.labelZh : preset.labelEn).replace(/\s*→\s*/g, ' / ');
}

export const ControlDrawer = React.memo(function ControlDrawer({
  lang,
  mode,
  collapsed,
  originName,
  destName,
  activePresetId,
  corridorPresets,
  moodChips,
  weights,
  comparison,
  selectedPoiId,
  aiLoading,
  aiResponse,
  liveLlmConfigured,
  liveWeather = null,
  liveShops = [],
  liveShopsLoading = false,
  routeBrief = null,
  routeBriefLoading = false,
  promptInputRef,
  onToggleCollapsed,
  onChangeMode,
  onSwapEndpoints,
  onSelectPreset,
  onSubmitIntent,
  onChangeWeights,
  onResetWeights,
  onSelectPoi,
  onGenerateRouteBrief,
  onFocusLiveShop,
  onSetLiveShopAsDest,
}: ControlDrawerProps) {
  const [promptText, setPromptText] = useState('');
  const [weightsOpen, setWeightsOpen] = useState(false);
  const [expandedPoiId, setExpandedPoiId] = useState<string | null>(null);
  const [storyTab, setStoryTab] = useState<'heritage' | 'shops'>('heritage');

  const isSunlit = mode === 'sunlit';

  // Keep expanded POI synced when selected from map or when route changes
  useEffect(() => {
    if (selectedPoiId) {
      setExpandedPoiId(selectedPoiId);
    }
  }, [selectedPoiId]);

  const handleFormSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const trimmed = promptText.trim();
      if (!trimmed || aiLoading) return;
      onSubmitIntent(trimmed);
    },
    [aiLoading, onSubmitIntent, promptText]
  );

  const handleChipClick = useCallback(
    (chip: MoodChipItem) => {
      const nextPrompt = lang === 'zh' ? chip.promptZh : chip.promptEn;
      setPromptText(nextPrompt);
      onSubmitIntent(nextPrompt);
    },
    [lang, onSubmitIntent]
  );

  const handlePoiCardClick = useCallback(
    (poi: CuratedPoi) => {
      setExpandedPoiId((prev) => (prev === poi.id ? null : poi.id));
      onSelectPoi(poi);
    },
    [onSelectPoi]
  );

  const primaryPct = comparison
    ? isSunlit
      ? Math.round(comparison.recommended.sunlitRatio * 100)
      : Math.round(comparison.recommended.shadowRatio * 100)
    : 0;

  const primaryDelta = comparison
    ? Math.round(isSunlit ? comparison.sunlitDeltaPct : comparison.shadowDeltaPct)
    : 0;

  const crowdScore = comparison ? Math.round(comparison.recommended.crowdScore) : 0;
  const crowdReduction = comparison ? Math.round(comparison.crowdReductionPct) : 0;
  const walkMin = comparison ? comparison.recommended.walkMinutes : 0;
  const detourMin = comparison ? comparison.detourMinutes : 0;

  const engineLabel = aiResponse
    ? aiResponse.engine === 'live-llm'
      ? lang === 'zh'
        ? `AI 实时编译 (${aiResponse.latencyMs}ms)`
        : `Live LLM (${aiResponse.latencyMs}ms)`
      : lang === 'zh'
        ? `离线语义引擎 (${aiResponse.latencyMs}ms)`
        : `Offline Semantic (${aiResponse.latencyMs}ms)`
    : liveLlmConfigured
      ? lang === 'zh'
        ? 'AI 实时编译就绪'
        : 'Live LLM Ready'
      : lang === 'zh'
        ? '离线语义引擎就绪'
        : 'Offline Semantic Engine';

  const isOfflineEngine = aiResponse
    ? aiResponse.engine !== 'live-llm'
    : !liveLlmConfigured;

  return (
    <aside
      className={`drawer-wrapper ${collapsed ? 'is-collapsed' : ''}`}
      aria-label={lang === 'zh' ? '光影穿巷控制台' : 'ShadeWalk control workbench'}
      data-testid="control-drawer"
    >
      {/* Desktop Edge Collapse Tab */}
      <button
        type="button"
        className="drawer-edge-toggle drafting-glass tactile-btn"
        onClick={onToggleCollapsed}
        data-testid="drawer-toggle"
        aria-label={
          lang === 'zh'
            ? collapsed
              ? '展开左侧控制台'
              : '收起左侧控制台'
            : collapsed
              ? 'Expand control panel'
              : 'Collapse control panel'
        }
      >
        {collapsed ? <ChevronRight size={16} strokeWidth={2} /> : <ChevronLeft size={16} strokeWidth={2} />}
      </button>

      <div className="drawer-panel drafting-glass">
        {/* Mobile Bottom Sheet Handle */}
        <button
          type="button"
          className="drawer-mobile-handle"
          onClick={onToggleCollapsed}
          data-testid="mobile-sheet-toggle"
          aria-label={lang === 'zh' ? '展开或收起路线面板' : 'Toggle route drawer'}
        >
          <span className="mobile-handle-bar" aria-hidden="true" />
          <span style={{ fontSize: 12.5, fontWeight: 650, color: 'var(--ink-primary)' }}>
            {comparison
              ? lang === 'zh'
                ? `${isSunlit ? '受光' : '阴影'} ${primaryPct}% / 喧嚣 ${crowdScore} / ${walkMin.toFixed(1)}分`
                : `${isSunlit ? 'Sunlit' : 'Shade'} ${primaryPct}% / Crowd ${crowdScore} / ${walkMin.toFixed(1)}m`
              : lang === 'zh'
                ? '光影穿巷路线'
                : 'ShadeWalk Route'}
          </span>
          {collapsed ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>

        <div className="drawer-scroll">
          {/* 1. Mode Segmented Control */}
          <div className="drawer-section">
            <div
              className={`mode-segment ${isSunlit ? 'is-sunlit' : 'is-shade'}`}
              role="tablist"
              aria-label={lang === 'zh' ? '光影模式' : 'Lighting mode'}
            >
              <div className="mode-segment-thumb" aria-hidden="true" />
              <button
                type="button"
                role="tab"
                aria-selected={!isSunlit}
                className={`mode-segment-btn ${!isSunlit ? 'is-active-shade' : ''}`}
                onClick={() => onChangeMode('shade')}
                data-testid="mode-shade"
              >
                <Umbrella size={13.5} strokeWidth={2} />
                <span>{lang === 'zh' ? '夏日避晒 Shade' : 'Shade Mode'}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={isSunlit}
                className={`mode-segment-btn ${isSunlit ? 'is-active-sunlit' : ''}`}
                onClick={() => onChangeMode('sunlit')}
                data-testid="mode-sunlit"
              >
                <Sun size={13.5} strokeWidth={2} />
                <span>{lang === 'zh' ? '冬日追光 Sunlit' : 'Sunlit Mode'}</span>
              </button>
            </div>
          </div>

          {/* 2. Corridor Selector */}
          <div className="drawer-section">
            <div className="corridor-endpoints">
              <div className="endpoint-box" title={originName}>
                <span className="pin-badge pin-badge-a">A</span>
                <span className="endpoint-name" data-testid="origin-label">
                  {originName}
                </span>
              </div>

              <button
                type="button"
                className="swap-btn tactile-btn"
                onClick={onSwapEndpoints}
                data-testid="swap-endpoints"
                aria-label={lang === 'zh' ? '互换起终点' : 'Swap origin and destination'}
                title={lang === 'zh' ? '互换起终点' : 'Swap A and B'}
              >
                <ArrowLeftRight size={13} strokeWidth={1.9} />
              </button>

              <div className="endpoint-box" title={destName}>
                <span className="pin-badge pin-badge-b">B</span>
                <span className="endpoint-name" data-testid="dest-label">
                  {destName}
                </span>
              </div>
            </div>

            <div className="corridor-presets">
              {corridorPresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={`preset-tab tactile-btn ${activePresetId === preset.id ? 'is-active' : ''}`}
                  onClick={() => onSelectPreset(preset)}
                  data-testid={`preset-${preset.id}`}
                  title={lang === 'zh' ? preset.labelZh : preset.labelEn}
                >
                  {formatPresetTabLabel(preset, lang)}
                </button>
              ))}
            </div>

            <div className="corridor-hint">
              {lang === 'zh'
                ? '地图点击或拖拽 A/B 改起终点'
                : 'Click map or drag A/B pins to set endpoints'}
            </div>
          </div>

          {/* 3. AI Intent Command Bar + Weight Fine-Tune */}
          <div className="drawer-section">
            <form className="intent-form" onSubmit={handleFormSubmit}>
              <input
                ref={promptInputRef}
                type="text"
                className="intent-input"
                value={promptText}
                onChange={(e) => setPromptText(e.target.value)}
                placeholder={
                  lang === 'zh'
                    ? '输入漫游偏好，如“带父母避晒去福州路书店”'
                    : 'Describe walk, e.g. "shaded walk for parents to Fuzhou Rd"'
                }
                aria-label={lang === 'zh' ? '自然语言漫游意图输入' : 'Natural language walking intent'}
                data-testid="intent-input"
              />
              <span className="intent-kbd" aria-hidden="true">
                ⌘K
              </span>
              <button
                type="submit"
                className="intent-submit tactile-btn"
                disabled={aiLoading || !promptText.trim()}
                data-testid="intent-submit"
              >
                {aiLoading ? (
                  <Loader2 size={13} className="spin" />
                ) : (
                  <Sparkles size={12.5} strokeWidth={2} />
                )}
                <span>{lang === 'zh' ? '编译' : 'Apply'}</span>
              </button>
            </form>

            <div className="mood-chips-row">
              {moodChips.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  className="mood-chip tactile-btn"
                  onClick={() => handleChipClick(chip)}
                  data-testid={`mood-${chip.id}`}
                >
                  {lang === 'zh' ? chip.labelZh : chip.labelEn}
                </button>
              ))}
            </div>

            <div className="ai-status-row">
              <span className="engine-badge tabular-nums" data-testid="ai-engine-badge">
                <span className={`engine-dot ${isOfflineEngine ? 'is-offline' : ''}`} aria-hidden="true" />
                {engineLabel}
              </span>
              <button
                type="button"
                className="weights-toggle-btn tactile-btn"
                onClick={() => setWeightsOpen((prev) => !prev)}
                aria-expanded={weightsOpen}
                data-testid="weights-toggle"
              >
                <SlidersHorizontal size={12} strokeWidth={1.9} />
                <span>{lang === 'zh' ? '权重微调' : 'Weights'}</span>
              </button>
            </div>

            {aiResponse ? (
              <div
                className={`ai-summary-note ${isSunlit ? 'is-sunlit' : ''}`}
                data-testid="ai-summary-note"
              >
                {lang === 'zh' ? aiResponse.summaryZh : aiResponse.summaryEn}
              </div>
            ) : null}

            {weightsOpen ? (
              <div className="weights-panel" data-testid="weights-panel">
                <label className="weight-row">
                  <span className="weight-label">
                    {lang === 'zh' ? '光影权重' : 'Light Weight'}
                  </span>
                  <input
                    type="range"
                    className={`weight-slider ${isSunlit ? 'is-sunlit' : ''}`}
                    min={0.2}
                    max={3.5}
                    step={0.1}
                    value={weights.light}
                    onChange={(e) =>
                      onChangeWeights({ ...weights, light: Number(e.target.value) })
                    }
                  />
                  <span className="weight-val tabular-nums">{weights.light.toFixed(1)}</span>
                </label>

                <label className="weight-row">
                  <span className="weight-label">
                    {lang === 'zh' ? '避挤权重' : 'Anti-Crowd'}
                  </span>
                  <input
                    type="range"
                    className={`weight-slider ${isSunlit ? 'is-sunlit' : ''}`}
                    min={0}
                    max={3.5}
                    step={0.1}
                    value={weights.crowd}
                    onChange={(e) =>
                      onChangeWeights({ ...weights, crowd: Number(e.target.value) })
                    }
                  />
                  <span className="weight-val tabular-nums">{weights.crowd.toFixed(1)}</span>
                </label>

                <label className="weight-row">
                  <span className="weight-label">
                    {lang === 'zh' ? '老巷偏好' : 'Lane Charm'}
                  </span>
                  <input
                    type="range"
                    className={`weight-slider ${isSunlit ? 'is-sunlit' : ''}`}
                    min={0}
                    max={1.8}
                    step={0.1}
                    value={weights.charm}
                    onChange={(e) =>
                      onChangeWeights({ ...weights, charm: Number(e.target.value) })
                    }
                  />
                  <span className="weight-val tabular-nums">{weights.charm.toFixed(1)}</span>
                </label>

                <label className="weight-row">
                  <span className="weight-label">
                    {lang === 'zh' ? '最大绕行' : 'Max Detour'}
                  </span>
                  <input
                    type="range"
                    className={`weight-slider ${isSunlit ? 'is-sunlit' : ''}`}
                    min={10}
                    max={45}
                    step={1}
                    value={weights.maxDetourPct}
                    onChange={(e) =>
                      onChangeWeights({ ...weights, maxDetourPct: Number(e.target.value) })
                    }
                  />
                  <span className="weight-val tabular-nums">{weights.maxDetourPct}%</span>
                </label>

                <div className="weights-footer">
                  <button
                    type="button"
                    className="weights-reset-btn tactile-btn"
                    onClick={onResetWeights}
                  >
                    <RotateCcw size={11} style={{ verticalAlign: '-1px', marginRight: 3 }} />
                    {lang === 'zh' ? '恢复默认权重' : 'Reset defaults'}
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          {/* 4. Quantitative Diff Scoreboard */}
          <div className="drawer-section" data-testid="scoreboard">
            <div className="metrics-strip">
              <div className="metric-cell">
                <span className="metric-label">
                  {isSunlit
                    ? lang === 'zh'
                      ? '受光覆盖'
                      : 'Sunlit'
                    : lang === 'zh'
                      ? '阴影覆盖'
                      : 'Shade'}
                </span>
                <div className="metric-value-row">
                  <SmoothInt value={primaryPct} suffix="%" />
                </div>
                <span
                  className={`metric-delta tabular-nums ${
                    primaryDelta >= 0
                      ? isSunlit
                        ? 'is-positive-sunlit'
                        : 'is-positive-shade'
                      : 'is-warn'
                  }`}
                  data-testid="metric-light-delta"
                >
                  {primaryDelta >= 0 ? `+${primaryDelta}%` : `${primaryDelta}%`}{' '}
                  {lang === 'zh' ? '对比主路' : 'vs main'}
                </span>
              </div>

              <div className="metric-cell">
                <span className="metric-label">
                  {lang === 'zh' ? '喧嚣先验' : 'Crowd Prior'}
                </span>
                <div className="metric-value-row">
                  <SmoothInt value={crowdScore} />
                </div>
                <span
                  className={`metric-delta tabular-nums ${
                    crowdReduction > 0 ? 'is-positive-shade' : 'is-neutral'
                  }`}
                  data-testid="metric-crowd-delta"
                >
                  {crowdReduction > 0
                    ? lang === 'zh'
                      ? `-${crowdReduction}% 更安静`
                      : `-${crowdReduction}% calmer`
                    : lang === 'zh'
                      ? '与主路接近'
                      : 'similar'}
                </span>
              </div>

              <div className="metric-cell">
                <span className="metric-label">
                  {lang === 'zh' ? '预计步行' : 'Walk Time'}
                </span>
                <div className="metric-value-row tabular-nums">
                  <span className="metric-value">{walkMin.toFixed(1)}</span>
                  <span className="metric-unit">{lang === 'zh' ? '分' : 'min'}</span>
                </div>
                <span className="metric-delta is-neutral tabular-nums" data-testid="metric-detour">
                  {detourMin > 0.1
                    ? lang === 'zh'
                      ? `多走 +${detourMin.toFixed(1)}分`
                      : `+${detourMin.toFixed(1)}m detour`
                    : lang === 'zh'
                      ? '近乎无绕行'
                      : 'direct'}
                </span>
              </div>
            </div>

            {comparison ? (
              <>
                <div className="compare-summary-bar tabular-nums" data-testid="compare-summary-bar">
                  <div className="compare-headline">
                    {detourMin > 0.1
                      ? lang === 'zh'
                        ? `多走 +${detourMin.toFixed(1)}分 换 ${primaryDelta >= 0 ? `+${primaryDelta}%` : `${primaryDelta}%`}${isSunlit ? '受光' : '阴影'}${crowdReduction > 0 ? ` · 喧嚣 -${crowdReduction}%` : ''}`
                        : `+${detourMin.toFixed(1)}m walk → ${primaryDelta >= 0 ? `+${primaryDelta}%` : `${primaryDelta}%`} ${isSunlit ? 'sun' : 'shade'}${crowdReduction > 0 ? ` · -${crowdReduction}% crowd` : ''}`
                      : lang === 'zh'
                        ? `零绕行 换 ${primaryDelta >= 0 ? `+${primaryDelta}%` : `${primaryDelta}%`}${isSunlit ? '受光' : '阴影'}${crowdReduction > 0 ? ` · 喧嚣 -${crowdReduction}%` : ''}`
                        : `Direct → ${primaryDelta >= 0 ? `+${primaryDelta}%` : `${primaryDelta}%`} ${isSunlit ? 'sun' : 'shade'}${crowdReduction > 0 ? ` · -${crowdReduction}% crowd` : ''}`}
                  </div>
                  <div className="compare-row">
                    <span className="compare-side is-base">
                      {lang === 'zh' ? '常规主路' : 'Main'}{' '}
                      <strong>
                        {Math.round(
                          (isSunlit
                            ? comparison.baseline.sunlitRatio
                            : comparison.baseline.shadowRatio) * 100
                        )}
                        %
                      </strong>
                      {' · '}
                      {lang === 'zh' ? '喧嚣' : 'Crowd'} {Math.round(comparison.baseline.crowdScore)}
                    </span>
                    <span className="compare-arrow" aria-hidden="true">
                      →
                    </span>
                    <span className={`compare-side ${isSunlit ? 'is-sunlit' : 'is-shade'}`}>
                      {lang === 'zh' ? '穿巷推荐' : 'Lane'} <strong>{primaryPct}%</strong>
                      {' · '}
                      {lang === 'zh' ? '喧嚣' : 'Crowd'} {crowdScore}
                    </span>
                  </div>
                </div>

                {comparison.limitedGainWarning && comparison.limitedGainNoteZh ? (
                  <div className="limited-gain-note" data-testid="limited-gain-note">
                    {lang === 'zh' ? comparison.limitedGainNoteZh : comparison.limitedGainNoteEn}
                  </div>
                ) : null}

                <div className="sidewalk-pill-row">
                  <span
                    className={`sidewalk-pill ${isSunlit ? 'is-sunlit' : ''}`}
                    data-testid="sidewalk-advice"
                  >
                    <Compass size={12.5} strokeWidth={2} />
                    <span>
                      {lang === 'zh'
                        ? comparison.recommended.sidewalkAdviceZh
                        : comparison.recommended.sidewalkAdviceEn}
                    </span>
                  </span>

                  <span className="route-legend-inline">
                    <span className="legend-item">
                      <span className={`legend-line-rec ${isSunlit ? 'is-sunlit' : ''}`} />
                      {lang === 'zh' ? '推荐线' : 'Lane'}
                    </span>
                    <span className="legend-item">
                      <span className="legend-line-base" />
                      {lang === 'zh' ? '常规主路' : 'Baseline'}
                    </span>
                  </span>
                </div>

                <div className="narrative-box" data-testid="route-narrative">
                  {lang === 'zh' ? comparison.narrativeZh : comparison.narrativeEn}
                </div>

                {onGenerateRouteBrief ? (
                  <div className="live-brief-wrap">
                    <button
                      type="button"
                      className="live-brief-btn tactile-btn"
                      onClick={onGenerateRouteBrief}
                      disabled={routeBriefLoading}
                      data-testid="generate-live-guide"
                    >
                      {routeBriefLoading ? (
                        <Loader2 size={12} className="spin" />
                      ) : (
                        <Sparkles size={12} strokeWidth={2} />
                      )}
                      <span>
                        {lang === 'zh'
                          ? routeBrief
                            ? '重新生成 AI 实时双语导览'
                            : 'AI 生成沿途实时双语导览'
                          : routeBrief
                            ? 'Refresh Live AI Walk Guide'
                            : 'Generate Live Bilingual Guide'}
                      </span>
                      {liveWeather?.live ? (
                        <span className="live-brief-meta">
                          {liveWeather.tempC}°C · {liveWeather.conditionZh}
                        </span>
                      ) : null}
                    </button>

                    {routeBrief ? (
                      <div className="live-brief-card" data-testid="live-brief-card">
                        <div className="live-brief-head">
                          <span>{lang === 'zh' ? '沿途实况双语导览' : 'Curated Live Walk Brief'}</span>
                          <span className="tabular-nums">
                            {routeBrief.modelName || routeBrief.engine} · {routeBrief.latencyMs}ms
                          </span>
                        </div>
                        <p className="live-brief-zh">
                          {lang === 'zh' ? routeBrief.guideZh : routeBrief.guideEn}
                        </p>
                        <p className="live-brief-en">
                          {lang === 'zh' ? routeBrief.guideEn : routeBrief.guideZh}
                        </p>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </>
            ) : null}
          </div>

          {/* 5. Route-Bound Bilingual Micro-Story Cards & Live AMap Independent Shops */}
          <div className="drawer-section" data-testid="story-cards-section">
            <div className="stories-header">
              <div className="stories-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={storyTab === 'heritage'}
                  className={`stories-tab-btn ${storyTab === 'heritage' ? 'is-active' : ''}`}
                  onClick={() => setStoryTab('heritage')}
                  data-testid="tab-heritage-stories"
                >
                  <span>{lang === 'zh' ? '百年微故事' : 'Heritage Gems'}</span>
                  <span className="stories-count tabular-nums">
                    {comparison ? comparison.matchedPois.length : 0}
                  </span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={storyTab === 'shops'}
                  className={`stories-tab-btn ${storyTab === 'shops' ? 'is-active' : ''}`}
                  onClick={() => setStoryTab('shops')}
                  data-testid="tab-live-shops"
                >
                  <Coffee size={11.5} strokeWidth={2} />
                  <span>{lang === 'zh' ? '实况小店' : 'Live Shops'}</span>
                  <span className="stories-count tabular-nums">{liveShops.length}</span>
                </button>
              </div>
            </div>

            {storyTab === 'shops' ? (
              <div className="stories-list" data-testid="live-shops-list">
                {liveShopsLoading && liveShops.length === 0 ? (
                  <div className="stories-empty">
                    {lang === 'zh'
                      ? '正在通过高德 v5 检索沿线独立咖啡与书店…'
                      : 'Fetching live open cafes & bookshops via AMap v5…'}
                  </div>
                ) : liveShops.length > 0 ? (
                  <>
                    <div className="shops-source-note">
                      {lang === 'zh'
                        ? '高德实时在营检索（已自动 GCJ-02→WGS84 对齐，独立小店优先）'
                        : 'Live AMap v5 open-shop feed (GCJ-02→WGS84 aligned, indie spots first)'}
                    </div>
                    {liveShops.map((shop) => (
                      <article key={shop.id} className="story-item shop-card" data-testid={`live-shop-${shop.id}`}>
                        <div className="shop-card-top">
                          <button
                            type="button"
                            className="shop-focus-btn"
                            onClick={() => onFocusLiveShop?.(shop)}
                          >
                            <div className="shop-title-row">
                              <span className="story-title">{shop.name}</span>
                              {shop.isIndependent ? (
                                <span className="shop-indie-tag">
                                  {lang === 'zh' ? '独立小店' : 'Indie'}
                                </span>
                              ) : null}
                            </div>
                            <div className="shop-meta-row tabular-nums">
                              {shop.opentimeToday ? (
                                <span className="shop-meta-item">
                                  <Clock size={10.5} />
                                  {shop.opentimeToday}
                                </span>
                              ) : null}
                              {shop.rating ? <span>★ {shop.rating}</span> : null}
                              {shop.cost ? <span>¥{shop.cost}</span> : null}
                              <span>{shop.distanceM}m</span>
                            </div>
                            <div className="shop-addr">{shop.address}</div>
                          </button>
                          <button
                            type="button"
                            className="shop-route-btn tactile-btn"
                            onClick={() => onSetLiveShopAsDest?.(shop)}
                            data-testid="set-shop-dest-btn"
                            title={lang === 'zh' ? '设为穿巷终点 B' : 'Route to this shop'}
                          >
                            <MapPin size={11.5} />
                            <span>{lang === 'zh' ? '去这里' : 'Go'}</span>
                          </button>
                        </div>
                      </article>
                    ))}
                  </>
                ) : (
                  <div className="stories-empty">
                    {lang === 'zh'
                      ? '离线模式或未配置高德 Key，可切回「百年微故事」离线探索。'
                      : 'Offline mode or AMap key not configured. Switch back to Heritage Gems.'}
                  </div>
                )}
              </div>
            ) : comparison && comparison.matchedPois.length > 0 ? (
              <div className="stories-list">
                {comparison.matchedPois.map((poi) => {
                  const isOpen = expandedPoiId === poi.id;
                  return (
                    <article
                      key={poi.id}
                      className={`story-item ${isOpen ? 'is-selected' : ''}`}
                      data-testid={`story-card-${poi.id}`}
                    >
                      <button
                        type="button"
                        className="story-trigger"
                        onClick={() => handlePoiCardClick(poi)}
                        aria-expanded={isOpen}
                        data-testid="poi-story-card"
                      >
                        <div className="story-head-main">
                          <span className="story-title editorial-serif">
                            {lang === 'zh' ? poi.nameZh : poi.nameEn}
                          </span>
                          <span className="story-meta tabular-nums">
                            <span>{lang === 'zh' ? poi.streetZh : poi.streetEn}</span>
                            {poi.yearBuilt ? <span>{poi.yearBuilt}</span> : null}
                          </span>
                        </div>
                        <span className="story-dist-tag tabular-nums">
                          {Math.round(poi.distanceM)}m
                        </span>
                      </button>

                      {isOpen ? (
                        <div className="story-body">
                          <p className="story-copy">
                            {lang === 'zh' ? poi.storyZh : poi.storyEn}
                          </p>
                          <p className="story-alt-copy">
                            {lang === 'zh' ? poi.storyEn : poi.storyZh}
                          </p>
                          <div className="story-callout">
                            <Eye size={13} strokeWidth={1.9} style={{ flexShrink: 0, marginTop: 2 }} />
                            <div>
                              <span className="story-callout-label">
                                {lang === 'zh' ? '抬头视角' : 'Viewpoint'}
                              </span>
                              {lang === 'zh' ? poi.viewpointZh : poi.viewpointEn}
                            </div>
                          </div>
                          <div className="story-callout">
                            <Globe size={13} strokeWidth={1.9} style={{ flexShrink: 0, marginTop: 2 }} />
                            <div>
                              <span className="story-callout-label">
                                {lang === 'zh' ? '入境微贴士' : 'Visitor Tip'}
                              </span>
                              {lang === 'zh' ? poi.inboundTipZh : poi.inboundTipEn}
                            </div>
                          </div>
                        </div>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="stories-empty">
                {lang === 'zh'
                  ? '当前短途路段暂无匹配彩蛋，试着延长起终点或拖动日晷看路线绕入老巷。'
                  : 'No hidden gems within 65 m of this short stretch. Try dragging A/B further apart or scrubbing the sundial.'}
              </div>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
});
