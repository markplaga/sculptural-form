// UI wiring for Sculptural Form.
import * as THREE from 'three';
import { PRESETS, reduceToControlPoints, normalizePoints } from './presets.js';
import { buildSculpture, splineClosed, resampleClosed } from './geometry.js';
import { SculptureView, MATERIALS } from './scene3d.js';
import { ShapeEditor } from './editor2d.js';
import { Arranger } from './arrange2d.js';
import { preparePieces, layoutSheets, sheetsToSvg, sheetToSvg, sheetsToDxf, meshesToStl, download, mapPiece } from './export.js';
import { defaults, sanitize, saveLocal, loadLocal, clearLocal, INCH, STORAGE_KEY } from './settings.js';
import { mutate, randomDesign, drawThumb, rng } from './variations.js';
import * as link from './link.js';
import { Gallery, loadGallery, saveGallery, addToGallery, examples, WALL_COLOURS, thumbFor } from './gallery.js';

const $ = id => document.getElementById(id);

let state = loadLocal() || defaults();
let sculpt = null;

// --------------------------------------------------------------- units --

// Lengths are always stored in mm; these keys are shown in the chosen unit.
const LEN = new Set(['size', 'band', 'tipRound', 'ringGap', 'driftX', 'driftY', 'thickness', 'gap', 'standoff', 'mirrorGap']);
const U = () => (state.units === 'in' ? INCH : 1);
const unitName = () => (state.units === 'in' ? 'in' : 'mm');
const toUnit = mm => {
  const v = mm / U();
  return state.units === 'in' ? Math.round(v * 1000) / 1000 : Math.round(v * 100) / 100;
};
const fmt = (v, d = 0) => Number(v).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
const fmtLen = (mm, dIn = 2, dMm = 0) => (state.units === 'in' ? `${fmt(mm / INCH, dIn)} in` : `${fmt(mm, dMm)} mm`);
const fmtArea = mm2 => (state.units === 'in' ? `${fmt(mm2 / (INCH * INCH), 1)} in²` : `${fmt(mm2)} mm²`);

// ------------------------------------------------------------ controls --

const SLIDERS = {
  shapeRows: [
    ['size', 'Length', 40, 1500, 1, '', 'The longest side of the outermost piece'],
    ['band', 'Band width', 0, 60, 0.5, '', 'How much material each ring keeps. 0 = solid pieces (scaled copies only)'],
    ['tipRound', 'Inner rounding', 0, 40, 0.5, '', 'Rounds the inside of each cut-out and leaves more material at narrow tips'],
  ],
  segSliders: [
    ['ringGap', 'Cut gap', 0, 6, 0.05, '', 'Leave 0 to cut neighbouring rings with one shared line (a laser). Set it to your bit width on a router.'],
  ],
  morphSliders: [
    ['morphBias', 'Morph timing', 0.25, 4, 0.05, '', 'Below 1: the change happens early in the stack. Above 1: late.'],
  ],
  stackRows: [
    ['layers', 'Layers', 1, 60, 1, ''],
    ['rotation', 'Total turn', -720, 720, 1, '°'],
    ['hangAngle', 'Hang angle', -180, 180, 1, '°', 'Turns the whole piece on the wall. The cut sheets stay the same.'],
    ['rotBias', 'Turn timing', 0.25, 4, 0.05, '', 'Below 1: big turns first, then settling. Above 1: slow start, fast finish.'],
    ['scaleEnd', 'Last layer size', 0.2, 4, 0.01, '×'],
    ['scaleBias', 'Size timing', 0.25, 4, 0.05, ''],
    ['driftX', 'Drift across', -600, 600, 1, '', 'Slides each layer sideways as the stack builds'],
    ['driftY', 'Drift up', -600, 600, 1, ''],
    ['waveAmp', 'Wave', -90, 90, 1, '°', 'Adds a back-and-forth swing on top of the turn'],
    ['waveCycles', 'Wave cycles', 0.25, 6, 0.05, ''],
  ],
  materialRows: [
    ['thickness', 'Thickness', 0.5, 25, 0.1, ''],
    ['gap', 'Spacer gap', 0, 30, 0.5, '', 'Space between layers (spacers or standoffs)'],
    ['standoff', 'Off the wall', 0, 150, 1, ''],
    ['explode', 'Explode view', 0, 8, 0.1, '×', 'Spreads the layers apart to inspect them. Does not change the cut.'],
  ],
  mirrorRows: [
    ['mirrorGap', 'Pair gap', -400, 800, 1, ''],
  ],
};

const inputs = {}; // key -> { range, num, row, unitEl, spec }

function inchStep(maxMm) { return maxMm <= 60 ? 0.01 : maxMm <= 200 ? 0.05 : 0.1; }

function buildSliders() {
  for (const [container, list] of Object.entries(SLIDERS)) {
    const el = $(container);
    for (const spec of list) {
      const [key, label, , , , unit, title] = spec;
      const row = document.createElement('label');
      row.className = 'slider';
      if (title) row.title = title;
      row.innerHTML = `<span><span class="lbl"></span> <small></small></span><input type="range"><input type="number">`;
      row.querySelector('.lbl').textContent = label;
      const unitEl = row.querySelector('small');
      unitEl.textContent = unit;
      const [range, num] = row.querySelectorAll('input');
      const set = v => {
        v = Number(v);
        if (!Number.isFinite(v)) return;
        if (LEN.has(key)) v *= U();
        state[key] = key === 'layers' ? Math.round(v) : v;
        const shown = LEN.has(key) ? toUnit(state[key]) : state[key];
        if (document.activeElement !== num) num.value = shown;
        range.value = shown;
        scheduleBuild();
      };
      range.addEventListener('input', () => set(range.value));
      range.addEventListener('change', () => commit());
      num.addEventListener('input', () => set(num.value));
      num.addEventListener('change', () => { syncControls(); commit(); });
      inputs[key] = { range, num, row, unitEl, spec };
      el.appendChild(row);
    }
  }
}

function applyUnits() {
  for (const [key, { range, num, unitEl, spec }] of Object.entries(inputs)) {
    if (!LEN.has(key)) continue;
    const [, , min, max, step] = spec;
    const u = U();
    for (const el of [range, num]) {
      el.min = min / u;
      el.max = max / u;
      el.step = state.units === 'in' ? inchStep(max) : step;
    }
    unitEl.textContent = unitName();
  }
  document.querySelectorAll('#tab-cut .u').forEach(el => { el.textContent = unitName(); });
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
  applyUnits();
  for (const [key, { range, num }] of Object.entries(inputs)) {
    const v = LEN.has(key) ? toUnit(state[key]) : state[key];
    range.value = v;
    if (document.activeElement !== num) num.value = v;
  }
  const seg = state.mode === 'segment';
  $('designName').value = state.name;
  $('units').value = state.units;
  $('presetA').value = PRESETS[state.presetA] ? state.presetA : '';
  $('presetB').value = PRESETS[state.presetB] ? state.presetB : '';
  $('mode').value = state.mode;
  $('segStyle').value = state.segStyle;
  $('keepCore').checked = state.keepCore;
  $('segRows').hidden = !seg;
  $('morphCheck').hidden = seg;
  $('morph').checked = state.morph;
  $('morphRows').hidden = seg || !state.morph;
  inputs.scaleEnd.row.hidden = seg;
  inputs.scaleBias.row.hidden = seg;
  inputs.tipRound.row.hidden = seg && state.segStyle === 'scaled';
  inputs.layers.row.querySelector('.lbl').textContent = seg ? 'Rings (up to)' : 'Layers';
  $('reverseStack').checked = state.reverseStack;
  $('material').value = state.material;
  const stock = [...$('stock').options].find(o => o.value && Math.abs(Number(o.value) - state.thickness) < 0.01);
  $('stock').value = stock ? stock.value : '';
  $('colorA').value = state.colorA;
  $('colorB').value = state.colorB;
  $('wallColor').value = state.wallColor;
  $('burnEdges').checked = state.burnEdges;
  $('mirror').checked = state.mirror;
  $('mirrorRows').hidden = !state.mirror;
  $('lightAngle').value = state.lightAngle;
  $('rcLight').value = state.lightAngle;
  for (const [id, key] of [['sheetW', 'w'], ['sheetH', 'h'], ['sheetMargin', 'margin'], ['sheetSpacing', 'spacing']]) {
    if (document.activeElement !== $(id)) $(id).value = toUnit(state.sheet[key]);
  }
  $('sheetNest').checked = state.sheet.nest;
  $('sheetNumbers').checked = state.sheet.numbers;
  $('sheetScore').checked = state.sheet.scoreLines;
  document.querySelectorAll('#editWhich button').forEach(b => {
    b.classList.toggle('active', b.dataset.edit === editor.editing);
    if (b.dataset.edit === 'B') b.disabled = seg || !state.morph;
  });
  $('stage').style.setProperty('--stage', state.wallColor);
}

// ------------------------------------------------------------- history --

const undoHist = { stack: [], index: -1 };
function commit() {
  const snap = JSON.stringify(state);
  if (undoHist.stack[undoHist.index] === snap) return;
  undoHist.stack = undoHist.stack.slice(0, undoHist.index + 1);
  undoHist.stack.push(snap);
  if (undoHist.stack.length > 200) undoHist.stack.shift();
  undoHist.index = undoHist.stack.length - 1;
  saveLocal(state);
  updateUndoButtons();
}
function restore(snap) {
  state = sanitize(JSON.parse(snap));
  if ((state.mode === 'segment' || !state.morph) && editor.editing === 'B') editor.editing = 'A';
  editor.view = null;
  syncControls();
  scheduleBuild();
  saveLocal(state);
  updateUndoButtons();
}
function undo() { if (undoHist.index > 0) restore(undoHist.stack[--undoHist.index]); }
function redo() { if (undoHist.index < undoHist.stack.length - 1) restore(undoHist.stack[++undoHist.index]); }
function updateUndoButtons() {
  $('undo').disabled = undoHist.index <= 0;
  $('redo').disabled = undoHist.index >= undoHist.stack.length - 1;
}

// Replace the whole design (an idea, an opened file, a message from the remote).
function replaceState(next, { record = true, reframe = false } = {}) {
  state = sanitize(next);
  if ((state.mode === 'segment' || !state.morph) && editor.editing === 'B') editor.editing = 'A';
  editor.view = null;
  arranger.view = null;
  if (reframe) view.framed = false;
  syncControls();
  scheduleBuild();
  if (record) commit(); else saveLocal(state);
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
const arranger = new Arranger($('arranger'), {
  getState: () => state,
  getSculpt: () => sculpt,
  setArrange(obj, done) {
    state.arrange = obj;
    scheduleBuild();
    if (done) commit();
  },
  onSelect(i) {
    for (const id of ['arLeft', 'arRight', 'arReset']) $(id).disabled = i < 0;
    const L = i >= 0 && sculpt ? sculpt.layers.find(l => l.i === i) : null;
    $('arInfo').textContent = L ? `Piece ${L.zIndex + 1} of ${sculpt.layers.length} (1 is against the wall).` : 'Tap a piece to select it.';
  },
});

let buildQueued = false;
function scheduleBuild() {
  pushToDisplay();
  if (buildQueued) return;
  buildQueued = true;
  requestAnimationFrame(() => {
    buildQueued = false;
    build();
  });
}

// Say plainly which end of the stack the checkbox puts against the wall.
function updateReverseLabel() {
  const el = $('reverseLabel');
  if (!el) return;
  const word = state.mode === 'segment' ? 'ring' : 'layer';
  let small;
  if (state.mode === 'segment') small = true; // rings shrink toward the front
  else if (Math.abs(state.scaleEnd - 1) < 0.005) { el.textContent = 'Flip the stack (last layer against the wall)'; return; }
  else small = state.scaleEnd < 1; // layers shrink as they stack, so flipping puts the smallest at the wall
  el.textContent = small ? `Smallest ${word} against the wall (biggest at the front)` : `Biggest ${word} against the wall (smallest at the front)`;
}

function build() {
  try {
    sculpt = buildSculpture(state);
  } catch (err) {
    console.error(err);
    return;
  }
  if (mode !== 'remote') {
    view.update(sculpt, state);
    view.setLightAngle(state.lightAngle);
  }
  if (activeTab === 'shape') editor.draw();
  if (activeTab === 'arrange') arranger.draw();
  updateInfo();
  updateReverseLabel();
  if (activeTab === 'cut') updateCut();
  else cutDirty = true;
}

function updateInfo() {
  const st = sculpt.stats;
  const pair = state.mirror ? ' (one of the pair)' : '';
  const seg = state.mode === 'segment';
  const rows = [
    ['Size' + pair, `${fmtLen(st.width, 1)} × ${fmtLen(st.height, 1)}`],
    ['Depth from wall', fmtLen(st.depth, 2, 1)],
    [seg ? 'Rings' : 'Pieces', `${st.count}${state.mirror ? ` × 2 = ${st.count * 2}` : ''}`],
    ['Cut length', state.units === 'in' ? `${fmt(st.cutLength / INCH / 12, 1)} ft per sculpture` : `${fmt(st.cutLength / 1000, 2)} m per sculpture`],
    ['Material in pieces', state.units === 'in' ? `${fmt(st.materialArea / (INCH * INCH * 144), 2)} ft²` : `${fmt(st.materialArea / 1e6, 3)} m²`],
  ];
  if (st.minOverlap !== null) rows.push(['Smallest contact', fmtArea(st.minOverlap)]);
  const dl = $('info');
  dl.innerHTML = '';
  const add = (k, v, warn) => {
    const dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = k; dd.textContent = v;
    if (warn) { dt.className = dd.className = 'warn'; }
    dl.append(dt, dd);
  };
  rows.forEach(([k, v]) => add(k, v));
  const wanted = Math.round(state.layers);
  if (seg && st.count < wanted) {
    add('Note', `Only ${st.count} ring${st.count === 1 ? '' : 's'} fit inside this shape at this band width. A narrower band, a bigger length, or the Even band ring shape gives more.`);
  }
  if (st.weak.length) {
    const none = sculpt.layers.filter(L => L.overlapBelow !== undefined && L.overlapBelow < 0.5).map(L => L.zIndex + 1);
    const weak = sculpt.layers.filter(L => st.weak.includes(L.i + 1)).map(L => L.zIndex + 1);
    const msg = none.length
      ? `Layer${none.length > 1 ? 's' : ''} ${none.join(', ')} ${none.length > 1 ? 'do' : 'does'} not touch the layer below: it needs a spacer or a pin.`
      : `Layer${weak.length > 1 ? 's' : ''} ${weak.join(', ')} only just touch${weak.length > 1 ? '' : 'es'} the layer below. Glue area is small.`;
    add('Check', msg, true);
  }
}

// ------------------------------------------------------------ cut sheets --

let cutDirty = true, lastSheets = null;
function updateCut() {
  cutDirty = false;
  const pieces = preparePieces(sculpt, { scoreLines: state.sheet.scoreLines, numbers: state.sheet.numbers, band: state.band });
  const all = state.mirror ? [...pieces, ...pieces.map(mirrorPiece)] : pieces;
  const { sheets, oversize, groups } = layoutSheets(all, state.sheet);
  lastSheets = sheets;
  const box = $('sheets');
  box.innerHTML = '';
  const maxW = Math.max(300, box.clientWidth - 48);
  sheets.forEach((sh, si) => {
    const card = document.createElement('div');
    card.className = 'sheet-card';
    const head = document.createElement('header');
    const title = document.createElement('span');
    const n = sh.items.reduce((a, it) => a + Math.max(1, it.labels.length), 0);
    title.textContent = `Sheet ${si + 1}${sh.oversize ? ' (larger than your sheet)' : ''} · ${fmtLen(sh.w, 1)} × ${fmtLen(sh.h, 1)} · ${n} piece${n > 1 ? 's' : ''}`;
    if (sh.oversize) title.style.color = '#b3261e';
    const b = document.createElement('button');
    b.textContent = 'SVG';
    b.title = 'Download just this sheet';
    b.onclick = () => save(`${fileBase()}-sheet-${si + 1}.svg`, sheetToSvg(sh), 'image/svg+xml');
    head.append(title, b);
    card.appendChild(head);
    const cv = document.createElement('canvas');
    const scale = Math.min(maxW / sh.w, 520 / sh.h, 2);
    cv.style.width = sh.w * scale + 'px';
    cv.style.height = sh.h * scale + 'px';
    card.appendChild(cv);
    box.appendChild(card);
    drawSheet(cv, sh, scale);
  });
  const seg = state.mode === 'segment';
  const count = sculpt.layers.length * (state.mirror ? 2 : 1);
  const what = seg
    ? `${count} rings cut from ${all.length} blank${all.length !== 1 ? 's' : ''}`
    : `${count} pieces${state.sheet.nest && groups < all.length ? ` (nested into ${groups} blank${groups !== 1 ? 's' : ''})` : ''}`;
  const sum = $('cutSummary');
  sum.textContent = `${what} on ${sheets.length} sheet${sheets.length !== 1 ? 's' : ''} of ${fmtLen(state.sheet.w, 1)} × ${fmtLen(state.sheet.h, 1)}.`
    + (oversize ? ` ${oversize} ${oversize > 1 ? 'are' : 'is'} bigger than the sheet and shown on ${oversize > 1 ? 'their own sheets' : 'its own sheet'}.` : '')
    + ' Red = cut, blue = score line showing where the next layer sits, black = layer number (1 is against the wall).'
    + (seg && !(state.ringGap > 0) ? ' Neighbouring rings share one cut line.' : '');
}

function mirrorPiece(p) {
  const m = mapPiece(p, pts => pts.map(([x, y]) => [p.w - x, y]).reverse());
  m.labels = m.labels.map(l => ({ ...l, text: l.text + '′' }));
  return m;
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
    g.beginPath();
    it.cuts.forEach(c => ring(c));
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
    for (const l of it.labels) {
      g.save();
      g.translate(l.p[0], l.p[1]);
      g.scale(1, -1);
      g.fillStyle = '#111';
      g.font = `${Math.max(it.textH, 9 / scale)}px system-ui, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(l.text, 0, 0);
      g.restore();
    }
  }
}

function toast(msg) {
  let el = $('toast');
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
function makeIdeas(kind, box = $('ideaThumbs'), count = 6) {
  const strength = Number($('ideaStrength').value);
  const R = rng();
  ideaStates = Array.from({ length: count }, () => (kind === 'random' ? randomDesign(state, R) : mutate(state, strength, R)));
  box.innerHTML = '';
  ideaStates.forEach((s, i) => {
    const cv = document.createElement('canvas');
    cv.title = 'Use this design';
    box.appendChild(cv);
    try {
      const sc = buildSculpture(s);
      requestAnimationFrame(() => drawThumb(cv, sc, s));
    } catch (e) { console.warn(e); }
    cv.onclick = () => replaceState(JSON.parse(JSON.stringify(ideaStates[i])));
  });
}

// ----------------------------------------------------------- shape tools --

function editedKey() { return editor.editing === 'B' ? 'shapeB' : 'shapeA'; }
function transformShape(fn, alsoPivot) {
  const key = editedKey();
  state[key] = state[key].map(p => fn(p).map(v => Math.round(v * 1000) / 1000));
  if (alsoPivot && key === 'shapeA') state.pivot = fn(state.pivot).map(v => Math.round(v * 1000) / 1000);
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
    const len = clone.getTotalLength();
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
  if (t === 'arrange') { arranger.view = null; arranger.draw(); }
  if (t === 'cut' && (cutDirty || !lastSheets)) updateCut();
  if (t === 'view') view.resize();
}

// ------------------------------------------------- display and remote --
//
// '#display' turns this device into a full-screen display with a room code;
// '#remote-<code>' turns it into a remote for that display.

let mode = 'normal', conn = null, displayCode = '', pushTimer = 0, lastPush = 0;

function setDot(el, status) {
  el.className = 'dot ' + (status === 'connected' ? 'ok' : status === 'error' ? 'bad' : status === 'waiting' ? 'wait' : '');
}

function leaveMode() {
  if (conn) conn.close();
  conn = null;
  mode = 'normal';
  document.body.classList.remove('display', 'remote', 'idle', 'clean');
  $('cleanHint').hidden = true;
  view.frameScale = 0;
  view.keepFramed = false;
  $('displayBadge').hidden = true;
  $('remoteCard').hidden = true;
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  view.setInset(0);
  updateInset();
  view.framed = false;
  scheduleBuild();
}

async function startDisplay() {
  if (mode !== 'normal') leaveMode();
  mode = 'display';
  try { displayCode = sessionStorage.getItem('sf-display-code') || ''; } catch { /* ignore */ }
  if (!displayCode) displayCode = link.newCode();
  try { sessionStorage.setItem('sf-display-code', displayCode); } catch { /* ignore */ }
  if (location.hash !== '#display') history.replaceState(null, '', '#display');
  document.body.classList.add('display');
  view.frameScale = 0.8; // fill more of a TV
  view.keepFramed = true;
  $('remoteMenu').hidden = true;
  setTab('view');
  $('displayBadge').hidden = false;
  $('displayBadge').classList.remove('mini');
  $('badgeCode').textContent = displayCode;
  const url = link.remoteUrl(displayCode);
  $('badgeHint').textContent = `Scan the code, or open Sculptural Form on your phone, tap Remote… and enter ${displayCode}.`;
  link.drawQr($('qr'), url, 280).then(ok => $('qr').classList.toggle('none', !ok));
  view.setInset(0);
  view.framed = false;
  scheduleBuild();
  conn = await link.open({
    role: 'display',
    code: displayCode,
    onStatus(status, detail) {
      if (mode !== 'display') return;
      setDot($('dbDot'), status);
      $('dbText').textContent = status === 'connected' ? 'Remote connected'
        : status === 'waiting' ? 'Waiting for a remote…'
        : status === 'error' ? (detail || 'Connection problem') : 'Connecting…';
      // once a remote is connected, shrink the badge out of the way
      $('displayBadge').classList.toggle('mini', status === 'connected');
    },
    onMessage(msg) {
      if (msg.t === 'hello') conn && conn.send({ t: 'state', s: state });
      else if (msg.t === 'state' && msg.s && typeof msg.s === 'object') replaceState(msg.s, { record: false });
      else if (msg.t === 'cmd') runCommand(msg.c, msg.v);
    },
  });
}

function runCommand(c, v) {
  if (c === 'clean') { setClean(!!v); return; }
  if (c === 'gallery') { if (v) openGallery(); else closeGallery(); return; }
  if (c === 'gstep') { if (!galleryOpen()) openGallery(); gallery.step(v < 0 ? -1 : 1); return; }
  if (c === 'gzoom') { if (!galleryOpen()) openGallery(); gallery.zoomStep(v > 0 ? 1 : v < 0 ? -1 : 0); return; }
  if (c === 'gtour') { if (!galleryOpen()) openGallery(); gallery.setTour(!!v); return; }
  if (c === 'gadd') { const r = addToGallery(state); if (r && galleryOpen()) { galleryItems = loadGallery(); persistGallery(true); } return; }
  if (['view', 'build', 'sway'].includes(c)) closeGallery();
  if (c === 'view' && ['front', 'angled', 'side', 'low'].includes(v)) { view.sway = false; view.setView(v); }
  else if (c === 'build') view.playBuild();
  else if (c === 'sway') view.sway = !!v;
}

async function startRemote(code) {
  code = link.cleanCode(code);
  if (code.length < 4) { toast('Enter the room code shown on the display.'); return; }
  if (mode !== 'normal') leaveMode();
  mode = 'remote';
  if (location.hash !== '#remote-' + code) history.replaceState(null, '', '#remote-' + code);
  document.body.classList.add('remote');
  $('remoteMenu').hidden = true;
  $('remoteCard').hidden = false;
  $('rcText').textContent = 'Connecting…';
  let gotState = false;
  conn = await link.open({
    role: 'remote',
    code,
    onStatus(status, detail) {
      if (mode !== 'remote') return;
      setDot($('rcDot'), status);
      $('rcText').textContent = status === 'connected' ? `Controlling display ${code}`
        : status === 'error' ? (detail || 'Connection problem')
        : (detail || `Looking for display ${code}…`);
    },
    onMessage(msg) {
      // take the display's design once, when we first connect
      if (msg.t === 'state' && !gotState && msg.s && typeof msg.s === 'object') {
        gotState = true;
        replaceState(msg.s, { record: true });
      }
    },
  });
  makeIdeas('mutate', $('rcThumbs'), 3);
}

// Send the whole design to the display, at most ~12 times a second.
function pushToDisplay() {
  if (mode !== 'remote' || !conn) return;
  const send = () => { lastPush = Date.now(); pushTimer = 0; conn && conn.send({ t: 'state', s: state }); };
  if (pushTimer) return;
  const wait = Math.max(0, 80 - (Date.now() - lastPush));
  pushTimer = setTimeout(send, wait);
}

function sendCmd(c, v) { if (mode === 'remote' && conn) conn.send({ t: 'cmd', c, v }); }

function routeHash() {
  const h = location.hash.slice(1);
  if (h === 'gallery') { if (!galleryOpen()) openGallery(); return; }
  if (h === 'display') { if (mode !== 'display') startDisplay(); }
  else if (h.startsWith('remote-')) { const code = link.cleanCode(h.slice(7)); if (mode !== 'remote') startRemote(code); }
}

// hide the cursor and the small badge on an idle display
let idleTimer = 0;
function wake() {
  document.body.classList.remove('idle');
  clearTimeout(idleTimer);
  // on a display, and in the gallery, the controls fade when nobody is using them
  idleTimer = setTimeout(() => {
    // in an ordinary gallery visit the controls stay put, unless it is touring
    if (mode === 'display' || document.body.classList.contains('clean') || (galleryOpen() && gallery.tour)) document.body.classList.add('idle');
  }, mode === 'display' || document.body.classList.contains('clean') ? 3000 : 5000);
}

// Clean screen: hide every control so only the sculpture shows (for a TV).
function setClean(on) {
  document.body.classList.toggle('clean', !!on);
  $('cleanHint').hidden = !on;
  if (on && mode === 'display') view.setInset(0);
  wake();
}

function toggleFullscreen() {
  const el = document.documentElement;
  if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); return; }
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (!req) { toast('Full screen is not available here. Use the browser’s own full-screen option.'); return; }
  Promise.resolve(req.call(el)).catch(() => toast('Full screen was refused here. Use the browser’s own full-screen option (F11, or ⌃⌘F on a Mac).'));
}

// ---------------------------------------------------------------- gallery --

let gallery = null, galleryItems = [], helpTimer = 0;
const isTouch = () => window.matchMedia && window.matchMedia('(pointer: coarse)').matches;

function galleryHelp(orbiting) {
  const el = $('gHelp');
  el.textContent = orbiting
    ? (isTouch() ? 'Drag to walk around the piece · pinch to zoom' : 'Drag to walk around the piece · scroll to zoom')
    : (isTouch() ? 'Drag to look around · use the stick to walk · tap a piece to go to it'
      : 'Drag to look · W A S D or arrow keys to walk · tap a piece to go to it · Esc to leave');
  el.classList.remove('fade');
  clearTimeout(helpTimer);
  helpTimer = setTimeout(() => el.classList.add('fade'), 8000);
}

function galleryCard(p, orbiting) {
  const card = $('gCard');
  if (!p) { card.hidden = true; return; }
  card.hidden = false;
  card.piece = p;
  $('gcName').textContent = p.item.name || 'Untitled form';
  const s = p.s;
  const len = mm => (s.units === 'in' ? `${fmt(mm / INCH, 1)} in` : `${fmt(mm)} mm`);
  const mat = (MATERIALS[s.material] || MATERIALS.birch).name;
  $('gcMeta').textContent = `${mat} · ${len(p.w)} × ${len(p.h)} · ${p.stand ? 'on a stand' : 'on the wall'}`;
  $('gcOrbit').textContent = orbiting ? 'Back to walking' : (p.stand ? 'Walk around it' : 'Look from the side');
  galleryHelp(orbiting);
}

function ensureGallery() {
  if (gallery) return gallery;
  gallery = new Gallery($('gallery'), {
    onCard: galleryCard,
    onTour: on => { $('gTour').checked = on; },
    onZoom: z => { $('gZoomReset').textContent = `${Math.round(z * 100)}%`; },
  });
  fillSelect($('gWall'), WALL_COLOURS.map(([c, n]) => [c, n]));
  $('gWall').value = gallery.wallColour;
  return gallery;
}

function openGallery() {
  const g = ensureGallery();
  galleryItems = loadGallery();
  $('gallery').hidden = false;
  document.body.classList.add('in-gallery');
  g.setItems(galleryItems);
  g.start();
  g.show();
  $('gEmpty').hidden = galleryItems.length > 0;
  $('gCard').hidden = true;
  galleryHelp(false);
  wake();
  if (mode === 'normal' && location.hash !== '#gallery') history.replaceState(null, '', '#gallery');
}

function closeGallery() {
  if (!gallery || $('gallery').hidden) return;
  gallery.hide();
  $('gallery').hidden = true;
  $('gDrawer').hidden = true;
  document.body.classList.remove('in-gallery');
  if (mode !== 'display') { document.body.classList.remove('idle', 'clean'); $('cleanHint').hidden = true; }
  if (location.hash === '#gallery') history.replaceState(null, '', location.pathname + location.search);
  view.resize();
}

const galleryOpen = () => !!gallery && !$('gallery').hidden;

function persistGallery(rebuild) {
  if (!saveGallery(galleryItems)) toast('Could not save the gallery here (browser storage is full or blocked).');
  if (rebuild && gallery) {
    gallery.setItems(galleryItems);
    gallery.collide();
    gallery.applyCamera();
    $('gEmpty').hidden = galleryItems.length > 0;
    $('gCard').hidden = true;
  }
}

function renderGalleryList() {
  const ul = $('gItems');
  ul.innerHTML = '';
  galleryItems.forEach((it, i) => {
    const li = document.createElement('li');
    const cv = document.createElement('canvas');
    const box = document.createElement('div');
    const name = document.createElement('input');
    name.type = 'text';
    name.value = it.name;
    name.setAttribute('aria-label', 'Name');
    name.onchange = () => { it.name = name.value.trim().slice(0, 80) || 'Untitled form'; it.state.name = it.name; persistGallery(true); };
    const bar = document.createElement('div');
    bar.className = 'bar';
    const place = document.createElement('select');
    fillSelect(place, [['wall', 'On a wall'], ['stand', 'On a stand']]);
    place.value = it.place;
    place.onchange = () => { it.place = place.value; persistGallery(true); };
    const visit = document.createElement('button');
    visit.textContent = 'Go to';
    visit.onclick = () => {
      const p = gallery.pieceById(it.id);
      if (p) gallery.goTo(p);
      if (window.innerWidth < 700) $('gDrawer').hidden = true;
    };
    const studio = document.createElement('button');
    studio.textContent = 'Studio';
    studio.title = 'Open this design in the studio';
    studio.onclick = () => openInStudio(it);
    const del = document.createElement('button');
    del.textContent = 'Remove';
    del.onclick = () => {
      if (del.dataset.sure !== '1') {
        del.dataset.sure = '1'; del.textContent = 'Sure?';
        setTimeout(() => { del.dataset.sure = ''; del.textContent = 'Remove'; }, 3000);
        return;
      }
      galleryItems.splice(i, 1);
      persistGallery(true);
      renderGalleryList();
    };
    bar.append(place, visit, studio, del);
    box.append(name, bar);
    li.append(cv, box);
    ul.appendChild(li);
    requestAnimationFrame(() => thumbFor(cv, it));
  });
}

function openInStudio(item) {
  replaceState(sanitize(JSON.parse(JSON.stringify(item.state))), { record: true, reframe: true });
  closeGallery();
  setTab('view');
  toast(`“${item.name}” is open in the studio.`);
}

function addCurrentToGallery() {
  if (mode === 'remote') { sendCmd('gadd'); toast('Added to the display’s gallery.'); return; }
  const r = addToGallery(state);
  if (!r) { toast('Could not save to the gallery here (browser storage is full or blocked).'); return; }
  toast(`Added “${r.item.name}” to the gallery: ${r.count} piece${r.count === 1 ? '' : 's'}. Tap Gallery to walk through it.`);
  if (galleryOpen()) { galleryItems = loadGallery(); persistGallery(true); }
}

function wireGallery() {
  $('galleryBtn').onclick = openGallery;
  $('addGallery').onclick = addCurrentToGallery;
  $('gBack').onclick = closeGallery;
  $('gPrev').onclick = () => gallery.step(-1);
  $('gNext').onclick = () => gallery.step(1);
  $('gTour').onchange = e => gallery.setTour(e.target.checked);
  $('gZoomIn').onclick = () => gallery.zoomStep(1);
  $('gZoomOut').onclick = () => gallery.zoomStep(-1);
  $('gZoomReset').onclick = () => gallery.zoomStep(0);
  $('rcZoomIn').onclick = () => sendCmd('gzoom', 1);
  $('rcZoomOut').onclick = () => sendCmd('gzoom', -1);
  $('rcZoomReset').onclick = () => sendCmd('gzoom', 0);
  $('gWall').onchange = e => gallery.setWallColour(e.target.value);
  $('gList').onclick = () => { const d = $('gDrawer'); d.hidden = !d.hidden; if (!d.hidden) renderGalleryList(); };
  $('gDrawerClose').onclick = () => { $('gDrawer').hidden = true; };
  $('gExamples').onclick = () => { galleryItems.push(...examples()); persistGallery(true); renderGalleryList(); };
  $('gcOrbit').onclick = () => {
    const p = $('gCard').piece;
    if (!p) return;
    if (gallery.orbitP) gallery.endOrbit(); else gallery.startOrbit(p);
  };
  $('gcStudio').onclick = () => { const p = $('gCard').piece; if (p) openInStudio(p.item); };
  let rGallery = false;
  $('rcGallery').onclick = () => {
    rGallery = !rGallery;
    $('rcGallery').textContent = rGallery ? 'Back to the sculpture' : 'Gallery on display';
    sendCmd('gallery', rGallery);
  };
  $('rcGPrev').onclick = () => sendCmd('gstep', -1);
  $('rcGNext').onclick = () => sendCmd('gstep', 1);
  $('rcGTour').onchange = e => sendCmd('gtour', e.target.checked);
  $('rcAddGallery').onclick = addCurrentToGallery;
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
    state.arrange = {};
    editor.view = null; editor.selected = -1; arranger.view = null;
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
  bool('keepCore', 'keepCore');
  bool('mirror', 'mirror', () => { view.framed = false; });
  const select = (id, key, after) => {
    $(id).onchange = e => { state[key] = e.target.value; after && after(); syncControls(); scheduleBuild(); commit(); };
  };
  select('mode', 'mode', () => { state.arrange = {}; arranger.view = null; if (state.mode === 'segment') editor.editing = 'A'; });
  select('segStyle', 'segStyle');
  select('material', 'material');
  select('units', 'units');
  $('stock').onchange = e => {
    if (!e.target.value) return;
    state.thickness = Number(e.target.value);
    syncControls(); scheduleBuild(); commit();
  };
  for (const id of ['colorA', 'colorB', 'wallColor']) {
    $(id).oninput = e => { state[id] = e.target.value; syncControls(); scheduleBuild(); };
    $(id).onchange = () => commit();
  }
  $('designName').onchange = e => { state.name = e.target.value.trim() || 'Untitled form'; commit(); pushToDisplay(); };

  // sculpture toolbar
  document.querySelectorAll('[data-view]').forEach(b => { b.onclick = () => { $('sway').checked = view.sway = false; view.setView(b.dataset.view); }; });
  $('build').onclick = () => view.playBuild();
  $('sway').onchange = e => { view.sway = e.target.checked; };
  const light = e => { state.lightAngle = Number(e.target.value); view.setLightAngle(state.lightAngle); pushToDisplay(); };
  $('lightAngle').oninput = light;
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
    if (editor.editing === 'A') { state.shapeB = state.shapeA.map(p => p.slice()); state.presetB = 'custom'; state.morph = true; state.mode = 'scale'; }
    else { state.shapeA = state.shapeB.map(p => p.slice()); state.presetA = 'custom'; }
    syncControls(); scheduleBuild(); commit();
  };
  $('importSvg').onchange = e => { const f = e.target.files[0]; if (f) importSvg(f); e.target.value = ''; };
  $('showStack').onchange = e => { editor.showStack = e.target.checked; editor.view = null; editor.draw(); };

  // arrange tools
  $('arSpread').onclick = () => arranger.spreadOut();
  $('arStack').onclick = () => { state.arrange = {}; arranger.view = null; scheduleBuild(); commit(); };
  $('arLeft').onclick = () => arranger.nudge(0, 0, 15);
  $('arRight').onclick = () => arranger.nudge(0, 0, -15);
  $('arReset').onclick = () => arranger.resetSelected();
  $('arFit').onclick = () => { arranger.view = null; arranger.draw(); };

  // cut sheet settings (shown in the chosen unit)
  const sheetNum = (id, key) => {
    $(id).onchange = e => {
      const v = Number(e.target.value);
      if (Number.isFinite(v) && v >= 0) state.sheet[key] = v * U();
      syncControls(); updateCut(); commit(); pushToDisplay();
    };
  };
  sheetNum('sheetW', 'w'); sheetNum('sheetH', 'h'); sheetNum('sheetMargin', 'margin'); sheetNum('sheetSpacing', 'spacing');
  const sheetBool = (id, key) => { $(id).onchange = e => { state.sheet[key] = e.target.checked; updateCut(); commit(); pushToDisplay(); }; };
  sheetBool('sheetNest', 'nest'); sheetBool('sheetNumbers', 'numbers'); sheetBool('sheetScore', 'scoreLines');
  $('dlSvg').onclick = () => { if (!lastSheets) updateCut(); save(`${fileBase()}-cut.svg`, sheetsToSvg(lastSheets), 'image/svg+xml'); };
  $('dlDxf').onclick = () => { if (!lastSheets) updateCut(); save(`${fileBase()}-cut.dxf`, sheetsToDxf(lastSheets), 'application/dxf'); };

  // file
  $('save').onclick = () => save(`${fileBase()}.form.json`, JSON.stringify(state, null, 2), 'application/json');
  $('open').onchange = async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      editor.editing = 'A';
      replaceState(data, { reframe: true });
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
    editor.editing = 'A';
    replaceState(defaults(), { reframe: true });
  };
  $('undo').onclick = undo;
  $('redo').onclick = redo;

  // remote
  $('remoteBtn').onclick = () => {
    if (mode === 'remote') { leaveMode(); return; }
    $('remoteMenu').hidden = !$('remoteMenu').hidden;
    $('remoteHint').textContent = link.inClaude
      ? 'Both devices need to be signed in to Claude and open this same page.'
      : 'Both devices need an internet connection. The link is direct between them.';
  };
  $('startDisplay').onclick = () => startDisplay();
  $('joinForm').onsubmit = e => { e.preventDefault(); startRemote($('joinCode').value); };
  $('rcLeave').onclick = leaveMode;
  $('dbExit').onclick = leaveMode;
  $('dbFull').onclick = toggleFullscreen;
  $('dbHide').onclick = () => setClean(true);
  $('cleanHint').onclick = () => setClean(false);
  $('rcClean').onchange = e => sendCmd('clean', e.target.checked);
  document.querySelectorAll('[data-rview]').forEach(b => { b.onclick = () => { $('rcSway').checked = false; sendCmd('view', b.dataset.rview); }; });
  $('rcBuild').onclick = () => sendCmd('build');
  $('rcSway').onchange = e => sendCmd('sway', e.target.checked);
  $('rcLight').oninput = e => { state.lightAngle = Number(e.target.value); $('lightAngle').value = state.lightAngle; pushToDisplay(); };
  $('rcLight').onchange = () => commit();
  $('rcVary').onclick = () => makeIdeas('mutate', $('rcThumbs'), 3);
  $('rcRandom').onclick = () => makeIdeas('random', $('rcThumbs'), 3);
  window.addEventListener('hashchange', routeHash);
  for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel']) window.addEventListener(ev, () => { if (mode === 'display' || galleryOpen()) wake(); }, { passive: true });
  $('stage').addEventListener('click', () => {
    // tap the display to bring the full badge back
    if (mode === 'display') $('displayBadge').classList.remove('mini');
  });

  wireGallery();
  window.addEventListener('keydown', e => {
    const tag = (e.target.tagName || '').toLowerCase();
    const typing = tag === 'input' || tag === 'select' || tag === 'textarea';
    const k = e.key.toLowerCase();
    if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && (mode === 'display' || galleryOpen())) {
      if (k === 'h') { setClean(!document.body.classList.contains('clean')); return; }
      if (k === 'f') { toggleFullscreen(); return; }
    }
    if (galleryOpen()) {
      if (e.key === 'Escape') {
        if (!$('gDrawer').hidden) $('gDrawer').hidden = true;
        else if (gallery.orbitP) gallery.endOrbit();
        else closeGallery();
      }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) {
      e.preventDefault();
      e.shiftKey ? redo() : undo();
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && activeTab === 'shape' && !typing) {
      editor.deletePoint();
    } else if (activeTab === 'arrange' && !typing && arranger.selected >= 0) {
      const step = e.shiftKey ? 10 : 1;
      const k = { ArrowLeft: [-step, 0, 0], ArrowRight: [step, 0, 0], ArrowUp: [0, step, 0], ArrowDown: [0, -step, 0], '[': [0, 0, e.shiftKey ? 15 : 1], ']': [0, 0, e.shiftKey ? -15 : -1] }[e.key];
      if (k) { e.preventDefault(); arranger.nudge(...k); }
    }
  });
  window.addEventListener('resize', () => { if (activeTab === 'cut') updateCut(); });
}

function updateInset() {
  const el = $('ideas');
  if (!el) return;
  if (mode === 'display') { view.setInset(0); return; }
  view.setInset(el.hidden ? 0 : el.offsetHeight + 10, 62);
}
new ResizeObserver(updateInset).observe($('ideas'));

buildSliders();
wire();
syncControls();
build();
commit();
makeIdeas('mutate');
routeHash();
// PWA-UPDATE-SYSTEM v2 bridge: the update script is a separate <script>
// and must not guess at this module's state, so expose only what an update
// needs. The design is saved to this browser on every change; save() writes
// it once more right before an update reloads the page. isDirty is true only
// if that save fails (storage full or blocked), when a reload could lose work.
window.__sculpturalFormUpdate = {
  save: () => { saveLocal(state); },
  isDirty: () => {
    try { return localStorage.getItem(STORAGE_KEY) !== JSON.stringify(state); } catch { return true; }
  },
};
window.__sf = { get gallery() { return gallery; }, get state() { return state; }, get sculpt() { return sculpt; }, get mode() { return mode; }, view, editor, arranger, setTab };
