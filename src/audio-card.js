import { readFileSync } from 'node:fs';
import { serializeAudioElement } from './audio.js';

const RUNTIME_PATH = new URL('../runtime/audio-player.js', import.meta.url);

function escapeXml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/**
 * Build a standalone ExecSVG card from an encoded CodeAudio model.
 * The result contains all four code types: vector art, CSS motion, text and
 * an executable CodeAudio track with the sandbox-friendly player runtime.
 */
export function buildAudioCard({ model, samples, rate, title = '第一声', eyebrow = 'EXECSVG · CODEAUDIO' }) {
  const BARS = 72;
  const maxHeight = 104;
  const rms = new Float64Array(BARS);
  const bucket = Math.max(1, Math.floor(samples.length / BARS));
  let maxRms = 0;
  for (let i = 0; i < BARS; i++) {
    let sum = 0;
    let count = 0;
    for (let j = i * bucket; j < Math.min(samples.length, (i + 1) * bucket); j++) {
      sum += samples[j] * samples[j];
      count++;
    }
    rms[i] = count ? Math.sqrt(sum / count) : 0;
    if (rms[i] > maxRms) maxRms = rms[i];
  }
  const areaX = 84;
  const areaWidth = 792;
  const gap = areaWidth / BARS;
  const barWidth = 4.5;
  const baseline = 398;
  let bars = '';
  for (let i = 0; i < BARS; i++) {
    const norm = maxRms > 0 ? rms[i] / maxRms : 0;
    const h = Math.max(6, Math.round(8 + Math.pow(norm, 0.7) * maxHeight));
    const x = (areaX + i * gap + (gap - barWidth) / 2).toFixed(2);
    const delay = (-((i * 37) % 16) / 10).toFixed(1);
    bars += `<rect class="bar" x="${x}" y="${baseline - h}" width="${barWidth}" height="${h}" rx="2.25" fill="url(#bar-ink)" style="animation-delay:${delay}s"/>`;
  }
  const titleSize = title.length <= 4 ? 88 : title.length <= 8 ? 64 : 46;
  const subtitle = `C-DCT · ${rate / 1000} kHz · ${(model.length / rate).toFixed(2)} s · ${model.frameCount} frames`;
  const markup = serializeAudioElement(model);
  const runtime = readFileSync(RUNTIME_PATH, 'utf8').trim();
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 560" width="960" height="560" data-execsvg="card">
  <defs>
    <linearGradient id="bg-deep" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#12332B"/>
      <stop offset="0.55" stop-color="#0E2722"/>
      <stop offset="1" stop-color="#091A16"/>
    </linearGradient>
    <radialGradient id="halo" cx="0.84" cy="0.18" r="0.62">
      <stop offset="0" stop-color="#4FB794" stop-opacity="0.32"/>
      <stop offset="0.55" stop-color="#1B5A49" stop-opacity="0.12"/>
      <stop offset="1" stop-color="#0B1F1A" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glow-ball" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#F5D38E" stop-opacity="0.55"/>
      <stop offset="1" stop-color="#F5D38E" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="bar-ink" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#F4D690"/>
      <stop offset="0.55" stop-color="#A8E2C4"/>
      <stop offset="1" stop-color="#4FB794"/>
    </linearGradient>
    <style>
      .sans { font-family: "Avenir Next", "PingFang SC", "Helvetica Neue", sans-serif; }
      .serif { font-family: "Songti SC", "STSong", "Noto Serif SC", Georgia, serif; }
      @keyframes bar-breathe { from { transform: scaleY(0.72); } to { transform: scaleY(1); } }
      @keyframes ring-turn { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
      @keyframes halo-breathe { from { opacity: 0.55; } to { opacity: 1; } }
      .bar { transform-box: fill-box; transform-origin: 50% 100%; animation: bar-breathe 1.6s ease-in-out infinite alternate; }
      .play-ring { transform-box: fill-box; transform-origin: 50% 50%; animation: ring-turn 26s linear infinite; }
      .halo { animation: halo-breathe 3.2s ease-in-out infinite alternate; }
      svg[data-audio-state="ended"] .bar { animation-play-state: paused; }
    </style>
  </defs>
  <g id="background">
    <rect width="960" height="560" fill="url(#bg-deep)"/>
    <rect width="960" height="560" fill="url(#halo)"/>
    <rect x="28" y="28" width="904" height="504" rx="24" fill="none" stroke="#DEC58C" stroke-opacity="0.26" stroke-width="1"/>
    <circle class="halo" cx="806" cy="436" r="190" fill="url(#glow-ball)"/>
  </g>
  <g id="play-badge" transform="translate(818 152)">
    <circle class="play-ring" r="42" fill="none" stroke="#E8C984" stroke-width="1.5" stroke-dasharray="3 9" opacity="0.9"/>
    <circle r="30" fill="#EACB88" fill-opacity="0.14" stroke="#EACB88" stroke-width="1.2"/>
    <path d="M-7,-10 L12,0 L-7,10 Z" fill="#F6E7BF"/>
  </g>
  <g id="heading">
    <text class="sans" x="84" y="96" font-size="13" letter-spacing="4.5" fill="#E7C786">${escapeXml(eyebrow)}</text>
    <rect x="84" y="112" width="36" height="2" rx="1" fill="#E7C786" opacity="0.8"/>
    <text class="serif" x="82" y="${titleSize <= 64 ? 206 : 218}" font-size="${titleSize}" font-weight="600" fill="#F8F1E2" letter-spacing="4">${escapeXml(title)}</text>
    <text class="sans" x="86" y="${titleSize <= 64 ? 246 : 262}" font-size="16" letter-spacing="1.4" fill="#9FC5B5">${escapeXml(subtitle)}</text>
  </g>
  <g id="waveform">
    <line x1="84" y1="${baseline + 1}" x2="876" y2="${baseline + 1}" stroke="#BFD9CC" stroke-opacity="0.22" stroke-width="1"/>
    ${bars}
    <text class="sans" x="84" y="430" font-size="11" letter-spacing="2" fill="#7FA595">0.0s</text>
    <text class="sans" x="876" y="430" font-size="11" letter-spacing="2" text-anchor="end" fill="#7FA595">${(model.length / rate).toFixed(2)}s</text>
  </g>
  <g id="footer">
    <text class="sans" x="84" y="498" font-size="11.5" letter-spacing="2.4" fill="#7FA595">CodeImage · CodeVideo · CodeLanguage · CodeAudio</text>
    <text class="sans" x="876" y="498" font-size="11.5" letter-spacing="2.4" text-anchor="end" fill="#7FA595">ExecSVG 1.0</text>
  </g>
  ${markup}
  <script><![CDATA[
${runtime}
]]></script>
</svg>
`;
}
