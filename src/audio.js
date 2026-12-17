import {
  AUDIO_NS,
  childElements,
  localName,
  namespaceOf,
  parseXml,
  textOf,
  walkElements,
} from './xml.js';
import { decodeWav, encodeWav, resampleLinear } from './wav.js';

/**
 * CodeAudio (C-DCT) — reference encoder + decoder.
 *
 * Wire format follows the public AudioSVG profile
 *   mdct-r16000-h512-q9-legacybg
 * that Qwen-SVG ships in its open samples: one <audio xmlns="urn:audio-mdct">
 * track with a cosine layer (<cosine at gainOffsetDb bins>) and a stochastic
 * background layer (<band lo hi knots>). Our encoder writes this profile; our
 * decoder can also read the official sample tracks, which makes them usable
 * as interoperability fixtures without redistributing them.
 */

export const HOPS = new Set([128, 192, 256, 384, 512, 576, 768, 1024, 1152, 1536]);
export const BAND_HZ = [0, 150, 300, 500, 800, 1200, 1800, 2500, 3500, 4700, 6200];
export const DEFAULT_RATE = 16000;
export const DEFAULT_HOP = 512;
export const DEFAULT_PROFILE = 'mdct-r16000-h512-q9-legacybg';
export const DEFAULT_NOISE_GAIN = 0.5;
export const DEFAULT_PEAK_LIMIT = 0.99;
export const MAX_SAMPLES = 1_440_000;

export class AudioFormatError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AudioFormatError';
  }
}

function attr(el, name) {
  return el.hasAttribute(name) ? el.getAttribute(name) : null;
}

function strictInt(value, min, max, label) {
  if (value === null || !/^-?(?:0|[1-9]\d*)$/.test(value)) {
    throw new AudioFormatError(`Invalid integer for ${label}: ${JSON.stringify(value)}`);
  }
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < min || n > max) {
    throw new AudioFormatError(`${label} out of range: ${value}`);
  }
  return n;
}

export function bandEdges(rate, hop) {
  return [...BAND_HZ, rate / 2].map((hz) => Math.max(0, Math.min(hop, Math.ceil((hz * 2 * hop) / rate - 0.5))));
}

function parseFrameTime(value, rate, hop, frameCount, label = 'timestamp') {
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,7})?s$/.test(value ?? '')) {
    throw new AudioFormatError(`Invalid ${label}: ${JSON.stringify(value)}`);
  }
  const [whole, fraction = ''] = value.slice(0, -1).split('.');
  const divisor = 10n ** BigInt(fraction.length);
  const numerator = (BigInt(whole) * divisor + BigInt(fraction || '0')) * BigInt(rate);
  const step = divisor * BigInt(hop);
  const result = numerator / step;
  if (numerator % step || result >= BigInt(frameCount)) {
    throw new AudioFormatError(`${label} ${value} is not on the hop grid`);
  }
  return Number(result);
}

/** Read a DOM <audio xmlns="urn:audio-mdct"> element into a plain model. */
export function parseAudioElement(track) {
  if (namespaceOf(track) !== AUDIO_NS || localName(track) !== 'audio') {
    throw new AudioFormatError('Not an AudioSVG <audio> element');
  }
  const rate = strictInt(attr(track, 'rate'), 16000, 24000, 'rate');
  const length = strictInt(attr(track, 'samples'), 1, MAX_SAMPLES, 'samples');
  const seconds = attr(track, 'duration') || '';
  const profile = attr(track, 'profile') || '';
  const hopMatch = /^mdct-r(?:16000|24000)-h(\d+)-q9-legacybg$/.exec(profile);
  const hop = hopMatch ? Number(hopMatch[1]) : NaN;
  const noiseGain = Number(attr(track, 'noiseGain'));
  const peakLimit = Number(attr(track, 'peak'));
  if (![16000, 24000].includes(rate) || !HOPS.has(hop) || !profile.startsWith(`mdct-r${rate}-`)) {
    throw new AudioFormatError(`Unsupported AudioSVG profile: ${profile}`);
  }
  if (!/^(?:0|[1-9]\d*)(?:\.\d+)?s$/.test(seconds) || Math.abs(parseFloat(seconds) * rate - length) > 0.002) {
    throw new AudioFormatError('duration does not match samples / rate');
  }
  if (attr(track, 'noiseGain') === null || !Number.isFinite(noiseGain) || noiseGain < 0 || noiseGain > 2) {
    throw new AudioFormatError('noiseGain out of range');
  }
  if (attr(track, 'peak') === null || ![0, 0.99].includes(peakLimit)) {
    throw new AudioFormatError('peak must be 0 or 0.99');
  }

  const frameCount = Math.ceil(length / hop) + 1;
  const bins = new Int8Array(frameCount * hop);
  const gains = new Int32Array(frameCount);
  const layers = childElements(track);
  const isLayer = (node, id) =>
    !!node && namespaceOf(node) === AUDIO_NS && localName(node) === 'g' && node.getAttribute('id') === id;
  if (layers.length !== 2 || !isLayer(layers[0], 'mdct-main') || !isLayer(layers[1], 'stochastic-background')) {
    throw new AudioFormatError('AudioSVG must contain mdct-main then stochastic-background');
  }
  const [main, background] = layers;
  const binRegionEdges = [hop / 16, hop / 4, hop / 2, hop];
  let priorStart = -1;
  let priorFrame = -1;
  let rowCount = 0;
  for (const segment of childElements(main)) {
    if (segment.nodeType !== 1 || localName(segment) !== 'g' || namespaceOf(segment) !== AUDIO_NS) {
      throw new AudioFormatError('Invalid AudioSVG segment');
    }
    const start = parseFrameTime(attr(segment, 'at'), rate, hop, frameCount, 'segment at');
    const base = strictInt(attr(segment, 'gainDb'), -200, 60, 'gainDb');
    if (start % 16 || start <= priorStart) throw new AudioFormatError('Invalid AudioSVG segment order');
    priorStart = start;
    for (const row of childElements(segment)) {
      if (localName(row) !== 'cosine' || namespaceOf(row) !== AUDIO_NS) {
        throw new AudioFormatError('Invalid AudioSVG cosine row');
      }
      const t = parseFrameTime(attr(row, 'at'), rate, hop, frameCount, 'cosine at');
      const gain = base + strictInt(attr(row, 'gainOffsetDb'), -260, 260, 'gainOffsetDb');
      if (t < start || t >= start + 16 || t <= priorFrame || gain < -200 || gain > 60) {
        throw new AudioFormatError('Invalid AudioSVG cosine row placement');
      }
      priorFrame = t;
      rowCount++;
      gains[t] = gain;
      let nextBin = 0;
      const rawBins = attr(row, 'bins') ?? '';
      for (const chunk of rawBins.split(' ')) {
        if (!/^\d+:-?\d+(?:,-?\d+)*$/.test(chunk)) throw new AudioFormatError('Invalid AudioSVG bin run');
        const [index, encoded] = chunk.split(':');
        const first = strictInt(index, nextBin, hop - 1, 'bin index');
        const values = encoded.split(',');
        nextBin = first + values.length;
        const regionEnd = binRegionEdges.find((edge) => edge > first);
        if (values.length > 16 || nextBin > regionEnd) throw new AudioFormatError('Invalid AudioSVG bin span');
        values.forEach((value, offset) => {
          bins[t * hop + first + offset] = strictInt(value, -9, 9, 'bin value');
        });
      }
    }
  }

  const edges = bandEdges(rate, hop);
  const bands = childElements(background);
  if (bands.length !== edges.length - 1) throw new AudioFormatError('AudioSVG band count differs from profile');
  const noise = bands.map((band, index) => {
    if (localName(band) !== 'band' || namespaceOf(band) !== AUDIO_NS) throw new AudioFormatError('Invalid AudioSVG band');
    if (strictInt(attr(band, 'lo'), 0, hop, 'band lo') !== edges[index]) {
      throw new AudioFormatError('Band lo does not match profile edge');
    }
    if (strictInt(attr(band, 'hi'), 0, hop, 'band hi') !== edges[index + 1]) {
      throw new AudioFormatError('Band hi does not match profile edge');
    }
    const knotText = attr(band, 'knots') ?? '';
    const knots = knotText.split(' ').map((pair) => {
      const parts = pair.split(':');
      if (parts.length !== 2) throw new AudioFormatError('Invalid AudioSVG band knot');
      return [parseFrameTime(parts[0], rate, hop, frameCount, 'band knot'), strictInt(parts[1], -120, 10, 'band gain')];
    });
    if (
      knots.length < 2 ||
      knots[0][0] !== 0 ||
      knots.at(-1)[0] !== frameCount - 1 ||
      knots.some(([at], i) => i > 0 && at <= knots[i - 1][0])
    ) {
      throw new AudioFormatError('AudioSVG band knots do not span the track');
    }
    let k = 0;
    return Float64Array.from({ length: frameCount }, (_, t) => {
      while (k < knots.length - 2 && t > knots[k + 1][0]) k++;
      const [start, low] = knots[k];
      const [end, high] = knots[k + 1];
      return low + ((high - low) * (t - start)) / (end - start);
    });
  });

  return {
    profile,
    rate,
    length,
    duration: length / rate,
    hop,
    frameCount,
    bins,
    gains,
    edges,
    noise,
    noiseGain,
    peakLimit,
    rowCount,
  };
}

function findAudioNodes(root) {
  const direct = [];
  let metadata = null;
  walkElements(root, (el) => {
    if (namespaceOf(el) === AUDIO_NS && localName(el) === 'audio') direct.push(el);
    if (localName(el) === 'metadata' && el.getAttribute('id') === 'av-export-audio') metadata = el;
  });
  return { direct, metadata };
}

/**
 * Locate the CodeAudio track either as a direct foreign-namespace child or
 * inside the public sample wrapper <metadata id="av-export-audio"> (CDATA).
 */
export function extractAudio(documentOrSource) {
  const document = typeof documentOrSource === 'string' ? parseXml(documentOrSource) : documentOrSource;
  const root = document.documentElement ?? document;
  const { direct, metadata } = findAudioNodes(root);
  if (direct.length > 1) throw new AudioFormatError('Expected a single AudioSVG track');
  if (direct.length === 1) return { model: parseAudioElement(direct[0]), source: 'direct' };
  if (metadata) {
    const inner = textOf(metadata).trim();
    if (!inner) throw new AudioFormatError('Empty av-export-audio metadata');
    const innerDoc = parseXml(inner, { maxBytes: 2_000_000 });
    const found = findAudioNodes(innerDoc.documentElement);
    if (found.direct.length !== 1) throw new AudioFormatError('Expected a single AudioSVG track in metadata');
    return { model: parseAudioElement(found.direct[0]), source: 'metadata' };
  }
  return null;
}

/**
 * Inverse C-DCT: add quantized windowed cosines, fill unquantized bins with
 * seeded band noise, then overlap-add the frames.
 */
export function synthesizeAudio(model) {
  const { rate, length, hop, frameCount, bins, gains, edges, noise, noiseGain, peakLimit } = model;
  const width = 2 * hop;
  const window = new Float64Array(width);
  for (let j = 0; j < width; j++) window[j] = Math.sin((Math.PI * (j + 0.5)) / width);
  const bases = Array.from({ length: hop }, (_, k) => {
    const omega = (Math.PI * (k + 0.5)) / hop;
    const basis = new Float64Array(width);
    for (let j = 0; j < width; j++) basis[j] = window[j] * Math.cos(omega * (j + hop / 2 + 0.5));
    return basis;
  });
  const mix = new Float32Array(length + 3 * hop);
  const amplitudes = new Float64Array(hop);
  let seed = 73421;
  for (let t = 0; t < frameCount; t++) {
    const offset = t * hop;
    const scale = Math.pow(10, gains[t] / 20);
    for (let k = 0; k < hop; k++) {
      const q = bins[offset + k];
      amplitudes[k] = q === 0 ? 0 : Math.sign(q) * scale * Math.pow(Math.abs(q) / 9, 2);
    }
    for (let b = 0; b < noise.length; b++) {
      const gain = noise[b][t];
      const amplitude = gain <= -100 ? 0 : noiseGain * Math.pow(10, gain / 20) * Math.sqrt(3);
      for (let k = edges[b]; k < edges[b + 1]; k++) {
        if (bins[offset + k] !== 0) continue;
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        amplitudes[k] = amplitude * ((seed >>> 0) / 2147483648 - 1);
      }
    }
    for (let k = 0; k < hop; k++) {
      const amplitude = amplitudes[k];
      if (!amplitude) continue;
      const basis = bases[k];
      for (let j = 0; j < width; j++) mix[offset + j] += amplitude * basis[j];
    }
  }
  const samples = mix.slice(hop, hop + length);
  let peak = 0;
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
  if (!Number.isFinite(peak)) throw new AudioFormatError('Synthesis produced invalid samples');
  if (peakLimit && peak > peakLimit) {
    const factor = peakLimit / peak;
    for (let i = 0; i < samples.length; i++) samples[i] *= factor;
  }
  return { samples, rate, duration: length / rate, peak };
}

/** Forward C-DCT analysis, quantize coefficients to q in [-9, 9]. */
export function analyzeSamples(samples, { rate = DEFAULT_RATE, hop = DEFAULT_HOP } = {}) {
  if (rate !== DEFAULT_RATE) throw new AudioFormatError('Encoder currently emits the r16000 profile only');
  if (hop !== DEFAULT_HOP) throw new AudioFormatError('Encoder currently emits the h512 profile only');
  if (!samples || samples.length === 0) throw new AudioFormatError('Empty audio input');
  if (samples.length > MAX_SAMPLES) throw new AudioFormatError(`Audio exceeds ${MAX_SAMPLES} samples`);
  for (let i = 0; i < samples.length; i++) {
    if (!Number.isFinite(samples[i])) throw new AudioFormatError('Audio contains non-finite samples');
  }
  const length = samples.length;
  const frameCount = Math.ceil(length / hop) + 1;
  const width = 2 * hop;
  // Frame t is centred on t*hop, so the first hop of the mix buffer is the
  // pre-roll that synthesizeAudio() trims. Prefixing one hop of zeros makes
  // the encoder's frame grid line up with the decoder's output slice.
  const padded = new Float64Array(hop + length + width);
  padded.set(samples, hop);
  const window = new Float64Array(width);
  for (let j = 0; j < width; j++) window[j] = Math.sin((Math.PI * (j + 0.5)) / width);
  // basis[k * width + j] = window[j] * cos(omega_k * (j + hop/2 + 0.5))
  const basis = new Float64Array(hop * width);
  for (let k = 0; k < hop; k++) {
    const omega = (Math.PI * (k + 0.5)) / hop;
    const row = k * width;
    for (let j = 0; j < width; j++) basis[row + j] = window[j] * Math.cos(omega * (j + hop / 2 + 0.5));
  }
  const bins = new Int8Array(frameCount * hop);
  const gains = new Int32Array(frameCount);
  const coeffs = new Float64Array(hop);
  for (let t = 0; t < frameCount; t++) {
    const offset = t * hop;
    let maxAbs = 0;
    for (let k = 0; k < hop; k++) {
      const row = k * width;
      let acc = 0;
      for (let j = 0; j < width; j++) acc += padded[offset + j] * basis[row + j];
      // MDCT synthesis without an extra window sums to (hop / 2) * x.
      acc *= 2 / hop;
      coeffs[k] = acc;
      const a = Math.abs(acc);
      if (a > maxAbs) maxAbs = a;
    }
    if (maxAbs < 1e-9) {
      gains[t] = -200;
      continue;
    }
    let gainDb = Math.round(20 * Math.log10(maxAbs));
    gainDb = Math.max(-200, Math.min(60, gainDb));
    gains[t] = gainDb;
    const scale = Math.pow(10, gainDb / 20);
    for (let k = 0; k < hop; k++) {
      const a = coeffs[k];
      if (a === 0) continue;
      const q = Math.round(9 * Math.sqrt(Math.min(1, Math.abs(a) / scale)));
      bins[t * hop + k] = Math.max(-9, Math.min(9, Math.sign(a) * q));
    }
  }
  const edges = bandEdges(rate, hop);
  const noise = edges.slice(0, -1).map(() => Float64Array.from({ length: frameCount }, () => -120));
  return {
    profile: DEFAULT_PROFILE,
    rate,
    length,
    duration: length / rate,
    hop,
    frameCount,
    bins,
    gains,
    edges,
    noise,
    noiseGain: DEFAULT_NOISE_GAIN,
    peakLimit: DEFAULT_PEAK_LIMIT,
    rowCount: frameCount,
  };
}

function secondsOf(frame, rate, hop) {
  const value = (frame * hop) / rate;
  return `${Number(value.toFixed(6))}s`;
}

function trimNumber(value) {
  return String(Number(value.toFixed(6)));
}

function binsRowString(model, frameOffset) {
  const { hop, bins } = model;
  const regionEdges = [hop / 16, hop / 4, hop / 2, hop];
  let out = '';
  let k = 0;
  while (k < hop) {
    if (bins[frameOffset + k] === 0) {
      k++;
      continue;
    }
    const regionEnd = regionEdges.find((edge) => edge > k);
    let runStart = k;
    const values = [bins[frameOffset + k]];
    k++;
    while (k < hop && k < regionEnd && bins[frameOffset + k] !== 0 && values.length < 16) {
      values.push(bins[frameOffset + k]);
      k++;
    }
    if (out) out += ' ';
    out += `${runStart}:${values.join(',')}`;
  }
  return out || '0:0';
}

/** Serialize a model to the public AudioSVG markup (single track). */
export function serializeAudioElement(model) {
  const { profile, rate, length, hop, frameCount, gains, edges, noise, noiseGain, peakLimit } = model;
  if (edges.length !== noise.length + 1) throw new AudioFormatError('Band geometry mismatch');
  const duration = `${trimNumber(length / rate)}s`;
  let main = '<g id="mdct-main">';
  for (let start = 0; start < frameCount; start += 16) {
    const base = gains[start];
    main += `<g at="${secondsOf(start, rate, hop)}" gainDb="${base}">`;
    const end = Math.min(start + 16, frameCount);
    for (let t = start; t < end; t++) {
      const offset = gains[t] - base;
      if (offset < -260 || offset > 260) throw new AudioFormatError('Gain offset out of range');
      main += `<cosine at="${secondsOf(t, rate, hop)}" gainOffsetDb="${offset}" bins="${binsRowString(model, t * hop)}"/>`;
    }
    main += '</g>';
  }
  main += '</g>';
  const lastTime = secondsOf(frameCount - 1, rate, hop);
  let background = '<g id="stochastic-background">';
  for (let b = 0; b < noise.length; b++) {
    background += `<band lo="${edges[b]}" hi="${edges[b + 1]}" knots="0s:-120 ${lastTime}:-120"/>`;
  }
  background += '</g>';
  return (
    `<audio xmlns="${AUDIO_NS}" profile="${profile}" rate="${rate}" samples="${length}" duration="${duration}" ` +
    `noiseGain="${noiseGain}" peak="${peakLimit}">${main}${background}</audio>`
  );
}

/** High-level: 16-bit PCM / any WAV → quantized model → AudioSVG markup. */
export function encodeWavBufferToAudio(wavBuffer) {
  const wav = decodeWav(wavBuffer);
  const samples = resampleLinear(wav.samples, wav.rate, DEFAULT_RATE);
  const model = analyzeSamples(samples, { rate: DEFAULT_RATE, hop: DEFAULT_HOP });
  return { model, markup: serializeAudioElement(model), sourceRate: wav.rate, sourceSamples: wav.samples.length };
}

/** High-level: AudioSVG markup → decoded PCM / WAV buffer. */
export function decodeAudioSourceToWav(source) {
  const extracted = extractAudio(source);
  if (!extracted) throw new AudioFormatError('No AudioSVG track found');
  const result = synthesizeAudio(extracted.model);
  return {
    ...result,
    model: extracted.model,
    wav: encodeWav(result.samples, result.rate),
  };
}

export function describeAudio(model) {
  return {
    profile: model.profile,
    rate: model.rate,
    samples: model.length,
    duration: Number(model.duration.toFixed(3)),
    frameCount: model.frameCount,
    hop: model.hop,
    cosineRows: model.rowCount ?? model.frameCount,
    bands: model.noise.length,
  };
}
