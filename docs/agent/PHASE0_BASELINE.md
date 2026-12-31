# Phase 0 基线记录

- 记录日期：2026-12-31（Asia/Shanghai）
- 仓库：`execsvg`，远端 `https://github.com/KimberMIN/execsvg`
- 起点提交：`d9d31ba`（`main`，Phase 0 改动前工作树干净）
- 环境：macOS；Node.js `v24.21.0`；npm `12.0.1`；本机 Chrome 可用；Phase 0 分支 `phase0/execsvg-guardrails`（本地，未推送）

## 改动前基线

| 检查 | 结果 |
|---|---|
| `npm test` | 退出码 0；27 项：26 通过、0 失败、1 跳过（官方公开样例 fixture 未提供）；用时 6.14s |
| `npm run bench` | 退出码 0；13/13（100%）；4 条正例含 Chrome 渲染（约 665–825ms/条），9 条负例通过 |
| `git status` | 起点时工作树干净 |

## Phase 0 改动后复跑

| 检查 | 结果 |
|---|---|
| `npm test` | 退出码 0；27 项：26 通过、0 失败、1 跳过；用时 6.33s |
| `npm run guard:test` | 退出码 0；11 项全部通过；用时约 0.33s |
| `node scripts/agent-guard.mjs --branch phase0/execsvg-guardrails ...` | `[SKIP] non-agent branch`（Phase 0 配置分支不是 `agent/*` 任务分支） |
| `npm run bench`（改动前已跑；文档 / 守卫变更不影响渲染） | 13/13，100% |
| JSON 策略 / 模板 | 可解析 |
| GitHub Actions YAML（2 个） | PyYAML 解析通过 |

## 已知基线风险（不隐藏）

- 在 Phase 0 改动后的首次 `npm test` 中，`test/browser.test.js:33` 的浏览器音频测试失败过一次：等待 450ms 后 `data-audio-time=0.006`（“expected time to advance”）。随后连续 3 次 `npm test` 全部通过（26 通过 + 1 跳过）。
- 该失败发生在既有浏览器音频时钟测试，与本次仅新增文档 / 守卫 / 工作流的改动无直接关系；未修改该测试，也未把它写成“已解决”。
- 处理建议：在开启夜间或扩大试点前，单独立一个 P0 任务复现该偶发并稳定测试（例如改为等待音频时钟推进并在超时时输出诊断），由人工审核测试改动。

## 仍未验证 / 需人工完成

- GitHub 远端的分支保护、必需状态检查、关闭自动合并：需你本人在浏览器中设置（步骤见 `docs/agent/RUNBOOK.md`）。
- 两个 GitHub Actions 工作流只做了本地 YAML 解析，尚未在 GitHub 上真实运行；推送 Phase 0 PR 后以首次运行结果为准。
- 未在本机安装或接入 DSH 受限 preset、夜间 Token 控制器；Phase 0 不启用夜间运行。
- 未改动 `src/`、`runtime/`、`studio/`、`samples/` 或既有测试。
