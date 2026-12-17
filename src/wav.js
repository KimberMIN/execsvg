/**
 * Minimal RIFF/WAVE reader + 16-bit PCM writer.
 * Supports PCM 8/16/24/32-bit integer and 32-bit IEEE float, any channel count.
 * Everything is downmixed to mono Float32 for the C-DCT encoder.
 */

export class WavError extends Error {
  constructor(message) {
    super(message);
    this.name = 'WavError';
  }
}

export function decodeWav(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (buf.length < 12 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new WavError('Not a RIFF/WAVE file');
  }
  let offset = 12;
  let fmt = null;
  let data = null;
  while (offset + 8 <= buf.length) {
    const id = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (id === 'fmt ') {
      if (start + 16 > buf.length) throw new WavError('Truncated fmt chunk');
      fmt = {
        format: buf.readUInt16LE(start),
        channels: buf.readUInt16LE(start + 2),
        sampleRate: buf.readUInt32LE(start + 4),
        byteRate: buf.readUInt32LE(start + 8),
        blockAlign: buf.readUInt16LE(start + 12),
        bitsPerSample: buf.readUInt16LE(start + 14),
      };
    } else if (id === 'data') {
      data = { start, size: Math.min(size, buf.length - start) };
    }
    offset = start + size + (size % 2);
  }
  if (!fmt) throw new WavError('Missing fmt chunk');
  if (!data) throw new WavError('Missing data chunk');
  const { format, channels, sampleRate, bitsPerSample, blockAlign } = fmt;
  if (!channels || !sampleRate || !bitsPerSample) throw new WavError('Invalid fmt chunk');
  const bytesPerSample = bitsPerSample / 8;
  const stride = blockAlign || bytesPerSample * channels;
  if (stride < bytesPerSample * channels) throw new WavError('Invalid blockAlign');
  const frames = Math.floor(data.size / stride);
  const isFloat = format === 3;
  if (format !== 1 && !isFloat) throw new WavError(`Unsupported WAV format ${format}`);
  if (isFloat && bitsPerSample !== 32) throw new WavError('Only 32-bit float WAV is supported');
  if (!isFloat && ![8, 16, 24, 32].includes(bitsPerSample)) throw new WavError(`Unsupported PCM depth ${bitsPerSample}`);

  const out = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) {
      const p = data.start + i * stride + c * bytesPerSample;
      let v;
      if (isFloat) v = buf.readFloatLE(p);
      else if (bitsPerSample === 8) v = (buf[p] - 128) / 128;
      else if (bitsPerSample === 16) v = buf.readInt16LE(p) / 32768;
      else if (bitsPerSample === 24) {
        const raw = buf[p] | (buf[p + 1] << 8) | (buf[p + 2] << 16);
        v = (raw & 0x800000 ? raw | ~0xffffff : raw) / 8388608;
      } else v = buf.readInt32LE(p) / 2147483648;
      sum += v;
    }
    out[i] = sum / channels;
  }
  return { samples: out, rate: sampleRate, channels, bitsPerSample, format };
}

export function encodeWav(samples, rate = 16000) {
  const n = samples.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(s < 0 ? s * 32768 : s * 32767), 44 + i * 2);
  }
  return buf;
}

/** Linear-interpolation resampler. Adequate for P0 speech/tone experiments. */
export function resampleLinear(samples, fromRate, toRate) {
  if (fromRate === toRate) return Float32Array.from(samples);
  if (fromRate <= 0 || toRate <= 0) throw new WavError('Invalid sample rate');
  const ratio = fromRate / toRate;
  const outLength = Math.max(1, Math.round(samples.length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const x = i * ratio;
    const x0 = Math.floor(x);
    const x1 = Math.min(samples.length - 1, x0 + 1);
    const f = x - x0;
    out[i] = (samples[x0] ?? 0) * (1 - f) + (samples[x1] ?? 0) * f;
  }
  return out;
}
