# ExecSVG · 可执行多模态 SVG 引擎

**把视觉、动效、文字与声音写进同一份可执行的 SVG。**

v0.1.0 · P0 地基工程 · 种子评测 13/13 · 自动化测试 26 项默认通过 + 1 项官方样例互操作（按需）

![ExecSVG Studio](docs/assets/studio.png)

## 立项背景

本仓库是《Qwen-SVG 自研立项方案》（2026-12-17）的 P0 起步工程：
不先训练「大一统模型」，先把**规范、参考运行时、数据与评测**做扎实。
我们对齐公开 AudioSVG 样例的音频线格式（`mdct-r16000-h512-q9-legacybg`），
并给出原创的编码器/解码器、校验器、渲染与导出链路、CLI 工作台和可演示样例。
**不依赖 Qwen-SVG 的权重或推理代码**；仓库内所有样例均为原创或数学合成。

## v0.1.0 已交付

| 能力 | 落点 | 状态 |
|---|---|---|
| ExecSVG 1.0 规范 | [docs/spec-1.0.md](docs/spec-1.0.md) | 子集、安全规则、CodeAudio 位流与合成公式已冻结 |
| 校验器 + 图层树 | `src/xml.js` `src/validate.js` | 白名单、引用/ID 完整性、外链/事件/DTD 拒绝、`--static-only`、命名分组树、统计 |
| CodeAudio 编解码 | `src/audio.js` `src/wav.js` | MDCT 分析、q9 量化、AudioSVG 序列化/解析、逆变换重叠相加、WAV 读写/重采样 |
| 浏览器运行时 | `runtime/audio-player.js` | 内嵌脚本：加载即解码，点击播放，CSS 动画随音频时钟同步，`data-audio-state` 事件 |
| 静态帧渲染 | `src/render.js` | headless Chrome → PNG（`--scale` 倍率） |
| CLI | `src/cli.js` | `validate` `inspect` `render` `audio-encode` `audio-decode` `studio` `bench` |
| Studio 工作台 | `src/studio-server.js` `studio/` | 代码编辑 / 沙箱预览 / 校验报告 / 图层 / 音频 / PNG·WAV 导出 |
| 样例 | `samples/` `scripts/build-samples.mjs` | 4 个原创样例，覆盖四类代码并合体 |
| 评测种子 | `bench/` | 13 条可复核用例：4 正例（含渲染/解码）+ 9 负例 |
| 自动化测试 | `test/` | 27 项：单元、集成、浏览器 E2E（Playwright + Chrome）；官方样例互操作 1 项仅在提供 fixture 时运行 |

![ExecSVG 1.0 架构](docs/assets/architecture.png)

## 四个样例

| 山色有无中 · CodeImage | 晨光 · CodeImage + CodeVideo |
|---|---|
| ![ink-garden](docs/assets/sample-ink-garden.png) | ![morning-rise](docs/assets/sample-morning-rise.png) |
| **春晓 · CodeLanguage** | **第一声 · CodeAudio + 动效 + 文字 + 矢量** |
| ![poem-chunxiao](docs/assets/sample-poem-chunxiao.png) | ![chime-card](docs/assets/sample-chime-card.png) |

打开 [samples/chime-card.svg](samples/chime-card.svg) 后**点击画面**即可听到由
101 帧 `<cosine>/<band>` 代码经浏览器内逆 C-DCT 合成的八音风铃；波形条与音频时钟同步。

## 快速开始

要求：Node.js ≥ 24；PNG 渲染与浏览器测试需要本机 Chrome/Chromium（可用 `CHROME_PATH` 指定）。

```bash
npm install
npm run samples         # 重新生成 4 个样例（含数学合成的声音卡片）
npm test                # 27 项测试（官方样例互操作默认跳过；无 Chrome 时浏览器/渲染用例自动跳过）
npm run studio          # 打开 http://127.0.0.1:8787
npm run bench           # 种子评测（默认含 Chrome 渲染）
```

### CLI 示例

```bash
# 校验（退出码 0/1；--json 输出完整报告）
node src/cli.js validate samples/chime-card.svg
node src/cli.js validate samples/ink-garden.svg --static-only

# 查看统计、图层与音频摘要
node src/cli.js inspect samples/morning-rise.svg

# 导出静态帧 PNG
node src/cli.js render samples/ink-garden.svg -o build/ink.png --scale 2

# WAV → C-DCT → 带波形动画与播放器的可执行声音卡片
node src/cli.js audio-encode my-voice.wav -o build/my-card.svg --title "第一声"

# CodeAudio 轨道 → WAV
node src/cli.js audio-decode samples/chime-card.svg -o build/chime.wav
```

### Studio

`npm run studio` 启动后打开 [http://127.0.0.1:8787](http://127.0.0.1:8787)。
左侧改代码，中间实时预览（带脚本的 SVG 放在 `sandbox="allow-scripts"` 的 iframe 中），
右侧看校验结果、图层树与 CodeAudio 信息；顶部可导出 2× PNG，音频面板可导出 WAV。

Studio 只绑定 `127.0.0.1`，没有鉴权，不要直接暴露到公网。

## Agent 协作（Phase 0 试点）

仓库内的 Agent 工作约定、证据模板、路径守卫与 GitHub 设置见 [AGENTS.md](AGENTS.md) 与 [docs/agent/RUNBOOK.md](docs/agent/RUNBOOK.md)。

## 工程结构

```
execsvg/
├── src/
│   ├── xml.js            XML 解析入口（禁止 DTD/ENTITY，大小与深度护栏）
│   ├── validate.js       ExecSVG 1.0 校验器、图层树、指标
│   ├── audio.js          C-DCT 编解码、模型解析/序列化、AudioSVG 互操作
│   ├── wav.js            RIFF/WAVE 读取与 PCM16 写出、线性重采样
│   ├── audio-card.js     声音卡片（CodeImage+Video+Language+Audio 合体）生成
│   ├── render.js         headless Chrome 静态帧 PNG
│   ├── studio-server.js  Studio HTTP API 与静态资源
│   ├── cli.js            命令行入口
│   └── index.js          库导出
├── runtime/audio-player.js   浏览器端逆 C-DCT + WebAudio + 动画同步
├── studio/               Studio 前端（index.html / style.css / app.js）
├── samples/              四个原创样例（.svg）
├── scripts/build-samples.mjs   样例生成器（数学合成音频并写入卡片）
├── bench/                种子评测（cases.json + run.mjs）
├── test/                 node:test 测试与浏览器 E2E
├── docs/                 规范、路线图、架构图与预览图
└── package.json
```

数据流：

```
SVG 文本 ──► validateSvg ──► 报告 / 图层树 / stats
    │            │
    │            └─ 通过 ──► headless Chrome ──► PNG
    │
    └─ 含 <audio xmlns="urn:audio-mdct"> ──► 逆 C-DCT ──► PCM ──► WAV
                                                       └──► audio-player 在浏览器播放
WAV ──► 重采样 16 kHz ──► MDCT + q9 量化 ──► <cosine>/<band> 代码 ──► 声音卡片 SVG
```

## 规范要点

- **文档**：UTF-8、≤ 2 MB、≤ 20,000 元素、深度 ≤ 128；拒绝 `DOCTYPE/ENTITY`；根 `<svg>` 必带 `viewBox`。
- **静态安全**：禁止 `on*` 事件、`javascript:`、外链 `href`、`@import`、外部 `url()`、`foreignObject` 等；
  `--static-only` 进一步拒绝任何脚本、SMIL/CSS 动画与音频。
- **CodeAudio 线格式**：一条 `<audio xmlns="urn:audio-mdct" profile="mdct-r16000-h512-q9-legacybg">`，
  内含 16 帧一段的 `mdct-main` 与 11 个频带的 `stochastic-background`；
  `bins` 用 `50:-9` / `18:7,7` 形式编码量化余弦系数（q ∈ [−9,9]）；
  兼容公开样例的 `<metadata id="av-export-audio"><![CDATA[…]]></metadata>` 包装。
- **完整公式、错误码与边界**见 [docs/spec-1.0.md](docs/spec-1.0.md)。

### 与公开 AudioSVG 样例的互操作验证

把公开样例下载到本地（不在仓库内分发），然后：

```bash
EXECSVG_OFFICIAL_FIXTURE=/path/to/01doreameng.svg npm test
node src/cli.js validate /path/to/01doreameng.svg
node src/cli.js audio-decode /path/to/01doreameng.svg -o build/official.wav
```

本机验证结果：`01doreameng.svg` 校验通过（唯一告警是内嵌脚本），解析出 107 条 `<cosine>`、11 条 `<band>`；
解码 4.4 s / 70,400 采样，峰值 0.757、RMS 0.068。该样例含第三方角色与字体许可，**请勿**把它提交进仓库或用于对外材料。

## 校验口径与评测

`npm run bench` 逐条执行 [bench/cases.json](bench/cases.json)：

- 4 条正例：静态山水（命名分组/路径/可编辑文字）、晨光动效（动画计数）、春晓竖排（文本节点命中）、声音卡片（脚本/音频/时长/解码 RMS，且实际渲染 PNG）；
- 9 条负例：外链、事件、悬空引用、重复 id、白名单外元素、DOCTYPE、`staticOnly` 两种拦截、伪造的坏音频 profile。

想在 CI 或自评中补充「官方样例」回归时，只需设置 `EXECSVG_OFFICIAL_FIXTURE`，无需改动测试。

## P0 现状与下一步

已完成：规范冻结、校验器、C-DCT 编解码、浏览器运行时、PNG/WAV 导出、CLI/Studio、样例、种子评测、测试。

尚未完成（详见 [docs/roadmap.md](docs/roadmap.md)）：

1. 100–200 条完整金牌评测集（当前 13 条种子）；
2. 编码端噪声残差建模目前为 silent bands；解码端已完整支持噪声层；
3. MP4 / MP3 / GIF 导出（P0 文档目标，需要引入 ffmpeg 或编码器）；
4. FFmpeg 级 FFT 加速（当前纯 JS MDCT；4.4 s 官方样例解码约 80 ms）；
5. P1 之后的基座微调、数字量化约束解码、生成修复闭环与数据飞轮（还未开始，也不在本仓库范围内）。

## 来源与声明

- 背景来自 2026-12-17 的内部调研与《Qwen-SVG 自研立项方案》；公开信息包括
  [QwenLM/Qwen-SVG](https://github.com/QwenLM/Qwen-SVG)。Qwen-SVG 名称与官方材料归其作者所有。
- 本仓库代码、规范文本、样例与评测均为原创实现；音频线格式与公开样例保持互操作，
  但不附带、不复制官方样例或受限素材。
- 内部立项原型，未声明对外许可证。
