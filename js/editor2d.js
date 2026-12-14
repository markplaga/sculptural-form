// 2D shape editor. Works in the normalized shape frame (shape A fits in about
// [-1, 1]); the base piece and the rest of the stack are drawn for context.
import { splineClosed } from './geometry.js';

export class ShapeEditor {
  constructor(canvas, hooks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.hooks = hooks; // { getState, getSculpt, setPoints(which, pts, commit), setPivot(p, commit) }
    this.editing = 'A';
    this.selected = -1;
    this.drag = null;
    this.view = null;
    this.showStack = true;
    this.lastTap = { t: 0, x: 0, y: 0 };
    canvas.addEventListener('pointerdown', e => this.down(e));
    canvas.addEventListener('pointermove', e => this.move(e));
    canvas.addEventListener('pointerup', e => this.up(e));
    canvas.addEventListener('pointercancel', e => this.up(e));
    new ResizeObserver(() => { this.view = null; this.draw(); }).observe(canvas);
  }

  points() {
    const s = this.hooks.getState();
    return this.editing === 'B' ? s.shapeB : s.shapeA;
  }

  fit() {
    const s = this.hooks.getState();
    const sc = this.hooks.getSculpt();
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const add = ([x, y]) => { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); };
    s.shapeA.forEach(add);
    if (s.morph && s.shapeB) s.shapeB.forEach(add);
    add(s.pivot);
    if (this.showStack && sc) {
      const b = sc.bounds;
      add([b.minX / sc.k, b.minY / sc.k]); add([b.maxX / sc.k, b.maxY / sc.k]);
    }
    const W = this.canvas.clientWidth, H = this.canvas.clientHeight;
    const pad = 40;
    const scale = Math.min((W - 2 * pad) / Math.max(maxX - minX, 0.1), (H - 2 * pad) / Math.max(maxY - minY, 0.1));
    this.view = { scale, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, W, H };
  }

  toScreen([x, y]) {
    const v = this.view;
    return [v.W / 2 + (x - v.cx) * v.scale, v.H / 2 - (y - v.cy) * v.scale];
  }
  toShape(sx, sy) {
    const v = this.view;
    return [v.cx + (sx - v.W / 2) / v.scale, v.cy - (sy - v.H / 2) / v.scale];
  }

  pos(e) {
    const r = this.canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  hit(sx, sy) {
    const s = this.hooks.getState();
    const pts = this.points();
    let best = -1, bd = 18;
    pts.forEach((p, i) => {
      const [px, py] = this.toScreen(p);
      const d = Math.hypot(px - sx, py - sy);
      if (d < bd) { bd = d; best = i; }
    });
    if (best >= 0) return { type: 'point', i: best };
    const [px, py] = this.toScreen(s.pivot);
    if (Math.hypot(px - sx, py - sy) < 20) return { type: 'pivot' };
    return null;
  }

  // nearest spot on the curve: returns { seg, d }
  nearestOnCurve(sx, sy) {
    const { pts, seg } = splineClosed(this.points(), 24);
    let best = null;
    pts.forEach((p, i) => {
      const [px, py] = this.toScreen(p);
      const d = Math.hypot(px - sx, py - sy);
      if (!best || d < best.d) best = { d, seg: seg[i], p };
    });
    return best;
  }

  down(e) {
    if (!this.view) this.fit();
    const [sx, sy] = this.pos(e);
    const now = performance.now();
    const isDouble = now - this.lastTap.t < 320 && Math.hypot(sx - this.lastTap.x, sy - this.lastTap.y) < 22;
    this.lastTap = { t: isDouble ? 0 : now, x: sx, y: sy };
    const h = this.hit(sx, sy);
    if (isDouble) {
      if (h && h.type === 'point') this.deletePoint(h.i);
      else this.insertAt(sx, sy);
      return;
    }
    if (h) {
      this.canvas.setPointerCapture(e.pointerId);
      this.drag = h;
      if (h.type === 'point') this.selected = h.i;
      this.hooks.onSelect && this.hooks.onSelect(this.selected);
      this.draw();
    } else {
      this.selected = -1;
      this.hooks.onSelect && this.hooks.onSelect(-1);
      this.draw();
    }
  }

  move(e) {
    const [sx, sy] = this.pos(e);
    if (!this.drag) {
      const h = this.hit(sx, sy);
      this.canvas.style.cursor = h ? 'grab' : 'crosshair';
      return;
    }
    const p = this.toShape(sx, sy).map(v => Math.round(v * 1000) / 1000);
    if (this.drag.type === 'point') {
      const pts = this.points().map(q => q.slice());
      pts[this.drag.i] = p;
      this.hooks.setPoints(this.editing, pts, false);
    } else {
      this.hooks.setPivot(p, false);
    }
  }

  up() {
    if (!this.drag) return;
    const d = this.drag;
    this.drag = null;
    if (d.type === 'point') this.hooks.setPoints(this.editing, this.points(), true);
    else this.hooks.setPivot(this.hooks.getState().pivot, true);
    this.view = null;
    this.draw();
  }

  insertAt(sx, sy) {
    const near = this.nearestOnCurve(sx, sy);
    if (!near || near.d > 30) return;
    const pts = this.points().map(q => q.slice());
    pts.splice(near.seg + 1, 0, near.p.map(v => Math.round(v * 1000) / 1000));
    this.selected = near.seg + 1;
    this.hooks.setPoints(this.editing, pts, true);
  }

  deletePoint(i = this.selected) {
    const pts = this.points();
    if (i < 0 || pts.length <= 4) return;
    const out = pts.filter((_, j) => j !== i);
    this.selected = -1;
    this.hooks.onSelect && this.hooks.onSelect(-1);
    this.hooks.setPoints(this.editing, out, true);
  }

  draw() {
    const c = this.canvas, g = this.ctx;
    const dpr = window.devicePixelRatio || 1;
    const W = c.clientWidth, H = c.clientHeight;
    if (!W || !H) return;
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
      c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
    }
    if (!this.view || (!this.drag && (this.view.W !== W || this.view.H !== H))) this.fit();
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const s = this.hooks.getState();
    const sc = this.hooks.getSculpt();
    const k = sc ? sc.k : 1;

    // grid every 50 mm
    const stepShape = 50 / k;
    const v = this.view;
    if (stepShape * v.scale > 8) {
      g.strokeStyle = 'rgba(0,0,0,0.06)';
      g.lineWidth = 1;
      const [x0, y1] = this.toShape(0, 0), [x1, y0] = this.toShape(W, H);
      g.beginPath();
      for (let x = Math.floor(x0 / stepShape) * stepShape; x <= x1; x += stepShape) {
        const [sx] = this.toScreen([x, 0]); g.moveTo(sx, 0); g.lineTo(sx, H);
      }
      for (let y = Math.floor(y0 / stepShape) * stepShape; y <= y1; y += stepShape) {
        const [, sy] = this.toScreen([0, y]); g.moveTo(0, sy); g.lineTo(W, sy);
      }
      g.stroke();
    }
    // scale bar
    const bar = 100 / k * v.scale;
    g.fillStyle = '#555'; g.font = '12px system-ui, sans-serif';
    g.fillRect(16, H - 22, bar, 3);
    g.fillText('100 mm', 16, H - 28);

    const path = (poly) => {
      poly.forEach((p, i) => { const [x, y] = this.toScreen(p); i ? g.lineTo(x, y) : g.moveTo(x, y); });
      g.closePath();
    };

    // the rest of the stack, faintly
    if (sc && this.showStack) {
      g.strokeStyle = 'rgba(120,80,60,0.28)';
      g.lineWidth = 1;
      for (const L of sc.layers) {
        if (L.i === 0) continue;
        g.beginPath();
        for (const r of L.world) path(r.outer.map(([x, y]) => [x / k, y / k]));
        g.stroke();
      }
    }

    // base piece material (layer 1) in its world frame
    if (sc && sc.layers[0]) {
      g.beginPath();
      for (const r of sc.layers[0].world) {
        path(r.outer.map(([x, y]) => [x / k, y / k]));
        for (const h of r.holes) path(h.map(([x, y]) => [x / k, y / k]));
      }
      g.fillStyle = 'rgba(192,146,125,0.55)';
      g.fill('evenodd');
    }

    // the other morph shape
    if (s.morph && s.shapeB) {
      const other = this.editing === 'A' ? s.shapeB : s.shapeA;
      g.setLineDash([5, 5]);
      g.strokeStyle = 'rgba(40,90,160,0.6)';
      g.lineWidth = 1.5;
      g.beginPath(); path(splineClosed(other, 16).pts); g.stroke();
      g.setLineDash([]);
    }

    // the edited spline
    const pts = this.points();
    g.strokeStyle = this.editing === 'A' ? '#3a2219' : '#1d4f91';
    g.lineWidth = 2;
    g.beginPath(); path(splineClosed(pts, 24).pts); g.stroke();
    // control polygon
    g.strokeStyle = 'rgba(0,0,0,0.18)';
    g.setLineDash([3, 4]);
    g.lineWidth = 1;
    g.beginPath(); path(pts); g.stroke();
    g.setLineDash([]);
    pts.forEach((p, i) => {
      const [x, y] = this.toScreen(p);
      g.beginPath();
      g.arc(x, y, i === this.selected ? 7 : 5.5, 0, Math.PI * 2);
      g.fillStyle = i === this.selected ? '#e0662f' : '#fff';
      g.fill();
      g.strokeStyle = i === 0 ? '#e0662f' : '#333';
      g.lineWidth = 1.5;
      g.stroke();
    });

    // pivot
    const [px, py] = this.toScreen(s.pivot);
    g.strokeStyle = '#c2185b'; g.lineWidth = 2;
    g.beginPath(); g.arc(px, py, 9, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(px - 14, py); g.lineTo(px + 14, py); g.moveTo(px, py - 14); g.lineTo(px, py + 14); g.stroke();
    g.fillStyle = '#c2185b';
    g.fillText('pivot', px + 12, py - 12);
  }
}
