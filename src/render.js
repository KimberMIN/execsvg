import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseXml } from './xml.js';

export class RenderError extends Error {
  constructor(message) {
    super(message);
    this.name = 'RenderError';
  }
}

const CANDIDATES = [
  process.env.CHROME_PATH,
  process.env.EXECSVG_CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/snap/bin/chromium',
].filter(Boolean);

export function findChrome() {
  for (const candidate of CANDIDATES) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return null;
}

export function viewBoxSize(source) {
  try {
    const doc = parseXml(source);
    const root = doc.documentElement;
    const vb = root.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
    if (vb && vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
      return { width: Math.round(vb[2]), height: Math.round(vb[3]) };
    }
    const w = parseFloat(root.getAttribute('width') ?? '');
    const h = parseFloat(root.getAttribute('height') ?? '');
    if (w > 0 && h > 0) return { width: Math.round(w), height: Math.round(h) };
  } catch {
    // fall through to the default frame
  }
  return { width: 1200, height: 800 };
}

function runChrome(chrome, args, timeoutMs) {
  const result = spawnSync(chrome, args, { timeout: timeoutMs, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (result.error) throw new RenderError(`Chrome failed to start: ${result.error.message}`);
  if (result.status !== 0) {
    throw new RenderError(`Chrome exited with ${result.status}: ${(result.stderr || '').slice(-600)}`);
  }
  return result;
}

/**
 * Deterministic static frame export via headless Chrome.
 * SVG frames render at `scale` device pixels per CSS pixel.
 */
export function renderSvgSourceToPng(source, outputPath, { scale = 1, timeoutMs = 45000, chrome } = {}) {
  const executable = chrome ?? findChrome();
  if (!executable) {
    throw new RenderError('Chrome/Chromium not found. Set CHROME_PATH or install Google Chrome.');
  }
  const doc = parseXml(source);
  const root = doc.documentElement;
  const vb = root.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
  if (!vb || vb.length !== 4 || !(vb[2] > 0) || !(vb[3] > 0)) {
    throw new RenderError('SVG needs a valid viewBox before rendering');
  }
  const scaleFactor = Math.max(0.25, Math.min(4, Number(scale) || 1));
  const work = mkdtempSync(join(tmpdir(), 'execsvg-render-'));
  const profile = join(work, 'profile');
  const svgPath = join(work, 'input.svg');
  try {
    let finalSource = source;
    if (!source.includes('xmlns="http://www.w3.org/2000/svg"')) {
      finalSource = source.replace(/^(\s*<svg\b)/, '$1 xmlns="http://www.w3.org/2000/svg"');
    }
    writeFileSync(svgPath, finalSource);
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--no-first-run',
      '--disable-extensions',
      '--disable-dev-shm-usage',
      '--mute-audio',
      '--force-device-scale-factor=' + scaleFactor,
      '--window-size=' + Math.round(vb[2]) + ',' + Math.round(vb[3]),
      '--user-data-dir=' + profile,
      '--virtual-time-budget=800',
      '--screenshot=' + outputPath,
      'file://' + encodeURI(svgPath),
    ];
    runChrome(executable, args, timeoutMs);
    if (!existsSync(outputPath)) throw new RenderError('Chrome did not produce a screenshot');
    const head = readFileSync(outputPath).subarray(0, 8);
    const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (!head.equals(pngSignature)) throw new RenderError('Screenshot output is not a PNG');
    return {
      output: outputPath,
      cssWidth: vb[2],
      cssHeight: vb[3],
      scale: scaleFactor,
      bytes: readFileSync(outputPath).length,
    };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

export function renderSvgFileToPng(svgPath, outputPath, options = {}) {
  const source = readFileSync(svgPath, 'utf8');
  return renderSvgSourceToPng(source, outputPath, options);
}
