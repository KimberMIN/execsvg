#!/usr/bin/env node
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateSvg, metricsOf } from '../src/validate.js';
import { renderSvgSourceToPng, findChrome } from '../src/render.js';
import { decodeAudioSourceToWav } from '../src/audio.js';

const BENCH_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(BENCH_DIR, '..');

function readCases() {
  return JSON.parse(readFileSync(join(BENCH_DIR, 'cases.json'), 'utf8'));
}

function checkCase(testCase, { render }) {
  const source = testCase.inline ?? readFileSync(join(ROOT, testCase.file), 'utf8');
  const report = validateSvg(source, { staticOnly: !!testCase.staticOnly });
  const metrics = metricsOf(source, report);
  const expect = testCase.expect ?? {};
  const checks = [];
  const check = (name, pass, detail) => checks.push({ name, pass: !!pass, detail });
  if ('valid' in expect) check('valid', report.ok === expect.valid, `ok=${report.ok}`);
  for (const code of expect.errorCodesInclude ?? []) {
    const hit = report.issues.some((i) => i.severity === 'error' && i.code === code);
    check(`error:${code}`, hit, hit ? 'present' : 'missing');
  }
  for (const code of expect.warningCodesInclude ?? []) {
    const hit = report.issues.some((i) => i.severity === 'warning' && i.code === code);
    check(`warning:${code}`, hit, hit ? 'present' : 'missing');
  }
  const m = expect.metrics ?? {};
  if (m.namedGroupsMin !== undefined) check('namedGroups', metrics.namedGroups >= m.namedGroupsMin, `${metrics.namedGroups} >= ${m.namedGroupsMin}`);
  if (m.pathsMin !== undefined) check('paths', metrics.paths >= m.pathsMin, `${metrics.paths} >= ${m.pathsMin}`);
  if (m.textsMin !== undefined) check('texts', metrics.texts >= m.textsMin, `${metrics.texts} >= ${m.textsMin}`);
  if (m.animationsMin !== undefined) check('animations', metrics.animations >= m.animationsMin, `${metrics.animations} >= ${m.animationsMin}`);
  if (m.animationsEquals !== undefined) check('animations', metrics.animations === m.animationsEquals, `${metrics.animations} == ${m.animationsEquals}`);
  if (m.scriptsEquals !== undefined) check('scripts', metrics.scripts === m.scriptsEquals, `${metrics.scripts} == ${m.scriptsEquals}`);
  if (m.audioTracksEquals !== undefined) check('audioTracks', report.stats.audioTracks === m.audioTracksEquals, `${report.stats.audioTracks} == ${m.audioTracksEquals}`);
  for (const needle of m.textIncludes ?? []) {
    const hit = metrics.editableText.some((t) => t.includes(needle));
    check(`text:${needle}`, hit, hit ? 'present' : 'missing');
  }
  let audio = null;
  if (m.audio) {
    const a = m.audio;
    if (report.audio) {
      if (a.minDuration !== undefined) check('audio.duration', report.audio.duration >= a.minDuration, `${report.audio.duration}s >= ${a.minDuration}s`);
      if (a.maxDuration !== undefined) check('audio.duration', report.audio.duration <= a.maxDuration, `${report.audio.duration}s <= ${a.maxDuration}s`);
      if (a.rate !== undefined) check('audio.rate', report.audio.rate === a.rate, `${report.audio.rate} == ${a.rate}`);
      if (a.minCosineRows !== undefined) check('audio.cosineRows', report.stats.cosineRows >= a.minCosineRows, `${report.stats.cosineRows} >= ${a.minCosineRows}`);
      if (a.minBands !== undefined) check('audio.bands', report.stats.bands >= a.minBands, `${report.stats.bands} >= ${a.minBands}`);
      if (a.minRms !== undefined) {
        const decoded = decodeAudioSourceToWav(source);
        let sum = 0;
        for (const sample of decoded.samples) sum += sample * sample;
        const rms = Math.sqrt(sum / decoded.samples.length);
        audio = { duration: decoded.duration, peak: decoded.peak, rms };
        check('audio.decodeRms', rms >= a.minRms, `${rms.toFixed(4)} >= ${a.minRms}`);
      }
    } else {
      check('audio.present', false, 'no AudioSVG track parsed');
    }
  }
  let rendered = null;
  if (render && expect.render) {
    if (!report.ok) {
      check('render', false, 'skipped: validation failed');
    } else if (!findChrome()) {
      check('render', false, 'Chrome not found');
    } else {
      const work = mkdtempSync(join(tmpdir(), 'execsvg-bench-'));
      try {
        const started = Date.now();
        const out = join(work, 'out.png');
        const result = renderSvgSourceToPng(source, out, { scale: 1 });
        rendered = { ms: Date.now() - started, bytes: result.bytes, width: result.cssWidth, height: result.cssHeight };
        check('render', result.bytes > 1000, `${result.bytes} bytes in ${rendered.ms} ms`);
      } catch (error) {
        check('render', false, error.message);
      } finally {
        rmSync(work, { recursive: true, force: true });
      }
    }
  }
  return {
    id: testCase.id,
    title: testCase.title,
    category: testCase.category,
    pass: checks.every((c) => c.pass),
    checks,
    stats: report.stats,
    bytes: report.bytes,
    rendered,
    audio,
  };
}

export async function runBench({ render = true, json = false } = {}) {
  const suite = readCases();
  const results = suite.cases.map((testCase) => checkCase(testCase, { render }));
  const passed = results.filter((r) => r.pass).length;
  const summary = { suite: suite.name, version: suite.version, total: results.length, passed, failed: results.length - passed, results };
  if (json) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(`${suite.name}  —  ${passed}/${results.length} passed`);
    for (const r of results) {
      const extra = r.rendered ? ` · render ${r.rendered.ms}ms/${r.rendered.bytes}B` : r.audio ? ` · audio rms ${r.audio.rms.toFixed(3)}` : '';
      console.log(`${r.pass ? '✓' : '✗'} ${r.id.padEnd(34)} ${r.category.padEnd(14)} ${String(r.bytes).padStart(6)}B${extra}`);
      for (const c of r.checks) {
        if (!c.pass) console.log(`    ✗ ${c.name} — ${c.detail}`);
      }
    }
    console.log(`\nscore ${(passed / results.length * 100).toFixed(1)}%  (${passed}/${results.length})`);
  }
  if (passed !== results.length) process.exitCode = 1;
  return summary;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  await runBench({ render: !process.argv.includes('--no-render'), json: process.argv.includes('--json') });
}
