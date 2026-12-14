// UI wiring for Sculptural Form.
import * as THREE from 'three';
import { PRESETS, reduceToControlPoints, normalizePoints } from './presets.js';
import { buildSculpture, splineClosed, resampleClosed } from './geometry.js';
import { SculptureView, MATERIALS } from './scene3d.js';
import { ShapeEditor } from './editor2d.js';
import { preparePieces, layoutSheets, sheetsToSvg, sheetToSvg, sheetsToDxf, meshesToStl, download } from './export.js';
import { defaults, sanitize, saveLocal, loadLocal, clearLocal } from './settings.js';
import { mutate, randomDesign, drawThumb, rng } from './variations.js';

const $ = id => document.getElementById(id);

let state = loadLocal() || defaults();
let sculpt = null;

// ------------------------------------------------------------ controls --

const SLIDERS = {
  shapeRows: [
    ['size', 'Length', 40, 1500, 1, 'mm'],
    ['band', 'Band width', 0, 60, 0.5, 'mm', '0 = solid piece'],
    ['tipRound', 'Inner rounding', 0, 40, 0.5, 'mm', 'Rounds the inside of the cut-out and leaves more wood at the tips'],
  ],
  morphSliders: [
    ['morphBias', 'Morph timing', 0.25, 4, 0.05, '', 'Below 1: the change happens early in the stack. Above 1: late.'],
  ],
  stackRows: [
    ['layers', 'Layers', 1, 60, 1, ''],
    ['rotation', 'Total turn', -720, 720, 1, '°'],
    ['rotBias', 'Turn timing', 0.25, 4, 0.05, '', 'Below 1: big turns first, then settling. Above 1: slow start, fast finish.'],
    ['scaleEnd', 'Last layer size', 0.2, 4, 0.01, '×'],
    ['scaleBias', 'Size timing', 0.25, 4, 0.05, ''],
    ['driftX', 'Drift across', -600, 600, 1, 'mm', 'Slides each layer sideways as the stack builds'],
    ['driftY', 'Drift up', -600, 600, 1, 'mm'],
    ['waveAmp', 'Wave', -90, 90, 1, '°', 'Adds a back-and-forth swing on top of the turn'],
    ['waveCycles', 'Wave cycles', 0.25, 6, 0.05, ''],
  ],
  materialRows: [
    ['thickness', 'Thickness', 0.5, 25, 0.1, 'mm'],
    ['gap', 'Spacer gap', 0, 30, 0.5, 'mm', 'Space between layers (spacers or standoffs)'],
    ['standoff', 'Off the wall', 0, 150, 1, 'mm'],
    ['explode', 'Explode view', 0, 8, 0.1, '×', 'Spreads the layers apart to inspect them. Does not change the cut.'],
  ],
  mirrorRows: [
    ['mirrorGap', 'Pair gap', -400, 800, 1, 'mm'],
  ],
};

const inputs = {}; // key -> { range, num }

function buildSliders() {
  for (const [container, list] of Object.entries(SLIDERS)) {
    const el = $(container);
    for (const [key, label, min, max, step, unit, title] of list) {
      const row = document.createElement('label');
      row.className = 'slider';
      if (title) row.title = title;
      row.innerHTML = `<span>${label}${unit ? ` <small>${unit}</small>` : ''}</span>
        <input type="range" min="${min}" max="${max}" step="${step}">
        <input type="number" min="${min}" max="${max}" step="${step}">`;
      const [range, num] = row.querySelectorAll('input');
      const set = (v, commitNow) => {
        v = Number(v);
        if (!Number.isFinite(v)) return;
        state[key] = key === 'layers' ? Math.round(v) : v;
        if (document.activeElement !== num) num.value = state[key];
        range.value = state[key];
        scheduleBuild();
        if (commitNow) commit();
      };
      range.addEventListener('input', () => set(range.value));
      range.addEventListener('change', () => commit());
      num.addEventListener('input', () => set(num.value));
      num.addEventListener('change', () => { num.value = state[key]; commit(); });
      inputs[key] = { range, num };
      el.appendChild(row);
    }
  }
}

function fillSelect(sel, entries) {
  sel.innerHTML = '';
  for (const [id, name] of entries) {
    const o = document.createElement('option');
    o.value = id; o.textContent = name;
    sel.appendChild(o);
  }
}

function syncControls() {
  for (const [key, { range, num }] of Object.entries(inputs)) {
    range.value = state[key];
    num.value = state[key];
  }
  $('designName').value = state.name;
  $('presetA').value = PRESETS[state.presetA] ? state.presetA : '';
  $('presetB').value = PRESETS[state.presetB] ? state.presetB : '';
  $('morph').checked = state.morph;
  $('morphRows').hidden = !state.morph;
  $('reverseStack').checked = state.reverseStack;
  $('material').value = state.material;
  $('colorA').value = state.colorA;
  $('colorB').value = state.colorB;
  $('wallColor').value = state.wallColor;
  $('burnEdges').checked = state.burnEdges;
  $('mirror').checked = state.mirror;
  $('mirrorRows').hidden = !state.mirror;
  $('lightAngle').value = state.lightAngle;
  $('sheetW').value = state.sheet.w;
  $('sheetH').value = state.sheet.h;
  $('sheetMargin').value = state.sheet.margin;
  $('sheetSpacing').value = state.sheet.spacing;
  $('sheetNest').checked = state.sheet.nest;
  $('sheetNumbers').checked = state.sheet.numbers;
  $('sheetScore').checked = state.sheet.scoreLines;
  document.querySelectorAll('#editWhich button').forEach(b => {
    b.classList.toggle('active', b.dataset.edit === editor.editing);
    if (b.dataset.edit === 'B') b.disabled = !state.morph;
  });
  document.getElementById('stage').style.setProperty('--stage', state.wallColor);
}

// ------------------------------------------------------------- history --

const history = { stack: [], index: -1 };
function commit() {
  const snap = JSON.stringify(state);
  if (history.stack[history.index] === snap) return;
  history.stack = history.stack.slice(0, history.index + 1);
  history.stack.push(snap);
  if (history.stack.length > 200) history.stack.shift();
  history.index = history.stack.length - 1;
  saveLocal(state);
  updateUndoButtons();
}
function restore(snap) {
  state = sanitize(JSON.parse(snap));
  if (!state.morph && editor.editing === 'B') editor.editing = 'A';
  editor.view = null;
  syncControls();
  scheduleBuild();
  saveLocal(state);
  updateUndoButtons();
}
function undo() { if (history.index > 0) restore(history.stack[--history.index]); }
function redo() { if (history.index < history.stack.length - 1) restore(history.stack[++history.index]); }
function updateUndoButtons() {
  $('undo').disabled = history.index <= 0;
  $('redo').disabled = history.index >= history.stack.length - 1;
}

// ----------------------------------------------------------------- build --

const view = new SculptureView($('view3d'));
const editor = new ShapeEditor($('editor'), {
  getState: () => state,
  getSculpt: () => sculpt,
  setPoints(which, pts, done) {
    if (which === 'B') { state.shapeB = pts; state.presetB = 'custom'; $('presetB').value = ''; }
    else { state.shapeA = pts; state.presetA = 'custom'; $('presetA').value = ''; }
    scheduleBuild();
    if (done) commit();
  },
  setPivot(p, done) {
    state.pivot = p;
    scheduleBuild();
    if (done) commit();
  },
  onSelect(i) { $('delPt').disabled = i < 0; },
});

let buildQueued = false;
function scheduleBuild() {
  if (buildQueued) return;
  buildQueued = true;
  requestAnimationFrame(() => {
    buildQueued = false;
    build();
  });
}

function build() {
  try {
    sculpt = buildSculpture(state);
  } catch (err) {
    console.error(err);
    return;
  }
  view.update(sculpt, state);
  view.setLightAngle(state.lightAngle);
  editor.draw();
  updateInfo();
  if (activeTab === 'cut') updateCut();
  else cutDirty = true;
}

const fmt = (v, d = 0) => Number(v).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });

function updateInfo() {
  const st = sculpt.stats;
  const pair = state.mirror ? ' (one of the pair)' : '';
  const rows = [
    ['Size' + pair, `${fmt(st.width)} × ${fmt(st.height)} mm`],
    ['Depth from wall', `${fmt(st.depth, 1)} mm`],
    ['Pieces', `${st.count}${state.mirror ? ` × 2 = ${st.count * 2}` : ''}`],
    ['Cut length', `${fmt(st.cutLength / 1000, 2)} m per sculpture`],
    ['Material used', `${fmt(st.materialArea / 1e6, 3)} m²`],
  ];
  if (st.minOverlap !== null) {
    rows.push(['Smallest contact', `${fmt(st.minOverlap)} mm²`]);
  }
  const dl = $('info');
  dl.innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  if (st.weak.length) {
    const none = sculpt.layers.filter(L => L.overlapBelow !== undefined && L.overlapBelow < 0.5).map(L => L.i + 1);
    const msg = none.length
      ? `Layer${none.length > 1 ? 's' : ''} ${none.join(', ')} ${none.length > 1 ? 'do' : 'does'} not touch the layer below: it needs a spacer or a pin.`
      : `Layer${st.weak.length > 1 ? 's' : ''} ${st.weak.join(', ')} only just touch${st.weak.length > 1 ? '' : 'es'} the layer below. Glue area is small.`;
    dl.innerHTML += `<dt class="warn">Check</dt><dd class="warn">${msg}</dd>`;
  }
}

// ------------------------------------------------------------ cut sheets --

let cutDirty = true, lastSheets = null;
function updateCut() {
  cutDirty = false;
  const pieces = preparePieces(sculpt, { scoreLines: state.sheet.scoreLines, numbers: state.sheet.numbers, band: state.band });
  const all = state.mirror
    ? [...pieces, ...pieces.map(p => mirrorPiece(p))]
    : pieces;
  const { sheets, oversize, groups } = layoutSheets(all, state.sheet);
  lastSheets = sheets;
  const box = $('sheets');
  box.innerHTML = '';
  const maxW = Math.max(300, box.clientWidth - 48);
  sheets.forEach((sh, si) => {
    const card = document.createElement('div');
    card.className = 'sheet-card';
    const head = document.createElement('header');
    head.innerHTML = `<span>Sheet ${si + 1}${sh.oversize ? ' <span class="warn" style="color:#b3261e">(piece larger than your sheet)</span>' : ''} · ${fmt(sh.w)} × ${fmt(sh.h)} mm · ${sh.items.length} piece${sh.items.length > 1 ? 's' : ''}</span>`;
    const b = document.createElement('button');
    b.textContent = 'SVG';
    b.title = 'Download just this sheet';
    b.onclick = () => save(`${fileBase()}-sheet-${si + 1}.svg`, sheetToSvg(sh), 'image/svg+xml');
    head.appendChild(b);
    card.appendChild(head);
    const cv = document.createElement('canvas');
    const scale = Math.min(maxW / sh.w, 520 / sh.h, 2);
    cv.style.width = sh.w * scale + 'px';
    cv.style.height = sh.h * scale + 'px';
    card.appendChild(cv);
    box.appendChild(card);
    drawSheet(cv, sh, scale);
  });
  const nested = state.sheet.nest && groups < all.length ? ` (nested into ${groups} blank${groups !== 1 ? 's' : ''})` : '';
  $('cutSummary').innerHTML = `${all.length} pieces${nested} on ${sheets.length} sheet${sheets.length !== 1 ? 's' : ''} of ${fmt(state.sheet.w)} × ${fmt(state.sheet.h)} mm.`
    + (oversize ? ` <span class="warn">${oversize} piece${oversize > 1 ? 's are' : ' is'} bigger than the sheet and ${oversize > 1 ? 'are' : 'is'} shown on ${oversize > 1 ? 'their own sheets' : 'its own sheet'}.</span>` : '')
    + ` Red = cut, blue = score line showing where the next layer sits, black = layer number (1 is against the wall).`;
}

function mirrorPiece(p) {
  const f = pts => pts.map(([x, y]) => [p.w - x, y]).reverse();
  return {
    ...p, stackPos: p.stackPos + "'",
    regions: p.regions.map(r => ({ outer: f(r.outer), holes: r.holes.map(f) })),
    score: p.score.map(f),
    label: p.label ? [p.w - p.label[0], p.label[1]] : null,
  };
}

function drawSheet(cv, sh, scale) {
  const dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(sh.w * scale * dpr);
  cv.height = Math.round(sh.h * scale * dpr);
  const g = cv.getContext('2d');
  g.setTransform(dpr * scale, 0, 0, -dpr * scale, 0, sh.h * scale * dpr);
  g.fillStyle = '#f7efe4';
  g.fillRect(0, 0, sh.w, sh.h);
  const ring = (p, close = true) => {
    p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    if (close) g.closePath();
  };
  for (const it of sh.items) {
    g.beginPath();
    for (const r of it.regions) { ring(r.outer); r.holes.forEach(h => ring(h)); }
    g.fillStyle = '#dcc0a8';
    g.fill('evenodd');
    g.lineWidth = 0.6 / scale;
    g.strokeStyle = '#d0021b';
    g.stroke();
    if (it.score.length) {
      g.beginPath();
      it.score.forEach(l => ring(l, false));
      g.strokeStyle = '#1f4fd8';
      g.lineWidth = 0.5 / scale;
      g.stroke();
    }
    if (it.label) {
      g.save();
      g.translate(it.label[0], it.label[1]);
      g.scale(1, -1);
      g.fillStyle = '#111';
      g.font = `${Math.max(it.textH, 9 / scale)}px system-ui, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(it.stackPos), 0, 0);
      g.restore();
    }
  }
}

function toast(msg) {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.textContent = msg;
  el.classList.add('on');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove('on'), 4500);
}

const SAVE_ERRORS = {
  rejected_extension: 'This viewer cannot save that file type. Download the SVG instead, or run Sculptural Form from its folder to get DXF files.',
  extension_not_enabled: 'This viewer cannot save that file type.',
  declined: null,
  rate_limited: 'A save is already waiting for you to confirm.',
  host_unavailable: 'This app cannot save files. Open the page in a browser or on a computer.',
};
function save(name, data, type) {
  return download(name, data, type).catch(e => {
    const code = e && e.code;
    const msg = code in SAVE_ERRORS ? SAVE_ERRORS[code] : 'Could not save the file here.';
    if (msg) toast(msg);
  });
}

function fileBase() {
  return (state.name || 'sculptural-form').trim().replace(/[^\w\-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'sculptural-form';
}

// ------------------------------------------------------------------ ideas --

let ideaStates = [];
function makeIdeas(kind) {
  const strength = Number($('ideaStrength').value);
  const R = rng();
  ideaStates = Array.from({ length: 6 }, () => (kind === 'random' ? randomDesign(state, R) : mutate(state, strength, R)));
  const box = $('ideaThumbs');
  box.innerHTML = '';
  ideaStates.forEach((s, i) => {
    const cv = document.createElement('canvas');
    cv.title = 'Use this design';
    box.appendChild(cv);
    try {
      const sc = buildSculpture(s);
      requestAnimationFrame(() => drawThumb(cv, sc, s));
    } catch (e) { console.warn(e); }
    cv.onclick = () => {
      state = sanitize(JSON.parse(JSON.stringify(ideaStates[i])));
      editor.view = null;
      syncControls();
      scheduleBuild();
      commit();
    };
  });
}

// ----------------------------------------------------------- shape tools --

function editedKey() { return editor.editing === 'B' ? 'shapeB' : 'shapeA'; }
function transformShape(fn, alsoPivot) {
  const key = editedKey();
  state[key] = state[key].map(p => fn(p).map(v => Math.round(v * 1000) / 1000));
  if (alsoPivot && key === 'shapeA') state.pivot = fn(state.pivot).map(v => Math.round(v * 1000) / 1000);
  // flips reverse the winding; keep it counter-clockwise
  if (key === 'shapeA') state.presetA = 'custom'; else state.presetB = 'custom';
  editor.view = null;
  syncControls();
  scheduleBuild();
  commit();
}

function smoothShape() {
  const key = editedKey();
  const p = state[key], n = p.length;
  state[key] = p.map((q, i) => {
    const a = p[(i - 1 + n) % n], b = p[(i + 1) % n];
    return [0, 1].map(k => Math.round((q[k] * 0.5 + (a[k] + b[k]) * 0.25) * 1000) / 1000);
  });
  syncControls(); scheduleBuild(); commit();
}

function resamplePoints(factor) {
  const key = editedKey();
  const n = state[key].length;
  const target = Math.max(4, Math.min(60, Math.round(n * factor)));
  if (target === n) return;
  const dense = splineClosed(state[key], 32).pts;
  state[key] = resampleClosed(dense, target).map(p => p.map(v => Math.round(v * 1000) / 1000));
  editor.selected = -1;
  scheduleBuild(); commit();
}

async function importSvg(file) {
  const text = await file.text();
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const el = doc.querySelector('path, polygon, ellipse, circle, rect, polyline');
  if (!el) { toast('No path found in that SVG.'); return; }
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.style.cssText = 'position:absolute;width:0;height:0;visibility:hidden';
  const clone = document.importNode(el, true);
  clone.removeAttribute('transform');
  svg.appendChild(clone);
  document.body.appendChild(svg);
  try {
    let len = clone.getTotalLength();
    // only the first sub-path: stop when the outline jumps (a "move to")
    const dense = [];
    const N = 600;
    let prev = null;
    for (let i = 0; i < N; i++) {
      const pt = clone.getPointAtLength((i / N) * len);
      const q = [pt.x, -pt.y];
      if (prev && Math.hypot(q[0] - prev[0], q[1] - prev[1]) > (len / N) * 6 && dense.length > 20) break;
      dense.push(q); prev = q;
    }
    const k = Math.max(8, Math.min(28, Math.round(dense.length / 25)));
    const pts = normalizePoints(reduceToControlPoints(dense, k));
    const key = editedKey();
    state[key] = pts;
    if (key === 'shapeA') { state.presetA = 'custom'; state.pivot = [0, 0]; } else state.presetB = 'custom';
    editor.view = null;
    syncControls(); scheduleBuild(); commit();
  } catch (e) {
    toast('Could not read a shape from that SVG.');
    console.error(e);
  } finally {
    svg.remove();
  }
}

// ------------------------------------------------------------------ tabs --

let activeTab = 'view';
function setTab(t) {
  activeTab = t;
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === t));
  document.querySelectorAll('.tab').forEach(s => s.classList.toggle('active', s.id === 'tab-' + t));
  if (t === 'shape') { editor.view = null; editor.draw(); }
  if (t === 'cut' && (cutDirty || !lastSheets)) updateCut();
  if (t === 'view') view.resize();
}

// ------------------------------------------------------------------ wire --

function wire() {
  const presetList = Object.entries(PRESETS).map(([id, p]) => [id, p.name]);
  fillSelect($('presetA'), [['', 'Custom'], ...presetList]);
  fillSelect($('presetB'), [['', 'Custom'], ...presetList]);
  fillSelect($('material'), Object.entries(MATERIALS).map(([id, m]) => [id, m.name]));
  $('presetA').querySelector('option[value=""]').disabled = true;
  $('presetB').querySelector('option[value=""]').disabled = true;

  $('presetA').onchange = e => {
    const p = PRESETS[e.target.value];
    if (!p) return;
    state.presetA = e.target.value;
    state.shapeA = p.points.map(q => q.slice());
    state.pivot = p.pivot.slice();
    editor.view = null; editor.selected = -1;
    scheduleBuild(); commit();
  };
  $('presetB').onchange = e => {
    const p = PRESETS[e.target.value];
    if (!p) return;
    state.presetB = e.target.value;
    state.shapeB = p.points.map(q => q.slice());
    editor.view = null;
    scheduleBuild(); commit();
  };
  const bool = (id, key, after) => {
    $(id).onchange = e => { state[key] = e.target.checked; after && after(); syncControls(); scheduleBuild(); commit(); };
  };
  bool('morph', 'morph', () => { if (!state.morph) editor.editing = 'A'; editor.view = null; });
  bool('reverseStack', 'reverseStack');
  bool('burnEdges', 'burnEdges');
  bool('mirror', 'mirror', () => { view.framed = false; });
  $('material').onchange = e => { state.material = e.target.value; scheduleBuild(); commit(); };
  for (const id of ['colorA', 'colorB', 'wallColor']) {
    $(id).oninput = e => { state[id] = e.target.value; syncControls(); scheduleBuild(); };
    $(id).onchange = () => commit();
  }
  $('designName').onchange = e => { state.name = e.target.value.trim() || 'Untitled form'; commit(); };

  // sculpture toolbar
  document.querySelectorAll('[data-view]').forEach(b => { b.onclick = () => { $('sway').checked = view.sway = false; view.setView(b.dataset.view); }; });
  $('build').onclick = () => view.playBuild();
  $('sway').onchange = e => { view.sway = e.target.checked; };
  $('lightAngle').oninput = e => { state.lightAngle = Number(e.target.value); view.setLightAngle(state.lightAngle); };
  $('lightAngle').onchange = () => commit();
  $('snapshot').onclick = () => {
    const url = view.snapshot(2);
    fetch(url).then(r => r.blob()).then(blob => save(`${fileBase()}.png`, blob, 'image/png'));
  };
  $('stl').onclick = () => save(`${fileBase()}.stl`, meshesToStl(THREE, view.root), 'model/stl');

  // ideas
  $('moreIdeas').onclick = () => makeIdeas('mutate');
  $('randomIdeas').onclick = () => makeIdeas('random');
  $('hideIdeas').onclick = () => { $('ideas').hidden = true; $('showIdeas').hidden = false; updateInset(); };
  $('showIdeas').onclick = () => { $('ideas').hidden = false; $('showIdeas').hidden = true; if (!ideaStates.length) makeIdeas('mutate'); updateInset(); };

  // tabs
  document.querySelectorAll('.tabs button').forEach(b => { b.onclick = () => setTab(b.dataset.tab); });

  // shape tools
  document.querySelectorAll('#editWhich button').forEach(b => {
    b.onclick = () => { editor.editing = b.dataset.edit; editor.selected = -1; editor.view = null; syncControls(); editor.draw(); };
  });
  $('flipH').onclick = () => transformShape(([x, y]) => [-x, y], true);
  $('flipV').onclick = () => transformShape(([x, y]) => [x, -y], true);
  $('rot90').onclick = () => transformShape(([x, y]) => [-y, x], true);
  $('smooth').onclick = smoothShape;
  $('morePts').onclick = () => resamplePoints(2);
  $('fewerPts').onclick = () => resamplePoints(0.5);
  $('delPt').onclick = () => editor.deletePoint();
  $('copyAB').onclick = () => {
    if (editor.editing === 'A') { state.shapeB = state.shapeA.map(p => p.slice()); state.presetB = 'custom'; state.morph = true; }
    else { state.shapeA = state.shapeB.map(p => p.slice()); state.presetA = 'custom'; }
    syncControls(); scheduleBuild(); commit();
  };
  $('importSvg').onchange = e => { const f = e.target.files[0]; if (f) importSvg(f); e.target.value = ''; };
  $('showStack').onchange = e => { editor.showStack = e.target.checked; editor.view = null; editor.draw(); };

  // cut sheet settings
  const sheetNum = (id, key) => {
    $(id).onchange = e => {
      const v = Number(e.target.value);
      if (Number.isFinite(v) && v >= 0) state.sheet[key] = v;
      syncControls(); updateCut(); commit();
    };
  };
  sheetNum('sheetW', 'w'); sheetNum('sheetH', 'h'); sheetNum('sheetMargin', 'margin'); sheetNum('sheetSpacing', 'spacing');
  $('sheetNest').onchange = e => { state.sheet.nest = e.target.checked; updateCut(); commit(); };
  $('sheetNumbers').onchange = e => { state.sheet.numbers = e.target.checked; updateCut(); commit(); };
  $('sheetScore').onchange = e => { state.sheet.scoreLines = e.target.checked; updateCut(); commit(); };
  $('dlSvg').onclick = () => { if (!lastSheets) updateCut(); save(`${fileBase()}-cut.svg`, sheetsToSvg(lastSheets), 'image/svg+xml'); };
  $('dlDxf').onclick = () => { if (!lastSheets) updateCut(); save(`${fileBase()}-cut.dxf`, sheetsToDxf(lastSheets), 'application/dxf'); };

  // file
  $('save').onclick = () => save(`${fileBase()}.form.json`, JSON.stringify(state, null, 2), 'application/json');
  $('open').onchange = async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      state = sanitize(JSON.parse(await f.text()));
      editor.editing = 'A'; editor.view = null; view.framed = false;
      syncControls(); scheduleBuild(); commit();
    } catch { toast('That file is not a Sculptural Form design.'); }
  };
  let resetArmed = 0;
  $('reset').onclick = () => {
    // two clicks instead of confirm(), which embedded viewers block
    if (Date.now() - resetArmed > 4000) {
      resetArmed = Date.now();
      $('reset').textContent = 'Sure? Click again';
      setTimeout(() => { $('reset').textContent = 'Reset'; }, 4000);
      return;
    }
    resetArmed = 0;
    $('reset').textContent = 'Reset';
    clearLocal();
    state = defaults();
    editor.editing = 'A'; editor.view = null; view.framed = false;
    syncControls(); scheduleBuild(); commit();
  };
  $('undo').onclick = undo;
  $('redo').onclick = redo;
  window.addEventListener('keydown', e => {
    const tag = (e.target.tagName || '').toLowerCase();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && tag !== 'input') {
      e.preventDefault();
      e.shiftKey ? redo() : undo();
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && activeTab === 'shape' && tag !== 'input') {
      editor.deletePoint();
    }
  });
  window.addEventListener('resize', () => { if (activeTab === 'cut') updateCut(); });
}

function updateInset() {
  const el = $('ideas');
  if (!el) return;
  view.setInset(el.hidden ? 0 : el.offsetHeight + 10, 62);
}
new ResizeObserver(updateInset).observe($('ideas'));

buildSliders();
wire();
syncControls();
build();
commit();
makeIdeas('mutate');
window.__sf = { get state() { return state; }, get sculpt() { return sculpt; }, view, editor, setTab };
