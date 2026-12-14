// Geometry core: closed splines, morphing, per-layer transforms, cut-out bands
// (via Clipper polygon offsets) and overlap checks between stacked layers.
// All physical units are millimetres. The sculpture lies in the XY plane
// (the wall); layers stack along +Z.

const CL = () => window.ClipperLib;
const SCALE = 1000; // Clipper works on integers: 1 unit = 1 micron

// ---------------------------------------------------------------- splines --

// Closed centripetal Catmull-Rom spline through the control points.
// Returns { pts, seg } where seg[i] is the control-point segment index of pts[i].
export function splineClosed(ctrl, perSeg = 24) {
  const n = ctrl.length;
  const pts = [], seg = [];
  if (n < 3) return { pts: ctrl.slice(), seg: ctrl.map((_, i) => i) };
  const tj = (ti, a, b) => ti + Math.max(1e-4, Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])));
  for (let i = 0; i < n; i++) {
    const p0 = ctrl[(i - 1 + n) % n], p1 = ctrl[i], p2 = ctrl[(i + 1) % n], p3 = ctrl[(i + 2) % n];
    const t0 = 0, t1 = tj(t0, p0, p1), t2 = tj(t1, p1, p2), t3 = tj(t2, p2, p3);
    for (let s = 0; s < perSeg; s++) {
      const t = t1 + (t2 - t1) * (s / perSeg);
      const out = [0, 0];
      for (let k = 0; k < 2; k++) {
        const A1 = ((t1 - t) * p0[k] + (t - t0) * p1[k]) / (t1 - t0);
        const A2 = ((t2 - t) * p1[k] + (t - t1) * p2[k]) / (t2 - t1);
        const A3 = ((t3 - t) * p2[k] + (t - t2) * p3[k]) / (t3 - t2);
        const B1 = ((t2 - t) * A1 + (t - t0) * A2) / (t2 - t0);
        const B2 = ((t3 - t) * A2 + (t - t1) * A3) / (t3 - t1);
        out[k] = ((t2 - t) * B1 + (t - t1) * B2) / (t2 - t1);
      }
      pts.push(out);
      seg.push(i);
    }
  }
  return { pts, seg };
}

export function signedArea(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

export function bbox(polys) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const poly of polys) for (const [x, y] of poly) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
}

// Resample a closed polyline to n points evenly spaced along its length.
export function resampleClosed(poly, n) {
  const m = poly.length;
  const cum = [0];
  for (let i = 1; i <= m; i++) {
    const a = poly[i - 1], b = poly[i % m];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = cum[m] || 1;
  const out = [];
  let j = 0;
  for (let i = 0; i < n; i++) {
    const target = (i / n) * total;
    while (j < m - 1 && cum[j + 1] < target) j++;
    const f = (target - cum[j]) / ((cum[j + 1] - cum[j]) || 1);
    const a = poly[j], b = poly[(j + 1) % m];
    out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }
  return out;
}

const MORPH_N = 320;
let morphCache = { key: '', a: null, b: null };

// Dense, evenly spaced, counter-clockwise outline of a control-point shape.
export function outlineOf(ctrl) {
  let pts = splineClosed(ctrl, 24).pts;
  if (signedArea(pts) < 0) pts = pts.slice().reverse();
  return resampleClosed(pts, MORPH_N);
}

// Outlines of shape A and (optionally) shape B with matched point order, so
// that point i of A corresponds to point i of B for morphing.
function morphPair(ctrlA, ctrlB) {
  const key = JSON.stringify([ctrlA, ctrlB]);
  if (morphCache.key === key) return morphCache;
  const a = outlineOf(ctrlA);
  let b = null;
  if (ctrlB) {
    const raw = outlineOf(ctrlB);
    // choose the starting offset of B that best lines up with A
    let best = 0, bestD = Infinity;
    for (let k = 0; k < MORPH_N; k += 2) {
      let d = 0;
      for (let i = 0; i < MORPH_N && d < bestD; i += 4) {
        const p = a[i], q = raw[(i + k) % MORPH_N];
        d += (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2;
      }
      if (d < bestD) { bestD = d; best = k; }
    }
    b = raw.map((_, i) => raw[(i + best) % MORPH_N]);
  }
  morphCache = { key, a, b };
  return morphCache;
}

// ----------------------------------------------------------- clipper glue --

const toPath = poly => poly.map(([x, y]) => ({ X: Math.round(x * SCALE), Y: Math.round(y * SCALE) }));
const fromPath = path => path.map(p => [p.X / SCALE, p.Y / SCALE]);

function offsetPaths(paths, delta, arcTolMm = 0.05) {
  const C = CL();
  const co = new C.ClipperOffset(2, arcTolMm * SCALE);
  co.AddPaths(paths, C.JoinType.jtRound, C.EndType.etClosedPolygon);
  const out = new C.Paths();
  co.Execute(out, delta * SCALE);
  return out;
}

function clip(subj, clipPaths, type, fill) {
  const C = CL();
  const c = new C.Clipper();
  c.AddPaths(subj, C.PolyType.ptSubject, true);
  c.AddPaths(clipPaths, C.PolyType.ptClip, true);
  const out = new C.Paths();
  c.Execute(type, out, fill, fill);
  return out;
}

function pathsArea(paths) {
  const C = CL();
  let a = 0;
  for (const p of paths) a += C.Clipper.Area(p);
  return Math.abs(a) / (SCALE * SCALE);
}

// Turn Clipper paths into regions [{ outer, holes }] using a PolyTree.
function toRegions(paths) {
  const C = CL();
  const c = new C.Clipper();
  c.AddPaths(paths, C.PolyType.ptSubject, true);
  const tree = new C.PolyTree();
  c.Execute(C.ClipType.ctUnion, tree, C.PolyFillType.pftEvenOdd, C.PolyFillType.pftEvenOdd);
  const regions = [];
  const walk = node => {
    for (const child of node.Childs()) {
      if (child.IsHole()) continue;
      const outer = fromPath(child.Contour());
      const holes = [];
      for (const h of child.Childs()) {
        holes.push(fromPath(h.Contour()));
        walk(h); // islands inside holes
      }
      regions.push({ outer: ccw(outer), holes: holes.map(cw) });
    }
  };
  walk(tree);
  return regions;
}

const ccw = p => (signedArea(p) < 0 ? p.slice().reverse() : p);
const cw = p => (signedArea(p) > 0 ? p.slice().reverse() : p);

export function regionsToPaths(regions) {
  const out = [];
  for (const r of regions) {
    out.push(toPath(r.outer));
    for (const h of r.holes) out.push(toPath(h));
  }
  return out;
}

// --------------------------------------------------------------- layers --

export function ease(t, bias) {
  return Math.pow(Math.max(0, Math.min(1, t)), bias);
}

// Per-layer transform parameters.
export function layerTransforms(s) {
  const n = Math.max(1, Math.round(s.layers));
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = n > 1 ? i / (n - 1) : 0;
    const eR = ease(t, s.rotBias), eS = ease(t, s.scaleBias);
    const angle = (s.rotation * eR + s.waveAmp * Math.sin(2 * Math.PI * s.waveCycles * t)) * Math.PI / 180;
    const scale = 1 + (s.scaleEnd - 1) * eS;
    out.push({
      i, t, angle, scale,
      morph: s.morph ? ease(t, s.morphBias) : 0,
      tx: s.driftX * eS, ty: s.driftY * eS,
    });
  }
  return out;
}

// Size factor: normalized shape units → mm, so the base shape's longest side is s.size.
export function sizeFactor(s) {
  const b = bbox([outlineOf(s.shapeA)]);
  return s.size / Math.max(b.w, b.h, 1e-6);
}

// Build one piece in its own (local) frame, pivot at the origin.
function buildPiece(s, outline, scale, k) {
  const [px, py] = s.pivot;
  const poly = outline.map(([x, y]) => [(x - px) * k * scale, (y - py) * k * scale]);
  const C = CL();
  // clean up any self-intersection from wild control-point edits
  let outer = C.Clipper.SimplifyPolygon(toPath(poly), C.PolyFillType.pftNonZero);
  outer = C.Clipper.CleanPolygons(outer, 0.02 * SCALE);
  let material = outer;
  if (s.band > 0) {
    let hole = offsetPaths(outer, -(s.band + s.tipRound));
    if (s.tipRound > 0 && hole.length) hole = offsetPaths(hole, s.tipRound);
    if (hole.length) material = clip(outer, hole, C.ClipType.ctDifference, C.PolyFillType.pftNonZero);
  }
  return toRegions(material);
}

function transformPoly(poly, angle, ox, oy) {
  const c = Math.cos(angle), sn = Math.sin(angle);
  return poly.map(([x, y]) => [x * c - y * sn + ox, x * sn + y * c + oy]);
}

export function transformRegions(regions, angle, ox, oy) {
  return regions.map(r => ({
    outer: transformPoly(r.outer, angle, ox, oy),
    holes: r.holes.map(h => transformPoly(h, angle, ox, oy)),
  }));
}

// Build every layer of the sculpture.
// Returns { layers: [{ i, z, local, world, transform, overlapBelow }], k, bounds, stats }
export function buildSculpture(s) {
  const { a, b } = morphPair(s.shapeA, s.morph ? s.shapeB : null);
  const k = sizeFactor(s);
  const xf = layerTransforms(s);
  const pivotMm = [s.pivot[0] * k, s.pivot[1] * k];
  const layers = xf.map(tr => {
    let outline = a;
    if (b && tr.morph > 0) {
      const m = tr.morph;
      outline = a.map((p, j) => [p[0] + (b[j][0] - p[0]) * m, p[1] + (b[j][1] - p[1]) * m]);
    }
    const local = buildPiece(s, outline, tr.scale, k);
    const ox = pivotMm[0] + tr.tx, oy = pivotMm[1] + tr.ty;
    const world = transformRegions(local, tr.angle, ox, oy);
    return { i: tr.i, transform: { ...tr, ox, oy }, local, world };
  });
  // stacking order: by default layer 0 sits against the wall
  const order = layers.map((_, i) => i);
  if (s.reverseStack) order.reverse();
  order.forEach((li, zi) => { layers[li].zIndex = zi; });

  // contact area between each layer and the one below it in the stack
  const C = CL();
  let minOverlap = Infinity, weak = [];
  for (let zi = 1; zi < order.length; zi++) {
    const lo = layers[order[zi - 1]], hi = layers[order[zi]];
    const inter = clip(regionsToPaths(hi.world), regionsToPaths(lo.world), C.ClipType.ctIntersection, C.PolyFillType.pftEvenOdd);
    const area = pathsArea(inter);
    hi.overlapBelow = area;
    minOverlap = Math.min(minOverlap, area);
    if (area < s.band * s.band * 4) weak.push(hi.i + 1);
  }

  let cutLength = 0, materialArea = 0;
  for (const L of layers) {
    for (const r of L.local) {
      cutLength += perimeter(r.outer);
      materialArea += Math.abs(signedArea(r.outer));
      for (const h of r.holes) { cutLength += perimeter(h); materialArea -= Math.abs(signedArea(h)); }
    }
  }
  const all = [];
  for (const L of layers) for (const r of L.world) all.push(r.outer);
  const bounds = bbox(all.length ? all : [[[0, 0]]]);
  const depth = s.standoff + layers.length * s.thickness + Math.max(0, layers.length - 1) * s.gap;
  return {
    layers, order, k, bounds, pivotMm,
    stats: {
      count: layers.length, width: bounds.w, height: bounds.h, depth,
      minOverlap: order.length > 1 ? minOverlap : null, weak, cutLength, materialArea,
    },
  };
}

function perimeter(poly) {
  let L = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    L += Math.hypot(q[0] - p[0], q[1] - p[1]);
  }
  return L;
}

// ------------------------------------------------------ assembly guides --

// Where the layer above touches this layer: the outline of the upper layer,
// clipped to this layer's material, in this layer's local frame. Scored
// lightly on the piece, it shows exactly where to glue the next one.
export function scoreLinesFor(layer, above) {
  if (!above) return [];
  const C = CL();
  // the upper layer's outlines, moved into this layer's local frame
  const t = layer.transform;
  const toLocal = poly => {
    const c = Math.cos(-t.angle), sn = Math.sin(-t.angle);
    return poly.map(([x, y]) => {
      const dx = x - t.ox, dy = y - t.oy;
      return [dx * c - dy * sn, dx * sn + dy * c];
    });
  };
  const c = new C.Clipper();
  for (const r of above.world) {
    for (const ring of [r.outer, ...r.holes]) {
      const loc = toLocal(ring);
      c.AddPath(toPath([...loc, loc[0]]), C.PolyType.ptSubject, false);
    }
  }
  // shrink the clip a hair so lines that coincide with a cut edge are dropped
  const inside = offsetPaths(regionsToPaths(layer.local), -0.4);
  c.AddPaths(inside, C.PolyType.ptClip, true);
  const tree = new C.PolyTree();
  c.Execute(C.ClipType.ctIntersection, tree, C.PolyFillType.pftNonZero, C.PolyFillType.pftEvenOdd);
  return C.Clipper.OpenPathsFromPolyTree(tree).map(fromPath).filter(p => p.length > 1);
}

// ---------------------------------------------------------- nesting help --

// Polygons (mm) → cleaned Clipper paths, for repeated fit tests.
export function toClipper(polys, clean = 0.3) {
  const C = CL();
  return C.Clipper.CleanPolygons(polys.map(p => toPath(ccw(p))), clean * SCALE);
}

// Shrink closed polygons (mm) by d; returns polygons (mm).
export function insetPolys(polys, d) {
  return offsetPaths(polys.map(p => toPath(ccw(p))), -d, 0.2).map(fromPath);
}

// Does the piece (Clipper paths), moved by (dx, dy) mm, lie inside the container?
export function fitsAt(piece, dx, dy, container) {
  const C = CL();
  const ix = Math.round(dx * SCALE), iy = Math.round(dy * SCALE);
  const moved = piece.map(path => path.map(p => ({ X: p.X + ix, Y: p.Y + iy })));
  const c = new C.Clipper();
  c.AddPaths(moved, C.PolyType.ptSubject, true);
  c.AddPaths(container, C.PolyType.ptClip, true);
  const out = new C.Paths();
  c.Execute(C.ClipType.ctDifference, out, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
  return pathsArea(out) < 0.5;
}

// A point inside the piece's material, good for engraving its number.
export function labelPoint(regions, textH) {
  const C = CL();
  const paths = regionsToPaths(regions);
  let inner = offsetPaths(paths, -textH * 0.55, 0.2);
  if (!inner.length) inner = offsetPaths(paths, -textH * 0.3, 0.2);
  const src = inner.length ? inner : paths;
  let best = null, bestA = -1;
  for (const p of src) {
    const a = Math.abs(C.Clipper.Area(p));
    if (a > bestA) { bestA = a; best = p; }
  }
  if (!best || !best.length) return null;
  // take the vertex furthest along the path's longest straight-ish run: the middle point is fine
  const p = best[Math.floor(best.length / 3)];
  return [p.X / SCALE, p.Y / SCALE];
}
