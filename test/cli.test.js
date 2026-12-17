import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeWav } from '../src/wav.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CLI = join(ROOT, 'src', 'cli.js');

function run(...args) {
  return spawnSync(process.execPath, [CLI, ...args], { cwd: ROOT, encoding: 'utf8' });
}

test('execsvg validate reports JSON and exit codes', () => {
  const ok = run('validate', 'samples/ink-garden.svg', '--json');
  assert.equal(ok.status, 0, ok.stderr);
  const report = JSON.parse(ok.stdout);
  assert.equal(report.ok, true);
  assert.ok(report.stats.shapes > 20);

  const bad = run('validate', 'samples/morning-rise.svg', '--static-only', '--json');
  assert.equal(bad.status, 1);
  const badReport = JSON.parse(bad.stdout);
  assert.equal(badReport.ok, false);
});

test('execsvg inspect shows layers and audio summary', () => {
  const result = run('inspect', 'samples/chime-card.svg');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /g#waveform/);
  assert.match(result.stdout, /mdct-r16000-h512-q9-legacybg/);
});

test('execsvg audio-encode → audio-decode works end to end', () => {
  const work = mkdtempSync(join(tmpdir(), 'execsvg-test-cli-'));
  try {
    const rate = 16000;
    const samples = new Float32Array(rate);
    for (let i = 0; i < samples.length; i++) samples[i] = 0.35 * Math.sin((2 * Math.PI * 659.25 * i) / rate) * Math.exp(-(i / rate) * 2);
    const wavPath = join(work, 'tone.wav');
    const svgPath = join(work, 'tone.svg');
    const decodedPath = join(work, 'tone-decoded.wav');
    const markupPath = join(work, 'audio.xml');
    writeFileSync(wavPath, encodeWav(samples, rate));

    const encoded = run('audio-encode', wavPath, '-o', svgPath, '--title', '测试音', '--eyebrow', 'TEST · AUDIO', '--markup-out', markupPath, '--json');
    assert.equal(encoded.status, 0, encoded.stderr);
    const info = JSON.parse(encoded.stdout);
    assert.equal(info.output, svgPath);
    assert.equal(info.samples, rate);
    assert.match(readFileSync(svgPath, 'utf8'), /第一声|测试音/);
    assert.match(readFileSync(svgPath, 'utf8'), /data-audio-state/);
    assert.ok(readFileSync(markupPath, 'utf8').startsWith('<audio '));

    const validate = run('validate', svgPath, '--json');
    assert.equal(validate.status, 0, validate.stderr);
    const report = JSON.parse(validate.stdout);
    assert.equal(report.audio.rate, 16000);
    assert.equal(report.audio.duration, 1);

    const decoded = run('audio-decode', svgPath, '-o', decodedPath, '--json');
    assert.equal(decoded.status, 0, decoded.stderr);
    const decodeInfo = JSON.parse(decoded.stdout);
    assert.equal(decodeInfo.rate, 16000);
    assert.equal(decodeInfo.duration, 1);
    assert.ok(decodeInfo.peak > 0.1);
    assert.equal(readFileSync(decodedPath).toString('ascii', 0, 4), 'RIFF');
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test('execsvg --version and unknown command behave', () => {
  const version = run('--version');
  assert.equal(version.status, 0);
  assert.match(version.stdout.trim(), /^0\.1\.0$/);
  const bad = run('nope');
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /未知命令/);
});
