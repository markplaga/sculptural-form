// Shape presets. Each preset is built from a dense outline, then reduced to a
// handful of spline control points so it stays easy to edit by hand.
// Coordinates are normalized: the shape fits in roughly [-1, 1].

const TAU = Math.PI * 2;

function sample(fn, n = 400) {
  const pts = [];
  for (let i = 0; i < n; i++) pts.push(fn((i / n) * TAU));
  return pts;
}

// Reduce a dense closed polyline to `k` points. They are spaced by length plus
// turning, so tight curves (tips, bulbs) get more points than straight runs.
export function reduceToControlPoints(dense, k = 14, bendWeight = 0.18) {
  const n = dense.length;
  let len = 0;
  for (let i = 0; i < n; i++) {
    const a = dense[i], b = dense[(i + 1) % n];
    len += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  const cum = [0];
  for (let i = 1; i <= n; i++) {
    const a = dense[i - 1], b = dense[i % n], c = dense[(i + 1) % n];
    const t1 = Math.atan2(b[1] - a[1], b[0] - a[0]), t2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
    let turn = Math.abs(t2 - t1);
    if (turn > Math.PI) turn = 2 * Math.PI - turn;
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]) + bendWeight * len * turn / (2 * Math.PI));
  }
  const total = cum[n];
  const out = [];
  let j = 0;
  for (let i = 0; i < k; i++) {
    const target = (i / k) * total;
    while (j < n - 1 && cum[j + 1] < target) j++;
    const seg = cum[j + 1] - cum[j] || 1;
    const f = (target - cum[j]) / seg;
    const a = dense[j], b = dense[(j + 1) % n];
    out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }
  return out;
}

// Center on the bounding box and scale so the longest side spans 2 units.
// Also makes the winding counter-clockwise.
export function normalizePoints(pts) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const s = 2 / Math.max(maxX - minX, maxY - minY, 1e-9);
  let out = pts.map(([x, y]) => [(x - cx) * s, (y - cy) * s]);
  let area = 0;
  for (let i = 0; i < out.length; i++) {
    const a = out[i], b = out[(i + 1) % out.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  if (area < 0) out = out.reverse();
  return out.map(([x, y]) => [round3(x), round3(y)]);
}

const round3 = v => Math.round(v * 1000) / 1000;

// Classic teardrop with the round end on the right and a tail on the left,
// optionally bent upward (paisley) and curled.
function teardrop({ m = 2, bend = 0, curl = 0, fat = 1, tip = 0 } = {}) {
  return sample(t => {
    let x = -Math.cos(t);
    // `tip` keeps some width at the narrow end so it finishes in a rounded lobe
    let y = Math.sin(t) * (tip + (1 - tip) * Math.pow(Math.abs(Math.sin(t / 2)), m)) * fat;
    // bend the tail: the further left, the more it lifts
    const u = (1 - x) / 2; // 0 at the bulb, 1 at the tip
    y += bend * Math.pow(u, 2.2);
    x -= curl * Math.pow(u, 3);
    return [x, y];
  });
}

// A shape swept along a curved spine: round bulb at u = 0 tapering to a
// rounded tip at u = 1. spine(u) -> [x, y]; radius(u) -> half-width.
function sweep(spine, radius, n = 160) {
  const S = [], N = [], R = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n, e = 1e-3;
    const a = spine(Math.max(0, u - e)), b = spine(Math.min(1, u + e));
    const tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty) || 1;
    S.push(spine(u)); N.push([-ty / l, tx / l]); R.push(radius(u));
  }
  const left = [], right = [];
  for (let i = 0; i <= n; i++) {
    left.push([S[i][0] + N[i][0] * R[i], S[i][1] + N[i][1] * R[i]]);
    right.push([S[i][0] - N[i][0] * R[i], S[i][1] - N[i][1] * R[i]]);
  }
  const cap = (c, nrm, r, from) => {
    const pts = [], a0 = Math.atan2(nrm[1], nrm[0]);
    for (let k = 1; k < 24; k++) {
      const a = a0 + from * Math.PI * (k / 24);
      pts.push([c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r]);
    }
    return pts;
  };
  // right side out to the tip, round the tip, left side back, round the bulb
  return [
    ...right,
    ...cap(S[n], [-N[n][0], -N[n][1]], R[n], 1),
    ...left.reverse(),
    ...cap(S[0], N[0], R[0], 1),
  ];
}

const taper = (R, r, p = 1.6) => u => r + (R - r) * Math.pow(Math.cos((u * Math.PI) / 2), p);

function arc(cx, cy, r, a0, a1, n = 60) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = a0 + (a1 - a0) * (i / n);
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

const D = Math.PI / 180;

const RAW = {
  paisley: {
    name: 'Paisley',
    dense: sweep(u => [-1.9 * u + 0.4 * Math.pow(u, 4), 0.95 * Math.pow(u, 2.2) - 0.08 * Math.sin(u * Math.PI)], taper(0.5, 0.08, 1.3)),
    k: 16,
  },
  teardrop: {
    name: 'Teardrop',
    dense: sweep(u => [-1.7 * u, 0], taper(0.5, 0.06, 1.1)),
    k: 12,
  },
  sharpTeardrop: {
    name: 'Pointed teardrop',
    dense: teardrop({ m: 2, fat: 1 }),
    k: 12,
  },
  flame: {
    name: 'Flame (S-curve)',
    dense: sweep(u => [-1.9 * u, 0.45 * Math.sin(u * Math.PI * 1.7) * u], taper(0.45, 0.06, 1.2)),
    k: 16,
  },
  curl: {
    name: 'Curl',
    dense: sweep(u => {
      const a = u * 1.25 * Math.PI, r = 1.2 - 0.55 * u;
      return [-Math.sin(a) * r, r - Math.cos(a) * r];
    }, taper(0.42, 0.08, 1.2), 220),
    k: 18,
  },
  boomerang: {
    name: 'Boomerang',
    dense: sample(t => {
      // a banana: an ellipse bent along an arc, one end fatter than the other
      const x0 = Math.cos(t), y0 = Math.sin(t);
      const thick = 0.16 + 0.14 * (1 + x0) / 2;
      const a = x0 * 1.15;
      const R = 1.4;
      const r = R + y0 * thick * 1.2;
      return [r * Math.sin(a), r * Math.cos(a) - R];
    }),
    k: 16,
  },
  comma: {
    name: 'Comma (yin)',
    dense: [
      ...arc(0, 0, 1, -90 * D, 90 * D, 90),
      ...arc(0, 0.5, 0.5, 90 * D, 270 * D, 45),
      ...arc(0, -0.5, 0.5, 90 * D, -90 * D, 45),
    ],
    k: 14,
  },
  leaf: {
    name: 'Leaf',
    dense: sweep(u => [-2 * u, 0.12 * Math.sin(u * Math.PI)], u => 0.03 + 0.34 * Math.pow(Math.sin(u * Math.PI), 0.9)),
    k: 14,
  },
  crescent: {
    name: 'Crescent',
    dense: sweep(u => {
      const a = (0.25 + 1.5 * u) * Math.PI;
      return [Math.cos(a), Math.sin(a)];
    }, u => 0.04 + 0.34 * Math.pow(Math.sin(u * Math.PI), 1.2), 200),
    k: 16,
  },
  bean: {
    name: 'Bean / kidney',
    dense: sample(t => {
      const r = 1 - 0.28 * Math.pow(Math.max(0, Math.sin(t)), 3);
      return [Math.cos(t) * r, Math.sin(t) * r * 0.62];
    }),
    k: 14,
  },
  heart: {
    name: 'Heart',
    dense: sample(t => [16 * Math.pow(Math.sin(t), 3),
      13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)]),
    k: 16,
  },
  pick: {
    name: 'Guitar pick',
    dense: sample(t => {
      const r = 1 + 0.18 * Math.cos(3 * t);
      return [Math.cos(t) * r, Math.sin(t) * r];
    }),
    k: 12,
  },
  ellipse: {
    name: 'Ellipse',
    dense: sample(t => [Math.cos(t), 0.55 * Math.sin(t)]),
    k: 10,
  },
  squircle: {
    name: 'Soft square',
    dense: sample(t => {
      const c = Math.cos(t), s = Math.sin(t);
      return [Math.sign(c) * Math.pow(Math.abs(c), 0.5), Math.sign(s) * Math.pow(Math.abs(s), 0.5)];
    }),
    k: 20,
  },
  wave: {
    name: 'Wave',
    dense: sample(t => {
      const x = Math.cos(t);
      const y = 0.22 * Math.sin(t) + 0.35 * Math.sin(x * Math.PI * 1.25);
      return [x, y];
    }),
    k: 16,
  },
};

// Suggested pivot (in normalized coordinates) per preset: usually the
// fullest part of the shape, where nested layers can share a "spine".
const PIVOTS = {
  paisley: [0.62, -0.2], teardrop: [0.6, 0], sharpTeardrop: [0.5, 0], flame: [0.6, 0], curl: [0.5, -0.3], boomerang: [0.6, 0.05],
  comma: [0.25, -0.35], leaf: [0.5, 0], crescent: [-0.6, 0], bean: [0, -0.1],
  heart: [0, 0.05], pick: [0, 0], ellipse: [0.6, 0], squircle: [0.5, 0.5], wave: [0.7, 0],
};

export const PRESETS = {};
for (const [id, p] of Object.entries(RAW)) {
  PRESETS[id] = {
    name: p.name,
    points: normalizePoints(reduceToControlPoints(p.dense, p.k)),
    pivot: PIVOTS[id] || [0, 0],
  };
}
export function presetIds() { return Object.keys(PRESETS); }
