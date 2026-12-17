/*
 * ExecSVG browser runtime (audio-player v1)
 * Reads the inline <audio xmlns="urn:audio-mdct"> track (or the public
 * metadata#av-export-audio wrapper), synthesizes PCM with inverse C-DCT and
 * plays it after the first user gesture, keeping CSS/SMIL animations in sync.
 *
 * No network access, no dynamic eval. Embedded verbatim into generated SVGs.
 */
(() => {
  'use strict';
  const AUDIO_NS = 'urn:audio-mdct';
  const HOPS = new Set([128, 192, 256, 384, 512, 576, 768, 1024, 1152, 1536]);
  const svg = document.documentElement;

  function fail(message) {
    svg.setAttribute('data-audio-state', 'error');
    console.warn('[execsvg]', message);
    throw new Error(message);
  }

  function parseMarkup(source) {
    const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
    if (!doc || !doc.documentElement || doc.getElementsByTagName('parsererror').length) fail('Malformed SVG');
    return doc;
  }

  function findTrack() {
    const direct = Array.from(document.getElementsByTagNameNS(AUDIO_NS, 'audio'));
    if (direct.length > 1) fail('Expected a single AudioSVG track');
    if (direct.length === 1) return direct[0];
    const metas = Array.from(document.getElementsByTagName('metadata'));
    const meta = metas.find((m) => m.getAttribute('id') === 'av-export-audio');
    if (!meta) return null;
    const inner = parseMarkup((meta.textContent || '').trim());
    const tracks = Array.from(inner.getElementsByTagNameNS(AUDIO_NS, 'audio'));
    if (tracks.length !== 1) fail('Expected a single AudioSVG track in metadata');
    return tracks[0];
  }

  function intAttr(el, name, min, max) {
    const raw = el.hasAttribute(name) ? el.getAttribute(name) : null;
    if (raw === null || !/^-?(?:0|[1-9]\d*)$/.test(raw)) fail('Bad integer ' + name);
    const n = Number(raw);
    if (!Number.isSafeInteger(n) || n < min || n > max) fail('Out of range ' + name);
    return n;
  }

  function frameAt(value, rate, hop, frameCount) {
    if (!/^(?:0|[1-9]\d*)(?:\.\d{1,7})?s$/.test(value || '')) fail('Bad timestamp');
    const parts = value.slice(0, -1).split('.');
    const fraction = parts[1] || '';
    const divisor = 10n ** BigInt(fraction.length);
    const numerator = (BigInt(parts[0]) * divisor + BigInt(fraction || '0')) * BigInt(rate);
    const step = divisor * BigInt(hop);
    const result = numerator / step;
    if (numerator % step || result >= BigInt(frameCount)) fail('Timestamp off hop grid');
    return Number(result);
  }

  function readModel(track) {
    const rate = intAttr(track, 'rate', 16000, 24000);
    const length = intAttr(track, 'samples', 1, 1440000);
    const profile = track.getAttribute('profile') || '';
    const m = /^mdct-r(?:16000|24000)-h(\d+)-q9-legacybg$/.exec(profile);
    const hop = m ? Number(m[1]) : NaN;
    if (![16000, 24000].includes(rate) || !HOPS.has(hop) || !profile.startsWith('mdct-r' + rate + '-')) fail('Unsupported profile');
    const noiseGain = Number(track.getAttribute('noiseGain'));
    const peakLimit = Number(track.getAttribute('peak'));
    if (!Number.isFinite(noiseGain) || noiseGain < 0 || noiseGain > 2) fail('Bad noiseGain');
    if (![0, 0.99].includes(peakLimit)) fail('Bad peak');
    const seconds = track.getAttribute('duration') || '';
    if (!/^(?:0|[1-9]\d*)(?:\.\d+)?s$/.test(seconds) || Math.abs(parseFloat(seconds) * rate - length) > 0.002) fail('Bad duration');
    const frameCount = Math.ceil(length / hop) + 1;
    const bins = new Int8Array(frameCount * hop);
    const gains = new Int32Array(frameCount);
    const layers = track.children;
    const okLayer = (node, id) => node && node.namespaceURI === AUDIO_NS && node.localName === 'g' && node.getAttribute('id') === id;
    if (layers.length !== 2 || !okLayer(layers[0], 'mdct-main') || !okLayer(layers[1], 'stochastic-background')) fail('Bad audio layers');
    const main = layers[0];
    const bg = layers[1];
    const regionEdges = [hop / 16, hop / 4, hop / 2, hop];
    let priorStart = -1;
    let priorFrame = -1;
    for (const segment of Array.from(main.children)) {
      const start = frameAt(segment.getAttribute('at'), rate, hop, frameCount);
      const base = intAttr(segment, 'gainDb', -200, 60);
      if (segment.localName !== 'g' || segment.namespaceURI !== AUDIO_NS || start % 16 || start <= priorStart) fail('Bad segment');
      priorStart = start;
      for (const row of Array.from(segment.children)) {
        const t = frameAt(row.getAttribute('at'), rate, hop, frameCount);
        const gain = base + intAttr(row, 'gainOffsetDb', -260, 260);
        if (row.localName !== 'cosine' || row.namespaceURI !== AUDIO_NS || t < start || t >= start + 16 || t <= priorFrame || gain < -200 || gain > 60) fail('Bad cosine row');
        priorFrame = t;
        gains[t] = gain;
        let nextBin = 0;
        for (const chunk of (row.getAttribute('bins') || '').split(' ')) {
          if (!/^\d+:-?\d+(?:,-?\d+)*$/.test(chunk)) fail('Bad bin run');
          const pair = chunk.split(':');
          const first = Number(pair[0]);
          const values = pair[1].split(',');
          if (!Number.isSafeInteger(first) || first < nextBin || first >= hop || values.length > 16) fail('Bad bin index');
          nextBin = first + values.length;
          if (nextBin > regionEdges.find((edge) => edge > first)) fail('Bad bin span');
          for (let i = 0; i < values.length; i++) {
            const q = intAttr({ hasAttribute: () => true, getAttribute: () => values[i] }, 'value', -9, 9);
            bins[t * hop + first + i] = q;
          }
        }
      }
    }
    const hz = [0, 150, 300, 500, 800, 1200, 1800, 2500, 3500, 4700, 6200, rate / 2];
    const edges = hz.map((f) => Math.max(0, Math.min(hop, Math.ceil((f * 2 * hop) / rate - 0.5))));
    const bands = Array.from(bg.children);
    if (bands.length !== edges.length - 1) fail('Bad band count');
    const noise = bands.map((band, index) => {
      if (band.localName !== 'band' || band.namespaceURI !== AUDIO_NS || intAttr(band, 'lo', 0, hop) !== edges[index] || intAttr(band, 'hi', 0, hop) !== edges[index + 1]) fail('Bad band');
      const knots = (band.getAttribute('knots') || '').split(' ').map((pair) => {
        const parts = pair.split(':');
        if (parts.length !== 2) fail('Bad band knot');
        const at = frameAt(parts[0], rate, hop, frameCount);
        const gain = intAttr({ hasAttribute: () => true, getAttribute: () => parts[1] }, 'gain', -120, 10);
        return [at, gain];
      });
      if (knots.length < 2 || knots[0][0] !== 0 || knots[knots.length - 1][0] !== frameCount - 1) fail('Band knots do not span track');
      for (let i = 1; i < knots.length; i++) if (knots[i][0] <= knots[i - 1][0]) fail('Band knots not increasing');
      let k = 0;
      const series = new Float64Array(frameCount);
      for (let t = 0; t < frameCount; t++) {
        while (k < knots.length - 2 && t > knots[k + 1][0]) k++;
        const a = knots[k];
        const b = knots[k + 1];
        series[t] = a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0]);
      }
      return series;
    });
    return { rate, length, hop, frameCount, bins, gains, edges, noise, noiseGain, peakLimit };
  }

  function synthesize(model) {
    const { rate, length, hop, frameCount, bins, gains, edges, noise, noiseGain, peakLimit } = model;
    const width = 2 * hop;
    const win = new Float64Array(width);
    for (let j = 0; j < width; j++) win[j] = Math.sin((Math.PI * (j + 0.5)) / width);
    const bases = [];
    for (let k = 0; k < hop; k++) {
      const omega = (Math.PI * (k + 0.5)) / hop;
      const basis = new Float64Array(width);
      for (let j = 0; j < width; j++) basis[j] = win[j] * Math.cos(omega * (j + hop / 2 + 0.5));
      bases.push(basis);
    }
    const mix = new Float32Array(length + 3 * hop);
    const amps = new Float64Array(hop);
    let seed = 73421;
    for (let t = 0; t < frameCount; t++) {
      const offset = t * hop;
      const scale = Math.pow(10, gains[t] / 20);
      for (let k = 0; k < hop; k++) {
        const q = bins[offset + k];
        amps[k] = q === 0 ? 0 : Math.sign(q) * scale * Math.pow(Math.abs(q) / 9, 2);
      }
      for (let b = 0; b < noise.length; b++) {
        const g = noise[b][t];
        const amp = g <= -100 ? 0 : noiseGain * Math.pow(10, g / 20) * Math.sqrt(3);
        for (let k = edges[b]; k < edges[b + 1]; k++) {
          if (bins[offset + k] !== 0) continue;
          seed ^= seed << 13;
          seed ^= seed >>> 17;
          seed ^= seed << 5;
          amps[k] = amp * ((seed >>> 0) / 2147483648 - 1);
        }
      }
      for (let k = 0; k < hop; k++) {
        const amp = amps[k];
        if (!amp) continue;
        const basis = bases[k];
        for (let j = 0; j < width; j++) mix[offset + j] += amp * basis[j];
      }
    }
    const samples = mix.slice(hop, hop + length);
    let peak = 0;
    for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(samples[i]));
    if (!Number.isFinite(peak)) fail('Synthesis produced invalid samples');
    if (peakLimit && peak > peakLimit) {
      const factor = peakLimit / peak;
      for (let i = 0; i < length; i++) samples[i] *= factor;
    }
    return { samples, rate, duration: length / rate };
  }

  const track = findTrack();
  if (!track) return;
  let decoded;
  try {
    decoded = synthesize(readModel(track));
  } catch (error) {
    svg.setAttribute('data-audio-state', 'error');
    console.warn('[execsvg]', error.message);
    return;
  }
  const { samples, rate, duration } = decoded;
  window.__execsvgRuntime = { samples, rate, duration, state: 'ready', play };
  let ctx = null;
  let buffer = null;
  let sourceNode = null;
  let startedAt = 0;
  let raf = 0;
  let animations = null;
  let state = 'ready';

  function setState(next) {
    state = next;
    window.__execsvgRuntime.state = next;
    svg.setAttribute('data-audio-state', next);
  }

  function collectAnimations() {
    if (animations) return animations;
    animations = [];
    try {
      if (typeof document.getAnimations === 'function') {
        animations = document.getAnimations();
        for (const animation of animations) animation.pause();
      } else if (typeof svg.pauseAnimations === 'function') {
        svg.pauseAnimations();
      }
    } catch {
      animations = [];
    }
    return animations;
  }

  function tick() {
    if (state !== 'playing') return;
    const position = Math.min(duration, Math.max(0, ctx.currentTime - startedAt));
    svg.setAttribute('data-audio-time', position.toFixed(3));
    for (const animation of animations || []) {
      try {
        animation.currentTime = Math.min(position, duration) * 1000;
      } catch {
        /* ignore */
      }
    }
    if (position >= duration || !sourceNode) {
      setState('ended');
      try {
        svg.setCurrentTime(duration);
      } catch {
        /* SMIL not available */
      }
      return;
    }
    raf = requestAnimationFrame(tick);
  }

  function play() {
    if (state === 'playing') return Promise.resolve(false);
    try {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) fail('WebAudio unavailable');
      if (!ctx) ctx = new Ctor();
      if (state !== 'ready' && state !== 'ended') setState('ready');
      const startPlayback = () => {
        if (!buffer) {
          buffer = ctx.createBuffer(1, samples.length, rate);
          buffer.copyToChannel(samples, 0);
        }
        try {
          if (sourceNode) sourceNode.stop();
        } catch {
          /* not started */
        }
        const list = collectAnimations();
        for (const animation of list) {
          try {
            animation.currentTime = 0;
          } catch {
            /* ignore */
          }
        }
        sourceNode = ctx.createBufferSource();
        sourceNode.buffer = buffer;
        sourceNode.connect(ctx.destination);
        sourceNode.onended = () => {
          if (state === 'playing') {
            cancelAnimationFrame(raf);
            setState('ended');
          }
        };
        startedAt = ctx.currentTime;
        sourceNode.start(0);
        setState('playing');
        cancelAnimationFrame(raf);
        tick();
      };
      if (ctx.state === 'suspended') {
        const resume = ctx.resume();
        if (resume && typeof resume.then === 'function') return resume.then(() => { if (ctx.state === 'running') startPlayback(); return ctx.state === 'running'; });
      }
      startPlayback();
      return Promise.resolve(true);
    } catch (error) {
      setState('ready');
      return Promise.resolve(false);
    }
  }

  setState('ready');
  const onGesture = (event) => {
    if (event.type === 'keydown' && !(event.key === 'Enter' || event.key === ' ')) return;
    if (state === 'ready' || state === 'ended') {
      const result = play();
      if (result && typeof result.catch === 'function') result.catch(() => {});
    }
  };
  window.addEventListener('pointerdown', onGesture, { passive: true });
  window.addEventListener('keydown', onGesture);
  svg.style.cursor = 'pointer';
})();
