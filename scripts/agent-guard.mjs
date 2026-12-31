#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const RISK_ORDER = { P0: 0, P1: 1, P2: 2 };
export const TASK_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const PR_MARKER_RE = /\[agent:([a-z0-9][a-z0-9-]{0,63})\]/g;
const SAFE_TASK_PATH_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

function escapeRegExp(char) {
  return /[.*+?^${}()|[\]\\]/.test(char) ? '\\' + char : char;
}

/** Convert a repo-relative glob to a RegExp. Supports **, *, and ?. */
export function globToRegExp(glob) {
  const source = String(glob).replace(/\\/g, '/').replace(/^\.\//, '');
  let out = '^';
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (char === '*') {
      if (source[i + 1] === '*') {
        i += 1;
        if (source[i + 1] === '/') {
          i += 1;
          out += '(?:.*/)?';
        } else {
          out += '.*';
        }
      } else {
        out += '[^/]*';
      }
    } else if (char === '?') {
      out += '[^/]';
    } else {
      out += escapeRegExp(char);
    }
  }
  return new RegExp(out + '$');
}

export function matchesAny(file, globs = []) {
  return globs.some((glob) => globToRegExp(glob).test(file));
}

export function parsePrTitle(title) {
  return [...String(title ?? '').matchAll(PR_MARKER_RE)].map((match) => match[1]);
}

function maxRisk(a, b) {
  return RISK_ORDER[a] >= RISK_ORDER[b] ? a : b;
}

function isBroadScope(scope) {
  const probes = ['README.md', 'src/deep/file.js', '.github/workflows/test.yml', 'studio/app.js'];
  try {
    const re = globToRegExp(scope);
    return probes.every((probe) => re.test(probe));
  } catch {
    return true;
  }
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function normalizeScopeList(value) {
  if (!Array.isArray(value)) return [];
  return value.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim());
}

export function validateTaskShape(task, policy) {
  const errors = [];
  if (!task || typeof task !== 'object' || Array.isArray(task)) {
    return ['task packet must be a JSON object'];
  }
  if (typeof task.id !== 'string' || !TASK_ID_RE.test(task.id)) {
    errors.push('task.id must use lowercase letters, digits, and hyphens (e.g. pilot-001)');
  }
  if (!isNonEmptyString(task.title)) errors.push('task.title must be a non-empty string');
  if (!(task.risk in RISK_ORDER)) errors.push('task.risk must be P0, P1, or P2');
  if (!['day', 'night'].includes(task.window)) errors.push('task.window must be "day" or "night"');
  if (!isNonEmptyString(task.owner)) errors.push('task.owner must be a non-empty string');

  const scopes = normalizeScopeList(task.write_scope);
  if (!Array.isArray(task.write_scope) || task.write_scope.length === 0) {
    errors.push('task.write_scope must be a non-empty array of repo-relative globs');
  } else if (scopes.length !== task.write_scope.length) {
    errors.push('task.write_scope entries must be non-empty strings');
  }
  for (const scope of scopes) {
    if (scope.startsWith('/')) errors.push('write_scope must be repo-relative (no leading slash): ' + scope);
    if (isBroadScope(scope)) errors.push('write_scope is too broad (it matches the whole repository): ' + scope);
  }
  if (task.forbidden_paths !== undefined && !Array.isArray(task.forbidden_paths)) {
    errors.push('task.forbidden_paths must be an array when present');
  }
  const forbidden = normalizeScopeList(task.forbidden_paths);
  if (Array.isArray(task.forbidden_paths) && forbidden.length !== task.forbidden_paths.length) {
    errors.push('task.forbidden_paths entries must be non-empty strings');
  }

  if (!Array.isArray(task.acceptance) || task.acceptance.length === 0) {
    errors.push('task.acceptance must contain at least one item');
  } else {
    const seen = new Set();
    task.acceptance.forEach((item, index) => {
      if (!item || typeof item !== 'object') {
        errors.push('acceptance[' + index + '] must be an object');
        return;
      }
      if (!isNonEmptyString(item.id)) errors.push('acceptance[' + index + '].id is required');
      if (item.id && seen.has(item.id)) errors.push('acceptance id is duplicated: ' + item.id);
      if (item.id) seen.add(item.id);
      if (!isNonEmptyString(item.then)) errors.push('acceptance[' + index + '].then is required');
    });
  }

  const verification = task.verification;
  if (!verification || typeof verification !== 'object' || Array.isArray(verification)) {
    errors.push('task.verification must be an object');
  } else {
    if (!Array.isArray(verification.commands) || verification.commands.length === 0 || !verification.commands.every(isNonEmptyString)) {
      errors.push('task.verification.commands must be a non-empty array of commands');
    }
    if (verification.ui_flows !== undefined && !Array.isArray(verification.ui_flows)) {
      errors.push('task.verification.ui_flows must be an array when present');
    }
    if (verification.record_video !== undefined && typeof verification.record_video !== 'boolean') {
      errors.push('task.verification.record_video must be a boolean when present');
    }
  }

  const budget = task.budget;
  if (!budget || typeof budget !== 'object' || Array.isArray(budget)) {
    errors.push('task.budget must be an object');
  } else {
    if (!Number.isInteger(budget.tokens) || budget.tokens <= 0) errors.push('task.budget.tokens must be a positive integer');
    if (typeof budget.wall_minutes !== 'number' || !(budget.wall_minutes > 0)) errors.push('task.budget.wall_minutes must be a positive number');
    if (!Number.isInteger(budget.max_attempts) || budget.max_attempts <= 0) errors.push('task.budget.max_attempts must be a positive integer');
  }

  if (!task.approval || typeof task.approval !== 'object' || Array.isArray(task.approval)) {
    errors.push('task.approval must be an object');
  } else if (typeof task.approval.required !== 'boolean') {
    errors.push('task.approval.required must be a boolean');
  }

  return errors;
}

function hasValidApproval(task) {
  const approval = task.approval;
  return Boolean(
    approval &&
      approval.required === true &&
      isNonEmptyString(approval.approver) &&
      isNonEmptyString(approval.record) &&
      isNonEmptyString(approval.approved_at),
  );
}

export function evaluateAgentPr({ task, changedFiles = [], policy, title, branch }) {
  const base = {
    ok: false,
    skipped: false,
    errors: [],
    changedFiles: [...changedFiles],
    effectiveRisk: null,
    uiEvidenceRequired: false,
  };

  if (!branch || !branch.startsWith('agent/')) {
    return { ...base, ok: true, skipped: true, notes: ['non-agent branch: human review path; agent guard skipped'] };
  }

  const errors = [];
  const ids = parsePrTitle(title);
  if (ids.length !== 1) {
    errors.push('PR title must contain exactly one [agent:<task-id>] marker');
  }
  if (task && typeof task.id === 'string' && TASK_ID_RE.test(task.id)) {
    if (ids.length === 1 && ids[0] !== task.id) {
      errors.push('PR title task id [' + ids[0] + '] does not match task.id ' + task.id);
    }
    if (branch !== 'agent/' + task.id) {
      errors.push('agent branch must be exactly agent/' + task.id + ' (got ' + branch + ')');
    }
  }

  errors.push(...validateTaskShape(task, policy));
  if (!Array.isArray(changedFiles) || changedFiles.length === 0) {
    errors.push('No changed files found between base and head');
  }

  const scopes = normalizeScopeList(task?.write_scope);
  const forbidden = normalizeScopeList(task?.forbidden_paths);
  let effectiveRisk = task?.risk in RISK_ORDER ? task.risk : 'P0';
  let uiTouched = false;

  for (const file of changedFiles) {
    if (matchesAny(file, policy.human_only_paths)) {
      errors.push('human-only path must not be changed by an agent branch: ' + file);
    }
    if (!matchesAny(file, scopes)) {
      errors.push('changed file is outside write_scope: ' + file);
    }
    if (matchesAny(file, forbidden)) {
      errors.push('changed file is in forbidden_paths: ' + file);
    }
    if (matchesAny(file, policy.p2_patterns)) effectiveRisk = maxRisk(effectiveRisk, 'P2');
    if (matchesAny(file, policy.p1_paths) || matchesAny(file, policy.protected_paths)) {
      effectiveRisk = maxRisk(effectiveRisk, 'P1');
    }
    if (matchesAny(file, policy.ui_paths)) uiTouched = true;
  }

  if (task?.risk in RISK_ORDER && RISK_ORDER[effectiveRisk] > RISK_ORDER[task.risk]) {
    errors.push('task.risk ' + task.risk + ' is too low for the changed files; required risk is at least ' + effectiveRisk);
  }
  if (RISK_ORDER[effectiveRisk] > 0) {
    if (task?.window === 'night') {
      errors.push('night window is only allowed for P0 tasks with no protected/P1/P2 paths');
    }
    if (!hasValidApproval(task)) {
      errors.push(effectiveRisk + ' work requires human pre-approval: approval.required=true plus approver, record, approved_at');
    }
  }
  if (task?.window === 'night') {
    if (task.risk !== 'P0') errors.push('night window requires task.risk P0');
  }

  const verification = task?.verification;
  if (uiTouched) {
    base.uiEvidenceRequired = true;
    const flows = Array.isArray(verification?.ui_flows) ? verification.ui_flows : [];
    if (flows.length === 0) errors.push('UI interaction paths changed: task.verification.ui_flows must list at least one flow');
    if (verification?.record_video !== true) errors.push('UI interaction paths changed: task.verification.record_video must be true');
  }

  const budget = task?.budget;
  const limit = policy.limits?.[effectiveRisk];
  if (limit && budget) {
    if (Number.isInteger(budget.tokens) && budget.tokens > limit.max_tokens) {
      errors.push('budget.tokens exceeds ' + effectiveRisk + ' limit (' + limit.max_tokens + ')');
    }
    if (Number.isInteger(budget.max_attempts) && budget.max_attempts > limit.max_attempts) {
      errors.push('budget.max_attempts exceeds ' + effectiveRisk + ' limit (' + limit.max_attempts + ')');
    }
  }
  if (task?.window === 'night' && policy.night && Number.isInteger(budget?.tokens) && budget.tokens > policy.night.max_tokens_per_task) {
    errors.push('night task budget.tokens exceeds night per-task limit (' + policy.night.max_tokens_per_task + ')');
  }

  return {
    ...base,
    ok: errors.length === 0,
    errors,
    effectiveRisk,
    uiEvidenceRequired: uiTouched,
  };
}

function git(repo, args) {
  return execFileSync('git', ['-C', repo, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function gitShow(repo, ref, path) {
  try {
    return execFileSync('git', ['-C', repo, 'show', ref + ':' + path], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 4 * 1024 * 1024,
    });
  } catch {
    return null;
  }
}

export function runGuard({ repo = process.cwd(), base = 'main', head = 'HEAD', title = '', branch = '' } = {}) {
  let resolvedBranch = branch;
  if (!resolvedBranch) {
    resolvedBranch = git(repo, ['rev-parse', '--abbrev-ref', 'HEAD']);
  }
  if (!resolvedBranch.startsWith('agent/')) {
    return { status: 'skipped', skipped: true, branch: resolvedBranch, message: 'non-agent branch: human review path; agent guard skipped' };
  }
  const ids = parsePrTitle(title);
  if (ids.length !== 1) {
    return {
      status: 'fail',
      skipped: false,
      branch: resolvedBranch,
      errors: ['PR title must contain exactly one [agent:<task-id>] marker (got ' + ids.length + ')'],
    };
  }
  const taskId = ids[0];
  if (!SAFE_TASK_PATH_RE.test(taskId)) {
    return { status: 'fail', skipped: false, branch: resolvedBranch, errors: ['invalid task id in PR title: ' + taskId] };
  }
  const rawPolicy = gitShow(repo, base, '.agent/policy.json');
  if (!rawPolicy) {
    return { status: 'fail', skipped: false, branch: resolvedBranch, errors: ['missing base policy: ' + base + ':.agent/policy.json (was Phase 0 merged to the base branch?)'] };
  }
  const rawTask = gitShow(repo, base, '.agent/tasks/' + taskId + '.json');
  if (!rawTask) {
    return { status: 'fail', skipped: false, branch: resolvedBranch, errors: ['missing base task packet: ' + base + ':.agent/tasks/' + taskId + '.json (human must merge the frozen task to the base branch first)'] };
  }
  let policy;
  let task;
  try {
    policy = JSON.parse(rawPolicy);
  } catch (error) {
    return { status: 'fail', skipped: false, branch: resolvedBranch, errors: ['base policy is not valid JSON: ' + error.message] };
  }
  try {
    task = JSON.parse(rawTask);
  } catch (error) {
    return { status: 'fail', skipped: false, branch: resolvedBranch, errors: ['base task packet is not valid JSON: ' + error.message] };
  }
  let changedFiles = [];
  try {
    const out = git(repo, ['diff', '--name-only', '--no-renames', base + '...' + head]);
    changedFiles = out ? out.split('\n').map((line) => line.trim()).filter(Boolean) : [];
  } catch (error) {
    return { status: 'fail', skipped: false, branch: resolvedBranch, errors: ['git diff failed for ' + base + '...' + head + ': ' + String(error.message || error).split('\n')[0]] };
  }
  const result = evaluateAgentPr({ task, changedFiles, policy, title, branch: resolvedBranch });
  return { ...result, status: result.ok ? 'pass' : 'fail', branch: resolvedBranch, taskId, base, head };
}

function parseArgs(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg === '--base' || arg === '--head' || arg === '--title' || arg === '--branch') {
      options[arg.slice(2)] = argv[i + 1] ?? '';
      i += 1;
    } else {
      throw new Error('unknown option: ' + arg);
    }
  }
  return options;
}

const USAGE = [
  'Usage: node scripts/agent-guard.mjs [--base main] [--head HEAD] [--title "<PR title>"] [--branch <branch>]',
  '',
  'Plan A guard: agent branches (agent/<task-id>) are checked against the frozen',
  'task packet and policy on the base branch. Non-agent branches are skipped.',
  'Required PR title marker: [agent:<task-id>]',
].join('\n');

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error('[FAIL] ' + error.message + '\n' + USAGE);
    process.exitCode = 2;
    return;
  }
  if (options.help) {
    console.log(USAGE);
    return;
  }
  try {
    const result = runGuard({
      repo: process.cwd(),
      base: options.base ?? process.env.AGENT_GUARD_BASE ?? 'main',
      head: options.head ?? process.env.AGENT_GUARD_HEAD ?? 'HEAD',
      title: options.title ?? process.env.PR_TITLE ?? '',
      branch: options.branch ?? process.env.AGENT_GUARD_BRANCH ?? '',
    });
    if (result.status === 'skipped') {
      console.log('[SKIP] ' + result.message + ' (branch: ' + result.branch + ')');
      return;
    }
    console.log('Agent Guard — task ' + result.taskId + ' | base ' + result.base + ' | head ' + result.head);
    console.log('branch: ' + result.branch + ' | effective risk: ' + result.effectiveRisk + (result.uiEvidenceRequired ? ' | UI evidence required' : ''));
    if (result.ok) {
      console.log('[PASS] scope, risk, approval, UI evidence declaration, and budget checks passed.');
      console.log('Changed files (' + result.changedFiles.length + '): ' + result.changedFiles.join(', '));
      console.log('Still required before merge: actual test logs, raw UI video/trace when applicable, independent acceptance, and human merge.');
      return;
    }
    console.error('[FAIL] Agent guard rejected this PR:');
    for (const error of result.errors) console.error('  - ' + error);
    process.exitCode = 1;
  } catch (error) {
    console.error('[FAIL] agent guard could not run: ' + (error?.message ?? error));
    process.exitCode = 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
