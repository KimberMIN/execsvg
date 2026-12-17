#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { validateSvg } from './validate.js';
import { renderSvgFileToPng, findChrome } from './render.js';
import { decodeWav, resampleLinear } from './wav.js';
import {
  DEFAULT_HOP,
  DEFAULT_RATE,
  analyzeSamples,
  decodeAudioSourceToWav,
  serializeAudioElement,
} from './audio.js';
import { buildAudioCard } from './audio-card.js';
import { startStudio } from './studio-server.js';

const VERSION = '0.1.0';

const HELP = `execsvg ${VERSION} — 可执行多模态 SVG 引擎

用法:
  execsvg validate <file.svg> [--json] [--static-only]
      校验 ExecSVG 1.0 子集、引用、脚本风险与 CodeAudio 轨道
  execsvg inspect <file.svg> [--json]
      输出统计、图层树与音频摘要
  execsvg render <file.svg> [-o out.png] [--scale 2]
      用 headless Chrome 导出 PNG（静态帧）
  execsvg audio-encode <in.wav> [-o out.svg] [--title 标题] [--eyebrow 眉题]
                       [--markup-out audio.xml]
      WAV → C-DCT 量化 → 带波形动画与播放器的可执行声音卡片
  execsvg audio-decode <file.svg> [-o out.wav]
      CodeAudio 轨道 → 逆 C-DCT → WAV
  execsvg studio [--port 8787]
      启动本地工作台（代码 / 预览 / 校验 / 图层 / 音频）
  execsvg bench [--json] [--no-render]
      运行种子评测集
  execsvg --version | --help
`;

class UsageError extends Error {}

function parseArgv(argv) {
  const args = [];
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-o' || a === '--out') opts.out = argv[++i];
    else if (a === '--scale') opts.scale = Number(argv[++i]);
    else if (a === '--title') opts.title = argv[++i];
    else if (a === '--eyebrow') opts.eyebrow = argv[++i];
    else if (a === '--markup-out') opts.markupOut = argv[++i];
    else if (a === '--port') opts.port = Number(argv[++i]);
    else if (a === '--json') opts.json = true;
    else if (a === '--static-only') opts.staticOnly = true;
    else if (a === '--no-render') opts.noRender = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--version' || a === '-v') opts.version = true;
    else if (a.startsWith('-')) throw new UsageError(`未知选项: ${a}`);
    else args.push(a);
  }
  return { command: args[0], args: args.slice(1), opts };
}

function readText(file) {
  if (!file) throw new UsageError('缺少文件参数');
  if (!existsSync(file)) throw new UsageError(`文件不存在: ${file}`);
  return readFileSync(file, 'utf8');
}

function ensureParent(file) {
  const dir = dirname(resolve(file));
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

function iconFor(issue) {
  return issue.severity === 'error' ? '✗' : issue.severity === 'warning' ? '!' : '·';
}

function printIssues(report) {
  for (const issue of report.issues) {
    const where = issue.where ? ` — ${issue.where}` : '';
    console.log(`  ${iconFor(issue)} [${issue.code}] ${issue.message}${where}`);
  }
}

function cmdValidate(args, opts) {
  const file = args[0];
  const report = validateSvg(readText(file), { staticOnly: !!opts.staticOnly });
  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`${report.ok ? '✓ 通过' : '✗ 未通过'}  ${file}  (${report.summary.errors} errors, ${report.summary.warnings} warnings, ${report.bytes} bytes)`);
    printIssues(report);
    if (report.audio) {
      console.log(`  CodeAudio · ${report.audio.profile} · ${report.audio.duration}s · ${report.audio.rate} Hz · ${report.audio.cosineRows} cosine / ${report.audio.bands} band`);
    }
  }
  if (!report.ok) process.exitCode = 1;
}

function printTree(nodes, depth = 0) {
  for (const node of nodes) {
    console.log(`${'  '.repeat(depth)}- g#${node.id} (${node.elements} descendants)`);
    printTree(node.children, depth + 1);
  }
}

function cmdInspect(args, opts) {
  const file = args[0];
  const report = validateSvg(readText(file));
  if (opts.json) {
    console.log(JSON.stringify({ ok: report.ok, stats: report.stats, audio: report.audio, tree: report.tree, issues: report.issues }, null, 2));
    return;
  }
  console.log(`ExecSVG inspect · ${file}`);
  console.log(`  spec      ${report.spec}`);
  console.log(`  valid     ${report.ok} (${report.summary.errors} errors, ${report.summary.warnings} warnings)`);
  console.log(`  bytes     ${report.bytes}`);
  console.log(`  stats     ${JSON.stringify(report.stats)}`);
  if (report.audio) {
    console.log(`  audio     ${JSON.stringify(report.audio)}`);
  }
  console.log('  layers');
  if (!report.tree.length) console.log('    (no named groups)');
  printTree(report.tree, 2);
  if (report.issues.length) {
    console.log('  issues');
    printIssues(report);
  }
}

function cmdRender(args, opts) {
  const file = args[0];
  if (!file) throw new UsageError('缺少文件参数');
  readText(file);
  const out = opts.out ?? join(dirname(file), `${basename(file, extname(file))}.png`);
  const chrome = findChrome();
  if (!chrome) throw new UsageError('未找到 Chrome/Chromium，可设置 CHROME_PATH 后重试');
  ensureParent(out);
  const result = renderSvgFileToPng(file, out, { scale: opts.scale ?? 1 });
  if (opts.json) console.log(JSON.stringify(result, null, 2));
  else console.log(`✓ ${out} (${result.cssWidth}×${result.cssHeight} @${result.scale}x, ${result.bytes} bytes)`);
}

function cmdAudioEncode(args, opts) {
  const file = args[0];
  if (!file) throw new UsageError('缺少输入 WAV 文件');
  if (!existsSync(file)) throw new UsageError(`文件不存在: ${file}`);
  const wav = decodeWav(readFileSync(file));
  const pcm = resampleLinear(wav.samples, wav.rate, DEFAULT_RATE);
  if (pcm.length > 1_440_000) throw new UsageError('音频过长（上限 90 秒 @ 16 kHz）');
  const model = analyzeSamples(pcm, { rate: DEFAULT_RATE, hop: DEFAULT_HOP });
  const out = opts.out ?? join(dirname(file), `${basename(file, extname(file))}.svg`);
  ensureParent(out);
  const title = opts.title ?? '第一声';
  const eyebrow = opts.eyebrow ?? 'EXECSVG · CODEAUDIO';
  const card = buildAudioCard({ model, samples: pcm, rate: DEFAULT_RATE, title, eyebrow });
  writeFileSync(out, card);
  if (opts.markupOut) {
    ensureParent(opts.markupOut);
    writeFileSync(opts.markupOut, serializeAudioElement(model));
  }
  const info = {
    output: out,
    sourceRate: wav.rate,
    sourceChannels: wav.channels,
    rate: model.rate,
    samples: model.length,
    duration: Number(model.duration.toFixed(3)),
    frames: model.frameCount,
    bytes: Buffer.byteLength(card),
  };
  if (opts.json) console.log(JSON.stringify(info, null, 2));
  else {
    console.log(`✓ ${out}  (${info.bytes} bytes)`);
    console.log(`  CodeAudio · ${model.profile} · ${info.duration}s · ${info.samples} samples · ${info.frames} frames`);
    console.log(`  source ${wav.rate} Hz / ${wav.channels} ch → ${DEFAULT_RATE} Hz mono`);
  }
}

function cmdAudioDecode(args, opts) {
  const file = args[0];
  const source = readText(file);
  const out = opts.out ?? join(dirname(file), `${basename(file, extname(file))}.wav`);
  ensureParent(out);
  const result = decodeAudioSourceToWav(source);
  writeFileSync(out, result.wav);
  if (opts.json) console.log(JSON.stringify({ output: out, duration: result.duration, rate: result.rate, peak: result.peak, bytes: result.wav.length }, null, 2));
  else console.log(`✓ ${out}  (${result.duration}s · ${result.rate} Hz · peak ${result.peak.toFixed(3)} · ${result.wav.length} bytes)`);
}

async function cmdStudio(opts) {
  const studio = await startStudio({ port: opts.port ?? 8787 });
  console.log(`ExecSVG Studio → ${studio.url}`);
  console.log('Ctrl+C 退出');
  const shutdown = async () => {
    await studio.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  await new Promise(() => {});
}

async function cmdBench(opts) {
  const { runBench } = await import('../bench/run.mjs');
  await runBench({ render: !opts.noRender, json: !!opts.json });
}

async function main() {
  const { command, args, opts } = parseArgv(process.argv.slice(2));
  if (opts.version || command === 'version') {
    console.log(VERSION);
    return;
  }
  if (opts.help || !command || command === 'help') {
    console.log(HELP);
    return;
  }
  switch (command) {
    case 'validate':
      cmdValidate(args, opts);
      break;
    case 'inspect':
      cmdInspect(args, opts);
      break;
    case 'render':
      cmdRender(args, opts);
      break;
    case 'audio-encode':
      cmdAudioEncode(args, opts);
      break;
    case 'audio-decode':
      cmdAudioDecode(args, opts);
      break;
    case 'studio':
      await cmdStudio(opts);
      break;
    case 'bench':
      await cmdBench(opts);
      break;
    default:
      throw new UsageError(`未知命令: ${command}\n运行 execsvg --help 查看用法`);
  }
}

main().catch((error) => {
  if (error instanceof UsageError) {
    console.error(`execsvg: ${error.message}`);
    process.exitCode = 2;
  } else {
    console.error(`execsvg: ${error?.stack ?? error}`);
    process.exitCode = 1;
  }
});
