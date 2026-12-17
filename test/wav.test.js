import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeWav, encodeWav } from '../src/wav.js';

function makeStereoWav(rate, frames) {
  const data = Buffer.alloc(frames * 4);
  for (let i = 0; i < frames; i++) {
    data.writeInt16LE(Math.round(0.5 * 32767 * Math.sin((2 * Math.PI * 440 * i) / rate)), i * 4);
    data.writeInt16LE(Math.round(0.25 * 32767 * Math.sin((2 * Math.PI * 440 * i) / rate)), i * 4 + 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(2, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 4, 28);
  header.writeUInt16LE(4, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

test('stereo PCM16 is downmixed to mono', () => {
  const wav = makeStereoWav(16000, 400);
  const decoded = decodeWav(wav);
  assert.equal(decoded.channels, 2);
  assert.equal(decoded.rate, 16000);
  assert.equal(decoded.samples.length, 400);
  let max = 0;
  let expected = 0;
  for (let i = 0; i < 400; i++) {
    const wave = 0.5 * 32767 * Math.sin((2 * Math.PI * 440 * i) / 16000);
    const right = 0.25 * 32767 * Math.sin((2 * Math.PI * 440 * i) / 16000);
    expected = Math.max(expected, Math.abs(wave));
    max = Math.max(max, Math.abs(decoded.samples[i] * 32768));
    assert.ok(Math.abs(decoded.samples[i] * 32768 - (Math.round(wave) + Math.round(right)) / 2) < 2);
  }
  assert.ok(max > 2000);
});

test('wav writer produces 16-bit mono PCM', () => {
  const samples = Float32Array.from([0, 0.5, -0.5, 1]);
  const wav = encodeWav(samples, 8000);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.readUInt16LE(20), 1);
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt16LE(34), 16);
  assert.equal(wav.readUInt32LE(24), 8000);
  assert.equal(wav.readUInt32LE(40), 8);
  const back = decodeWav(wav);
  assert.deepEqual([...back.samples].map((s) => Math.round(s * 10) / 10), [0, 0.5, -0.5, 1]);
});

test('invalid wav input yields a clear error', () => {
  assert.throws(() => decodeWav(Buffer.from('not a wav')), /RIFF/);
});
