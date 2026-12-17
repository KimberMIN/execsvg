import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  analyzeSamples,
  decodeAudioSourceToWav,
  describeAudio,
  encodeWavBufferToAudio,
  extractAudio,
  serializeAudioElement,
  synthesizeAudio,
} from '../src/audio.js';
import { decodeWav, encodeWav, resampleLinear } from '../src/wav.js';
import { validateSvg } from '../src/validate.js';
import { SVG_NS } from '../src/xml.js';

function makeMelody(rate = 16000, duration = 1.2) {
  const n = Math.round(rate * duration);
  const out = new Float32Array(n);
  const notes = [440, 554.37, 659.25, 880];
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const index = Math.min(notes.length - 1, Math.floor(t / 0.3));
    const local = t - index * 0.3;
    const env = Math.min(1, local * 40) * Math.exp(-local * 4);
    out[i] = 0.5 * env * Math.sin(2 * Math.PI * notes[index] * t) + 0.08 * Math.sin(2 * Math.PI * notes[index] * 2 * t);
  }
  return out;
}

function rms(samples) {
  let sum = 0;
  for (const s of samples) sum += s * s;
  return Math.sqrt(sum / samples.length);
}

test('C-DCT analysis → markup → parse → synthesis roundtrip keeps the signal', () => {
  const source = makeMelody();
  const model = analyzeSamples(source);
  assert.equal(model.rate, 16000);
  assert.equal(model.hop, 512);
  assert.equal(model.length, source.length);
  assert.ok(model.gains.every((g) => g >= -200 && g <= 60));
  const markup = serializeAudioElement(model);
  assert.ok(markup.startsWith('<audio xmlns="urn:audio-mdct"'));
  assert.ok(markup.includes('profile="mdct-r16000-h512-q9-legacybg"'));

  const svg = `<svg xmlns="${SVG_NS}" viewBox="0 0 100 100"><g id="art"><rect width="10" height="10"/></g>${markup}</svg>`;
  const report = validateSvg(svg);
  assert.equal(report.ok, true);
  assert.equal(report.audio.rate, 16000);
  assert.equal(report.audio.duration, 1.2);
  const parsed = extractAudio(svg);
  assert.equal(parsed.source, 'direct');
  const decoded = synthesizeAudio(parsed.model);
  assert.equal(decoded.samples.length, source.length);
  assert.ok(decoded.peak <= 0.99 + 1e-6);
  let signal = 0;
  let error = 0;
  for (let i = 1000; i < source.length - 1000; i++) {
    const a = source[i];
    const b = decoded.samples[i];
    signal += a * a;
    error += (a - b) * (a - b);
  }
  const snr = 10 * Math.log10(signal / (error + 1e-12));
  assert.ok(snr > 12, `expected SNR > 12 dB, got ${snr.toFixed(2)} dB`);
});

test('silence encodes to silent bands and decodes to zeros', () => {
  const model = analyzeSamples(new Float32Array(4800));
  assert.ok(model.gains.every((g) => g === -200));
  const markup = serializeAudioElement(model);
  const parsed = extractAudio(`<svg xmlns="${SVG_NS}" viewBox="0 0 10 10">${markup}</svg>`);
  const decoded = synthesizeAudio(parsed.model);
  assert.equal(decoded.peak, 0);
  assert.equal(decoded.samples.length, 4800);
});

test('the metadata#av-export-audio CDATA wrapper is readable', () => {
  const model = analyzeSamples(makeMelody(16000, 0.4));
  const markup = serializeAudioElement(model);
  const wrapped = `<svg xmlns="${SVG_NS}" viewBox="0 0 100 100"><g id="a"><rect width="10" height="10"/></g><metadata id="av-export-audio"><![CDATA[<svg xmlns="${SVG_NS}" viewBox="0 0 600 160"><g id="audio-sound"><metadata>${markup}</metadata></g></svg>]]></metadata></svg>`;
  const found = extractAudio(wrapped);
  assert.equal(found.source, 'metadata');
  assert.equal(found.model.length, model.length);
  const report = validateSvg(wrapped);
  assert.equal(report.ok, true);
  assert.ok(report.stats.cosineRows > 0);
  const decoded = synthesizeAudio(found.model);
  assert.ok(rms(decoded.samples) > 0.01);
});

test('WAV encoding/decoding is stable and resampling reaches 16 kHz', () => {
  const tone = new Float32Array(8000);
  for (let i = 0; i < tone.length; i++) tone[i] = 0.4 * Math.sin((2 * Math.PI * 440 * i) / 8000);
  const wav = encodeWav(tone, 8000);
  const decoded = decodeWav(wav);
  assert.equal(decoded.rate, 8000);
  assert.equal(decoded.channels, 1);
  assert.equal(decoded.samples.length, 8000);
  let err = 0;
  for (let i = 0; i < tone.length; i++) err = Math.max(err, Math.abs(tone[i] - decoded.samples[i]));
  assert.ok(err < 1 / 30000);

  const resampled = resampleLinear(decoded.samples, 8000, 16000);
  assert.equal(resampled.length, 16000);
  const encoded = encodeWavBufferToAudio(wav);
  assert.equal(encoded.sourceRate, 8000);
  assert.equal(encoded.model.rate, 16000);
  assert.equal(encoded.model.length, 16000);
  assert.equal(encoded.model.duration, 1);
  const mark = describeAudio(encoded.model);
  assert.equal(mark.cosineRows, encoded.model.frameCount);
});

test('decoded WAV has a valid RIFF header and matching duration', () => {
  const model = analyzeSamples(makeMelody(16000, 0.6));
  const svg = `<svg xmlns="${SVG_NS}" viewBox="0 0 100 100"><g id="a"><rect width="10" height="10"/></g>${serializeAudioElement(model)}</svg>`;
  const result = decodeAudioSourceToWav(svg);
  assert.equal(result.wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(result.wav.toString('ascii', 8, 12), 'WAVE');
  assert.equal(result.duration, 0.6);
  assert.equal(result.rate, 16000);
  assert.ok(result.wav.length > 44);
  const reread = decodeWav(result.wav);
  assert.equal(reread.samples.length, model.length);
});

test('bad audio profiles and malformed tracks are rejected with AudioFormatError', () => {
  const good = serializeAudioElement(analyzeSamples(makeMelody(16000, 0.2)));
  const bad = good.replace('mdct-r16000-h512-q9-legacybg', 'mdct-r16000-h512-q8-other');
  assert.throws(() => extractAudio(`<svg xmlns="${SVG_NS}" viewBox="0 0 10 10">${bad}</svg>`), /profile/i);
  assert.equal(extractAudio(`<svg xmlns="${SVG_NS}" viewBox="0 0 10 10"><g id="a"><rect width="1" height="1"/></g></svg>`), null);
});

test('official public sample can be decoded when a fixture is supplied', { skip: !process.env.EXECSVG_OFFICIAL_FIXTURE }, () => {
  const source = readFileSync(process.env.EXECSVG_OFFICIAL_FIXTURE, 'utf8');
  const report = validateSvg(source);
  assert.equal(report.ok, true);
  assert.equal(report.audio.rate, 16000);
  const found = extractAudio(source);
  assert.equal(found.source, 'metadata');
  const decoded = synthesizeAudio(found.model);
  assert.equal(decoded.samples.length, found.model.length);
  assert.ok(decoded.peak > 0.2 && decoded.peak <= 0.99);
  assert.ok(rms(decoded.samples) > 0.02);
});
