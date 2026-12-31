# ExecSVG 功能地图（Phase 0 初始版）

> 由现有测试与 README 整理；UI 行为变化后由维护 PR 更新。验收时从核心路径开始，再覆盖任务包中新增 / 改动的路径。

| 用户路径 | 入口 / 操作 | 可观测结果 | 现有测试 |
|---|---|---|---|
| Studio 加载样例 | 打开 Studio URL；默认加载 `chime-card.svg` | `#statusText` 包含“通过”；`#kindChips` 显示 CodeImage / CodeVideo / CodeLanguage / CodeAudio；`#frame` 为 `blob:` 预览 | `test/browser.test.js`、`test/studio.test.js` |
| 切换样例 | 在 `#sampleSelect` 选择 `morning-rise.svg` | `#code` 出现“晨光”；`#statusText` 变为“通过” | `test/browser.test.js` |
| 编辑触发校验错误 | 修改 `#code` 为不完整 XML | `#statusText` 包含“错误”；校验面板出现 `xml.parse` | `test/browser.test.js` |
| 查看图层 | 点击 `[data-tab="layers"]` | 图层树包含 `#sun` 等命名分组 ID | `test/browser.test.js` |
| 声音卡片播放 | 打开 `samples/chime-card.svg` 并点击画面 | `data-audio-state` 从 `ready` → `playing` → `ended`；音频时间前进；CSS 动画随音频时钟暂停 / 推进 | `test/browser.test.js` |
| Studio 服务 API | `POST /api/validate`、`/api/audio`、`/api/render` | 校验返回 `ok` / 音频摘要 / 图层树；音频返回 WAV（RIFF）；非法 SVG 校验拒绝后渲染 422；合法卡片返回 PNG（PNG 签名、尺寸） | `test/studio.test.js` |
| CLI 校验 / 检查 | `execsvg validate <file> [--json] [--static-only]`、`inspect` | 退出码 0/1 与 JSON 报告；统计、图层树、音频摘要 | `test/cli.test.js`、`test/validate.test.js` |
| CLI 音频编解码 | `audio-encode` / `audio-decode` | WAV ↔ CodeAudio 往返；解码采样数 / 峰值 / RMS 在预期范围 | `test/cli.test.js`、`test/audio.test.js`、`test/wav.test.js` |
| 静态帧渲染 | `execsvg render` 或 Studio 导出 PNG | headless Chrome 生成 PNG；缺 viewBox / Chrome 时给出明确错误 | `test/render.test.js`、`test/studio.test.js` |
| 官方样例互操作 | 设置 `EXECSVG_OFFICIAL_FIXTURE` 后 `npm test` | 校验通过、解析 metadata 包装、解码时长 / 峰值 / RMS 达标；fixture 不入库 | `test/audio.test.js`（按需运行） |

## 测试文件与关注点

- `test/validate.test.js`：白名单、引用 / ID、静态安全、`staticOnly`、畸形 XML 不抛出。
- `test/audio.test.js` / `test/wav.test.js`：C-DCT 往返、静音段、WAV 编解码 / 重采样、坏 profile 与畸形音频轨道、官方 fixture。
- `test/render.test.js`：PNG 渲染、无 viewBox 拒绝；缺 Chrome 时跳过。
- `test/studio.test.js`：Studio 静态资源、样例列表、路径穿越拒绝、validate / audio / render API。
- `test/browser.test.js`：浏览器运行时音频与动画同步、Studio UI 核心交互；缺 Chrome 时跳过。
- `test/cli.test.js`：CLI 命令、JSON 输出与退出码、音频往返。
- `bench/cases.json` + `bench/run.mjs`：13 条种子用例（4 正例含渲染 / 解码，9 负例）。
