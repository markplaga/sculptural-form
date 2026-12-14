// Design state: defaults, sanitizing, saving to a file and to this browser.
import { PRESETS } from './presets.js';

export const STORAGE_KEY = 'sculptural-form:design:v1';

export function defaults() {
  return {
    version: 1,
    name: 'Untitled form',
    presetA: 'paisley',
    shapeA: PRESETS.paisley.points.map(p => p.slice()),
    pivot: PRESETS.paisley.pivot.slice(),
    morph: false,
    presetB: 'teardrop',
    shapeB: PRESETS.teardrop.points.map(p => p.slice()),
    morphBias: 1,
    size: 260,
    band: 7,
    tipRound: 5,
    layers: 9,
    rotation: -95,
    rotBias: 1,
    scaleEnd: 1.75,
    scaleBias: 1,
    driftX: 0,
    driftY: 0,
    waveAmp: 0,
    waveCycles: 1,
    reverseStack: false,
    thickness: 3,
    gap: 0,
    standoff: 20,
    explode: 0,
    material: 'mahogany',
    altWood: 'mahogany',
    burnEdges: true,
    colorA: '#ff7a3d',
    colorB: '#3d7bff',
    wallColor: '#8fa9a8',
    lightAngle: 35,
    mirror: false,
    mirrorGap: 60,
    sheet: { w: 600, h: 400, margin: 6, spacing: 4, nest: true, numbers: true, scoreLines: true },
  };
}

const isPts = v => Array.isArray(v) && v.length >= 3 && v.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite));

export function sanitize(input) {
  const d = defaults();
  if (!input || typeof input !== 'object') return d;
  const out = { ...d };
  for (const k of Object.keys(d)) {
    if (!(k in input)) continue;
    const dv = d[k], v = input[k];
    if (k === 'shapeA' || k === 'shapeB') { if (isPts(v)) out[k] = v.map(p => p.slice()); continue; }
    if (k === 'pivot') { if (Array.isArray(v) && v.length === 2 && v.every(Number.isFinite)) out[k] = v.slice(); continue; }
    if (k === 'sheet') { out.sheet = { ...d.sheet, ...(typeof v === 'object' ? v : {}) }; continue; }
    if (typeof dv === typeof v) out[k] = v;
  }
  return out;
}

export function saveLocal(state) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* storage full or blocked */ }
}

export function loadLocal() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? sanitize(JSON.parse(raw)) : null;
  } catch { return null; }
}

export function clearLocal() {
  try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
}
