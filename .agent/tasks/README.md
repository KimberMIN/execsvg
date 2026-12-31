# Agent 任务队列（人工冻结）

`.agent/tasks/<task-id>.json` 是任务包的唯一事实源。它必须由**你本人**先合并到 `main`（Phase 0/1 期间可直接人工提交或走人工 PR），再让 Agent 基于 `main` 建 `agent/<task-id>` 分支。Agent 分支不得修改 `.agent/**`；路径守卫只从 base 分支读取任务包与策略。

## 字段

- `id`：小写字母、数字、连字符，例如 `pilot-001`；必须与文件名、分支名、PR 标题一致。
- `risk`：`P0` 标准 / `P1` 受控 / `P2` 受保护。路径命中更严格等级时，任务风险只能升级，不能降级。
- `window`：`day` 或 `night`。`night` 仅允许 P0，且不得命中受保护 / P1 / P2 路径。Phase 0 不启用夜间。
- `write_scope`：仓库相对 glob 列表，必须具体；禁止 `**` 这类全仓库范围。
- `forbidden_paths`：额外禁止改动的路径，可为空数组。
- `acceptance`：至少一条；每条有 `id` 与可观测的 `then`，并标注证据类型。
- `verification.commands`：最终提交后必须真实执行的命令；涉及 UI 路径时，`verification.ui_flows` 至少一条且 `record_video` 必须为 `true`。
- `budget`：`tokens`、`wall_minutes`、`max_attempts`。超过当前风险等级上限会被守卫拒绝（P0：150,000 / 3 次；P1：300,000 / 2 次；P2：300,000 / 1 次）。
- `approval`：P1 / P2 必须 `required: true`，且填 `approver`、`record`（飞书审批或文档链接/编号）、`approved_at`，才能开始改动并出现在任务包中。

## 命名约定

- 任务文件：`.agent/tasks/<task-id>.json`
- 分支：`agent/<task-id>`
- PR 标题必须包含且只包含一个标记：`[agent:<task-id>]`，例如 `[agent:pilot-001] Studio 图层键盘折叠`
- 本地检查：`node scripts/agent-guard.mjs --base main --head HEAD --title "[agent:pilot-001] ..." --branch agent/pilot-001`
- 详见 `docs/agent/RUNBOOK.md`。示例见 `TEMPLATE.json`（复制后改名并替换）。
