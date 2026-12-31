---
name: execsvg-verify
description: ExecSVG 试点项目的独立验收与证据采集技能。用于改动 execsvg 代码后，在干净环境运行工程测试与评测、验证 Studio 页面交互并产出与提交绑定的证据；不修改产品代码，不代替人工合并。
---

# ExecSVG 独立验收

## 何时使用

- 每个 `agent/<task-id>` 任务进入测试 / 验收阶段时；
- 改动 `studio/**`、`runtime/**`、`src/studio-server.js` 等 UI 路径时，必须执行页面交互验证并录屏；
- 验收 Agent 需要判断证据是否足以支持 `PASS_FOR_HUMAN` 时。

## 前置检查

1. 记录 `git rev-parse HEAD` 与分支；证据只对当前提交有效。
2. 确认是干净环境（CI 或独立 worktree）；首次在干净环境用 `npm ci` 安装。Node.js ≥ 24；Chrome/Chromium 可用（可用 `CHROME_PATH` 指定，`node -e "import('./src/render.js').then(m => console.log(m.findChrome()))"` 可检查）。
3. 读取任务包的 `acceptance`、`verification.commands`、`verification.ui_flows` 与 `verification.record_video`；缺项或验收标准不可观测时不要开始“猜验收”。

## 验收步骤

1. **工程测试**：运行 `npm test`，记录退出码、通过 / 失败 / 跳过数量与完整日志；基线为 26 通过 + 1 项按需跳过（`EXECSVG_OFFICIAL_FIXTURE` 未提供时）。任何额外跳过或失败都要如实记录。
2. **守卫自测**：运行 `npm run guard:test`（11 项）。若任务改到图标 / 样例 / 音频 / 渲染，再运行 `npm run bench`（期望 13/13）。
3. **Studio / 页面交互（UI 任务）**：用 Playwright（`playwright-core` + 本机 Chrome）在独立 Studio 实例上按 `ui_flows` 走真实用户路径：
   - `startStudio({ port: 0 })` 或独立端口启动，避免占用他人 8787 实例；
   - 新建 context 时启用 `recordVideo`，并 `tracing.start`；用可读的断言检查状态变化（如 `#statusText` 文本、`#kindChips`、图层树内容、`data-audio-state`）；
   - 走完路径后 `tracing.stop`，关闭 context / browser 让视频落盘；不得剪辑视频或只在末尾截图；
   - 记录视频、trace、截图路径与 SHA-256，并确认与当前提交、同一次运行对应。
4. **逐条核对验收标准**：输出验收矩阵（PASS / FAIL / N/A + 证据指针），列出未覆盖 / 不可达路径与原因；不可达时必须写明阻塞原因。
5. **证据单**：按 [docs/agent/EVIDENCE_TEMPLATE.md](../../../docs/agent/EVIDENCE_TEMPLATE.md) 生成，附日志、视频、trace 与命令结果；大文件放 `build/artifacts/<task-id>/` 或作为 PR / 飞书附件，不提交原始大工件。

## Proof bar（必须满足）

- 同一段证据里同时看到**触发动作**与**稳定终态**；不是“页面打开了”的截图。
- 验证真实状态与副作用（DOM 文本 / 属性、图层树、音频状态、导出文件头等），而非只看像素。
- 适用时覆盖成功、取消、错误、空态、刷新后持久化等路径；不可达路径要具名说明并覆盖最接近的真实路径。
- 证据绑定当前 head；代码改动后必须重跑对应检查，不接受旧日志 / 旧视频。

## 禁止

- 不改产品代码、不删断言、不调低测试预期、不隐藏跳过项、不绕过守卫；
- 不把缺少 Chrome 导致的跳过写成通过；
- 不使用真实客户数据、生产凭据或密钥；不访问生产环境；
- 不代替人工合并或部署；验收通过只代表 `PASS_FOR_HUMAN`。

功能地图与现有测试入口见 [references/features.md](references/features.md)。
