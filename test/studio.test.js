import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startStudio } from '../src/studio-server.js';
import { findChrome } from '../src/render.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const card = readFileSync(join(ROOT, 'samples', 'chime-card.svg'), 'utf8');

async function withStudio(fn) {
  const studio = await startStudio({ port: 0 });
  try {
    await fn(studio.url);
  } finally {
    await studio.close();
  }
}

test('Studio serves UI and sample list', async () => {
  await withStudio(async (base) => {
    const html = await (await fetch(base + '/')).text();
    assert.match(html, /ExecSVG Studio/);
    assert.match(html, /id="code"|sampleSelect/);
    const { samples } = await (await fetch(base + '/api/samples')).json();
    assert.deepEqual(samples.map((s) => s.name), ['chime-card.svg', 'ink-garden.svg', 'morning-rise.svg', 'poem-chunxiao.svg']);
    const text = await (await fetch(base + '/api/samples/chime-card.svg')).text();
    assert.equal(text.length, card.length);
    const traversal = await fetch(base + '/api/samples/..%2Fpackage.json');
    assert.equal(traversal.status, 400);
  });
});

test('Studio validates, decodes audio and rejects invalid render requests', async () => {
  await withStudio(async (base) => {
    const report = await (
      await fetch(base + '/api/validate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ svg: card }),
      })
    ).json();
    assert.equal(report.ok, true);
    assert.equal(report.audio.rate, 16000);
    assert.ok(report.tree.length >= 4);

    const wav = await fetch(base + '/api/audio', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ svg: card }),
    });
    assert.equal(wav.status, 200);
    assert.match(wav.headers.get('content-type'), /audio\/wav/);
    const bytes = Buffer.from(await wav.arrayBuffer());
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
    assert.ok(bytes.length > 50000);

    const invalid = await fetch(base + '/api/render', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><g id="a"><use href="https://x.test/a.svg#a"/></g></svg>' }),
    });
    assert.equal(invalid.status, 422);

    const noAudio = await fetch(base + '/api/audio', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><g id="a"><rect width="1" height="1"/></g></svg>' }),
    });
    assert.equal(noAudio.status, 404);
  });
});

test('Studio renders a PNG through the API', { skip: !findChrome() }, async () => {
  await withStudio(async (base) => {
    const response = await fetch(base + '/api/render', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ svg: card, scale: 1 }),
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /image\/png/);
    const png = Buffer.from(await response.arrayBuffer());
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(png.readUInt32BE(16), 960);
    assert.equal(png.readUInt32BE(20), 560);
  });
});
