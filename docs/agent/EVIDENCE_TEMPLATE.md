# 验收证据单（模板）

> 适用：ExecSVG 试点的每个任务。涉及 `studio/**`、`runtime/**` 或 `src/studio-server.js` 时，必须附原始操作录屏与 trace。

## 最低要求

- **绑定提交**：证据必须对应 PR 的当前 head；任何代码改动都会使旧证据失效。
- **实际执行**：在最终代码后执行任务包里的命令，记录命令、退出码、完整日志与耗时；`npm test` 的基线为 26 通过 + 1 项按需跳过，出现额外跳过或失败必须逐条写明。
- **UI 录屏**：Playwright 在测试断言同一次运行中录制原始视频（webm/mp4，不剪辑）与 trace，并保存关键截图；从用户入口开始，到断言通过后的稳定终态结束。
- **验收矩阵**：逐条对应任务包的验收标准，标 PASS / FAIL / N/A 与证据指针；未覆盖或不可达路径必须具名说明，不能默认通过。
- **存储与脱敏**：大文件放 `build/artifacts/<task-id>/`（`.gitignore` 已忽略 `build/`）或 PR / 飞书附件，PR 正文写相对路径 / 链接与 SHA-256；保留至少 30 天；只用测试数据，不出现密钥或真实客户数据。

## 模板

```markdown
## 证据单 · <task-id>
- 提交：head=<sha> / base=<sha>（证据仅对该 head 有效）
- 环境：clean worktree / Node <version> / Chrome <path or version> / 测试数据：仅仓库样例
- 改动范围：与任务包 write_scope 一致；越界文件：无
- 验收结论：PASS_FOR_HUMAN / REWORK / ESCALATE

## 实际测试结果
| 命令 | 退出码 | 耗时 | 日志 / 产物 | 跳过 / 已知失败 |
|---|---|---|---|---|
| npm test | 0 | 6.1s | build/artifacts/<task-id>/npm-test.log | 1 项按需跳过：official fixture 未提供 |
| npm run guard:test | 0 | 0.4s | build/artifacts/<task-id>/guard-test.log | 无 |

## 页面交互证据（UI 任务必填）
- 用户路径：<ui_flow 1> → <ui_flow 2>
- 原始视频：build/artifacts/<task-id>/videos/<name>.webm（SHA-256=...；未剪辑）
- trace：build/artifacts/<task-id>/traces/<name>.zip
- 关键截图：...
- 断言与录屏同一次运行：是
- 覆盖的成功 / 取消 / 错误 / 空态 / 持久化：...
- 未覆盖或不可达路径及原因：...

## 验收矩阵
| 验收项 | 结论 | 证据指针 |
|---|---|---|
| AC1 | PASS | npm-test.log + video#1 + trace#1 |
| AC2 | PASS | video#1 |
- 已知失败 / 跳过：...
```

## 录屏与 trace 的建议做法（Playwright）

- 在验收脚本中用 `startStudio({ port: 0 })` 启动独立实例，使用 `findChrome()` 提供的 Chrome/Chromium 启动 `playwright-core`（`headless: true` 即可）。
- `browser.newContext({ viewport: { width: 1280, height: 800 }, recordVideo: { dir: "build/artifacts/<task-id>/videos", size: { width: 1280, height: 800 } } })`；
- `await context.tracing.start({ screenshots: true, snapshots: true, sources: true })`；走完真实用户路径并做断言；`await context.tracing.stop({ path: ".../trace.zip" })`；关闭 context 后视频才会落盘。
- 把 `npm test`、`npm run bench` 命令输出同时重定向到 `build/artifacts/<task-id>/*.log`；不要只截取成功片段。
- 页面交互至少验证状态变化（如 Studio `#statusText`、`#kindChips`、图层树 `#tab-layers`、音频 `data-audio-state`），不要只交一张“页面打开了”的截图。

## 直接拒收

- 只有“测试通过”的文字结论、没有命令与日志；
- 录屏是剪辑视频、只有截图、看不到触发动作与最终状态，或与当前提交不对应；
- 改测试预期、删断言、隐藏跳过项、绕过守卫来通过；
- 验收矩阵漏项、未覆盖路径不具名、N/A 无理由。
