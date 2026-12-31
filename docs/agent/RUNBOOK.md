# ExecSVG Phase 0 运行手册

> 确认日期：2026-12-31。当前工作分支：`phase0/execsvg-guardrails`（本地分支，未推送）。

## 已确认配置

| 项 | 确认结果 |
|---|---|
| 试点仓库 | `KimberMIN/execsvg`，非支付、非登录模块 |
| 人类负责人 | @KimberMIN 一人兼任试点技术负责人、发布负责人、Code Owner |
| 运行模式 | **方案 A**：Agent 本地工作，不直接操作 GitHub；你本人推送分支、开 PR、审阅并点击 Merge |
| 审批留痕 | GitHub PR 合并审批 + 飞书审批 / 文档记录（P1 / P2 开工预批） |
| 夜间窗口 | 22:00–06:00（**Phase 0 暂不启用夜间**） |
| 预算 | P0 单任务 150,000 Token、90 分钟、最多 3 次尝试；P1 300,000 / 180 分钟 / 2 次，仅日间；P2 300,000 / 1 次，仅日间且必须预批 |
| 夜间预留参数 | 单夜 1,000,000 Token、最多 4 个任务、1 并发、3 次尝试；控制台落地前不启用 |

## 为什么先用方案 A

GitHub 不允许 PR 作者批准自己的 PR。当前只有 @KimberMIN 一个人工账号，最稳妥的做法是：Agent 不持有 GitHub 凭据，只在本地创建分支与证据；你本人用已登录的浏览器推送分支、打开 PR、查看 CI 与录屏后点击合并。这样“人工合并”是真实的，但无法启用“必须 1 人批准”的分支保护，也不启用 CODEOWNERS 强制审批。

后续要启用夜间自动开 PR 时，再升级 **方案 B**：单独创建 GitHub 机器账号或 GitHub App 作为 PR 作者，你的 @KimberMIN 账号只做审批 / 合并；之后才能打开必需审批、CODEOWNERS review 与“Require review from Code Owners”。

## 一次日间任务的流程（方案 A）

1. **冻结任务包（你本人）**：复制 `.agent/tasks/TEMPLATE.json` 为 `.agent/tasks/<task-id>.json` 并填好，先合并到 `main`。`.agent/**` 只有人能改；guard 只从 base 分支读取任务包和策略。P1 / P2 还要在任务包中填飞书审批记录。
2. **建分支（本地）**：从最新 `main` 建 `agent/<task-id>`（或让主管 Agent 在独立 worktree 里建）。同一时间只做一个任务；需要并行时先等 Phase 3 评估。
3. **开发（开发 Agent）**：读 `docs/agent/ARCHITECTURE.md` 与任务包；只改 `write_scope`；补测试；在最终提交后运行 `npm test`、`npm run guard:test`（若改到音频 / 渲染，再跑 `npm run bench`）。
4. **测试（测试 Agent）**：在干净环境执行任务包中命令；改动 `studio/**`、`runtime/**` 或 `src/studio-server.js` 时，按 `.agents/skills/execsvg-verify/SKILL.md` 用 Playwright 录制原始视频与 trace，绑定当前提交；按 `docs/agent/EVIDENCE_TEMPLATE.md` 产出证据单。
5. **验收（验收 Agent）**：逐条核对验收标准、提交、证据与范围；至少抽一条关键路径在干净环境复跑；输出 `PASS_FOR_HUMAN` / `REWORK` / `ESCALATE`。不合并、不部署。
6. **人工推送与开 PR（你本人，浏览器或本地 Git 凭据）**：push `agent/<task-id>`，PR 标题必须包含且只包含一个 `[agent:<task-id>]` 标记（例：`[agent:pilot-001] Studio 图层键盘折叠`），并按仓库 PR 模板填写。
7. **CI 与合并（你本人决策）**：`test` 与 `guard` 必须绿；你核对 diff、测试日志、录屏 / trace 与验收矩阵，必要时核对飞书预批记录，然后亲自点击 Merge。不开启自动合并；没有生产部署。

> 提醒：分支保护要求状态检查 `test` 与 `guard` 先出现，才能在下拉框里勾选。合并前先完成一次 PR 触发，或直接输入检查名。

## 风险分级与路径

策略文件：[`.agent/policy.json`](../../.agent/policy.json)。守卫与文档共用同一口径：

| 等级 / 类别 | 路径 | 规则 |
|---|---|---|
| 人类专属 | `.agent/**` | Agent 永不修改；任务包、策略只能由人合并到 main |
| P0 → 强制 P1 | `.github/**`、`.agents/**`、`AGENTS.md`、`docs/agent/**`、`scripts/agent-*.mjs`、`package.json`、`package-lock.json` | 受保护路径：需要 P1 / P2 任务包 + 人工预批；仅日间 |
| 强制 P1 核心 | `src/validate.js`、`src/xml.js`、`src/audio.js`、`src/wav.js`、`src/audio-card.js`、`docs/spec-1.0.md`、`samples/**`、`scripts/build-samples.mjs` | P0 任务命中即被拒绝；需要 P1 / P2 预批 |
| 强制 P2 | `auth/**`、`login/**`、`payment/**`、`payments/**`、`billing/**`、`checkout/**`、`deploy/**`、`*secret*`、`*credential*`、`.env*`、部署工作流 | 仅 P2 任务 + 人工逐任务预批 + 日间；夜间禁止 |

UI 路径（`studio/**`、`runtime/**`、`src/studio-server.js`）仍可作为 P0 任务，但任务包必须声明至少一条 `verification.ui_flows` 且 `record_video: true`。

## 路径守卫怎么工作

守卫脚本：[`scripts/agent-guard.mjs`](../../scripts/agent-guard.mjs)。它从 **base 分支** 读取 `.agent/policy.json` 与 `.agent/tasks/<task-id>.json`，再检查 PR 的全部改动文件：

- 非 `agent/*` 分支直接跳过（Phase 0 自己的分支 `phase0/execsvg-guardrails` 属于此类）；
- `agent/<task-id>` 分支必须匹配 PR 标题 `[agent:<task-id>]`，且不能改 `.agent/**`；
- 所有改动必须落在 `write_scope` 内、避开 `forbidden_paths`；
- 按路径自动升级风险；P1 / P2 必须有 `approval.required=true` 与 `approver`、`record`、`approved_at`，且 `window` 必须为 `day`；
- 触及 UI 路径必须声明 `ui_flows` 与 `record_video: true`；
- Token 与尝试次数不得超过风险等级上限；禁止 `**` 这类全仓库 `write_scope`。

本地检查：

```bash
node scripts/agent-guard.mjs --base main --head HEAD \
  --title "[agent:pilot-001] Studio 图层键盘折叠" --branch agent/pilot-001
```

**边界**：守卫只检查任务包与改动范围的结构，不验证日志、录屏真实存在，也不能证明飞书审批真伪；这些由测试 Agent、验收 Agent 与你本人在合并前核对。工作区与 GitHub 的硬边界仍靠：Agent 无 GitHub 凭据（方案 A）、分支保护拦住直推、CI 必需检查、人工点击 Merge。

## GitHub 设置清单（需要你本人在浏览器完成）

1. **先推送并合并本分支**：在本地 push `phase0/execsvg-guardrails`，用 @KimberMIN 账号打开 PR（这是 Phase 0 配置 PR，不是 `agent/*` 任务，guard 会跳过；主要看 `test` 是否通过），合并后 `test` / `guard` 工作流才在主分支生效。
2. **关闭自动合并**：仓库 `Settings → General → Allow auto-merge` 保持关闭。
3. **保护 main**（`Settings → Rules` 或 `Branches`，名称随 GitHub UI 版本略有不同）：
   - 目标分支：`main`；
   - 要求通过 Pull Request 合并，禁止直接推送到 main、禁止 force push、禁止删除 main；
   - Require status checks to pass：勾选 `test` 与 `guard`（先让 PR 触发一次工作流，检查名就会出现）；可勾选 “Require branches to be up to date before merging”；
   - 限制可绕过规则的人（不要给 Agent 任何绕过权限；方案 A 下 Agent 没有 GitHub 账号权限）；
   - **不要启用 “Require approvals” 与 “Require review from Code Owners”**：方案 A 的 PR 由你本人创建，你无法批准自己的 PR，开启会导致永远无法合并。待升级方案 B（机器账号 / GitHub App 开 PR）后再启用。
4. **Actions 权限**：`Settings → Actions → General` 保持默认只读 `GITHUB_TOKEN` 即可；Phase 0 不需要任何仓库 Secret。
5. **CODEOWNERS** 已提交，作为所有权地图；在方案 A 下不强制 review，切到方案 B 再启用。
6. **验证**：另建一个非保护分支随意改一个 `write_scope` 之外的文件开 PR，`test` 应仍然通过（无 `agent/` 前缀时 guard 跳过，这是方案 A 的预期）；真正的越界拦截会在 Agent 分支 `agent/<task-id>` 上生效，并有 `npm run guard:test` 的 11 项测试覆盖。

## 夜间运行状态

**Phase 0 不启用夜间运行。** 当前没有调度器、受限 preset、Token 硬上限控制器或自动录屏流水线；`schedule` / 自动开分支在 Phase 1 结束、Phase 2 再验证。预留参数已写入 `.agent/policy.json`：22:00–06:00、单任务 150,000、单夜 1,000,000、最多 4 个任务、1 并发、3 次尝试。启用前必须具备：独立 worktree、可读取实际 Token 用量的外部控制器、达到 70/90/100% 的预警 / 收口 / 熔断、受限 DSH preset、无人值守时审批失败关闭、晨报与晨审。

## Phase 0 完成清单

**已在本地分支完成**
- [x] `AGENTS.md`：五角色边界、证据规则、预算、受保护路径、Plan A 约定
- [x] How 风格架构摘要 `docs/agent/ARCHITECTURE.md`（含 2 个待确认的仓库定位 / 许可证风险）
- [x] 风险路径清单与策略 `.agent/policy.json`、`.github/CODEOWNERS`
- [x] 路径守卫 `scripts/agent-guard.mjs` + 11 项自测 `scripts/agent-guard.test.mjs`
- [x] PR 模板、任务包模板与说明、证据模板、验收技能 `.agents/skills/execsvg-verify/`
- [x] GitHub Actions：`test`（安装 + 守卫测试 + 工程测试）与 `guard`（Agent 范围 / 风险检查）
- [x] 基线记录：`docs/agent/PHASE0_BASELINE.md`

**需要你本人完成（GitHub 侧）**
- [ ] 推送 `phase0/execsvg-guardrails` 并合并 Phase 0 PR
- [ ] 按上面“GitHub 设置清单”保护 main，勾选必需检查 `test` 与 `guard`，关闭自动合并
- [ ] 走通第一个 P0 任务包与 PR（Phase 1 开始）

**已知基线风险（2026-12-31 记录）**
- [ ] `test/browser.test.js` 的音频时钟断言曾偶发一次失败（等待 450ms 后 `data-audio-time=0.006`），随后连续 3 次通过；暂未修改测试。在开启夜间或扩大任务前，建议单独开一个 P0 任务复现并稳定该用例。

**明确留到后续阶段**
- [ ] DSH 受限 preset（主管只调度、验收只读）
- [ ] 夜间控制器（Token 硬上限 / 重试 / 晨报）与夜间试运行
- [ ] 方案 B：Agent 机器账号 / GitHub App、必需审批、真实机器人合并权限隔离
- [ ] 长期记忆目录与维护 PR 流程（Phase 2）
