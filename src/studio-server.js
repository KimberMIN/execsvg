import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateSvg } from './validate.js';
import { renderSvgSourceToPng } from './render.js';
import { decodeAudioSourceToWav } from './audio.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const STUDIO_DIR = join(ROOT, 'studio');
const SAMPLES_DIR = join(ROOT, 'samples');
const MAX_BODY = 4 * 1024 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
};

function sendJson(res, status, value) {
  const body = Buffer.from(JSON.stringify(value));
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': body.length, 'cache-control': 'no-store' });
  res.end(body);
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) {
      const error = new Error('Request body too large');
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    const error = new Error('Invalid JSON body');
    error.status = 400;
    throw error;
  }
}

function serveFile(res, path) {
  if (!existsSync(path)) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  const body = readFileSync(path);
  res.writeHead(200, {
    'content-type': MIME[extname(path)] ?? 'application/octet-stream',
    'content-length': body.length,
    'cache-control': 'no-store',
  });
  res.end(body);
}

function listSamples() {
  if (!existsSync(SAMPLES_DIR)) return [];
  return readdirSync(SAMPLES_DIR)
    .filter((name) => name.endsWith('.svg'))
    .sort()
    .map((name) => ({ name }));
}

export function createStudioHandler() {
  return async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/') return serveFile(res, join(STUDIO_DIR, 'index.html'));
      if (req.method === 'GET' && (url.pathname === '/app.js' || url.pathname === '/style.css')) {
        return serveFile(res, join(STUDIO_DIR, url.pathname.slice(1)));
      }
      if (req.method === 'GET' && url.pathname === '/api/samples') {
        return sendJson(res, 200, { samples: listSamples() });
      }
      if (req.method === 'GET' && url.pathname.startsWith('/api/samples/')) {
        const name = decodeURIComponent(url.pathname.slice('/api/samples/'.length));
        if (!/^[a-zA-Z0-9._-]+\.svg$/.test(name)) return sendJson(res, 400, { error: 'Invalid sample name' });
        const samples = listSamples().map((s) => s.name);
        if (!samples.includes(name)) return sendJson(res, 404, { error: 'Sample not found' });
        return serveFile(res, join(SAMPLES_DIR, name));
      }
      if (req.method === 'POST' && url.pathname === '/api/validate') {
        const body = await readJson(req);
        if (typeof body.svg !== 'string') return sendJson(res, 400, { error: 'svg must be a string' });
        const report = validateSvg(body.svg, { staticOnly: !!body.staticOnly });
        return sendJson(res, 200, report);
      }
      if (req.method === 'POST' && url.pathname === '/api/render') {
        const body = await readJson(req);
        if (typeof body.svg !== 'string') return sendJson(res, 400, { error: 'svg must be a string' });
        const report = validateSvg(body.svg);
        if (!report.ok) return sendJson(res, 422, { error: '校验未通过，先修复错误', report });
        const work = mkdtempSync(join(tmpdir(), 'execsvg-studio-'));
        try {
          const out = join(work, 'render.png');
          const result = renderSvgSourceToPng(body.svg, out, { scale: body.scale ?? 2 });
          const png = readFileSync(out);
          res.writeHead(200, {
            'content-type': 'image/png',
            'content-length': png.length,
            'cache-control': 'no-store',
            'x-execsvg-render': JSON.stringify({ width: result.cssWidth, height: result.cssHeight, scale: result.scale }),
          });
          return res.end(png);
        } finally {
          rmSync(work, { recursive: true, force: true });
        }
      }
      if (req.method === 'POST' && url.pathname === '/api/audio') {
        const body = await readJson(req);
        if (typeof body.svg !== 'string') return sendJson(res, 400, { error: 'svg must be a string' });
        const report = validateSvg(body.svg);
        if (!report.audio) return sendJson(res, 404, { error: '未检测到 CodeAudio 轨道' });
        const result = decodeAudioSourceToWav(body.svg);
        res.writeHead(200, {
          'content-type': 'audio/wav',
          'content-length': result.wav.length,
          'cache-control': 'no-store',
          'x-execsvg-audio': JSON.stringify({ duration: result.duration, rate: result.rate, peak: result.peak }),
        });
        return res.end(result.wav);
      }
      return sendJson(res, 404, { error: 'Not found' });
    } catch (error) {
      const status = error?.status ?? 500;
      return sendJson(res, status, { error: error?.message ?? 'Internal error' });
    }
  };
}

export async function startStudio({ port = 8787, host = '127.0.0.1' } = {}) {
  const server = createServer(createStudioHandler());
  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(port, host, () => {
      server.off('error', rejectListen);
      resolveListen();
    });
  });
  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;
  return {
    server,
    port: actualPort,
    url: `http://${host}:${actualPort}`,
    close: () => new Promise((resolveClose) => server.close(() => resolveClose())),
  };
}
