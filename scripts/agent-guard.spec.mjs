import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  evaluateAgentPr,
  globToRegExp,
  matchesAny,
  parsePrTitle,
  validateTaskShape,
} from './agent-guard.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const POLICY = JSON.parse(readFileSync(join(ROOT, '.agent/policy.json'), 'utf8'));
const SCRIPT = join(ROOT, 'scripts/agent-guard.mjs');

function makeTask(overrides = {}) {
  return {
    id: 'pilot-001',
    title: 'Studio 图层列表支持键盘折叠',
    risk: 'P0',
    window: 'day',
    owner: 'dev-agent',
    write_scope: ['studio/**', 'test/studio.test.js'],
    forbidden_paths: ['samples/**'],
    acceptance: [{ id: 'AC1', given: '已打开图层树', when: '按键折叠', then: '折叠状态正确', evidence: ['e2e_video'] }],
    verification: { commands: ['npm test'], ui_flows: ['studio-load-sample'], record_video: true, bombadil: false },
    budget: { tokens: 150000, wall_minutes: 90, max_attempts: 3 },
    approval: { required: false, approver: null, record: null, approved_at: null },
    ...overrides,
  };
}

function evaluate(overrides = {}, changedFiles = ['studio/app.js'], options = {}) {
  const task = makeTask(overrides);
  return evaluateAgentPr({
    task,
    changedFiles,
    policy: POLICY,
    title: options.title ?? '[agent:' + task.id + '] Studio 图层键盘折叠',
    branch: options.branch ?? 'agent/' + task.id,
  });
}

function approved(overrides = {}) {
  return {
    risk: 'P1',
    window: 'day',
    write_scope: ['src/validate.js'],
    approval: { required: true, approver: 'KimberMIN', record: 'https://example.feishu.cn/docx/example', approved_at: '2026-12-31T10:00:00+08:00' },
    budget: { tokens: 300000, wall_minutes: 180, max_attempts: 2 },
    ...overrides,
  };
}

test('glob matching stays repo-relative and supports **, *, ?', () => {
  assert.ok(globToRegExp('studio/**').test('studio/app.js'));
  assert.ok(globToRegExp('studio/**').test('studio/nested/deep.js'));
  assert.ok(!globToRegExp('studio/**').test('src/studio/app.js'));
  assert.ok(matchesAny('.env', ['**/.env*']));
  assert.ok(matchesAny('config/.env.local', ['**/.env*']));
  assert.ok(matchesAny('src/payments/pay.js', ['**/payments/**']));
  assert.ok(matchesAny('src/login/session.js', ['**/login/**']));
  assert.ok(!matchesAny('src/validate2.js', ['src/validate.js']));
  assert.ok(matchesAny('scripts/agent-guard.mjs', ['scripts/agent-*.mjs']));
});

test('PR title parser accepts one task marker and rejects malformed markers', () => {
  assert.deepEqual(parsePrTitle('[agent:pilot-001] Studio 图层键盘折叠'), ['pilot-001']);
  assert.deepEqual(parsePrTitle('Fix studio [agent:pilot-001] [agent:pilot-002]'), ['pilot-001', 'pilot-002']);
  assert.deepEqual(parsePrTitle('Fix studio'), []);
  assert.deepEqual(parsePrTitle('[agent:Bad_ID] x'), []);
});

test('non-agent branch is skipped by the guard', () => {
  const result = evaluate({}, ['README.md'], { branch: 'phase0/execsvg-guardrails' });
  assert.equal(result.ok, true);
  assert.equal(result.skipped, true);
});

test('valid P0 UI task passes and declares UI evidence required', () => {
  const result = evaluate();
  assert.equal(result.ok, true, result.errors.join('; '));
  assert.equal(result.skipped, false);
  assert.equal(result.effectiveRisk, 'P0');
  assert.equal(result.uiEvidenceRequired, true);
});

test('changed file outside write_scope and forbidden path are rejected', () => {
  const outside = evaluate({}, ['studio/app.js', 'README.md']);
  assert.equal(outside.ok, false);
  assert.ok(outside.errors.some((error) => error.includes('outside write_scope')));
  const forbidden = evaluate({}, ['studio/app.js', 'samples/chime-card.svg']);
  assert.equal(forbidden.ok, false);
  assert.ok(forbidden.errors.some((error) => error.includes('forbidden_paths')));
});

test('P0 node touching a protected path is rejected without P1 approval', () => {
  const result = evaluate({ write_scope: ['.github/**'] }, ['.github/workflows/test.yml']);
  assert.equal(result.ok, false);
  assert.equal(result.effectiveRisk, 'P1');
  assert.ok(result.errors.some((error) => error.includes('too low')));
  assert.ok(result.errors.some((error) => error.includes('pre-approval')));
});

test('P1 work needs a valid approval, day window, and within budget', () => {
  const result = evaluate(approved(), ['src/validate.js']);
  assert.equal(result.ok, true, result.errors.join('; '));
  assert.equal(result.effectiveRisk, 'P1');

  const withoutRecord = evaluate(approved({ approval: { required: true, approver: 'KimberMIN', record: '', approved_at: '' } }), ['src/validate.js']);
  assert.equal(withoutRecord.ok, false);
  assert.ok(withoutRecord.errors.some((error) => error.includes('pre-approval')));

  const night = evaluate(approved({ window: 'night' }), ['src/validate.js']);
  assert.equal(night.ok, false);
  assert.ok(night.errors.some((error) => error.includes('night window')));

  const overBudget = evaluate(approved({ budget: { tokens: 300001, wall_minutes: 180, max_attempts: 2 } }), ['src/validate.js']);
  assert.equal(overBudget.ok, false);
  assert.ok(overBudget.errors.some((error) => error.includes('budget.tokens')));
});

test('P2 patterns force P2 and cannot run at night', () => {
  const p1TaskOnLoginPath = evaluate(
    approved({ write_scope: ['src/login/**'] }),
    ['src/login/session.js'],
  );
  assert.equal(p1TaskOnLoginPath.ok, false);
  assert.equal(p1TaskOnLoginPath.effectiveRisk, 'P2');
  assert.ok(p1TaskOnLoginPath.errors.some((error) => error.includes('at least P2')));

  const p2 = evaluate(
    approved({ risk: 'P2', write_scope: ['src/login/**'], budget: { tokens: 300000, wall_minutes: 180, max_attempts: 1 } }),
    ['src/login/session.js'],
  );
  assert.equal(p2.ok, true, p2.errors.join('; '));
  assert.equal(p2.effectiveRisk, 'P2');

  const p2Night = evaluate(
    approved({ risk: 'P2', window: 'night', write_scope: ['src/login/**'], budget: { tokens: 300000, wall_minutes: 180, max_attempts: 1 } }),
    ['src/login/session.js'],
  );
  assert.equal(p2Night.ok, false);
  assert.ok(p2Night.errors.some((error) => error.includes('night window')));
});

test('UI paths require declared flows and recording; human-only paths stay human', () => {
  const noVideo = evaluate(
    { verification: { commands: ['npm test'], ui_flows: [], record_video: false } },
    ['studio/app.js'],
  );
  assert.equal(noVideo.ok, false);
  assert.ok(noVideo.errors.some((error) => error.includes('ui_flows')));
  assert.ok(noVideo.errors.some((error) => error.includes('record_video')));

  const humanOnly = evaluate(
    approved({ risk: 'P1', write_scope: ['.agent/**'] }),
    ['.agent/tasks/pilot-001.json'],
  );
  assert.equal(humanOnly.ok, false);
  assert.ok(humanOnly.errors.some((error) => error.includes('human-only')));
});

test('task shape rejects broad scopes, missing acceptance, and mismatched branch/title', () => {
  const errors = validateTaskShape(makeTask({ write_scope: ['**'], acceptance: [], verification: { commands: [] } }), POLICY);
  assert.ok(errors.some((error) => error.includes('too broad')));
  assert.ok(errors.some((error) => error.includes('acceptance')));
  assert.ok(errors.some((error) => error.includes('commands')));

  const wrongBranch = evaluate({}, ['studio/app.js'], { branch: 'agent/pilot-999' });
  assert.equal(wrongBranch.ok, false);
  assert.ok(wrongBranch.errors.some((error) => error.includes('branch must be exactly')));
  const wrongTitle = evaluate({}, ['studio/app.js'], { title: 'Studio 图层键盘折叠' });
  assert.equal(wrongTitle.ok, false);
  assert.ok(wrongTitle.errors.some((error) => error.includes('marker')));
});

test('CLI guard reads task and policy from base and rejects out-of-scope commits', () => {
  const dir = mkdtempSync(join(tmpdir(), 'execsvg-agent-guard-'));
  try {
    const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    git('init', '-b', 'main');
    git('config', 'user.name', 'Phase 0 Test');
    git('config', 'user.email', 'phase0-test@example.invalid');
    mkdirSync(join(dir, '.agent/tasks'), { recursive: true });
    mkdirSync(join(dir, 'studio'), { recursive: true });
    writeFileSync(join(dir, '.agent/policy.json'), JSON.stringify(POLICY, null, 2));
    writeFileSync(join(dir, '.agent/tasks/pilot-001.json'), JSON.stringify(makeTask(), null, 2));
    writeFileSync(join(dir, 'studio/app.js'), 'export const version = 1;\n');
    git('add', '.');
    git('commit', '-m', 'base');
    git('checkout', '-b', 'agent/pilot-001');
    writeFileSync(join(dir, 'studio/app.js'), 'export const version = 2;\n');
    git('add', 'studio/app.js');
    git('commit', '-m', 'allowed change');

    const args = (branch = 'agent/pilot-001', title = '[agent:pilot-001] Studio 图层键盘折叠') => [
      SCRIPT,
      '--base', 'main',
      '--head', 'HEAD',
      '--title', title,
      '--branch', branch,
    ];
    const passed = spawnSync(process.execPath, args(), { cwd: dir, encoding: 'utf8' });
    assert.equal(passed.status, 0, passed.stderr || passed.stdout);
    assert.match(passed.stdout, /\[PASS\]/);

    const skipped = spawnSync(process.execPath, args('docs/phase0', 'docs update'), { cwd: dir, encoding: 'utf8' });
    assert.equal(skipped.status, 0, skipped.stderr || skipped.stdout);
    assert.match(skipped.stdout, /\[SKIP\]/);

    writeFileSync(join(dir, 'README.md'), 'out of scope\n');
    git('add', 'README.md');
    git('commit', '-m', 'out of scope change');
    const failed = spawnSync(process.execPath, args(), { cwd: dir, encoding: 'utf8' });
    assert.equal(failed.status, 1, failed.stderr || failed.stdout);
    assert.match(failed.stderr, /outside write_scope/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
