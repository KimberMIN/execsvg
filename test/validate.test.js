import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateSvg, metricsOf, SPEC_VERSION } from '../src/validate.js';
import { analyzeSamples, serializeAudioElement } from '../src/audio.js';
import { SVG_NS } from '../src/xml.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const sample = (name) => readFileSync(join(ROOT, 'samples', name), 'utf8');

test('all four bundled samples validate and expose the four code types', () => {
  const staticReport = validateSvg(sample('ink-garden.svg'));
  assert.equal(staticReport.ok, true);
  assert.equal(staticReport.spec, SPEC_VERSION);
  assert.ok(staticReport.stats.shapes >= 30);
  assert.equal(staticReport.stats.animations, 0);
  assert.ok(staticReport.tree.some((node) => node.id === 'ridges-far'));

  const motion = validateSvg(sample('morning-rise.svg'));
  assert.equal(motion.ok, true);
  assert.ok(motion.stats.animations >= 4);
  assert.ok(motion.tree.some((node) => node.id === 'sun'));

  const poem = validateSvg(sample('poem-chunxiao.svg'));
  assert.equal(poem.ok, true);
  assert.ok(poem.stats.texts >= 8);
  const metrics = metricsOf(sample('poem-chunxiao.svg'), poem);
  assert.ok(metrics.editableText.includes('春眠不觉晓'));
  assert.ok(metrics.editableText.includes('孟浩然'));

  const card = validateSvg(sample('chime-card.svg'));
  assert.equal(card.ok, true);
  assert.equal(card.stats.audioTracks, 1);
  assert.equal(card.audio.rate, 16000);
  assert.ok(card.stats.cosineRows >= 50);
  assert.equal(card.stats.bands, 11);
  assert.ok(card.issues.some((i) => i.code === 'script.inline' && i.severity === 'warning'));
});

test('dangerous SVG features are rejected with actionable codes', () => {
  const external = validateSvg(
    `<svg xmlns="${SVG_NS}" viewBox="0 0 100 100"><g id="a"><use href="https://example.com/x.svg#p"/></g></svg>`
  );
  assert.equal(external.ok, false);
  assert.ok(external.issues.some((i) => i.code === 'attr.external-reference'));

  const event = validateSvg(
    `<svg xmlns="${SVG_NS}" viewBox="0 0 100 100"><g id="a"><rect width="10" height="10" onclick="x()"/></g></svg>`
  );
  assert.equal(event.ok, false);
  assert.ok(event.issues.some((i) => i.code === 'attr.event-handler'));

  const duplicate = validateSvg(
    `<svg xmlns="${SVG_NS}" viewBox="0 0 100 100"><g id="a"><rect width="10" height="10"/></g><g id="a"><circle cx="5" cy="5" r="3"/></g></svg>`
  );
  assert.equal(duplicate.ok, false);
  assert.ok(duplicate.issues.some((i) => i.code === 'id.duplicate'));

  const dangling = validateSvg(
    `<svg xmlns="${SVG_NS}" viewBox="0 0 100 100"><g id="a"><rect width="10" height="10" fill="url(#nope)"/></g></svg>`
  );
  assert.equal(dangling.ok, false);
  assert.ok(dangling.issues.some((i) => i.code === 'ref.unresolved'));

  const doctype = validateSvg(`<!DOCTYPE svg [<!ENTITY x "y">]><svg xmlns="${SVG_NS}" viewBox="0 0 10 10"/>`);
  assert.equal(doctype.ok, false);
  assert.ok(doctype.issues.some((i) => i.code === 'xml.parse'));

  const unknown = validateSvg(
    `<svg xmlns="${SVG_NS}" viewBox="0 0 100 100"><g id="a"><foreignObject width="10" height="10"/></g></svg>`
  );
  assert.equal(unknown.ok, false);
  assert.ok(unknown.issues.some((i) => i.code === 'element.unknown'));

  const css = validateSvg(
    `<svg xmlns="${SVG_NS}" viewBox="0 0 100 100"><g id="a"><style>@import url("https://evil.test/x.css");</style><rect width="10" height="10"/></g></svg>`
  );
  assert.equal(css.ok, false);
  assert.ok(css.issues.some((i) => i.code === 'css.import'));
});

test('staticOnly mode rejects animation, script and audio', () => {
  const motion = validateSvg(sample('morning-rise.svg'), { staticOnly: true });
  assert.equal(motion.ok, false);
  assert.ok(motion.issues.some((i) => i.code === 'animation.not-static'));

  const card = validateSvg(sample('chime-card.svg'), { staticOnly: true });
  assert.equal(card.ok, false);
  assert.ok(card.issues.some((i) => i.code === 'script.forbidden'));
  assert.ok(card.issues.some((i) => i.code === 'audio.not-static'));

  const staticOk = validateSvg(sample('ink-garden.svg'), { staticOnly: true });
  assert.equal(staticOk.ok, true);
});

test('malformed XML never throws out of the validator', () => {
  const report = validateSvg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><g></svg>');
  assert.equal(report.ok, false);
  assert.equal(report.issues[0].code, 'xml.parse');
  const notSvg = validateSvg('hello');
  assert.equal(notSvg.ok, false);
  assert.equal(notSvg.issues[0].code, 'xml.parse');
  const wrongRoot = validateSvg('<html/>');
  assert.equal(wrongRoot.ok, false);
  assert.equal(wrongRoot.issues[0].code, 'root.not-svg');
});

test('AudioSVG is accepted both directly and through the av-export-audio metadata wrapper', () => {
  const samples = new Float32Array(3200);
  for (let i = 0; i < samples.length; i++) samples[i] = 0.3 * Math.sin((2 * Math.PI * 440 * i) / 16000);
  const markup = serializeAudioElement(analyzeSamples(samples));
  const direct = validateSvg(`<svg xmlns="${SVG_NS}" viewBox="0 0 100 100"><g id="a"><rect width="10" height="10"/></g>${markup}</svg>`);
  assert.equal(direct.ok, true);
  assert.equal(direct.audio.duration, 0.2);
  assert.equal(direct.stats.audioTracks, 1);

  const wrapped = `<svg xmlns="${SVG_NS}" viewBox="0 0 100 100"><g id="a"><rect width="10" height="10"/></g><metadata id="av-export-audio"><![CDATA[<svg xmlns="${SVG_NS}" viewBox="0 0 600 160"><g id="audio-sound"><metadata>${markup}</metadata></g></svg>]]></metadata></svg>`;
  const metaReport = validateSvg(wrapped);
  assert.equal(metaReport.ok, true);
  assert.equal(metaReport.stats.audioTracks, 1);
  assert.ok(metaReport.stats.cosineRows > 0);
});

test('layer tree nests named groups and counts descendants', () => {
  const report = validateSvg(
    `<svg xmlns="${SVG_NS}" viewBox="0 0 100 100"><g id="scene"><g id="hill"><rect width="50" height="20"/></g><g id="sun"><circle cx="70" cy="20" r="10"/></g></g><g id="caption"><text x="5" y="90">你好</text></g></svg>`
  );
  assert.equal(report.ok, true);
  assert.equal(report.tree.length, 2);
  assert.equal(report.tree[0].id, 'scene');
  assert.equal(report.tree[0].children.length, 2);
  assert.equal(report.tree[0].elements, 2);
});
