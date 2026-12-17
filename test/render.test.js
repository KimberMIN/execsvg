import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findChrome, renderSvgSourceToPng, RenderError } from '../src/render.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const chrome = findChrome();

test('headless Chrome renders a static sample to a real PNG', { skip: !chrome }, () => {
  const work = mkdtempSync(join(tmpdir(), 'execsvg-test-render-'));
  try {
    const source = readFileSync(join(ROOT, 'samples', 'ink-garden.svg'), 'utf8');
    const out = join(work, 'out.png');
    const result = renderSvgSourceToPng(source, out, { scale: 1 });
    assert.equal(result.cssWidth, 960);
    assert.equal(result.cssHeight, 560);
    const png = readFileSync(out);
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(png.readUInt32BE(16), 960);
    assert.equal(png.readUInt32BE(20), 560);
    assert.ok(png.length > 1000);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test('rendering rejects an SVG without a valid viewBox', () => {
  assert.throws(() => renderSvgSourceToPng('<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>', '/tmp/execsvg-never.png'), (error) => error instanceof RenderError);
});
