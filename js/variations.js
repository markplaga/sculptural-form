// Exploration: random designs, mutations of the current design, and fast
// top-down thumbnails of a sculpture.
import { PRESETS, presetIds } from './presets.js';
import { MATERIALS } from './scene3d.js';

export function rng(seed = Math.random() * 1e9) {
  let s = Math.floor(seed) % 2147483647 || 1;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r3 = v => Math.round(v * 1000) / 1000;

// A variation of the current design. strength 0..1.
export function mutate(state, strength, R = rng()) {
  const s = JSON.parse(JSON.stringify(state));
  s.arrange = {};
  const j = (amt) => (R() * 2 - 1) * amt * strength;
  s.layers = clamp(Math.round(s.layers + j(6)), 3, 40);
  s.rotation = Math.round(clamp(s.rotation + j(80), -360, 360));
  s.rotBias = r3(clamp(s.rotBias * Math.exp(j(0.8)), 0.3, 3));
  s.scaleEnd = r3(clamp(s.scaleEnd + j(0.6), 0.3, 3));
  s.scaleBias = r3(clamp(s.scaleBias * Math.exp(j(0.8)), 0.3, 3));
  s.pivot = s.pivot.map(v => r3(clamp(v + j(0.35), -1.5, 1.5)));
  if (R() < 0.35 * strength) {
    s.driftX = Math.round(clamp(s.driftX + j(80), -300, 300));
    s.driftY = Math.round(clamp(s.driftY + j(80), -300, 300));
  }
  if (R() < 0.25 * strength) {
    s.waveAmp = Math.round(clamp(s.waveAmp + j(25), -60, 60));
    s.waveCycles = r3(clamp(s.waveCycles + j(1.5), 0.25, 4));
  }
  s.band = r3(clamp(s.band * Math.exp(j(0.4)), 2, 40));
  if (s.mode === 'segment') { s.pivot = state.pivot.map(v => r3(clamp(v + j(0.12), -1, 1))); }
  // nudge the outline, but keep it recognisable
  s.shapeA = s.shapeA.map(([x, y]) => [r3(x + j(0.12)), r3(y + j(0.12))]);
  return s;
}

// A completely new random design.
export function randomDesign(state, R = rng()) {
  const s = JSON.parse(JSON.stringify(state));
  s.arrange = {};
  const ids = presetIds();
  const id = ids[Math.floor(R() * ids.length)];
  s.presetA = id;
  s.shapeA = PRESETS[id].points.map(p => p.slice());
  s.pivot = PRESETS[id].pivot.slice();
  s.layers = 5 + Math.floor(R() * 16);
  s.rotation = Math.round((R() * 2 - 1) * 180);
  s.rotBias = r3(0.5 + R() * 1.5);
  s.scaleEnd = r3(0.5 + R() * 1.6);
  s.scaleBias = r3(0.5 + R() * 1.5);
  s.driftX = R() < 0.3 ? Math.round((R() * 2 - 1) * 120) : 0;
  s.driftY = R() < 0.3 ? Math.round((R() * 2 - 1) * 120) : 0;
  s.waveAmp = R() < 0.2 ? Math.round((R() * 2 - 1) * 30) : 0;
  s.waveCycles = r3(0.5 + R() * 2);
  s.band = r3(s.mode === 'segment' ? 4 + R() * 6 : 4 + R() * 10);
  s.tipRound = r3(R() * 8);
  if (s.mode !== 'segment' && R() < 0.25) {
    const idB = ids[Math.floor(R() * ids.length)];
    s.morph = true; s.presetB = idB; s.shapeB = PRESETS[idB].points.map(p => p.slice());
  } else s.morph = false;
  return s;
}

// Top-down thumbnail of a built sculpture, with a soft drop shadow per layer.
export function drawThumb(canvas, sculpt, s) {
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth || 160, H = canvas.clientHeight || 120;
  canvas.width = W * dpr; canvas.height = H * dpr;
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = s.wallColor;
  g.fillRect(0, 0, W, H);
  const b = sculpt.bounds;
  const pad = 8;
  const sc = Math.min((W - 2 * pad) / (b.w || 1), (H - 2 * pad) / (b.h || 1));
  const tx = x => pad + (x - b.minX) * sc + ((W - 2 * pad) - b.w * sc) / 2;
  const ty = y => H - pad - (y - b.minY) * sc - ((H - 2 * pad) - b.h * sc) / 2;
  const spec = MATERIALS[s.material] || MATERIALS.mahogany;
  const n = sculpt.layers.length;
  const ordered = [...sculpt.layers].sort((a, c) => a.zIndex - c.zIndex);
  for (const L of ordered) {
    const p = new Path2D();
    for (const r of L.world) {
      for (const ring of [r.outer, ...r.holes]) {
        ring.forEach(([x, y], i) => (i ? p.lineTo(tx(x), ty(y)) : p.moveTo(tx(x), ty(y))));
        p.closePath();
      }
    }
    g.save();
    g.translate(2, 2.5);
    g.fillStyle = 'rgba(0,0,0,0.22)';
    g.fill(p, 'evenodd');
    g.restore();
    const t = n > 1 ? L.i / (n - 1) : 0;
    let face = spec.face || s.colorA;
    if (spec.gradient) face = mix(s.colorA, s.colorB, t);
    if (spec.useA) face = s.colorA;
    if (spec.kind === 'alternate') face = L.i % 2 ? s.colorA : MATERIALS.mahogany.face;
    g.globalAlpha = spec.kind === 'acrylic' ? 0.6 : 1;
    g.fillStyle = face;
    g.fill(p, 'evenodd');
    g.globalAlpha = 1;
    g.strokeStyle = spec.edge || 'rgba(0,0,0,0.5)';
    g.lineWidth = 0.8;
    g.stroke(p);
  }
}

function mix(a, b, t) {
  const pa = hex(a), pb = hex(b);
  const c = pa.map((v, i) => Math.round(v + (pb[i] - v) * t));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}
function hex(h) {
  const v = parseInt(h.replace('#', ''), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
