import React, { useCallback, useState } from 'react';
import {
  ArrowLeftRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Coffee,
  Compass,
  Flame,
  Headphones,
  Loader2,
  MapPin,
  Play,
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
import { getHeritageMedia } from '../engine/heritageMedia';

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
  walkActive?: boolean;
  voicePoiId?: string | null;
  promptInputRef?: React.RefObject<HTMLInputElement>;
  onToggleCollapsed: () => void;
  onChangeMode: (mode: WalkMode) => void;
  onSwapEndpoints: () => void;
  onSelectPreset: (preset: CorridorPreset) => void;
  onSubmitIntent: (prompt: string) => void;
  onChangeWeights: (next: RouteWeights) => void;
  onResetWeights: () => void;
  onSelectPoi: (poi: CuratedPoi) => void;
  onStartAlleyWalk?: (startOnMainStrip?: boolean) => void;
  onPlayPoiVoice?: (poi: CuratedPoi) => void;
  onGenerateRouteBrief?: () => void;
  onFocusLiveShop?: (shop: LiveAmapShop) => void;
  onSetLiveShopAsDest?: (shop: LiveAmapShop) => void;
}

const COMPACT_PRESET_LABELS: Record<string, { zh: string; en: string }> = {
  'yuyuan-edge-to-qingxin': { zh: '九间楼→清心堂', en: 'Qiaojia→Church' },
  'xiaonanmen-to-xiaotaoyuan': { zh: '警钟楼→小桃园', en: 'Tower→Mosque' },
  'laoximen-to-shuyinlou': { zh: '文庙→书隐楼', en: 'Wenmiao→Library' },
};

function formatPresetTabLabel(preset: CorridorPreset, lang: Lang): string {
  const compact = COMPACT_PRESET_LABELS[preset.id];
  if (compact) return lang === 'zh' ? compact.zh : compact.en;
  return lang === 'zh' ? preset.labelZh : preset.labelEn;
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
  walkActive = false,
  voicePoiId = null,
  promptInputRef,
  onToggleCollapsed,
  onChangeMode,
  onSwapEndpoints,
  onSelectPreset,
  onSubmitIntent,
  onChangeWeights,
  onResetWeights,
  onSelectPoi,
  onStartAlleyWalk,
  onPlayPoiVoice,
  onGenerateRouteBrief,
  onFocusLiveShop,
  onSetLiveShopAsDest,
}: ControlDrawerProps) {
  const [promptText, setPromptText] = useState('');
  const [weightsOpen, setWeightsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'gallery' | 'shops' | 'ai'>('gallery');

  const isSunlit = mode === 'sunlit';

  const handleFormSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const trimmed = promptText.trim();
      if (!trimmed || aiLoading) return;
      onSubmitIntent(trimmed);
    },
    [aiLoading, onSubmitIntent, promptText],
  );

  const handleChipClick = useCallback(
    (chip: MoodChipItem) => {
      const nextPrompt = lang === 'zh' ? chip.promptZh : chip.promptEn;
      setPromptText(nextPrompt);
      onSubmitIntent(nextPrompt);
    },
    [lang, onSubmitIntent],
  );

  const primaryPct = comparison
    ? isSunlit
      ? Math.round(comparison.recommended.sunlitRatio * 100)
      : Math.round(comparison.recommended.shadowRatio * 100)
    : 0;
  const basePct = comparison
    ? isSunlit
      ? Math.round(comparison.baseline.sunlitRatio * 100)
      : Math.round(comparison.baseline.shadowRatio * 100)
    : 0;
  const crowdReduction = comparison ? Math.round(comparison.crowdReductionPct) : 0;
  const walkMin = comparison ? comparison.recommended.walkMinutes : 0;
  const detourMin = comparison ? comparison.detourMinutes : 0;

  const heroPoi = comparison?.matchedPois?.[0] ?? null;
  const heroMedia = getHeritageMedia(heroPoi?.id ?? 'xuguangqi_jiujianlou');

  // Natural conversational shuorenhua headline (zero robotic GIS metrics)
  const humanHeadline = comparison
    ? lang === 'zh'
      ? detourMin > 0.3
        ? `多走 ${detourMin.toFixed(1)} 分钟，${primaryPct}% 走在${isSunlit ? '暖阳迎光处' : '高楼阴凉里'}${crowdReduction >= 15 ? `，少挤 ${crowdReduction}% 人流` : ''}`
        : `几乎不绕路，${primaryPct}% 走在${isSunlit ? '暖阳迎光处' : '高楼阴凉里'}${crowdReduction >= 15 ? `，人流少 ${crowdReduction}%` : ''}`
      : detourMin > 0.3
        ? `+${detourMin.toFixed(1)} min extra for ${primaryPct}% ${isSunlit ? 'warm sunlight' : 'cool shade'}${crowdReduction >= 15 ? ` & ${crowdReduction}% calmer lanes` : ''}`
        : `Direct stroll with ${primaryPct}% ${isSunlit ? 'direct sunlight' : 'canyon shade'}${crowdReduction >= 15 ? ` & ${crowdReduction}% calmer lanes` : ''}`
    : lang === 'zh'
      ? '正在读取上海历史街区光影…'
      : 'Mapping Shanghai heritage shadows…';

  const engineLabel = aiResponse
    ? aiResponse.engine === 'live-llm'
      ? `${aiResponse.modelName || 'LLM'} (${aiResponse.latencyMs}ms)`
      : lang === 'zh'
        ? `本地离线引擎 (${aiResponse.latencyMs}ms)`
        : `Offline Engine (${aiResponse.latencyMs}ms)`
    : liveLlmConfigured
      ? lang === 'zh'
        ? 'AI 实时编译就绪'
        : 'Live AI Ready'
      : lang === 'zh'
        ? '离线语义引擎就绪'
        : 'Offline Ready';

  return (
    <aside
      className={`drawer-wrapper ${collapsed || walkActive ? 'is-collapsed' : ''}`}
      aria-label={lang === 'zh' ? '上海穿巷漫游手账' : 'ShadeWalk travel companion'}
      data-testid="control-drawer"
    >
      {/* Desktop Edge Collapse Tab */}
      <button
        type="button"
        className="drawer-edge-toggle archival-card tactile-btn"
        onClick={onToggleCollapsed}
        data-testid="drawer-toggle"
        aria-label={
          lang === 'zh'
            ? collapsed
              ? '展开漫游手账'
              : '收起漫游手账'
            : collapsed
              ? 'Expand walk guide'
              : 'Collapse walk guide'
        }
      >
        {collapsed ? <ChevronRight size={16} strokeWidth={2} /> : <ChevronLeft size={16} strokeWidth={2} />}
      </button>

      <div className="drawer-panel archival-card">
        {/* Mobile Bottom Sheet Handle */}
        <button
          type="button"
          className="drawer-mobile-handle"
          onClick={onToggleCollapsed}
          data-testid="mobile-sheet-toggle"
          aria-label={lang === 'zh' ? '展开或收起路线手账' : 'Toggle walk guide'}
        >
          <span className="mobile-handle-bar" aria-hidden="true" />
          <span className="mobile-handle-summary tabular-nums">
            {comparison
              ? lang === 'zh'
                ? `${isSunlit ? '暖阳' : '凉荫'} ${primaryPct}% · ${walkMin.toFixed(0)} 分钟`
                : `${isSunlit ? 'Sunlit' : 'Shaded'} ${primaryPct}% · ${walkMin.toFixed(0)} min`
              : lang === 'zh'
                ? '弄影漫游手账'
                : 'ShadeWalk Guide'}
          </span>
          {collapsed ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>

        <div className="drawer-scroll">
          {/* 1. Editorial Watercolor Hero Header */}
          <div className="drawer-hero">
            <img
              src={heroMedia.artUrl}
              alt={heroPoi ? (lang === 'zh' ? heroPoi.nameZh : heroPoi.nameEn) : 'Shanghai Heritage Lane'}
              className="drawer-hero-img"
            />
            <div className="drawer-hero-scrim" aria-hidden="true" />

            <div className="drawer-hero-top">
              <div
                className={`mode-pill-switch ${isSunlit ? 'is-sunlit' : 'is-shade'}`}
                role="tablist"
                aria-label={lang === 'zh' ? '光影模式' : 'Lighting mode'}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={!isSunlit}
                  className={`mode-pill-btn ${!isSunlit ? 'is-active' : ''}`}
                  onClick={() => onChangeMode('shade')}
                  data-testid="mode-shade"
                >
                  <Umbrella size={12.5} strokeWidth={2} />
                  <span>{lang === 'zh' ? '夏日避晒' : 'Shade'}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={isSunlit}
                  className={`mode-pill-btn ${isSunlit ? 'is-active is-sunlit' : ''}`}
                  onClick={() => onChangeMode('sunlit')}
                  data-testid="mode-sunlit"
                >
                  <Sun size={12.5} strokeWidth={2} />
                  <span>{lang === 'zh' ? '冬日追光' : 'Sunlit'}</span>
                </button>
              </div>
            </div>

            <div className="drawer-hero-caption">
              <span className="drawer-hero-kicker">
                {heroPoi
                  ? `${heroPoi.yearBuilt || '1920s'} · ${lang === 'zh' ? heroPoi.streetZh : heroPoi.streetEn}`
                  : lang === 'zh'
                    ? '上海南市老城厢 700 年秘巷'
                    : '700-Year Hidden Old City Shanghai'}
              </span>
              <h2 className="drawer-hero-title">
                {originName} → {destName}
              </h2>
            </div>
          </div>

          {/* 2. Quick Curated Walk Switcher + Human Value Headline + Playable CTAs */}
          <div className="drawer-section">
            <div className="walk-preset-row">
              {corridorPresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={`walk-preset-chip tactile-btn ${activePresetId === preset.id ? 'is-active' : ''}`}
                  onClick={() => onSelectPreset(preset)}
                  data-testid={`preset-${preset.id}`}
                >
                  {formatPresetTabLabel(preset, lang)}
                </button>
              ))}
            </div>

            <p className="human-headline" data-testid="scoreboard">
              {humanHeadline}
            </p>

            {comparison ? (
              <div className="human-subline tabular-nums">
                <span className="human-sub-badge">
                  <Compass size={12} strokeWidth={2} />
                  {lang === 'zh'
                    ? comparison.recommended.sidewalkAdviceZh
                    : comparison.recommended.sidewalkAdviceEn}
                </span>
                <span className="human-compare-micro">
                  {lang === 'zh'
                    ? `常规主路仅 ${basePct}% · 全程 ${walkMin.toFixed(1)} 分`
                    : `Main road ${basePct}% · ${walkMin.toFixed(1)} min`}
                </span>
              </div>
            ) : null}

            {comparison?.limitedGainWarning && comparison.limitedGainNoteZh ? (
              <div className="limited-gain-note" data-testid="limited-gain-note">
                {lang === 'zh' ? comparison.limitedGainNoteZh : comparison.limitedGainNoteEn}
              </div>
            ) : null}

            {/* PRIMARY PLAYABLE HOOK: Launch Street-Level Acoustic Alley Walk */}
            <div className="walk-cta-stack">
              <button
                type="button"
                className={`walk-primary-cta tactile-btn ${isSunlit ? 'is-sunlit' : ''}`}
                onClick={() => onStartAlleyWalk?.(false)}
                disabled={!comparison}
                data-testid="start-alley-walk"
              >
                <Play size={15} fill="currentColor" />
                <span>
                  {lang === 'zh' ? '走进这条巷子（有声穿巷漫游）' : 'Walk This Lane (Audio Guided)'}
                </span>
              </button>

              <button
                type="button"
                className="walk-contrast-cta tactile-btn"
                onClick={() => onStartAlleyWalk?.(true)}
                disabled={!comparison}
                data-testid="toggle-contrast-walk"
              >
                <Flame size={14} strokeWidth={2} />
                <span>
                  {lang === 'zh' ? '先试试暴晒吵闹主路（声画对比）' : 'Compare With Crowded Main Strip'}
                </span>
              </button>
            </div>
          </div>

          {/* 3. Clean 3-Tab Switcher: Illustrated Stops | Live Open Shops | AI Customizer */}
          <div className="drawer-section drawer-tabs-section" data-testid="story-cards-section">
            <div className="stories-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'gallery'}
                className={`stories-tab-btn ${activeTab === 'gallery' ? 'is-active' : ''}`}
                onClick={() => setActiveTab('gallery')}
                data-testid="tab-heritage-stories"
              >
                <span>{lang === 'zh' ? '沿途画册' : 'Stops'}</span>
                <span className="stories-count tabular-nums">
                  {comparison ? comparison.matchedPois.length : 0}
                </span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'shops'}
                className={`stories-tab-btn ${activeTab === 'shops' ? 'is-active' : ''}`}
                onClick={() => setActiveTab('shops')}
                data-testid="tab-live-shops"
              >
                <Coffee size={11.5} strokeWidth={2} />
                <span>{lang === 'zh' ? '实况小店' : 'Shops'}</span>
                <span className="stories-count tabular-nums">{liveShops.length}</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'ai'}
                className={`stories-tab-btn ${activeTab === 'ai' ? 'is-active' : ''}`}
                onClick={() => setActiveTab('ai')}
                data-testid="tab-ai-custom"
              >
                <Sparkles size={11.5} strokeWidth={2} />
                <span>{lang === 'zh' ? 'AI 定制' : 'AI Plan'}</span>
              </button>
            </div>

            {/* TAB 1: Illustrated Watercolor Corner Stops */}
            {activeTab === 'gallery' ? (
              <div className="gallery-list">
                {comparison && comparison.matchedPois.length > 0 ? (
                  comparison.matchedPois.map((poi, idx) => {
                    const m = getHeritageMedia(poi.id);
                    const isSelected = selectedPoiId === poi.id;
                    const isSpeaking = voicePoiId === poi.id;
                    return (
                      <article
                        key={poi.id}
                        className={`gallery-card ${isSelected ? 'is-selected' : ''}`}
                        data-testid={`story-card-${poi.id}`}
                      >
                        <button
                          type="button"
                          className="gallery-card-main"
                          onClick={() => onSelectPoi(poi)}
                          data-testid="poi-story-card"
                          aria-expanded={isSelected}
                        >
                          <img
                            src={m.artUrl}
                            alt={lang === 'zh' ? poi.nameZh : poi.nameEn}
                            className="gallery-thumb"
                            loading="lazy"
                          />
                          <div className="gallery-copy">
                            <div className="gallery-title-row">
                              <span className="gallery-index tabular-nums">{idx + 1}</span>
                              <span className="gallery-title">
                                {lang === 'zh' ? poi.nameZh : poi.nameEn}
                              </span>
                            </div>
                            <span className="gallery-meta tabular-nums">
                              {lang === 'zh' ? m.vibeTagZh : m.vibeTagEn} · {Math.round(poi.distanceM)}m
                            </span>
                          </div>
                        </button>

                        <button
                          type="button"
                          className={`gallery-audio-btn tactile-btn ${isSpeaking ? 'is-speaking' : ''}`}
                          onClick={() => onPlayPoiVoice?.(poi)}
                          title={lang === 'zh' ? '播放双语语音讲解' : 'Listen to audio story'}
                          aria-label={lang === 'zh' ? '播放语音讲解' : 'Play narration'}
                        >
                          <Headphones size={13.5} strokeWidth={2} />
                        </button>
                      </article>
                    );
                  })
                ) : (
                  <div className="stories-empty">
                    {lang === 'zh'
                      ? '拖动地图 A/B 端点或拖动底部日晷，沿途将自动浮现老建筑画册。'
                      : 'Drag A/B pins or scrub the sundial to reveal illustrated heritage corners.'}
                  </div>
                )}
              </div>
            ) : null}

            {/* TAB 2: Live Open Independent Shops (AMap v5 GCJ-02 -> WGS84) */}
            {activeTab === 'shops' ? (
              <div className="stories-list" data-testid="live-shops-list">
                {liveShopsLoading && liveShops.length === 0 ? (
                  <div className="stories-empty">
                    {lang === 'zh'
                      ? '正在通过高德 v5 检索沿线独立书店与咖啡馆…'
                      : 'Fetching live open cafes & bookshops via AMap v5…'}
                  </div>
                ) : liveShops.length > 0 ? (
                  <>
                    <div className="shops-source-note">
                      {lang === 'zh'
                        ? '高德实时在营检索（已做 WGS84 纠偏，点击直达）'
                        : 'Live AMap v5 open-shop feed (WGS84 aligned)'}
                    </div>
                    {liveShops.map((shop) => (
                      <article key={shop.id} className="shop-card" data-testid={`live-shop-${shop.id}`}>
                        <div className="shop-card-top">
                          <button
                            type="button"
                            className="shop-focus-btn"
                            onClick={() => onFocusLiveShop?.(shop)}
                          >
                            <div className="shop-title-row">
                              <span className="gallery-title">{shop.name}</span>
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
                              {shop.rating ? <span>{shop.rating}分</span> : null}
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
                      ? '离线模式暂不拉取实时商户，可切回「沿途画册」离线漫游。'
                      : 'Offline mode: switch back to Stops for bundled heritage landmarks.'}
                  </div>
                )}
              </div>
            ) : null}

            {/* TAB 3: AI Intent Customizer, Endpoints, Live Guide & Weights */}
            {activeTab === 'ai' ? (
              <div className="ai-tab-stack">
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
                    aria-label={lang === 'zh' ? '互换起终点' : 'Swap A and B'}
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

                <form className="intent-form" onSubmit={handleFormSubmit}>
                  <input
                    ref={promptInputRef}
                    type="text"
                    className="intent-input"
                    value={promptText}
                    onChange={(e) => setPromptText(e.target.value)}
                    placeholder={
                      lang === 'zh'
                        ? '告诉我你想怎么走，如“带父母避晒穿九间楼去警钟楼”'
                        : 'Describe your walk, e.g. "shaded Ming-Qing lanes to Bell Tower"'
                    }
                    data-testid="intent-input"
                  />
                  <button
                    type="submit"
                    className="intent-submit tactile-btn"
                    disabled={aiLoading || !promptText.trim()}
                    data-testid="intent-submit"
                  >
                    {aiLoading ? <Loader2 size={13} className="spin" /> : <Sparkles size={12.5} />}
                    <span>{lang === 'zh' ? '规划' : 'Go'}</span>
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

                {aiResponse ? (
                  <div className="ai-summary-note" data-testid="ai-summary-note">
                    {lang === 'zh' ? aiResponse.summaryZh : aiResponse.summaryEn}
                  </div>
                ) : null}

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
                        {lang === 'zh' ? 'AI 现写一条双语街巷导游词' : 'Write Live Bilingual Guide'}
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
                          <span>{lang === 'zh' ? '实时双语导游词' : 'Live Curated Brief'}</span>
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

                <div className="ai-status-row">
                  <span className="engine-badge tabular-nums" data-testid="ai-engine-badge">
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
                    <span>{lang === 'zh' ? '手动调权' : 'Weights'}</span>
                  </button>
                </div>

                {weightsOpen ? (
                  <div className="weights-panel" data-testid="weights-panel">
                    <label className="weight-row">
                      <span className="weight-label">{lang === 'zh' ? '光影偏好' : 'Light'}</span>
                      <input
                        type="range"
                        className={`weight-slider ${isSunlit ? 'is-sunlit' : ''}`}
                        min={0.2}
                        max={3.5}
                        step={0.1}
                        value={weights.light}
                        onChange={(e) => onChangeWeights({ ...weights, light: Number(e.target.value) })}
                      />
                      <span className="weight-val tabular-nums">{weights.light.toFixed(1)}</span>
                    </label>
                    <label className="weight-row">
                      <span className="weight-label">{lang === 'zh' ? '避开拥挤' : 'Calm'}</span>
                      <input
                        type="range"
                        className={`weight-slider ${isSunlit ? 'is-sunlit' : ''}`}
                        min={0}
                        max={3.5}
                        step={0.1}
                        value={weights.crowd}
                        onChange={(e) => onChangeWeights({ ...weights, crowd: Number(e.target.value) })}
                      />
                      <span className="weight-val tabular-nums">{weights.crowd.toFixed(1)}</span>
                    </label>
                    <label className="weight-row">
                      <span className="weight-label">{lang === 'zh' ? '老巷风貌' : 'Heritage'}</span>
                      <input
                        type="range"
                        className={`weight-slider ${isSunlit ? 'is-sunlit' : ''}`}
                        min={0}
                        max={1.8}
                        step={0.1}
                        value={weights.charm}
                        onChange={(e) => onChangeWeights({ ...weights, charm: Number(e.target.value) })}
                      />
                      <span className="weight-val tabular-nums">{weights.charm.toFixed(1)}</span>
                    </label>
                    <label className="weight-row">
                      <span className="weight-label">{lang === 'zh' ? '绕行上限' : 'Detour'}</span>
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
                        {lang === 'zh' ? '恢复默认' : 'Reset'}
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </aside>
  );
});
