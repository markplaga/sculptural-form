// Arrange workspace: the pieces seen straight on, as they hang on the wall.
// Drag a piece to move it, drag its round handle to turn it. Every change is
// stored as an offset on top of the generated placement (state.arrange), so
// the stacking sliders keep working and "Back to stack" undoes it all.
import { MATERIALS } from './scene3d.js';
import { bbox } from './geometry.js';

const HANDLE = 64; // px from the piece's turning point to its handle

export class Arranger {
  constructor(canvas, hooks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.hooks = hooks; // { getState, getSculpt, setArrange(obj, commit), onSelect(i) }
    this.selected = -1;
    this.drag = null;
    this.view = null;
    this.paths = [];
    canvas.addEventListener('pointerdown', e => this.down(e));
    canvas.addEventListener('pointermove', e => this.move(e));
    canvas.addEventListener('pointerup', () => this.up());
    canvas.addEventListener('pointercancel', () => this.up());
    new ResizeObserver(() => { this.view = null; this.draw(); }).observe(canvas);
  }

  fit() {
    const sc = this.hooks.getSculpt();
    const W = this.canvas.clientWidth, H = this.canvas.clientHeight;
    if (!sc || !W || !H) return;
    const b = sc.bounds;
    const pad = 60;
    const scale = Math.min((W - 2 * pad) / Math.max(b.w, 1), (H - 2 * pad) / Math.max(b.h, 1));
    this.view = { scale, cx: (b.minX + b.maxX) / 2, cy: (b.minY + b.maxY) / 2, W, H };
  }

  toScreen(x, y) {
    const v = this.view;
    return [v.W / 2 + (x - v.cx) * v.scale, v.H / 2 - (y - v.cy) * v.scale];
  }

  pos(e) {
    const r = this.canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  layer(i) {
    const sc = this.hooks.getSculpt();
    return sc ? sc.layers.find(L => L.i === i) : null;
  }

  handlePos(L) {
    const [x, y] = this.toScreen(L.transform.ox, L.transform.oy);
    const a = L.transform.angle;
    return [x + Math.cos(a) * HANDLE, y - Math.sin(a) * HANDLE];
  }

  current(i) {
    const a = this.hooks.getState().arrange || {};
    return (a[i] || [0, 0, 0]).slice();
  }

  write(i, val, commit) {
    const s = this.hooks.getState();
    const arrange = { ...(s.arrange || {}) };
    if (val.every(v => Math.abs(v) < 1e-9)) delete arrange[i]; else arrange[i] = val.map(v => Math.round(v * 100) / 100);
    this.hooks.setArrange(arrange, commit);
  }

  select(i) {
    this.selected = i;
    this.hooks.onSelect && this.hooks.onSelect(i);
    this.draw();
  }

  down(e) {
    if (!this.view) this.fit();
    const [sx, sy] = this.pos(e);
    const g = this.ctx;
    const dpr = window.devicePixelRatio || 1;
    // the selected piece's handle first
    const L = this.selected >= 0 ? this.layer(this.selected) : null;
    if (L) {
      const [hx, hy] = this.handlePos(L);
      if (Math.hypot(hx - sx, hy - sy) < 16) {
        const [cx, cy] = this.toScreen(L.transform.ox, L.transform.oy);
        this.drag = { type: 'turn', i: L.i, start: this.current(L.i), a0: Math.atan2(-(sy - cy), sx - cx), cx, cy };
        this.canvas.setPointerCapture(e.pointerId);
        return;
      }
    }
    // topmost piece under the pointer
    g.setTransform(1, 0, 0, 1, 0, 0);
    for (let k = this.paths.length - 1; k >= 0; k--) {
      const { i, path } = this.paths[k];
      if (g.isPointInPath(path, sx * dpr, sy * dpr, 'evenodd') || g.isPointInStroke(path, sx * dpr, sy * dpr)) {
        this.select(i);
        this.drag = { type: 'move', i, start: this.current(i), sx, sy };
        this.canvas.setPointerCapture(e.pointerId);
        return;
      }
    }
    this.select(-1);
  }

  move(e) {
    const [sx, sy] = this.pos(e);
    const d = this.drag;
    if (!d) {
      const L = this.selected >= 0 ? this.layer(this.selected) : null;
      let cursor = 'default';
      if (L) { const [hx, hy] = this.handlePos(L); if (Math.hypot(hx - sx, hy - sy) < 16) cursor = 'grab'; }
      this.canvas.style.cursor = cursor;
      return;
    }
    const v = this.view;
    if (d.type === 'move') {
      const val = d.start.slice();
      val[0] += (sx - d.sx) / v.scale;
      val[1] -= (sy - d.sy) / v.scale;
      this.write(d.i, val, false);
    } else {
      const a = Math.atan2(-(sy - d.cy), sx - d.cx);
      let deg = ((a - d.a0) * 180) / Math.PI;
      if (e.shiftKey) deg = Math.round((d.start[2] + deg) / 15) * 15 - d.start[2];
      const val = d.start.slice();
      val[2] += deg;
      this.write(d.i, val, false);
    }
  }

  up() {
    if (!this.drag) return;
    const i = this.drag.i;
    this.drag = null;
    this.write(i, this.current(i), true);
  }

  nudge(dx, dy, da) {
    if (this.selected < 0) return;
    const val = this.current(this.selected);
    val[0] += dx; val[1] += dy; val[2] += da;
    this.write(this.selected, val, true);
  }

  resetSelected() {
    if (this.selected < 0) return;
    this.write(this.selected, [0, 0, 0], true);
  }

  // Lay the pieces out side by side, unturned, in stacking order.
  spreadOut() {
    const s = this.hooks.getState(), sc = this.hooks.getSculpt();
    if (!sc) return;
    const items = [...sc.layers].sort((a, b) => a.zIndex - b.zIndex).map(L => {
      const b = bbox(L.local.map(r => r.outer));
      return { L, b };
    });
    const gap = Math.max(10, s.band * 2);
    const totalArea = items.reduce((a, { b }) => a + (b.w + gap) * (b.h + gap), 0);
    const rowW = Math.max(Math.sqrt(totalArea) * 1.5, ...items.map(({ b }) => b.w));
    const arrange = {};
    let x = 0, y = 0, rowH = 0;
    for (const { L, b } of items) {
      if (x > 0 && x + b.w > rowW) { x = 0; y -= rowH + gap; rowH = 0; }
      // where the piece's turning point must go so its box starts at (x, y)
      const tx = x - b.minX, ty = y - b.maxY;
      const [dx0, dy0, da0] = (s.arrange || {})[L.i] || [0, 0, 0];
      const genAngle = L.transform.angle - (da0 * Math.PI) / 180;
      const genOx = L.transform.ox - dx0, genOy = L.transform.oy - dy0;
      arrange[L.i] = [tx - genOx, ty - genOy, (-genAngle * 180) / Math.PI].map(v => Math.round(v * 100) / 100);
      x += b.w + gap;
      rowH = Math.max(rowH, b.h);
    }
    this.view = null;
    this.hooks.setArrange(arrange, true);
  }

  draw() {
    const c = this.canvas, g = this.ctx;
    const dpr = window.devicePixelRatio || 1;
    const W = c.clientWidth, H = c.clientHeight;
    if (!W || !H) return;
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
      c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
    }
    const s = this.hooks.getState(), sc = this.hooks.getSculpt();
    if (!sc) return;
    if (!this.view || (!this.drag && (this.view.W !== W || this.view.H !== H))) this.fit();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = s.wallColor;
    g.fillRect(0, 0, c.width, c.height);

    const spec = MATERIALS[s.material] || MATERIALS.birch;
    const n = sc.layers.length;
    const ordered = [...sc.layers].sort((a, b) => a.zIndex - b.zIndex);
    this.paths = [];
    for (const L of ordered) {
      const p = new Path2D();
      for (const r of L.world) {
        for (const ring of [r.outer, ...r.holes]) {
          ring.forEach(([x, y], k) => {
            const [px, py] = this.toScreen(x, y);
            k ? p.lineTo(px * dpr, py * dpr) : p.moveTo(px * dpr, py * dpr);
          });
          p.closePath();
        }
      }
      this.paths.push({ i: L.i, path: p });
      g.save();
      g.translate(3 * dpr, 4 * dpr);
      g.fillStyle = 'rgba(0,0,0,0.2)';
      g.fill(p, 'evenodd');
      g.restore();
      const t = n > 1 ? L.i / (n - 1) : 0;
      let face = spec.face || s.colorA;
      if (spec.gradient) face = mix(s.colorA, s.colorB, t);
      if (spec.useA) face = s.colorA;
      if (spec.kind === 'alternate') face = L.i % 2 ? s.colorA : MATERIALS.birch.face;
      g.globalAlpha = spec.kind === 'acrylic' ? 0.65 : 1;
      g.fillStyle = face;
      g.fill(p, 'evenodd');
      g.globalAlpha = 1;
      g.lineWidth = (L.i === this.selected ? 2.5 : 1) * dpr;
      g.strokeStyle = L.i === this.selected ? '#e0662f' : (spec.edge || 'rgba(0,0,0,0.45)');
      g.stroke(p);
    }

    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    // stack numbers on each piece
    g.font = '600 12px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const L of ordered) {
      const lp = L.labelAt;
      if (!lp) continue;
      const [x, y] = this.toScreen(lp[0], lp[1]);
      g.fillStyle = 'rgba(255,255,255,0.85)';
      g.beginPath(); g.arc(x, y, 9, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#222';
      g.fillText(String(L.zIndex + 1), x, y + 0.5);
    }

    const L = this.selected >= 0 ? this.layer(this.selected) : null;
    if (L) {
      const [cx, cy] = this.toScreen(L.transform.ox, L.transform.oy);
      const [hx, hy] = this.handlePos(L);
      g.strokeStyle = '#e0662f'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(hx, hy); g.stroke();
      g.beginPath(); g.arc(cx, cy, 4, 0, Math.PI * 2); g.fillStyle = '#e0662f'; g.fill();
      g.beginPath(); g.arc(hx, hy, 9, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill(); g.stroke();
    }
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
