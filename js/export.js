// Cut sheets: lay out every piece on stock sheets and export SVG / DXF for a
// laser or CNC router. Also STL of the assembled sculpture.
import { bbox, scoreLinesFor, labelPoint, toClipper, insetPolys, fitsAt } from './geometry.js';

function rot(poly, a) {
  const c = Math.cos(a), s = Math.sin(a);
  return poly.map(([x, y]) => [x * c - y * s, x * s + y * c]);
}
function move(poly, dx, dy) { return poly.map(([x, y]) => [x + dx, y + dy]); }

// Rotation that gives the piece the smallest bounding box (landscape).
function bestAngle(points) {
  const sub = points.filter((_, i) => i % 3 === 0);
  let best = 0, bestA = Infinity;
  for (let d = 0; d < 180; d += 2) {
    const b = bbox([rot(sub, (d * Math.PI) / 180)]);
    const a = b.w * b.h + 1e-3 * b.h; // tie-break toward wide and short
    if (a < bestA) { bestA = a; best = d; }
  }
  let ang = (best * Math.PI) / 180;
  const b = bbox([rot(sub, ang)]);
  if (b.h > b.w) ang += Math.PI / 2;
  return ang;
}

// Turn a piece into its cutting frame: rotated to its tightest box, moved to
// the origin. A piece is { regions, cuts, score, labels: [{ p, text }] }.
function finishPiece(piece, a) {
  const r = pts => rot(pts, a);
  let p = mapPiece(piece, r);
  const b = bbox(p.regions.map(g => g.outer));
  p = mapPiece(p, pts => move(pts, -b.minX, -b.minY));
  return { ...p, w: b.w, h: b.h };
}

const ringsOf = regions => regions.flatMap(r => [...r.holes, r.outer]);

// Prepare every piece in its own frame with score lines and label spots.
export function preparePieces(sculpt, opts) {
  const { layers, order } = sculpt;
  const textH = Math.max(2, Math.min(6, opts.band * 0.55 || 6));
  const scoreFor = zi => {
    const L = layers[order[zi]];
    const above = zi + 1 < order.length ? layers[order[zi + 1]] : null;
    return opts.scoreLines ? scoreLinesFor(L, above) : [];
  };
  const labelFor = zi => {
    if (!opts.numbers) return [];
    const p = labelPoint(layers[order[zi]].local, textH);
    return p ? [{ p, text: String(zi + 1) }] : [];
  };
  if (sculpt.segment) {
    // every ring shares the blank's frame: cut them together, as one blank
    const blank = { regions: [], cuts: sculpt.segment.cutLines, score: [], labels: [], textH, blank: true };
    for (let zi = 0; zi < order.length; zi++) {
      blank.regions.push(...layers[order[zi]].local);
      blank.score.push(...scoreFor(zi));
      blank.labels.push(...labelFor(zi));
    }
    return [finishPiece(blank, bestAngle(sculpt.segment.cutLines[0]))];
  }
  const pieces = [];
  for (let zi = 0; zi < order.length; zi++) {
    const L = layers[order[zi]];
    const piece = { layer: L.i, regions: L.local, cuts: ringsOf(L.local), score: scoreFor(zi), labels: labelFor(zi), textH };
    pieces.push(finishPiece(piece, bestAngle(L.local.flatMap(r => r.outer))));
  }
  return pieces;
}

// Every geometric part of a piece, mapped through f.
export function mapPiece(p, f) {
  return {
    ...p,
    regions: p.regions.map(r => ({ outer: f(r.outer), holes: r.holes.map(f) })),
    cuts: p.cuts.map(f),
    score: p.score.map(f),
    labels: p.labels.map(l => ({ ...l, p: f([l.p])[0] })),
  };
}

function placed(p, x, y) { return mapPiece(p, pts => move(pts, x, y)); }

function rot180(p) { return mapPiece(p, pts => pts.map(([x, y]) => [p.w - x, p.h - y])); }

// --- nesting: cut smaller rings out of the holes of larger ones ----------
//
// Pieces are taken largest first. Each one is tried inside the free holes of
// pieces already placed (smallest hole first); the first spot where it fits,
// with `spacing` clearance, is used. Each hole takes one piece, and that
// piece's own hole becomes available in turn, like nesting dolls. A piece
// that fits nowhere starts a new group ("blank").
function nestPieces(pieces, spacing) {
  const order = pieces.map((_, i) => i).sort((a, b) => pieces[b].w * pieces[b].h - pieces[a].w * pieces[a].h);
  const groups = [], containers = [];
  const addContainers = (part, group) => {
    if (part.blank) return; // a segmented blank's holes are already filled by its own rings
    for (const r of part.regions) for (const h of r.holes) {
      for (const poly of insetPolys([h], spacing)) {
        const b = bbox([poly]);
        if (b.w < 1 || b.h < 1) continue;
        containers.push({ group, paths: toClipper([poly]), ...b, used: false });
      }
    }
  };
  for (const idx of order) {
    const p = pieces[idx];
    let done = false;
    const cands = containers.filter(c => !c.used && c.w * c.h >= p.w * p.h)
      .sort((a, b) => a.w * a.h - b.w * b.h);
    for (const c of cands) {
      for (const variant of [p, rot180(p)]) {
        if (c.w < variant.w || c.h < variant.h) continue;
        const pc = toClipper(variant.regions.map(r => r.outer));
        const pos = searchFit(pc, variant, c);
        if (pos) {
          const part = placed(variant, pos[0], pos[1]);
          c.group.parts.push(part);
          c.used = true;
          addContainers(part, c.group);
          done = true;
          break;
        }
      }
      if (done) break;
    }
    if (!done) {
      const g = { w: p.w, h: p.h, parts: [placed(p, 0, 0)] };
      groups.push(g);
      addContainers(g.parts[0], g);
    }
  }
  return groups;
}

function searchFit(pc, p, c) {
  const sx = c.w - p.w, sy = c.h - p.h;
  const n = 8, cands = [];
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
    cands.push([c.minX + (sx * i) / n, c.minY + (sy * j) / n, Math.abs(i - n / 2) + Math.abs(j - n / 2)]);
  }
  cands.sort((a, b) => a[2] - b[2]);
  for (const [x, y] of cands) if (fitsAt(pc, x, y, c.paths)) return [x, y];
  return null;
}

function rotGroup90(g) {
  const f = pts => pts.map(([x, y]) => [g.h - y, x]);
  return { w: g.h, h: g.w, parts: g.parts.map(p => mapPiece(p, f)) };
}

// Nest, then shelf-pack the groups onto sheets. Returns { sheets, oversize, groups }.
export function layoutSheets(pieces, sheet) {
  const W = sheet.w, H = sheet.h, m = sheet.margin, g = sheet.spacing;
  const usableW = W - 2 * m, usableH = H - 2 * m;
  const groups = sheet.nest === false
    ? pieces.map(p => ({ w: p.w, h: p.h, parts: [p] }))
    : nestPieces(pieces, g);
  const fits = [], oversize = [];
  for (const gr of groups) {
    if (gr.w <= usableW && gr.h <= usableH) fits.push(gr);
    else if (gr.h <= usableW && gr.w <= usableH) fits.push(rotGroup90(gr));
    else oversize.push(gr);
  }
  fits.sort((a, b) => b.h - a.h);
  const sheets = [];
  let cur = null, x = 0, y = 0, shelfH = 0;
  const newSheet = () => { cur = { w: W, h: H, items: [] }; sheets.push(cur); x = 0; y = 0; shelfH = 0; };
  for (const gr of fits) {
    if (!cur) newSheet();
    if (x > 0 && x + gr.w > usableW) { x = 0; y += shelfH + g; shelfH = 0; }
    if (y + gr.h > usableH) newSheet();
    for (const p of gr.parts) cur.items.push(placed(p, m + x, m + y));
    x += gr.w + g;
    shelfH = Math.max(shelfH, gr.h);
  }
  // anything too big gets its own sheet, sized to fit, flagged
  for (const gr of oversize) {
    sheets.push({ w: gr.w + 2 * m, h: gr.h + 2 * m, oversize: true, items: gr.parts.map(p => placed(p, m, m)) });
  }
  return { sheets, oversize: oversize.length, groups: groups.length };
}

// ------------------------------------------------------------------- SVG --

const f2 = v => (Math.round(v * 100) / 100).toString();
const escapeXml = t => String(t).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

function sheetSvgBody(sh, ox, oy, totalH, showSheet) {
  // y is flipped so the cut matches what you see in the editor
  const H = sh.h;
  const flipY = y => totalH - (y + oy);
  const P = (poly, close = true) =>
    'M' + poly.map(([x, y]) => `${f2(x + ox)},${f2(flipY(y))}`).join('L') + (close ? 'Z' : '');
  let s = '';
  if (showSheet) s += `<rect x="${f2(ox)}" y="${f2(flipY(H))}" width="${f2(sh.w)}" height="${f2(H)}" fill="none" stroke="#00a000" stroke-width="0.3" stroke-dasharray="4 3"/>\n`;
  let cuts = '', scores = '', labels = '';
  for (const it of sh.items) {
    // cut lines are ordered inside first (holes before outlines)
    for (const c of it.cuts) cuts += P(c);
    for (const l of it.score) scores += P(l, false);
    for (const l of it.labels) {
      labels += `<text x="${f2(l.p[0] + ox)}" y="${f2(flipY(l.p[1]))}" font-family="Arial, Helvetica, sans-serif" font-size="${f2(it.textH)}" text-anchor="middle" dominant-baseline="middle" fill="#000">${escapeXml(l.text)}</text>\n`;
    }
  }
  if (scores) s += `<g id="score" fill="none" stroke="#0000ff" stroke-width="0.1"><path d="${scores}"/></g>\n`;
  if (labels) s += `<g id="engrave">\n${labels}</g>\n`;
  if (cuts) s += `<g id="cut" fill="none" stroke="#ff0000" stroke-width="0.1"><path d="${cuts}" fill-rule="evenodd"/></g>\n`;
  return s;
}

export function sheetsToSvg(sheets, { showSheet = true } = {}) {
  const gap = 20;
  const totalW = sheets.reduce((a, s) => a + s.w, 0) + gap * Math.max(0, sheets.length - 1);
  const totalH = Math.max(...sheets.map(s => s.h), 1);
  let body = '', ox = 0;
  for (const sh of sheets) { body += sheetSvgBody(sh, ox, 0, totalH, showSheet); ox += sh.w + gap; }
  return svgDoc(totalW, totalH, body);
}

export function sheetToSvg(sh, opts = {}) {
  return svgDoc(sh.w, sh.h, sheetSvgBody(sh, 0, 0, sh.h, opts.showSheet !== false));
}

function svgDoc(w, h, body) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- Sculptural Form cut sheet. Units: mm. Red = cut, blue = score (glue guide), black = engrave (stack number), green dashed = stock sheet. -->
<svg xmlns="http://www.w3.org/2000/svg" width="${f2(w)}mm" height="${f2(h)}mm" viewBox="0 0 ${f2(w)} ${f2(h)}">
${body}</svg>
`;
}

// ------------------------------------------------------------------- DXF --

export function sheetsToDxf(sheets) {
  const gap = 20;
  const out = [];
  const add = (...a) => out.push(...a);
  add('0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC');
  add('0', 'SECTION', '2', 'TABLES', '0', 'TABLE', '2', 'LAYER', '70', '4');
  for (const [name, color] of [['CUT', 1], ['SCORE', 5], ['ENGRAVE', 7], ['SHEET', 3]]) {
    add('0', 'LAYER', '2', name, '70', '0', '62', String(color), '6', 'CONTINUOUS');
  }
  add('0', 'ENDTAB', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES');
  const poly = (pts, layer, closed) => {
    add('0', 'POLYLINE', '8', layer, '66', '1', '70', closed ? '1' : '0', '10', '0', '20', '0', '30', '0');
    for (const [x, y] of pts) add('0', 'VERTEX', '8', layer, '10', f2(x), '20', f2(y), '30', '0');
    add('0', 'SEQEND', '8', layer);
  };
  let ox = 0;
  for (const sh of sheets) {
    poly([[ox, 0], [ox + sh.w, 0], [ox + sh.w, sh.h], [ox, sh.h]], 'SHEET', true);
    for (const it of sh.items) {
      for (const c of it.cuts) poly(move(c, ox, 0), 'CUT', true);
      for (const l of it.score) poly(move(l, ox, 0), 'SCORE', false);
      for (const l of it.labels) {
        add('0', 'TEXT', '8', 'ENGRAVE', '10', f2(l.p[0] + ox), '20', f2(l.p[1]), '30', '0',
          '40', f2(it.textH), '1', String(l.text), '72', '1', '73', '2',
          '11', f2(l.p[0] + ox), '21', f2(l.p[1]), '31', '0');
      }
    }
    ox += sh.w + gap;
  }
  add('0', 'ENDSEC', '0', 'EOF');
  return out.join('\n') + '\n';
}

// ------------------------------------------------------------------- STL --

// Binary STL of every mesh under `root` (world coordinates, mm).
export function meshesToStl(THREE, root) {
  const tris = [];
  root.updateMatrixWorld(true);
  root.traverse(o => {
    if (!o.isMesh || !o.userData.exportable || !o.visible) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
    const pos = g.getAttribute('position');
    const v = new THREE.Vector3();
    const flip = o.matrixWorld.determinant() < 0;
    for (let i = 0; i < pos.count; i += 3) {
      const tri = [];
      for (let k = 0; k < 3; k++) {
        v.fromBufferAttribute(pos, i + k).applyMatrix4(o.matrixWorld);
        tri.push([v.x, v.y, v.z]);
      }
      if (flip) tri.reverse();
      tris.push(tri);
    }
  });
  const buf = new ArrayBuffer(84 + tris.length * 50);
  const dv = new DataView(buf);
  const header = 'Sculptural Form STL (mm)';
  for (let i = 0; i < header.length; i++) dv.setUint8(i, header.charCodeAt(i));
  dv.setUint32(80, tris.length, true);
  let o = 84;
  for (const [a, b, c] of tris) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const l = Math.hypot(...n) || 1;
    n = n.map(x => x / l);
    for (const x of [...n, ...a, ...b, ...c]) { dv.setFloat32(o, x, true); o += 4; }
    dv.setUint16(o, 0, true); o += 2;
  }
  return buf;
}

// Inside the Claude artifact viewer pages cannot download directly; they ask
// the viewer through the `downloads` capability. Anywhere else (a local
// server, GitHub Pages) a normal browser download is used.
const inClaude = typeof window !== 'undefined' && window.claude && typeof window.claude.use === 'function';
let capPromise = null;
function downloadsCap() {
  if (!capPromise) capPromise = inClaude ? Promise.resolve(window.claude.use('downloads')).catch(() => null) : Promise.resolve(null);
  return capPromise;
}
if (inClaude) downloadsCap();

// Resolves when saved; rejects with { code, message } otherwise.
export async function download(name, data, type) {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  if (inClaude) {
    const cap = await downloadsCap();
    if (!cap) throw { code: 'unavailable', message: 'Saving files is not available in this view.' };
    return cap.save({ filename: name, data: blob });
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
