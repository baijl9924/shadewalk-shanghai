# 《弄影漫游 · ShadeWalk Shanghai》— 反网红 · 日照物理阴影与历史街巷肌理 AI 穿巷漫游引擎

> **2026 浙商灵珠杯 · 高校 AI 应用创新挑战赛**｜命题：**02 携程《AI 赋能文旅》**（旅行体验创新 & 非知名特色街区发现 & 入境游双语体验）

**《弄影漫游 · ShadeWalk Shanghai》** 聚焦上海**外滩源—四川中路—福州路历史建筑峡谷区**（`1.35 km × 1.30 km`），用 **100% 真实 OpenStreetMap 地理底座 + 实时 `SunCalc` 建筑阴影物理投影 + 左右侧人行道双偏移反网红 Dijkstra 路由 + 可审计 AI 多约束语义编译 + 中英双语非知名老建筑微故事**，打造一款“夏日避晒、冬日追光、绕开网红人海、带走离线手账”的小而美城市漫游产品。

---

## 1. 为什么切这个痛点（与常规导航和套壳行程规划器的本质差异）

- **告别千篇一律的行程 CRUD**：常规地图只算最短/主干道路径，把 90% 的游客挤进外滩中山东一路和南京东路；普通 LLM 聊天框算不出下午 14:30 某条老街究竟是暴晒还是全阴。
- **四季双模式（避开“夏季伪需求”）**：
  - **夏日避晒模式（Shade Mode，默认 `7 月 15 日`）**：实时计算 665 栋真实建筑的日照阴影，引导游客钻进高楼阴影廊道与安静老街；
  - **冬日追光模式（Sunlit Golden-Hour Mode，默认 `12 月 15 日`）**：反转光影目标函数，在秋冬低斜角阳光下寻找暖阳斜照红砖老楼、出片又清静的穿巷线。
- **马路两侧人行道精细推荐**：将长路段自动细分为 `<= 38 m` 子边，分别采样道路左侧（`+5 m`）与右侧（`-5 m`）人行道阴影，给出具体到 **“建议沿四川中路西侧人行道行走”** 的活人感导航。
- **有声插画穿巷漫游 & 一键「阴凉老巷 vs 暴晒主路」声画对比**：内置 8 幅原创纸本水彩风外滩街巷插画明信片、16 条中英双语神经语音导览（`edge-tts`），以及 3 条 Openverse 实录 CC0/CC-BY 环境音景（微风梧桐树叶、车流喧嚣、石板脚步声，经 Web Audio 软限幅与 `-11 dB` 侧链自动压低混音）。点击 **「走进这条巷子」** 即刻切入 120Hz 低空穿巷漫游镜头，转角自动弹卡并讲述百年老建筑故事，一键切至常规主路即可直观感受暴晒眩光与喧闹声浪的真实反差。
- **无缝兼顾入境游**：中/英双语一键切换，仅针对穿巷路线 65 m 内的 2–3 处非知名百年建筑/老书店/社区小店弹出双语微故事、抬头隐藏视角与老外实操微贴士（开放信息、中文点单短语、支付与无障碍提示）。

---

## 2. 真实 OSM 数据底座与双季节实测基准

全部数据由 [`scripts/process_osm_bund.mjs`](./scripts/process_osm_bund.mjs) 从官方 OpenStreetMap API v0.6 一次性拉取清洗为本地离线 JSON（约 `1.95 MiB`），零虚构街名、零外网瓦片依赖：

- **真实地理规模**：`665` 栋真实建筑（其中 **`317` 栋具有显式 OSM `height` / `building:levels` 标注，真高覆盖率 `47.7%`**；其余 `52.3%` 按建筑基底面积分级校准估算并透明标注 `heightSource`），`2,053` 个连通步行节点，`2,256` 条细分步行子边，`47` 条实名街道。
- **双季节全天自动化基准实测**（由 `npm run benchmark` 在 5 组真实起终点 × 全天整点确定性实跑，详表见 [`docs/BENCHMARK_REPORT.md`](./docs/BENCHMARK_REPORT.md)）：

<!-- BENCHMARK_TABLE_START -->
| 实测季节与模式 | 评估样本 | 推荐线目标光影覆盖 | 相对常规最短线增益 | 商业喧嚣暴露变化 | 平均绕行时长 | 单次全区阴影+双路重算耗时 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **盛夏避晒（`2026-07-15` 08:00–18:00）** | 55 次 | 阴影 **71.8%**（对照 39.2%） | **+32.7 pp** | **-37.9%** | +1.73 min | **3.62 ms**（P95 `6.74 ms`） |
| **冬日追光（`2026-12-15` 08:00–16:00）** | 45 次 | 受光 **50.1%**（对照 37.8%） | **+12.3 pp** | **-25.6%** | +1.35 min | **3.96 ms**（P95 `5.61 ms`） |

> 单一数据源复现签名：`runId=sw-b583ac520cbf-mxbgo3tp` · `dataHash=b583ac520cbf` · 逐样本明细 [`docs/benchmark_samples.jsonl`](./docs/benchmark_samples.jsonl)（100 行，SHA256 前缀 `6d8ad8596c7e4240`）。
<!-- BENCHMARK_TABLE_END -->

- **确定性几何单元测试与估算高度敏感性验证**（`npm run verify:geom`，结果见 [`docs/geometry_verification.json`](./docs/geometry_verification.json)）：
  - 3 项解析几何夹具（45° 正西日照 `20.00 m` 精准投影与 `±5 m` 左右侧人行道 `100%/0%` 分割反转、30° 正南 `30 m` 建筑 `51.96 m` 北向投影、高度角 `≤ 3°` 暮色截断）**100% 通过**；
  - 对 348 栋按基底面积估算的建筑施加 **±20% 高度扰动**后，全区 `2,256` 条子边的阴影平均绝对误差（MAE）盛夏仅 **`0.75–0.89 pp`**、冬日仅 **`1.24–1.63 pp`**，实证核心光影格局由 317 栋显式真高 OSM 历史花岗岩峡谷主导。

> **诚实边界声明**：界面与算法中的“商业喧嚣暴露”为严格基于公开 OSM 道路等级与周边 120 m 商业/旅游节点密度的**静态先验指数（Commercial & Crowd Risk Prior）**，绝不伪造实时人流；AI 意图编译在服务端配置 `LLM_API_KEY` 时调用实时大模型，纯离线 ZIP 启动时自动切换至本地透明语义解析引擎并如实标注当前通道。

---

## 3. 零依赖离线一键启动指南

> 环境要求：仅需 Node.js 18+（提交 ZIP 已内含预构建 `dist/` 与零第三方依赖的 `server/proxy.mjs`，**无需 `npm install` 即可离线秒开**）

- **Windows**：解压后直接双击 `start.bat`，自动打开 `http://127.0.0.1:8083`
- **macOS / Linux**：
  ```bash
  chmod +x start.sh && ./start.sh
  ```
- **开发者源码模式**：
  ```bash
  npm install
  npm run dev        # 前端开发服务器
  npm run verify:geom # 运行解析几何单元测试 + 估算高度敏感性验证
  npm run benchmark   # 复现双季节全天自动化基准评测
  npm run build      # TypeScript 校验 + Vite 生产构建
  npm run pack       # 密钥扫描 + 生成 <=100 MB 离线提交 ZIP
  ```
- **快捷键**：`Space` 播放/暂停 6 秒全天光影巡演 · `M` 切换避晒/追光模式 · `L` 切换中/英双语 · `Ctrl/Cmd + K` 聚焦 AI 意图输入框。
- **可选服务端实时增强环境变量（离线包零密钥亦可全功能运行）**：`DASHSCOPE_API_KEY`（阿里百炼 `qwen-plus` 毫秒级意图编译与双语沿途导览）、`AMAP_WEB_KEY`（高德黄浦实况气象 + v5 沿途独立小店营业时间检索，内置 GCJ-02→WGS84 精准纠偏）、`QWEATHER_API_KEY` + `QWEATHER_HOST`（可选和风气象源；默认已内置免 Key 的 Open-Meteo 实时太阳直射辐射与 UV 融合）。

---

## 4. 开源组件、数据署名与个人原创贡献声明

| 开源组件 / 数据源 | 用途 | 开源协议 | 出处 |
| :--- | :--- | :--- | :--- |
| **OpenStreetMap** (`API v0.6`) | 真实建筑轮廓、高度、步行路网与商业/历史 POI 底座 | **ODbL 1.0** | `© OpenStreetMap contributors` · https://www.openstreetmap.org |
| **Openverse 实录环境音景** | 巷道微风、主路车流喧嚣、石板脚步声（详列于 [`NOTICE.md`](./NOTICE.md) 与 [`public/audio/credits.txt`](./public/audio/credits.txt)） | **CC BY 4.0 / CC0 1.0** | `axiologus`、`marsal.oido`、`SoftDistortionFX` (via Freesound / Openverse) |
| `maplibre-gl` | 2.5D WebGL 矢量建筑与实时阴影渲染引擎 | BSD-3-Clause | https://github.com/maplibre/maplibre-gl-js |
| `suncalc` | 上海当地太阳方位角、高度角与日出日落天文计算 | BSD-2-Clause | https://github.com/mourner/suncalc |
| `react` / `vite` / `typescript` / `lucide-react` | 前端工程基座与线性制图图标 | MIT / Apache-2.0 / ISC | https://react.dev |
| 阴影路由算法启发 | 参考 `jlgonrod/street_shadow` 太阳阴影加权路由思路，自主重构为浏览器端 50m 空间网格 + 左右侧人行道双偏移 + 反网红文旅逆权与双季节模式 | — | https://github.com/jlgonrod/street_shadow |

### 个人核心原创贡献
1. **亚 15 ms 浏览器端实时建筑阴影与双侧人行道反网红路由引擎**（`src/engine/sunShadow.ts`、`src/engine/routeEngine.ts`）：自主实现局部 ENU 米制凸包阴影投影、`50 m` 空间哈希加速、`±5 m` 左右侧人行道精细采样、盛夏避晒/冬日追光双目标正下界 Dijkstra、最大绕行守护与可解释对比简报。
2. **离线建筑制图样式 + 60fps 三层物理粒子画布 + 磁吸惯性日晷交互**（`src/map/`、`src/ui/SundialScrubber.tsx`）：打造零外网瓦片依赖的苏州花岗岩 2.5D 建筑地图、与实时太阳方位角联动的零 GC 对象池粒子系统、磁吸刻度与惯性搓动日晷、路口改道瞬态涟漪，以及 `.gpx` 轨迹与高清中英双语明信片 `.png` 导出。
3. **无聊天框沉浸式 AI 意图编译与双季节自动化基准评测管线**（`server/proxy.mjs`、`src/engine/aiAdvisor.ts`、`scripts/benchmark_12h.mjs`）：实现零依赖静态+LLM 代理服务、离线透明降级与 100 组双季节全天自动化基准验证。
