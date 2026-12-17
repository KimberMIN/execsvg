const $ = (selector) => document.querySelector(selector);
const els = {
  select: $('#sampleSelect'),
  code: $('#code'),
  codeMeta: $('#codeMeta'),
  status: $('#status'),
  statusText: $('#statusText'),
  btnValidate: $('#btnValidate'),
  btnRender: $('#btnRender'),
  frame: $('#frame'),
  chips: document.querySelectorAll('#kindChips .chip'),
  report: $('#tab-report'),
  layers: $('#tab-layers'),
  audio: $('#tab-audio'),
};

const state = {
  sample: '',
  report: null,
  validateSeq: 0,
  previewTimer: 0,
  validateTimer: 0,
  frameUrl: null,
  busy: false,
};

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  return `${(n / 1024).toFixed(1)} KB`;
}

function setStatus(kind, text) {
  els.status.dataset.state = kind;
  els.statusText.textContent = text;
}

function updateMeta() {
  const source = els.code.value;
  const lines = source ? source.split('\n').length : 0;
  const bytes = new TextEncoder().encode(source).length;
  els.codeMeta.textContent = `${lines} lines · ${formatBytes(bytes)}`;
}

function previewSource(source) {
  const match = source.match(/<svg\b[^>]*>/);
  if (!match) return source;
  let tag = match[0]
    .replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/g, '')
    .replace(/<\?xml[\s\S]*?\?>\s*/, '');
  if (/\sstyle\s*=/.test(tag)) {
    tag = tag.replace(/\sstyle\s*=\s*("[^"]*"|'[^']*')/, (m) => m);
  } else {
    tag = tag.replace(/<svg\b/, '<svg style="width:100%;height:100%;display:block"');
  }
  return source.replace(match[0], tag).replace(/^\uFEFF/, '');
}

function updatePreview() {
  const source = els.code.value;
  const prepared = previewSource(source);
  const blob = new Blob([prepared], { type: 'image/svg+xml;charset=utf-8' });
  const nextUrl = URL.createObjectURL(blob);
  const previous = state.frameUrl;
  state.frameUrl = nextUrl;
  els.frame.src = nextUrl;
  if (previous) setTimeout(() => URL.revokeObjectURL(previous), 4000);
}

function schedulePreview() {
  clearTimeout(state.previewTimer);
  state.previewTimer = setTimeout(updatePreview, 180);
}

function scheduleValidate() {
  updateMeta();
  schedulePreview();
  clearTimeout(state.validateTimer);
  state.validateTimer = setTimeout(() => runValidate(), 420);
}

function statTile(label, value) {
  return `<div class="stat"><div class="stat-label">${escapeHtml(label)}</div><div class="stat-value">${escapeHtml(value)}</div></div>`;
}

function renderIssues(report) {
  if (!report.issues.length) return '<div class="empty">没有发现问题</div>';
  const order = { error: 0, warning: 1, info: 2 };
  return [...report.issues]
    .sort((a, b) => order[a.severity] - order[b.severity])
    .map(
      (issue) => `<div class="issue ${issue.severity === 'error' ? 'error' : ''}">
        <span class="issue-dot"></span>
        <div>
          <div class="issue-code">${escapeHtml(issue.code)} <span class="issue-where">${escapeHtml(issue.where ?? '')}</span></div>
          <div class="issue-msg">${escapeHtml(issue.message)}</div>
        </div>
      </div>`
    )
    .join('');
}

function renderReport(report) {
  state.report = report;
  const ok = report.ok;
  const warnings = report.summary.warnings;
  const errors = report.summary.errors;
  els.btnRender.disabled = !ok || state.busy;
  if (!ok) setStatus('error', `${errors} 个错误`);
  else if (warnings > 0) setStatus('warn', `通过 · ${warnings} 提示`);
  else setStatus('ok', '通过');

  els.report.innerHTML = `
    <div class="verdict ${ok ? '' : 'error'} fade-in">
      <div class="verdict-icon">${ok ? '✓' : '!'}</div>
      <div>
        <div class="verdict-title">${ok ? '通过' : '未通过'}</div>
        <div class="verdict-sub">${report.spec} · ${formatBytes(report.bytes)}</div>
      </div>
    </div>
    <div class="stat-grid">
      ${statTile('elements', report.stats.elements)}
      ${statTile('groups', report.stats.groups)}
      ${statTile('paths', report.stats.paths)}
      ${statTile('texts', report.stats.texts)}
      ${statTile('animations', report.stats.animations)}
      ${statTile('scripts', report.stats.scripts)}
      ${statTile('cosine', report.stats.cosineRows)}
      ${statTile('bands', report.stats.bands)}
    </div>
    <div class="section-label">issues · ${errors + warnings}</div>
    ${renderIssues(report)}
  `;

  for (const chip of els.chips) {
    const kind = chip.dataset.kind;
    const on =
      (kind === 'image' && report.stats.shapes > 0) ||
      (kind === 'video' && report.stats.animations > 0) ||
      (kind === 'language' && report.stats.texts > 0) ||
      (kind === 'audio' && report.stats.audioTracks > 0);
    chip.classList.toggle('off', !on);
  }

  renderLayers(report.tree);
  renderAudio(report);
}

function renderLayers(tree) {
  if (!tree || !tree.length) {
    els.layers.innerHTML = '<div class="empty">没有命名分组</div>';
    return;
  }
  const rows = [];
  const walk = (nodes, depth) => {
    for (const node of nodes) {
      rows.push(
        `<div class="layer-row" style="padding-left:${6 + depth * 14}px"><span class="layer-tag">g</span><span class="layer-id">#${escapeHtml(node.id)}</span><span class="layer-count">${node.elements}</span></div>`
      );
      walk(node.children, depth + 1);
    }
  };
  walk(tree, 0);
  els.layers.innerHTML = `<div class="layers fade-in">${rows.join('')}</div>`;
}

function renderAudio(report) {
  if (!report.audio) {
    els.audio.innerHTML = `<div class="empty">${report.audioError ? escapeHtml(report.audioError) : '没有 CodeAudio 轨道'}</div>`;
    return;
  }
  const a = report.audio;
  els.audio.innerHTML = `
    <div class="audio-card fade-in">
      <div class="stat-grid">
        ${statTile('duration', `${a.duration.toFixed(2)} s`)}
        ${statTile('rate', `${a.rate} Hz`)}
        ${statTile('samples', a.samples)}
        ${statTile('frames', a.frameCount)}
        ${statTile('cosine', report.stats.cosineRows)}
        ${statTile('bands', report.stats.bands)}
      </div>
      <div class="audio-profile">${escapeHtml(a.profile)} · hop ${a.hop} · q9</div>
      <div class="audio-actions">
        <button id="btnWav" class="btn" type="button">导出 WAV</button>
      </div>
      <div class="audio-note">点击预览画面播放 · C-DCT 解码在浏览器内完成</div>
    </div>
  `;
  $('#btnWav')?.addEventListener('click', exportWav);
}

async function runValidate() {
  const seq = ++state.validateSeq;
  setStatus('busy', '校验中');
  try {
    const response = await fetch('/api/validate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ svg: els.code.value }),
    });
    const report = await response.json();
    if (seq !== state.validateSeq) return;
    renderReport(report);
  } catch (error) {
    if (seq !== state.validateSeq) return;
    setStatus('error', '校验失败');
    els.report.innerHTML = `<div class="issue error"><span class="issue-dot"></span><div><div class="issue-code">request.failed</div><div class="issue-msg">${escapeHtml(error.message)}</div></div></div>`;
  }
}

async function loadSample(name) {
  state.sample = name;
  const response = await fetch(`/api/samples/${encodeURIComponent(name)}`);
  if (!response.ok) {
    setStatus('error', '样例加载失败');
    return;
  }
  els.code.value = await response.text();
  els.code.scrollTop = 0;
  updateMeta();
  updatePreview();
  await runValidate();
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

async function exportPng() {
  if (state.busy || !state.report?.ok) return;
  state.busy = true;
  els.btnRender.disabled = true;
  setStatus('busy', '正在渲染 PNG…');
  try {
    const response = await fetch('/api/render', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ svg: els.code.value, scale: 2 }),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || `渲染失败 (${response.status})`);
    }
    const blob = await response.blob();
    downloadBlob(blob, `${state.sample.replace(/\.svg$/, '')}.png`);
    setStatus('ok', 'PNG 已导出');
  } catch (error) {
    setStatus('error', error.message);
  } finally {
    state.busy = false;
    els.btnRender.disabled = !state.report?.ok;
  }
}

async function exportWav() {
  const button = $('#btnWav');
  if (button) button.disabled = true;
  try {
    const response = await fetch('/api/audio', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ svg: els.code.value }),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || `音频导出失败 (${response.status})`);
    }
    downloadBlob(await response.blob(), `${state.sample.replace(/\.svg$/, '')}.wav`);
  } catch (error) {
    els.audio.insertAdjacentHTML('beforeend', `<div class="issue error"><span class="issue-dot"></span><div class="issue-msg">${escapeHtml(error.message)}</div></div>`);
  } finally {
    if (button) button.disabled = false;
  }
}

async function init() {
  const data = await (await fetch('/api/samples')).json();
  const samples = data.samples ?? [];
  els.select.innerHTML = samples
    .map((s) => `<option value="${escapeHtml(s.name)}">${escapeHtml(s.name.replace(/\.svg$/, '').replaceAll('-', ' '))}</option>`)
    .join('');
  const preferred = samples.some((s) => s.name === 'chime-card.svg') ? 'chime-card.svg' : samples[0]?.name;
  if (!preferred) {
    setStatus('error', '没有样例');
    return;
  }
  els.select.value = preferred;
  els.select.addEventListener('change', () => loadSample(els.select.value));
  els.code.addEventListener('input', scheduleValidate);
  els.btnValidate.addEventListener('click', () => runValidate());
  els.btnRender.addEventListener('click', exportPng);
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t === tab));
      document.querySelectorAll('.tabpanel').forEach((panel) => panel.classList.toggle('on', panel.id === `tab-${tab.dataset.tab}`));
    });
  });
  await loadSample(preferred);
}

init().catch((error) => {
  setStatus('error', '初始化失败');
  els.report.innerHTML = `<div class="issue error"><span class="issue-dot"></span><div><div class="issue-code">init.failed</div><div class="issue-msg">${escapeHtml(error.message)}</div></div></div>`;
});
