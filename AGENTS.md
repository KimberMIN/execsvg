# ExecSVG Agent 工作约定（Phase 0）

本文件是仓库内 Agent 的最小运行约定；完整说明见 [docs/agent/RUNBOOK.md](docs/agent/RUNBOOK.md)。

## 当前状态

- 试点阶段：**Phase 0**，只做人工发起的日间任务。
- 运行模式：**方案 A** —— Agent 只在本地工作，不直接操作 GitHub：不 push、不开 PR、不审批、不合并、不部署。由你（@KimberMIN）推送分支、打开 PR、检查证据并点击合并。
- 夜间运行**暂未启用**；控制器与受限 preset 落地前，不创建夜间任务。

## 必读

- 架构摘要：[docs/agent/ARCHITECTURE.md](docs/agent/ARCHITECTURE.md)
- 运行手册与 GitHub 设置：[docs/agent/RUNBOOK.md](docs/agent/RUNBOOK.md)
- 证据模板：[docs/agent/EVIDENCE_TEMPLATE.md](docs/agent/EVIDENCE_TEMPLATE.md)
- 验收技能：[.agents/skills/execsvg-verify/SKILL.md](.agents/skills/execsvg-verify/SKILL.md)
- 任务队列：[.agent/tasks/README.md](.agent/tasks/README.md)

## 角色与权限

| 角色 | 负责 | 不得做 |
|---|---|---|
| 主管 Agent | 拆解、排序、派单、盯预算与重试上限、汇总阻断项 | 写代码、写测试、判验收、修改验收标准、合并、部署 |
| 开发 Agent | 在已批准写入范围内实现功能与单元测试，提交自测日志 | 改验收标准、碰受保护域（除非预批）、合并、部署、修改 `.agent/**` 或规则文件 |
| 测试 Agent | 在干净环境按验收计划执行测试并留证 | 改产品代码、判最终验收、把跳过或未覆盖写成通过 |
| 验收 Agent | 逐条核对验收标准、提交、证据与范围 | 改代码、放宽标准、合并、部署 |
| 维护 Agent | 把重复问题沉淀为测试、Lint / 类型检查或记忆提案 | 直接改产品代码、自动合并、绕过门禁 |
| 人类发布负责人（@KimberMIN） | 定义目标与验收、批准受保护域、合并、生产发布 | 用“以后都同意”代替逐任务确认 |

同一时刻只有一个 Agent 拥有任务写入权；任何 Agent 不得批准自己的产出。验收通过只代表 `READY_FOR_HUMAN`，不改变代码、不代表已合并。

## 任务执行规则

1. **先有任务包。** 任务包必须由人先合并到 `main`：`.agent/tasks/<task-id>.json`。Agent 只在独立分支 `agent/<task-id>` 上工作；PR 标题必须是 `[agent:<task-id>] 摘要`。Agent 分支不得修改 `.agent/**`。
2. **先读后改。** 开始前读架构摘要与任务包；只改 `write_scope` 内文件；遇到范围扩大、受保护域、审批缺失、密钥或环境问题，立即停下并升级给人。
3. **风险与审批。** 路径或任务涉及 P1 / P2 时，任务包中必须有 `approval.required=true`、审批人、飞书记录与时间；P2 与所有非 P0 任务只允许日间。路径守卫会按 base 分支的任务包与策略复核，风险只能升级不能降级。
4. **证据。** 最终提交后真实执行任务包里的命令，记录命令、退出码、完整日志；改动 `studio/**`、`runtime/**` 或 `src/studio-server.js` 时，必须用 Playwright 录制原始视频与 trace，并与断言同一次运行。只有截图或“测试通过”口头结论不算证据。
5. **不得放水。** 不改测试预期、不删断言、不隐藏跳过项、不修改守卫或 CI 来让任务通过；发现基线测试本身失败或出现 flaky，先报告，不“顺手修绿”。
6. **安全与副作用。** 不使用真实客户数据、生产凭据或密钥；不发外部消息、不创建外部资源、不安装全局工具、不访问生产环境。Studio 只绑定 `127.0.0.1`，没有鉴权，不暴露到公网。

## 命令与基线

- 运行环境：Node.js ≥ 24；浏览器与 PNG 渲染需要本机 Chrome / Chromium（可用 `CHROME_PATH` 指定）。
- `npm test`：工程测试基线为 **26 通过 + 1 项按需跳过（官方样例 fixture）**，无 Chrome 时浏览器 / 渲染用例会跳过；任何失败或异常跳过都要在证据里写明。
- 已知偶发（2026-12-31 记录）：`test/browser.test.js` 的音频时钟断言曾在一次运行中未推进（audio time=0.006），随后连续 3 次通过；遇到时先记录并重跑，不静默跳过、不为通过而改测试。
- `npm run guard:test`：Agent 路径守卫测试（11 项）。
- `npm run guard -- --base main --head HEAD --title "[agent:<task-id>] ..." --branch agent/<task-id>`：本地检查任务范围；非 `agent/*` 分支会被跳过。
- `npm run bench`：种子评测 13/13（默认含 Chrome 渲染）；可选但推荐在渲染 / 音频改动后运行。
- `npm run studio`：本地 Studio（http://127.0.0.1:8787）。

## 预算与止损（当前策略见 `.agent/policy.json`）

- P0：单任务 150,000 Token、90 分钟、最多 3 次尝试；夜间设计上限 1 并发、单夜 1,000,000 Token、最多 4 个任务（**当前未启用**）。
- P1：300,000 Token、180 分钟、最多 2 次尝试，仅日间；P2：300,000 Token、最多 1 次尝试，仅日间且必须人工逐任务预批。
- 同一失败指纹出现 2 次即停；预算用尽、需审批、范围扩大、环境不可用时立即停下并写入阻断项，不重试、不绕过。

## 受保护与人类专属路径

- 人类专属（Agent 永不修改）：`.agent/**`。
- 受保护（需 P1 / P2 预批）：`.github/**`、`.agents/**`、`AGENTS.md`、`docs/agent/**`、`scripts/agent-*.mjs`、`package.json`、`package-lock.json`。
- 强制 P1：`src/validate.js`、`src/xml.js`、`src/audio.js`、`src/wav.js`、`src/audio-card.js`、`docs/spec-1.0.md`、`samples/**`、`scripts/build-samples.mjs`。
- 强制 P2 模式（当前仓库不涉及）：`auth/**`、`login/**`、`payment/**`、`payments/**`、`billing/**`、`checkout/**`、`deploy/**`、`*secret*`、`*credential*`、`.env*` 与部署工作流。

修改本文件、守卫脚本、CI 或策略属于受保护变更，必须由人审核；不要通过削弱规则来让任务通过。
