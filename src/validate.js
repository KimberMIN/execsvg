import {
  AUDIO_NS,
  SVG_NS,
  childElements,
  localName,
  namespaceOf,
  parseXml,
  textOf,
  walkElements,
} from './xml.js';
import { describeAudio, extractAudio } from './audio.js';

export const SPEC_VERSION = 'execsvg-1.0';

/** SVG subset accepted by ExecSVG 1.0 (see docs/spec-1.0.md). */
export const ALLOWED_SVG_ELEMENTS = new Set([
  'svg', 'g', 'defs', 'title', 'desc', 'metadata', 'style', 'script',
  'symbol', 'use', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
  'text', 'tspan', 'textPath', 'linearGradient', 'radialGradient', 'stop',
  'clipPath', 'mask', 'pattern', 'marker', 'image',
  'filter', 'feGaussianBlur', 'feOffset', 'feMerge', 'feMergeNode', 'feFlood',
  'feComposite', 'feColorMatrix', 'feBlend', 'feDropShadow', 'feTurbulence', 'feDisplacementMap',
  'animate', 'animateTransform', 'animateMotion', 'set', 'mpath',
]);

const SHAPE_ELEMENTS = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']);
const ANIMATION_ELEMENTS = new Set(['animate', 'animateTransform', 'animateMotion', 'set']);
const MAX_DEPTH = 128;
const MAX_ELEMENTS = 20000;

function attr(el, name) {
  return el.hasAttribute(name) ? el.getAttribute(name) : null;
}

function whereOf(el) {
  const name = localName(el);
  const id = attr(el, 'id');
  return id ? `${name}#${id}` : name;
}

function emptyStats() {
  return {
    elements: 0,
    groups: 0,
    paths: 0,
    shapes: 0,
    texts: 0,
    gradients: 0,
    uses: 0,
    animations: 0,
    scripts: 0,
    audioTracks: 0,
    cosineRows: 0,
    bands: 0,
  };
}

function layerTreeOf(root) {
  const top = [];
  function visit(el, container, depth) {
    for (const child of childElements(el)) {
      const ns = namespaceOf(child);
      if (ns && ns !== SVG_NS) continue;
      if (localName(child) !== 'g') continue;
      const id = attr(child, 'id');
      if (id) {
        const node = { tag: 'g', id, depth, children: [], elements: 0 };
        container.push(node);
        visit(child, node.children, depth + 1);
      } else {
        visit(child, container, depth);
      }
    }
  }
  visit(root, top, 0);
  function count(node) {
    let n = 0;
    for (const child of node.children) n += 1 + count(child);
    node.elements = n;
    return n;
  }
  for (const node of top) count(node);
  return top;
}

/**
 * Validate an SVG string against the ExecSVG 1.0 subset.
 * Never throws: malformed input becomes an `xml.parse` error issue.
 */
export function validateSvg(source, { staticOnly = false, maxBytes = 2_000_000 } = {}) {
  const issues = [];
  const stats = emptyStats();
  const add = (severity, code, message, where) => {
    issues.push(where ? { severity, code, message, where } : { severity, code, message });
  };
  const bytes = typeof source === 'string' ? Buffer.byteLength(source, 'utf8') : 0;
  let document;
  try {
    document = parseXml(source, { maxBytes });
  } catch (error) {
    add('error', 'xml.parse', error.message);
    return { ok: false, spec: SPEC_VERSION, bytes, stats, issues, tree: [], audio: null, audioError: null, summary: summarize(issues) };
  }
  const root = document.documentElement;
  if (namespaceOf(root) !== SVG_NS || localName(root) !== 'svg') {
    add('error', 'root.not-svg', 'Root element must be <svg xmlns="http://www.w3.org/2000/svg">');
    return { ok: false, spec: SPEC_VERSION, bytes, stats, issues, tree: [], audio: null, audioError: null, summary: summarize(issues) };
  }

  const viewBox = attr(root, 'viewBox');
  if (viewBox === null) {
    add('error', 'root.missing-viewbox', '<svg> requires a viewBox', 'svg');
  } else {
    const parts = viewBox.trim().split(/[\s,]+/).map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n)) || parts[2] <= 0 || parts[3] <= 0) {
      add('error', 'root.invalid-viewbox', `Invalid viewBox: ${viewBox}`, 'svg');
    }
  }
  for (const dim of ['width', 'height']) {
    const raw = attr(root, dim);
    if (raw !== null && !/^[+]?(?:\d+\.?\d*|\.\d+)(?:px)?$/.test(raw.trim())) {
      add('warning', 'root.size-unparsed', `${dim}="${raw}" is not a plain pixel length`, 'svg');
    }
  }
  if ((attr(root, 'width') !== null || attr(root, 'height') !== null) && viewBox === null) {
    add('warning', 'root.size-without-viewbox', 'width/height without viewBox makes rendering ambiguous', 'svg');
  }

  const ids = new Map();
  const refs = [];
  let maxDepth = 0;
  let tooMany = false;
  let smilAnimations = 0;
  let cssKeyframes = 0;

  walkElements(root, (el, depth) => {
    if (tooMany) return false;
    maxDepth = Math.max(maxDepth, depth);
    const ns = namespaceOf(el);
    const name = localName(el);
    if (ns === AUDIO_NS) return; // CodeAudio layer is validated by the audio parser.
    if (ns && ns !== SVG_NS) {
      add('error', 'element.foreign-namespace', `Unsupported namespace <${name}>: ${ns}`, whereOf(el));
      return;
    }
    stats.elements++;
    if (stats.elements > MAX_ELEMENTS || depth > MAX_DEPTH) {
      if (!tooMany) add('error', 'doc.too-large', `Document exceeds ${MAX_ELEMENTS} elements or depth ${MAX_DEPTH}`);
      tooMany = true;
      return false;
    }
    if (!ALLOWED_SVG_ELEMENTS.has(name)) {
      add('error', 'element.unknown', `Element <${name}> is not in the ExecSVG 1.0 subset`, whereOf(el));
    }
    if (name === 'g') stats.groups++;
    else if (name === 'path') { stats.paths++; stats.shapes++; }
    else if (SHAPE_ELEMENTS.has(name)) stats.shapes++;
    else if (name === 'text') stats.texts++;
    else if (name === 'linearGradient' || name === 'radialGradient') stats.gradients++;
    else if (name === 'use') stats.uses++;
    else if (name === 'script') stats.scripts++;
    if (ANIMATION_ELEMENTS.has(name)) {
      smilAnimations++;
      if (staticOnly) add('error', 'animation.not-static', `Animation element <${name}> is not allowed in staticOnly mode`, whereOf(el));
    }
    if (name === 'image') {
      const href = attr(el, 'href') ?? attr(el, 'xlink:href') ?? '';
      if (!href.startsWith('data:image/')) {
        add('error', 'image.external', '<image> must use an inline data:image URI', whereOf(el));
      }
      if (staticOnly) add('error', 'image.not-static', '<image> is not allowed in staticOnly mode', whereOf(el));
    }
    if (name === 'textPath') {
      const href = attr(el, 'href') ?? attr(el, 'xlink:href');
      if (href && !href.startsWith('#')) add('error', 'attr.external-reference', 'textPath href must be local', whereOf(el));
    }

    const id = attr(el, 'id');
    if (id !== null) {
      if (!id.trim()) add('error', 'id.empty', 'Empty id attribute', whereOf(el));
      else if (ids.has(id)) add('error', 'id.duplicate', `Duplicate id "${id}"`, whereOf(el));
      else ids.set(id, el);
    }

    let styleText = '';
    for (let i = 0; i < el.attributes.length; i++) {
      const a = el.attributes[i];
      const an = a.name;
      const value = a.value ?? '';
      if (an === 'xmlns' || an.startsWith('xmlns:')) continue;
      const lower = an.toLowerCase();
      if (lower.startsWith('on')) {
        add('error', 'attr.event-handler', `Inline event handler ${an} is not allowed`, whereOf(el));
      }
      if (/javascript\s*:/i.test(value)) {
        add('error', 'attr.javascript-url', `javascript: URL in ${an}`, whereOf(el));
      }
      const isHref = lower === 'href' || lower.endsWith(':href');
      if (isHref) {
        const v = value.trim();
        if (v.startsWith('#')) refs.push({ id: v.slice(1), where: whereOf(el), attr: an });
        else if (v === '') add('warning', 'attr.empty-reference', `Empty ${an}`, whereOf(el));
        else if (v.startsWith('data:')) {
          if (name !== 'image') add('warning', 'attr.data-reference', `data: URI in ${an}`, whereOf(el));
        } else if (name !== 'script') {
          add('error', 'attr.external-reference', `External reference in ${an}: ${v.slice(0, 80)}`, whereOf(el));
        }
      }
      if (lower === 'src' && name === 'script' && value.trim()) {
        add('error', 'script.external', `<script src> is not allowed`, whereOf(el));
      }
      const urlPattern = /url\(\s*(['"]?)([^)'"]+)\1\s*\)/gi;
      let m;
      while ((m = urlPattern.exec(value))) {
        const target = m[2].trim();
        if (target.startsWith('#')) refs.push({ id: target.slice(1), where: whereOf(el), attr: an });
        else add('error', 'attr.external-url', `External url() in ${an}: ${target.slice(0, 80)}`, whereOf(el));
      }
      if (an === 'style') styleText += value + ';';
    }
    if (styleText) cssKeyframes += scanCss(styleText, el, add);
  });
  for (const ref of refs) {
    if (!ids.has(ref.id)) {
      add('error', 'ref.unresolved', `Unresolved local reference "#${ref.id}"`, ref.where);
    }
  }

  for (const styleEl of collectByLocal(document, 'style')) {
    if (namespaceOf(styleEl) !== SVG_NS) continue;
    cssKeyframes += scanCss(textOf(styleEl), styleEl, add);
  }
  stats.animations = smilAnimations + cssKeyframes;
  if (staticOnly && cssKeyframes > 0) {
    add('error', 'animation.not-static', 'CSS @keyframes are not allowed in staticOnly mode', 'style');
  }

  for (const scriptEl of collectByLocal(document, 'script')) {
    if (namespaceOf(scriptEl) !== SVG_NS) continue;
    if (attr(scriptEl, 'src')) continue;
    const code = textOf(scriptEl);
    if (staticOnly && code.trim()) {
      add('error', 'script.forbidden', 'Inline <script> is not allowed in staticOnly mode', 'script');
    } else if (code.trim()) {
      add('warning', 'script.inline', 'Inline script detected — render only inside a sandboxed viewer', 'script');
      if (/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts)\b/.test(code)) {
        add('warning', 'script.network-api', 'Script references a network-capable API', 'script');
      }
      if (/\beval\s*\(|new\s+Function\s*\(/.test(code)) {
        add('warning', 'script.dynamic-eval', 'Script uses eval / new Function', 'script');
      }
    }
  }

  let audio = null;
  let audioTracks = 0;
  let audioError = null;
  try {
    const extracted = extractAudio(document);
    if (extracted) {
      audioTracks = 1;
      audio = describeAudio(extracted.model);
      const sourceForCounts =
        extracted.source === 'metadata'
          ? textOf([...document.getElementsByTagName('metadata')].find((m) => m.getAttribute('id') === 'av-export-audio'))
          : null;
      if (sourceForCounts) {
        stats.cosineRows = (sourceForCounts.match(/<cosine\b/g) ?? []).length;
        stats.bands = (sourceForCounts.match(/<band\b/g) ?? []).length;
      } else {
        walkElements(document.documentElement, (el) => {
          if (namespaceOf(el) !== AUDIO_NS) return;
          if (localName(el) === 'cosine') stats.cosineRows++;
          if (localName(el) === 'band') stats.bands++;
        });
      }
    }
  } catch (error) {
    audioError = error.message;
    add('error', 'audio.invalid', `CodeAudio track is invalid: ${error.message}`, 'audio');
  }
  stats.audioTracks = audioTracks;
  if (staticOnly && audioTracks > 0) {
    add('error', 'audio.not-static', 'CodeAudio tracks are not allowed in staticOnly mode', 'audio');
  }

  if (stats.groups === 0 && stats.shapes + stats.texts > 1) {
    add('warning', 'structure.ungrouped', 'No <g> groups found; name groups with id for layer editing', 'svg');
  }

  const viewBoxValue = viewBox && viewBox.trim().split(/[\s,]+/).map(Number);
  const tree = layerTreeOf(root);
  return {
    ok: !issues.some((i) => i.severity === 'error'),
    spec: SPEC_VERSION,
    bytes,
    stats,
    issues,
    tree,
    audio,
    audioError,
    viewBox: viewBoxValue && viewBoxValue.length === 4 ? viewBoxValue : null,
    depth: maxDepth,
    summary: summarize(issues),
    staticOnly,
  };
}

function summarize(issues) {
  let errors = 0;
  let warnings = 0;
  for (const issue of issues) {
    if (issue.severity === 'error') errors++;
    else if (issue.severity === 'warning') warnings++;
  }
  return { errors, warnings };
}

function collectByLocal(document, local) {
  return Array.from(document.getElementsByTagName(local));
}

function scanCss(css, el, add) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const where = whereOf(el);
  if (/@import\b/i.test(clean)) add('error', 'css.import', '@import is not allowed in embedded CSS', where);
  if (/expression\s*\(/i.test(clean)) add('error', 'css.expression', 'CSS expression() is not allowed', where);
  if (/javascript\s*:/i.test(clean)) add('error', 'css.javascript-url', 'javascript: URL in CSS', where);
  const urlPattern = /url\(\s*(['"]?)([^)'"]+)\1\s*\)/gi;
  let m;
  while ((m = urlPattern.exec(clean))) {
    const target = m[2].trim();
    if (!target.startsWith('#') && !target.startsWith('data:')) {
      add('error', 'css.external-url', `External url() in CSS: ${target.slice(0, 80)}`, where);
    }
  }
  return (clean.match(/@keyframes\b/g) ?? []).length;
}

/** Metric vector used by the benchmark runner. */
export function metricsOf(source, report = validateSvg(source)) {
  const root = (() => {
    try {
      return parseXml(source).documentElement;
    } catch {
      return null;
    }
  })();
  const texts = [];
  if (root) {
    walkElements(root, (el) => {
      if (localName(el) === 'text' && namespaceOf(el) === SVG_NS) {
        const t = textOf(el).replace(/\s+/g, ' ').trim();
        if (t) texts.push(t);
      }
    });
  }
  return {
    valid: report.ok,
    errors: report.summary.errors,
    warnings: report.summary.warnings,
    readableBytes: report.bytes,
    groups: report.stats.groups,
    paths: report.stats.paths,
    shapes: report.stats.shapes,
    texts: report.stats.texts,
    animations: report.stats.animations,
    scripts: report.stats.scripts,
    editableText: texts,
    audio: report.audio,
    namedGroups: countNamed(report.tree),
  };
}

function countNamed(nodes) {
  let n = 0;
  for (const node of nodes) n += 1 + countNamed(node.children);
  return n;
}

// re-export for consumers that want the tree helper without re-implementing it
export { layerTreeOf as buildLayerTree };
