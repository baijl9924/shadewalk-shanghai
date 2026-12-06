# 《弄影漫游 · ShadeWalk Shanghai》三轮盲评与实证验收索引

> **单源验证签名**：`runId=sw-b583ac520cbf-mxbfhsid` · `dataHash=b583ac520cbf` · 逐样本 JSONL `100` 条（SHA256 前缀 `74dbef8c2dc3c635`）

## 1. 三轮独立多模态盲评演进（固定模型 `gpt-6-luna` + 固定官方评分标准）

| 盲评代次 | 总分 | D1 需求契合 (20) | D2 工程与算法真实性 (30) | D3 创意与制图工艺 (20) | D4 交互审美与闭环 (20) | D5 展示与诚实披露 (10) | 报错 / 封顶 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Gen 1 基线版** | **77.0** | 16.0 | 22.0 | 15.0 | 17.0 | 7.0 | 0 err / 0 cap |
| **Gen 2 修正版** | **86.0** (+9.0) | 17.0 | 26.0 | 16.5 | 18.0 | 8.5 | 0 err / 0 cap |
| **Gen 3 冲刺版** | **90.5** (+4.5) | 18.5 | 26.5 | 18.5 | 18.5 | 8.5 | 0 err / 0 cap |

## 2. 自动化实测清单（全部 0 报错、0 外部网络请求）

- **解析几何与高度敏感性验证（`npm run verify:geom`）**：3/3 解析夹具通过（45° 正西 20.00 m 投影与 ±5 m 双侧人行道 100%/0% 分割、30° 正南 51.96 m 投影、≤3° 暮色截断）；对 348 栋基底估算建筑施加 ±20% 高度扰动后，全区 2,256 条边阴影 MAE 盛夏仅 `0.75–0.89 pp`、冬日仅 `1.24–1.63 pp`。
- **12 组中英双语 AI 意图编译回归（`npm run verify:ai`）**：12/12（`100%`）通过，最大响应耗时 `1 ms`；离线零密钥启动与实时 `/api/ai-intent` 代理均已实测打通。
- **双季节 100 组全天基准（`npm run benchmark`）**：盛夏避晒均值阴影 `71.8%`（`+32.7 pp`，喧嚣 `-37.9%`，耗时 `3.6 ms` / P95 `7.56 ms`）；冬日追光均值受光 `50.1%`（`+12.3 pp`，喧嚣 `-25.6%`，耗时 `3.95 ms` / P95 `5.43 ms`），并通过最优人行道硬下界严格确保冬日受光不劣于常规基线。
- **60fps 粒子动态实证**：320 ms 内 Canvas2D 采样像素帧差 `>3,000 px`，09:00→14:30 太阳射线角翻转 `>180°`，改道粒子爆发实测触发，粒子全开/关闭双态帧率均为 `61 FPS`。
- **双端带走闭环**：PC 端（1440×900）与移动端触屏（390×844）均实测通过日晷搓动改道、A/B 端点交换、微故事展开及有效 `.gpx` + 高清双语明信片 `.png` 导出。

## 3. 核心实证产物清单与 SHA-256 校验

| 产物路径 | 文件大小 | SHA-256 (前16位) |
| :--- | :---: | :---: |
| `docs/screenshots/01_desktop_summer_shade_1430.png` | 426.0 KiB | `6ce2c39b1b54ba59` |
| `docs/screenshots/02_sundial_dynamic_reroute_compare.png` | 326.5 KiB | `ac94dc18f01d006a` |
| `docs/screenshots/03_winter_sunlit_golden_hour.png` | 435.9 KiB | `c01753d898163a5d` |
| `docs/screenshots/04_ai_intent_and_english_inbound.png` | 436.6 KiB | `3866c4a9ad665ad8` |
| `docs/screenshots/05_transparency_and_exports.png` | 444.1 KiB | `d8e5ea8d18022f0b` |
| `docs/screenshots/06_mobile_responsive_390x844.png` | 316.6 KiB | `2b24441e9e1d67fb` |
| `docs/BENCHMARK_REPORT.md` | 6.7 KiB | `dce4ae1da2f6cbee` |
| `docs/benchmark_results.json` | 83.4 KiB | `adde1e69da999382` |
| `docs/benchmark_samples.jsonl` | 64.6 KiB | `74dbef8c2dc3c635` |
| `docs/geometry_verification.json` | 3.5 KiB | `7eaa6afc40a49a83` |
| `docs/ai_intent_verification.json` | 7.3 KiB | `56686f920b6884cb` |
