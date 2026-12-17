import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { findChrome } from '../src/render.js';
import { startStudio } from '../src/studio-server.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const chrome = findChrome();

test('browser runtime decodes audio, plays on gesture and drives animations', { skip: !chrome, timeout: 30000 }, async () => {
  const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 760 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(pathToFileURL(join(ROOT, 'samples', 'chime-card.svg')).href);
    await page.waitForFunction(() => document.documentElement.getAttribute('data-audio-state') === 'ready');
    const info = await page.evaluate(() => ({ duration: window.__execsvgRuntime.duration, rate: window.__execsvgRuntime.rate }));
    assert.equal(info.duration, 3.2);
    assert.equal(info.rate, 16000);

    await page.mouse.click(420, 320);
    await page.waitForFunction(() => document.documentElement.getAttribute('data-audio-state') === 'playing');
    await page.waitForTimeout(450);
    const during = await page.evaluate(() => ({
      state: document.documentElement.getAttribute('data-audio-state'),
      time: Number(document.documentElement.getAttribute('data-audio-time')),
      animations: document.getAnimations().map((a) => ({ state: a.playState, t: Number(a.currentTime ?? 0) })),
    }));
    assert.equal(during.state, 'playing');
    assert.ok(during.time > 0.2, `expected time to advance, got ${during.time}`);
    assert.ok(during.animations.length >= 2);
    assert.ok(during.animations.every((a) => a.state === 'paused'));
    assert.ok(during.animations.some((a) => a.t > 200));

    await page.waitForFunction(() => document.documentElement.getAttribute('data-audio-state') === 'ended', null, { timeout: 6000 });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('Studio UI loads a sample, shows four chips and reacts to edits', { skip: !chrome, timeout: 30000 }, async () => {
  const studio = await startStudio({ port: 0 });
  const browser = await chromium.launch({ executablePath: chrome, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    await page.goto(studio.url, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.querySelector('#statusText')?.textContent.includes('通过'));
    const chips = await page.evaluate(() => [...document.querySelectorAll('#kindChips .chip:not(.off)')].map((e) => e.textContent));
    assert.deepEqual(chips, ['CodeImage', 'CodeVideo', 'CodeLanguage', 'CodeAudio']);
    assert.match(await page.getAttribute('#frame', 'src'), /^blob:/);

    await page.selectOption('#sampleSelect', 'morning-rise.svg');
    await page.waitForFunction(() => document.querySelector('#code')?.value.includes('晨光'));
    await page.waitForFunction(() => document.querySelector('#statusText')?.textContent === '通过');

    await page.click('[data-tab="layers"]');
    const layers = await page.evaluate(() => [...document.querySelectorAll('#tab-layers .layer-id')].map((e) => e.textContent));
    assert.ok(layers.includes('#sun'));

    await page.evaluate(() => {
      const code = document.querySelector('#code');
      code.value = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g id="a"><rect width="10" height="10"></g></svg>';
      code.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.waitForFunction(() => document.querySelector('#statusText')?.textContent.includes('错误'));
    const codes = await page.evaluate(() => [...document.querySelectorAll('#tab-report .issue-code')].map((e) => e.textContent));
    assert.ok(codes.some((c) => c.includes('xml.parse')));
  } finally {
    await browser.close();
    await studio.close();
  }
});
