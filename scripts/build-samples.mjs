import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeSamples } from '../src/audio.js';
import { buildAudioCard } from '../src/audio-card.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SAMPLES = join(ROOT, 'samples');
mkdirSync(SAMPLES, { recursive: true });

const inkGarden = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 560" width="960" height="560" data-execsvg="image">
  <defs>
    <linearGradient id="paper" x1="0" y1="0" x2="0.9" y2="1">
      <stop offset="0" stop-color="#F9F3E5"/>
      <stop offset="1" stop-color="#EFE5D0"/>
    </linearGradient>
    <radialGradient id="warm-glow" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#F2BE86" stop-opacity="0.6"/>
      <stop offset="0.6" stop-color="#F2BE86" stop-opacity="0.16"/>
      <stop offset="1" stop-color="#F2BE86" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="sun-fill" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#EDA47D"/>
      <stop offset="1" stop-color="#D66A49"/>
    </linearGradient>
    <linearGradient id="far-ink" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#8DAFA0"/>
      <stop offset="1" stop-color="#D8E4D8"/>
    </linearGradient>
    <linearGradient id="mid-left-ink" x1="0" y1="0" x2="0.4" y2="1">
      <stop offset="0" stop-color="#5E8B7B"/>
      <stop offset="1" stop-color="#87A798"/>
    </linearGradient>
    <linearGradient id="mid-right-ink" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#7DA192"/>
      <stop offset="1" stop-color="#A9C2B3"/>
    </linearGradient>
    <linearGradient id="river-ink" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#F6EDDB"/>
      <stop offset="1" stop-color="#BFD8CB"/>
    </linearGradient>
    <linearGradient id="bank-ink" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#254A3F"/>
      <stop offset="1" stop-color="#16322B"/>
    </linearGradient>
  </defs>
  <g id="background">
    <rect width="960" height="560" fill="url(#paper)"/>
    <circle cx="712" cy="150" r="210" fill="url(#warm-glow)"/>
  </g>
  <g id="sun">
    <circle cx="708" cy="142" r="54" fill="url(#sun-fill)"/>
    <circle cx="708" cy="142" r="66" fill="none" stroke="#D98765" stroke-opacity="0.28" stroke-width="1.5"/>
  </g>
  <g id="clouds" fill="#FBF7EC">
    <path d="M120,120 C170,104 220,108 260,120 C290,128 320,131 350,132 C300,140 230,142 170,138 C150,136 134,130 120,120 Z" opacity="0.72"/>
    <path d="M540,96 C580,84 630,86 664,98 C690,106 716,110 744,110 C705,118 636,120 594,116 C573,114 556,107 540,96 Z" opacity="0.56"/>
  </g>
  <g id="birds" transform="translate(188 -16)" fill="none" stroke="#33564B" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" opacity="0.85">
    <path d="M332,142 q9,-10 18,0 q9,-10 18,0"/>
    <path d="M386,120 q7,-8 14,0 q7,-8 14,0"/>
    <path d="M410,154 q6,-7 12,0 q6,-7 12,0" opacity="0.75"/>
  </g>
  <g id="ridges-far">
    <path d="M0,318 C90,290 160,276 236,292 C300,306 342,272 410,268 C470,265 520,292 584,292 C650,292 700,262 766,264 C840,266 900,292 960,280 L960,560 L0,560 Z" fill="url(#far-ink)" opacity="0.9"/>
    <path d="M0,332 C90,304 160,290 236,306 C300,320 342,286 410,282" fill="none" stroke="#FFFFFF" stroke-opacity="0.35" stroke-width="1.4"/>
  </g>
  <g id="ridges-mid">
    <path d="M0,384 C70,356 140,332 214,346 C282,359 318,396 380,420 C410,432 444,444 480,456 L480,560 L0,560 Z" fill="url(#mid-left-ink)"/>
    <path d="M960,356 C902,342 860,320 792,322 C730,323 690,350 646,376 C606,400 570,420 540,446 L540,560 L960,560 Z" fill="url(#mid-right-ink)" opacity="0.96"/>
    <path d="M0,398 C70,370 140,346 214,360 C270,370 304,396 350,416" fill="none" stroke="#FFFFFF" stroke-opacity="0.18" stroke-width="1.4"/>
  </g>
  <g id="river">
    <path d="M466,300 C446,340 476,366 516,396 C560,428 556,470 506,506 C482,524 456,542 438,560 L676,560 C648,530 612,510 598,484 C580,452 614,424 610,394 C606,360 556,330 540,300 Z" fill="url(#river-ink)"/>
    <g fill="none" stroke="#FFFFFF" stroke-opacity="0.55" stroke-width="1.6" stroke-linecap="round">
      <path d="M500,372 C522,386 540,398 556,416"/>
      <path d="M540,468 C552,470 566,484 572,494"/>
      <path d="M496,522 C510,516 522,510 530,518"/>
      <path d="M620,432 C634,444 646,460 650,474" stroke-opacity="0.35"/>
    </g>
  </g>
  <g id="banks">
    <path d="M0,468 C110,452 210,474 306,502 C384,524 448,542 494,560 L0,560 Z" fill="url(#bank-ink)"/>
    <path d="M696,560 C736,528 792,510 852,498 C900,489 936,492 960,476 L960,560 Z" fill="#1B3B32"/>
  </g>
  <g id="pines">
    <g transform="translate(148 470)">
      <rect x="-2.5" y="-128" width="5" height="128" rx="2.5" fill="#1B3A33"/>
      <path d="M0,-154 C-20,-140 -42,-122 -58,-102 C-36,-106 -18,-108 0,-110 C18,-108 36,-106 58,-102 C42,-122 20,-140 0,-154 Z" fill="#21473C"/>
      <path d="M0,-132 C-30,-112 -58,-90 -78,-64 C-48,-72 -22,-76 0,-78 C22,-76 48,-72 78,-64 C58,-90 30,-112 0,-132 Z" fill="#2A5748"/>
      <path d="M0,-106 C-36,-86 -66,-62 -88,-32 C-54,-42 -24,-46 0,-48 C24,-46 54,-42 88,-32 C66,-62 36,-86 0,-106 Z" fill="#1E4136"/>
    </g>
    <g transform="translate(244 482) scale(0.72)">
      <rect x="-2.5" y="-128" width="5" height="128" rx="2.5" fill="#1B3A33"/>
      <path d="M0,-154 C-20,-140 -42,-122 -58,-102 C-36,-106 -18,-108 0,-110 C18,-108 36,-106 58,-102 C42,-122 20,-140 0,-154 Z" fill="#21473C"/>
      <path d="M0,-132 C-30,-112 -58,-90 -78,-64 C-48,-72 -22,-76 0,-78 C22,-76 48,-72 78,-64 C58,-90 30,-112 0,-132 Z" fill="#2A5748"/>
      <path d="M0,-106 C-36,-86 -66,-62 -88,-32 C-54,-42 -24,-46 0,-48 C24,-46 54,-42 88,-32 C66,-62 36,-86 0,-106 Z" fill="#1E4136"/>
    </g>
    <g transform="translate(60 486) scale(0.5)">
      <rect x="-2.5" y="-128" width="5" height="128" rx="2.5" fill="#1B3A33"/>
      <path d="M0,-154 C-20,-140 -42,-122 -58,-102 C-36,-106 -18,-108 0,-110 C18,-108 36,-106 58,-102 C42,-122 20,-140 0,-154 Z" fill="#21473C"/>
      <path d="M0,-132 C-30,-112 -58,-90 -78,-64 C-48,-72 -22,-76 0,-78 C22,-76 48,-72 78,-64 C58,-90 30,-112 0,-132 Z" fill="#2A5748"/>
    </g>
  </g>
  <g id="boat" transform="translate(602 452)">
    <path d="M-34,0 C-22,10 22,10 34,0 C20,-5 -20,-5 -34,0 Z" fill="#274438"/>
    <path d="M0,-4 L0,-32" stroke="#274438" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M2,-30 C16,-22 20,-14 22,-6 L2,-6 Z" fill="#F1E6CF" opacity="0.9"/>
    <path d="M-34,0 C-22,10 22,10 34,0" fill="none" stroke="#F3E9D5" stroke-opacity="0.5" stroke-width="1.2"/>
  </g>
  <g id="inscription">
    <text x="84" y="88" font-family="'Avenir Next','Helvetica Neue',sans-serif" font-size="12" letter-spacing="3.6" fill="#567266">EXECSVG · CODEIMAGE 01</text>
    <text x="80" y="146" font-family="'Songti SC','STSong','Noto Serif SC',serif" font-size="42" font-weight="600" letter-spacing="4" fill="#1E3A32">山色有无中</text>
    <rect x="84" y="168" width="40" height="2" rx="1" fill="#C77A57"/>
    <text x="84" y="192" font-family="'Avenir Next','PingFang SC',sans-serif" font-size="12.5" letter-spacing="1.2" fill="#647B70">A landscape study in pure vector code</text>
  </g>
</svg>
`;

const morningRise = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 560" width="960" height="560" data-execsvg="motion">
  <defs>
    <linearGradient id="dawn-sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#F9EDDB"/>
      <stop offset="0.55" stop-color="#F4D6B4"/>
      <stop offset="1" stop-color="#EDBB94"/>
    </linearGradient>
    <linearGradient id="dawn-sun" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FAD08B"/>
      <stop offset="1" stop-color="#E87353"/>
    </linearGradient>
    <radialGradient id="sun-aura" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#FFE6BC" stop-opacity="0.9"/>
      <stop offset="0.55" stop-color="#FFCF9A" stop-opacity="0.35"/>
      <stop offset="1" stop-color="#FFCF9A" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="hill-far" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#93B4A5"/>
      <stop offset="1" stop-color="#B9CEC0"/>
    </linearGradient>
    <linearGradient id="hill-mid" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#5C887B"/>
      <stop offset="1" stop-color="#7FA192"/>
    </linearGradient>
    <linearGradient id="hill-near" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#2E564E"/>
      <stop offset="1" stop-color="#3F6C60"/>
    </linearGradient>
    <linearGradient id="hill-front" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#1C3E36"/>
      <stop offset="1" stop-color="#112923"/>
    </linearGradient>
    <style>
      @keyframes sun-rise { from { transform: translateY(26px); } to { transform: translateY(-10px); } }
      @keyframes cloud-drift { from { transform: translateX(-26px); } to { transform: translateX(26px); } }
      @keyframes cloud-drift-slow { from { transform: translateX(20px); } to { transform: translateX(-18px); } }
      @keyframes bird-flap { from { transform: scaleY(1); } to { transform: scaleY(0.35); } }
      @keyframes aura-pulse { from { opacity: 0.55; } to { opacity: 0.95; } }
      @keyframes mist-slide { from { transform: translateX(-26px); } to { transform: translateX(30px); } }
      .sun-rise { animation: sun-rise 5.2s ease-in-out infinite alternate; }
      .cloud-a { animation: cloud-drift 15s ease-in-out infinite alternate; }
      .cloud-b { animation: cloud-drift-slow 19s ease-in-out infinite alternate; }
      .bird { transform-box: fill-box; transform-origin: center; animation: bird-flap 1.5s ease-in-out infinite alternate; }
      .aura { animation: aura-pulse 3.6s ease-in-out infinite alternate; }
      .mist { animation: mist-slide 12s ease-in-out infinite alternate; }
    </style>
  </defs>
  <g id="sky">
    <rect width="960" height="560" fill="url(#dawn-sky)"/>
  </g>
  <g id="sun" class="sun-rise">
    <circle class="aura" cx="512" cy="252" r="210" fill="url(#sun-aura)"/>
    <circle cx="512" cy="252" r="112" fill="none" stroke="#F3B48A" stroke-opacity="0.4" stroke-width="1.5" stroke-dasharray="2 10"/>
    <circle cx="512" cy="252" r="76" fill="url(#dawn-sun)"/>
  </g>
  <g id="clouds">
    <g class="cloud-a">
      <path d="M128,118 C178,98 232,104 276,118 C302,126 332,130 366,130 C312,140 236,142 178,136 C156,133 140,128 128,118 Z" fill="#FFF7EB" opacity="0.78"/>
    </g>
    <g class="cloud-b">
      <path d="M650,92 C690,78 742,82 778,96 C806,106 838,110 876,112 C826,122 744,122 700,116 C676,112 660,102 650,92 Z" fill="#FFF7EB" opacity="0.62"/>
    </g>
  </g>
  <g id="birds" fill="none" stroke="#3D564F" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
    <g class="bird"><path d="M652,172 q10,-11 20,0 q10,-11 20,0"/></g>
    <g class="bird" style="animation-delay:-0.5s"><path d="M708,142 q8,-9 16,0 q8,-9 16,0"/></g>
    <g class="bird" style="animation-delay:-1s"><path d="M752,182 q7,-8 14,0 q7,-8 14,0"/></g>
  </g>
  <g id="ridges-far">
    <path d="M0,332 C120,300 190,330 280,318 C360,306 420,274 500,300 C570,322 640,310 710,294 C790,276 870,316 960,306 L960,560 L0,560 Z" fill="url(#hill-far)" opacity="0.88"/>
  </g>
  <g id="mist-back" class="mist">
    <path d="M60,356 C220,340 380,352 540,346 C700,340 820,354 940,344 C800,372 620,372 470,370 C300,368 180,374 60,356 Z" fill="#FFF3E0" opacity="0.5"/>
  </g>
  <g id="ridges-mid">
    <path d="M0,382 C110,346 220,342 310,368 C390,390 440,360 520,372 C610,386 690,336 780,342 C860,347 910,372 960,366 L960,560 L0,560 Z" fill="url(#hill-mid)" opacity="0.96"/>
  </g>
  <g id="mist-mid" class="mist" style="animation-delay:-4s">
    <path d="M140,404 C300,388 470,400 620,394 C740,388 840,402 920,394 C780,420 620,422 480,418 C340,414 250,420 140,404 Z" fill="#FFEFD8" opacity="0.38"/>
  </g>
  <g id="ridges-near">
    <path d="M0,432 C120,402 200,420 300,438 C420,460 500,404 620,418 C720,430 820,406 960,430 L960,560 L0,560 Z" fill="url(#hill-near)"/>
  </g>
  <g id="ridges-front">
    <path d="M0,486 C160,456 280,470 380,492 C480,514 560,486 660,478 C760,470 850,498 960,482 L960,560 L0,560 Z" fill="url(#hill-front)"/>
    <g stroke="#7FA896" stroke-opacity="0.35" stroke-width="1.4" fill="none">
      <path d="M780,496 C800,488 820,486 840,488"/>
      <path d="M120,478 C150,470 180,470 210,476"/>
      <path d="M560,494 C590,488 620,488 650,492"/>
    </g>
  </g>
  <g id="typography">
    <text x="84" y="92" font-family="'Avenir Next','Helvetica Neue',sans-serif" font-size="12" letter-spacing="3.6" fill="#5B6F66">EXECSVG · CODEVIDEO 02</text>
    <text x="78" y="172" font-family="'Songti SC','STSong','Noto Serif SC',serif" font-size="64" font-weight="600" letter-spacing="8" fill="#1D3A33">晨光</text>
    <rect x="84" y="196" width="40" height="2" rx="1" fill="#D07854"/>
    <text x="84" y="222" font-family="'Avenir Next','PingFang SC',sans-serif" font-size="13" letter-spacing="1.6" fill="#4F685E">日出有曜 · 山影四重</text>
  </g>
  <g id="footer">
    <text x="84" y="522" font-family="'Avenir Next','Helvetica Neue',sans-serif" font-size="10.5" letter-spacing="2.6" fill="#9BB8AA">CodeImage · CodeVideo · CodeLanguage</text>
    <text x="876" y="522" text-anchor="end" font-family="'Avenir Next','Helvetica Neue',sans-serif" font-size="10.5" letter-spacing="2.6" fill="#9BB8AA">ExecSVG 1.0</text>
  </g>
</svg>
`;

const poemChunxiao = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 600" width="960" height="600" data-execsvg="language">
  <defs>
    <linearGradient id="poem-paper" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#F7F0E1"/>
      <stop offset="1" stop-color="#EFE4CF"/>
    </linearGradient>
    <radialGradient id="poem-ink-wash" cx="0.24" cy="0.2" r="0.65">
      <stop offset="0" stop-color="#7FA090" stop-opacity="0.16"/>
      <stop offset="1" stop-color="#7FA090" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <g id="paper">
    <rect width="960" height="600" fill="url(#poem-paper)"/>
    <rect width="960" height="600" fill="url(#poem-ink-wash)"/>
    <rect x="40" y="40" width="880" height="520" rx="4" fill="none" stroke="#A98E6A" stroke-opacity="0.45" stroke-width="1.2"/>
    <rect x="52" y="52" width="856" height="496" rx="2" fill="none" stroke="#A98E6A" stroke-opacity="0.28" stroke-width="1"/>
  </g>
  <g id="ornament">
    <circle cx="150" cy="464" r="92" fill="#D08A66" fill-opacity="0.12"/>
    <circle cx="150" cy="464" r="92" fill="none" stroke="#B87154" stroke-opacity="0.35" stroke-width="1.2"/>
    <path d="M150,372 C196,418 208,470 150,556 C92,470 104,418 150,372 Z" fill="#2C574A" fill-opacity="0.12" stroke="#426E60" stroke-opacity="0.3" stroke-width="1.2"/>
    <path d="M150,400 L150,548 M118,454 C134,442 150,432 150,416 M182,454 C166,442 150,432 150,416" fill="none" stroke="#426E60" stroke-opacity="0.28" stroke-width="1.4"/>
  </g>
  <g id="poem">
    <text x="742" y="112" font-family="'Songti SC','STSong','Noto Serif SC',serif" font-size="46" letter-spacing="14" fill="#203A32" style="writing-mode: vertical-rl; text-orientation: upright;">春眠不觉晓</text>
    <text x="650" y="112" font-family="'Songti SC','STSong','Noto Serif SC',serif" font-size="46" letter-spacing="14" fill="#203A32" style="writing-mode: vertical-rl; text-orientation: upright;">处处闻啼鸟</text>
    <text x="558" y="112" font-family="'Songti SC','STSong','Noto Serif SC',serif" font-size="46" letter-spacing="14" fill="#203A32" style="writing-mode: vertical-rl; text-orientation: upright;">夜来风雨声</text>
    <text x="466" y="112" font-family="'Songti SC','STSong','Noto Serif SC',serif" font-size="46" letter-spacing="14" fill="#203A32" style="writing-mode: vertical-rl; text-orientation: upright;">花落知多少</text>
  </g>
  <g id="title">
    <text x="824" y="112" font-family="'Songti SC','STSong','Noto Serif SC',serif" font-size="60" font-weight="600" letter-spacing="18" fill="#1E3A33" style="writing-mode: vertical-rl; text-orientation: upright;">春晓</text>
    <text x="880" y="130" font-family="'Songti SC','STSong',serif" font-size="22" letter-spacing="6" fill="#5C7368" style="writing-mode: vertical-rl; text-orientation: upright;">孟浩然</text>
  </g>
  <g id="seal">
    <rect x="808" y="356" width="46" height="46" rx="5" fill="#B54B3C"/>
    <text x="831" y="388" text-anchor="middle" font-family="'Songti SC','STSong',serif" font-size="26" font-weight="600" fill="#F8EFE0">春</text>
  </g>
  <g id="inscription">
    <text x="84" y="92" font-family="'Avenir Next','Helvetica Neue',sans-serif" font-size="12" letter-spacing="3.6" fill="#6A7F73">EXECSVG · CODELANGUAGE 03</text>
    <text x="84" y="122" font-family="'Avenir Next','PingFang SC',sans-serif" font-size="12.5" letter-spacing="1.4" fill="#6A7F73">可编辑文本节点 · 竖排排版</text>
  </g>
</svg>
`;

writeFileSync(join(SAMPLES, 'ink-garden.svg'), inkGarden);
writeFileSync(join(SAMPLES, 'morning-rise.svg'), morningRise);
writeFileSync(join(SAMPLES, 'poem-chunxiao.svg'), poemChunxiao);

// --- CodeAudio sample: an original eight-note chime, synthesized from math ---
const RATE = 16000;
const DURATION = 3.2;
const total = Math.round(RATE * DURATION);
const mono = new Float32Array(total);
const notes = [
  [523.25, 0.0, 0.4],
  [440.0, 0.4, 0.4],
  [392.0, 0.8, 0.4],
  [349.23, 1.2, 0.4],
  [392.0, 1.6, 0.4],
  [440.0, 2.0, 0.4],
  [523.25, 2.4, 0.8],
];
for (const [freq, start, span] of notes) {
  const from = Math.round(start * RATE);
  const to = Math.min(total, Math.round((start + span) * RATE));
  for (let i = from; i < to; i++) {
    const t = (i - from) / RATE;
    const env = Math.min(1, t * 90) * Math.exp(-t * 3.6);
    mono[i] += 0.34 * env * (Math.sin(2 * Math.PI * freq * t) + 0.32 * Math.sin(2 * Math.PI * freq * 2 * t) * Math.exp(-t * 5) + 0.12 * Math.sin(2 * Math.PI * freq * 3 * t) * Math.exp(-t * 8));
  }
}
for (let i = 0; i < total; i++) {
  const t = i / RATE;
  const fade = Math.min(1, t / 0.05) * Math.min(1, (DURATION - t) / 0.25);
  mono[i] += 0.045 * fade * Math.sin(2 * Math.PI * 174.61 * t);
}
const model = analyzeSamples(mono, { rate: RATE, hop: 512 });
const card = buildAudioCard({ model, samples: mono, rate: RATE, title: '第一声', eyebrow: 'EXECSVG · CODEAUDIO 04' });
writeFileSync(join(SAMPLES, 'chime-card.svg'), card);

console.log('Samples written to', SAMPLES);
console.log('chime-card.svg', Buffer.byteLength(card), 'bytes; frames', model.frameCount, 'samples', model.length);
