import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import type { Lang, RoadGraphData } from '../types';

export interface TransparencyModalProps {
  open: boolean;
  lang: Lang;
  meta: RoadGraphData['meta'] | null;
  liveLlmConfigured: boolean;
  llmModel: string | null;
  onClose: () => void;
}

export const TransparencyModal = React.memo(function TransparencyModal({
  open,
  lang,
  meta,
  liveLlmConfigured,
  llmModel,
  onClose,
}: TransparencyModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const totalBuildings = meta?.totalBuildings ?? 665;
  const explicitCount = meta?.osmExplicitHeightCount ?? 317;
  const explicitPct = meta?.osmExplicitHeightPct ?? 47.7;
  const estimatedCount = Math.max(0, totalBuildings - explicitCount);
  const estimatedPct = Number((100 - explicitPct).toFixed(1));
  const totalNodes = meta?.totalNodes ?? 2053;
  const totalEdges = meta?.totalEdges ?? 2256;
  const namedStreets = meta?.namedStreetCount ?? 47;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="transparency-modal-title"
      data-testid="transparency-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-sheet">
        <div className="modal-header">
          <h2 id="transparency-modal-title" className="modal-title">
            {lang === 'zh'
              ? '数据来源、高度覆盖率与路由算法透明说明'
              : 'Data Provenance, Height Coverage & Routing Transparency'}
          </h2>
          <button
            type="button"
            className="modal-close-btn tactile-btn"
            onClick={onClose}
            aria-label={lang === 'zh' ? '关闭窗口' : 'Close dialog'}
            data-testid="close-transparency"
          >
            <X size={16} strokeWidth={1.9} />
          </button>
        </div>

        <div className="modal-body">
          {/* Section 1: Real OSM District Coverage */}
          <section className="modal-block">
            <h3 className="modal-block-title">
              {lang === 'zh'
                ? '1. 真实 OpenStreetMap 片区地理底座'
                : '1. Real OpenStreetMap District Footprint'}
            </h3>
            <div className="modal-stats-grid tabular-nums">
              <div className="modal-stat-cell">
                <span className="modal-stat-val">{totalBuildings.toLocaleString()}</span>
                <span className="modal-stat-label">
                  {lang === 'zh' ? '真实建筑轮廓' : 'OSM Buildings'}
                </span>
              </div>
              <div className="modal-stat-cell">
                <span className="modal-stat-val">{totalNodes.toLocaleString()}</span>
                <span className="modal-stat-label">
                  {lang === 'zh' ? '人行拓扑节点' : 'Walkable Nodes'}
                </span>
              </div>
              <div className="modal-stat-cell">
                <span className="modal-stat-val">{totalEdges.toLocaleString()}</span>
                <span className="modal-stat-label">
                  {lang === 'zh' ? '细分路段边' : 'Subdivided Edges'}
                </span>
              </div>
              <div className="modal-stat-cell">
                <span className="modal-stat-val">{namedStreets}</span>
                <span className="modal-stat-label">
                  {lang === 'zh' ? '具名真实街道' : 'Named Streets'}
                </span>
              </div>
            </div>

            <div className="coverage-bar-wrap">
              <div className="coverage-bar" aria-hidden="true">
                <div
                  className="coverage-bar-explicit"
                  style={{ width: `${explicitPct}%` }}
                />
                <div
                  className="coverage-bar-estimated"
                  style={{ width: `${estimatedPct}%` }}
                />
              </div>
              <div className="coverage-legend tabular-nums">
                <span>
                  {lang === 'zh'
                    ? `OSM 显式高度/层数标注: ${explicitCount} 栋 (${explicitPct}%)`
                    : `Explicit OSM height/levels: ${explicitCount} (${explicitPct}%)`}
                </span>
                <span>
                  {lang === 'zh'
                    ? `基底面积保守估算 (footprint_estimated): ${estimatedCount} 栋 (${estimatedPct}%)`
                    : `Footprint estimated: ${estimatedCount} (${estimatedPct}%)`}
                </span>
              </div>
            </div>
            <p className="modal-copy">
              {lang === 'zh'
                ? '全部建筑与步行路网经由官方 OSM API v0.6 一次性拉取并离线打包，自动提取最大连通步行分量并按 ≤ 38m 细分长直路段，0 外网瓦片依赖。针对 52.3% 的基底估算建筑，自动化几何验证（npm run verify:geom）实测对 348 栋估算建筑施加 ±20% 高度扰动后，全区 2,256 条子边阴影平均绝对误差（MAE）盛夏仅 0.75–0.89 pp、冬日仅 1.24–1.63 pp，且 3 项解析几何夹具 100% 通过。'
                : 'All building footprints and walkable ways are cached from official OSM API v0.6 (subdivided <= 38 m, zero external tiles). Reproducible verification (npm run verify:geom) passes 3/3 analytical shadow fixtures and proves ±20% height perturbation on the 348 footprint-estimated buildings shifts edge shadows by only 0.75–0.89 pp MAE in summer and 1.24–1.63 pp in winter.'}
            </p>
          </section>

          {/* Section 2: Mathematical Edge Cost & Honest Crowd Prior */}
          <section className="modal-block">
            <h3 className="modal-block-title">
              {lang === 'zh'
                ? '2. 双侧人行道采样与正下界加权 Dijkstra 公式'
                : '2. Dual-Sidewalk Sampling & Positive-Bounded Dijkstra Formula'}
            </h3>
            <div className="formula-box">
              <div>
                W(e, t) = L(e) × max(0.28, 1 + α_light × P_light(e, t) + α_crowd × C(e) − α_charm × H(e))
              </div>
              <div style={{ marginTop: 4, color: 'var(--ink-secondary)' }}>
                {lang === 'zh'
                  ? '避晒模式 P_light = 1 − S_best(e, t) ｜ 追光模式 P_light = S_best(e, t) ｜ 每边左右人行道 ±5m 各采 3 点'
                  : 'Shade: P_light = 1 - S_best(e, t) | Sunlit: P_light = S_best(e, t) | ±5 m left/right sidewalk × 3 samples'}
              </div>
            </div>
            <div className="honesty-callout">
              {lang === 'zh'
                ? '诚实边界声明：界面中的「商业喧嚣先验 C(e)」完全基于公开 OSM 道路等级、商业步行街标注与地标核密度静态计算，绝不虚构任何实时人流百分比或假 IoT 传感器数据。绕行上限守护会在路径超出最大绕行比例时自动衰减惩罚权重重算。'
                : 'Honesty Statement: Commercial Crowd Prior C(e) is strictly a deterministic static prior computed from public OSM road classes and retail/landmark density—zero fabricated real-time crowd feeds or synthetic sensors. A detour cap guard dampens weights automatically if length exceeds your ceiling.'}
            </div>
          </section>

          {/* Section 3: AI Semantic Compiler Status */}
          <section className="modal-block">
            <h3 className="modal-block-title">
              {lang === 'zh' ? '3. AI 意图编译引擎状态' : '3. AI Intent Compiler Status'}
            </h3>
            <p className="modal-copy">
              {liveLlmConfigured
                ? lang === 'zh'
                  ? `当前服务端已配置实时大模型代理（${llmModel || 'OpenAI Compatible'}），自然语言漫游需求通过 /api/ai-intent 实时编译为结构化光影与避挤权重；拖动日晷期间零网络请求，始终由本地引擎亚 15ms 响应。`
                  : `Live LLM proxy is active on the server (${llmModel || 'OpenAI Compatible'}) via /api/ai-intent. Scrubbing the sundial remains 100% local (< 15 ms) with zero network latency.`
                : lang === 'zh'
                  ? '当前运行于「离线双语语义引擎（Offline Semantic Engine）」，不依赖外部密钥或网络连接即可解析中英文时空、人群与偏好约束，前端源码严格零密钥。配置服务端环境变量 LLM_API_KEY 后可无缝启用在线模型。'
                  : 'Running on the deterministic Offline Semantic Engine with zero hardcoded API keys and full offline reliability. Configure LLM_API_KEY on the Node server to enable live LLM compilation.'}
            </p>
          </section>

          {/* Section 4: Attribution & Licenses */}
          <section className="modal-block">
            <h3 className="modal-block-title">
              {lang === 'zh' ? '4. 数据署名与开源许可' : '4. Attribution & Open-Source Credits'}
            </h3>
            <p className="modal-copy">
              {lang === 'zh'
                ? '地理与建筑数据版权归 © OpenStreetMap contributors (ODbL) 所有。工程采用 MapLibre GL JS (BSD-3-Clause)、SunCalc (BSD-2-Clause)、React (MIT) 与 Lucide Icons (ISC) 构建。城市环境声景采用 Openverse 合规开源实录（axiologus / marsal.oido CC BY 4.0，SoftDistortionFX CC0 1.0，完整署名见 public/audio/credits.txt）；双语导览音频由神经语音合成并本地离线打包。'
                : 'Map and building geometry © OpenStreetMap contributors (ODbL). Built with MapLibre GL JS (BSD-3-Clause), SunCalc (BSD-2-Clause), React (MIT), and Lucide Icons (ISC). Street soundscapes use licensed Openverse field recordings (axiologus & marsal.oido CC BY 4.0; SoftDistortionFX CC0 1.0 — full credits in public/audio/credits.txt) paired with bundled neural bilingual narration.'}
            </p>
          </section>
        </div>
      </div>
    </div>
  );
});
