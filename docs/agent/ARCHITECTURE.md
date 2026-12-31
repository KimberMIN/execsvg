# ExecSVG 架构摘要（Agent 版）

> 用途：让开发、测试、验收 Agent 在修改前建立同一张系统地图。  
> 依据：`README.md`、`docs/roadmap.md`、`docs/spec-1.0.md`、`src/`、`test/`，2026-12-31 核对。  
> 状态：v0.1.0 / P0 地基工程；**不是模型仓库**，不含训练权重、推理代码或提示词生成器。

## 概览

ExecSVG 是一套“可执行多模态 SVG”参考实现：用一份 SVG 文本承载静态矢量图、CSS 动画、文字与内嵌音频代码（CodeAudio），再由确定性校验器、headless Chrome、浏览器运行时与 CLI / Studio 消费。

四类代码：**CodeImage**（静态矢量）、**CodeVideo**（CSS 动画）、**CodeLanguage**（文字/排版）、**CodeAudio**（`<audio xmlns="urn:audio-mdct">` 内的 C-DCT 量化频域代码，profile `mdct-r16000-h512-q9-legacybg`）。

## 关键概念

| 概念 | 含义 | 落点 |
|---|---|---|
| ExecSVG 1.0 子集与静态安全 | UTF-8、≤2 MB、≤20,000 元素、深度 ≤128；拒绝 `DOCTYPE/ENTITY`、`on*`、`javascript:`、外链、`@import`、外部 `url()`、`foreignObject` 等；`staticOnly` 进一步拒绝脚本、动画与音频 | `src/xml.js`、`src/validate.js`、`docs/spec-1.0.md` |
| CodeAudio | 16 帧一段的 `mdct-main` + 11 个频带的 `stochastic-background`；q ∈ [−9,9] 的余弦系数；可解码为 16 kHz PCM / WAV | `src/audio.js`、`src/wav.js`、`runtime/audio-player.js` |
| 可执行声音卡片 | 由 WAV 经 C-DCT 编码生成带播放器、波形动画与文字的可执行 SVG | `src/audio-card.js`、`src/cli.js audio-encode` |
| Studio | 本地 Web 工作台：代码编辑、沙箱 iframe 预览、校验报告、图层树、音频信息、PNG/WAV 导出；仅绑定 `127.0.0.1`，无鉴权 | `src/studio-server.js`、`studio/` |

## 如何运转

**校验与检查**：SVG 文本 → `parseXml`（拒绝 DTD/ENTITY、大小/深度护栏）→ `validateSvg`（白名单、引用/ID 完整性、静态安全、CodeAudio 模型解析）→ 报告 / 图层树 / 统计。`staticOnly` 在此路径上收紧策略。

**渲染**：通过校验的 SVG → `renderSvgSourceToPng` 用本机 headless Chrome 渲染静态帧 → PNG（支持 `--scale`）。渲染依赖系统 Chrome/Chromium，可用 `CHROME_PATH` 或 `EXECSVG_CHROME` 指定；找不到时渲染失败、相关测试跳过。

**音频**：编码方向 `WAV → 重采样 16 kHz → MDCT 分析 + q9 量化 → <cosine>/<band> 代码 → 声音卡片 SVG`；解码方向 `CodeAudio → 逆 C-DCT → PCM → WAV`；浏览器端 `runtime/audio-player.js` 在点击手势后解码、播放，并驱动 CSS 动画随音频时钟同步，暴露 `data-audio-state` 等状态供验证。

**Studio 服务**：`createStudioHandler` 提供静态资源与 `/api/samples`、`/api/validate`、`/api/render`、`/api/audio`；`startStudio({ port: 0 })` 可被测试或验收脚本以随机端口启动。前端 `studio/app.js` 负责编辑器、iframe `blob:` 预览、校验/图层/音频面板与导出。

**测试与评测**：`node --test`（`npm test`）覆盖校验、音频、WAV、渲染、Studio API、浏览器运行时/Studio UI E2E 与 CLI；`npm run bench` 逐条执行 `bench/cases.json` 的 13 条种子用例（4 正例 + 9 负例，含 Chrome 渲染）。官方公开样例互操作测试只在设置 `EXECSVG_OFFICIAL_FIXTURE` 时运行，fixture 不入库。

## 代码位置

| 路径 | 职责 | 修改注意 |
|---|---|---|
| `src/xml.js`、`src/validate.js` | XML 入口与 ExecSVG 1.0 校验器、图层树、指标 | 安全边界，P1 预批；变更需补校验/安全测试 |
| `src/audio.js`、`src/wav.js`、`src/audio-card.js` | C-DCT 编解码、WAV I/O、声音卡片生成 | 格式兼容核心，P1 预批；变更需跑音频/bench |
| `src/render.js` | Chrome 检测、viewBox 尺寸、静态帧 PNG 渲染 | Chrome 依赖；改动需覆盖无 Chrome 与渲染成功路径 |
| `src/studio-server.js`、`studio/` | Studio HTTP API 与前端 UI | 属于 `ui_paths`；验收必须提供录屏与 trace |
| `runtime/audio-player.js` | 浏览器端解码、播放、动画同步 | 属于 `ui_paths`；用真实浏览器验证 `data-audio-state` |
| `src/cli.js`、`src/index.js` | 命令入口与库导出 | CLI 行为/退出码有测试覆盖 |
| `samples/`、`scripts/build-samples.mjs` | 4 个原创样例与生成器 | P1 预批；样例可重建，避免手改生成物 |
| `test/`、`bench/` | 单元/集成/浏览器测试与种子评测 | 新增行为要带测试；不删断言、不放宽预期 |
| `docs/spec-1.0.md`、`docs/roadmap.md` | 冻结规范与路线图 | 规范 P1；路线图可随计划更新 |

## 不变量与坑位

1. **规范是冻结输入。** `docs/spec-1.0.md` 定义子集、错误码与 CodeAudio 线格式；改它或 `audio.js` / `wav.js` 需要 P1 预批，并同步更新互操作与回归测试。
2. **Chrome 是系统依赖。** 缺 Chrome 时 `npm test` 的浏览器 / 渲染用例会自动跳过；验收证据里必须如实写明，不能把跳过当通过。CI 的 Ubuntu runner 使用系统 Chrome（`/usr/bin/google-chrome*`）。
3. **官方样例不随仓库分发。** 仅用 `EXECSVG_OFFICIAL_FIXTURE` 指向本地文件；不得把第三方角色 / 字体或许可受限素材提交进仓库。
4. **Studio 是本机工具。** 只绑定 `127.0.0.1`，无鉴权，不能暴露公网；iframe 使用 `sandbox="allow-scripts"` 隔离预览。
5. **测试不是全量覆盖。** 当前 `npm test` 基线为 26 通过 + 1 按需跳过（官方 fixture）；`npm run bench` 为 13/13。浏览器相关测试依赖 Chrome；`npm test` 在本机约 6 秒，Playwright 用例占大部分时间。
6. **仓库定位与许可证待人工确认。** README 写“内部立项原型，未声明对外许可证”，且仓库内没有 LICENSE 文件；如果作为公开开源项目运营，需由人决定并补齐许可证与文案（属于 P1 文档变更，不要让 Agent 擅自选许可证）。
7. **P0 范围明确。** 未做 MP4/MP3/GIF 导出、FFT 加速、噪声残差建模、100–200 条评测集与任何模型训练；不要把 P1/P2 目标写成当前能力。

## 测试与验收入口

```bash
npm ci                  # 干净环境安装（CI 使用）
npm test                # 工程测试：基线 26 pass + 1 skip，0 fail
npm run guard:test      # Agent 路径守卫测试（11 项）
npm run bench           # 13/13 种子评测（含 Chrome 渲染）
npm run studio          # http://127.0.0.1:8787
```

浏览器 / 页面交互验证的取证要求见 [docs/agent/EVIDENCE_TEMPLATE.md](EVIDENCE_TEMPLATE.md) 与验收技能 [.agents/skills/execsvg-verify/SKILL.md](../../.agents/skills/execsvg-verify/SKILL.md)。
