// A walk-through 3D gallery of saved designs. Wall pieces hang around the
// room, each with its own spotlight and placard; pieces on stands sit on
// plinths down the middle, so you can walk all the way around them.
// Units are mm, as everywhere else.
import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { buildSculpture } from './geometry.js';
import { sculptureGroup, woodTexture, plasterTexture, MATERIALS } from './scene3d.js';
import { defaults, sanitize, INCH } from './settings.js';
import { PRESETS } from './presets.js';
import { drawThumb } from './variations.js';

// ------------------------------------------------------------- storage --

const KEY = 'sculptural-form:gallery:v1';
const WALL_KEY = 'sculptural-form:gallery-wall';
export const WALL_COLOURS = [
  ['#efece6', 'Gallery white'],
  ['#cfc8bd', 'Warm grey'],
  ['#8fa9a8', 'Sage'],
  ['#2f4a5f', 'Deep blue'],
  ['#3b3c3f', 'Charcoal'],
];

const uid = () => Math.random().toString(36).slice(2, 10);

function example(name, place, over) {
  const s = Object.assign(defaults(), over);
  if (over.presetA) {
    s.shapeA = PRESETS[over.presetA].points.map(p => p.slice());
    s.pivot = PRESETS[over.presetA].pivot.slice();
  }
  s.name = name;
  return { id: uid(), name, place, added: Date.now(), example: true, state: s };
}

export function examples() {
  return [
    example('Paisley rings', 'wall', {}),
    example('Mahogany pair', 'wall', { material: 'mahogany', mirror: true, rotation: -80, layers: 8 }),
    example('Clear teardrop', 'stand', { presetA: 'teardrop', material: 'clear', rotation: 140, layers: 9 }),
    example('Leaf turning', 'wall', { presetA: 'leaf', material: 'walnut', rotation: -150, layers: 10 }),
    example('Flame', 'stand', { presetA: 'flame', material: 'gradientAcrylic', rotation: -120, layers: 10, colorA: '#ff7a3d', colorB: '#c2185b' }),
    example('Comma swirl', 'wall', { presetA: 'comma', mode: 'scale', material: 'painted', layers: 14, rotation: 300, scaleEnd: 0.45, band: 0.3 * INCH, colorA: '#f2c14e', colorB: '#2a6f97' }),
  ];
}

export function loadGallery() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw == null) { const ex = examples(); saveGallery(ex); return ex; }
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter(it => it && typeof it === 'object' && it.state && typeof it.state === 'object').map(it => ({
      id: String(it.id || uid()),
      name: String(it.name || it.state.name || 'Untitled form').slice(0, 80),
      place: it.place === 'stand' ? 'stand' : 'wall',
      added: Number(it.added) || 0,
      example: !!it.example,
      state: sanitize(it.state),
    }));
  } catch { return []; }
}

export function saveGallery(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch { return false; }
}

// Add a copy of a design. Returns { item, count } or null if it could not be stored.
export function addToGallery(state, place = 'wall') {
  const list = loadGallery();
  const s = JSON.parse(JSON.stringify(state));
  const item = { id: uid(), name: (s.name || 'Untitled form').slice(0, 80), place, added: Date.now(), state: s };
  list.push(item);
  return saveGallery(list) ? { item, count: list.length } : null;
}

// ------------------------------------------------------------ textures --

function floorTexture() {
  const n = 1024, rows = 8, ph = n / rows;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d');
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let r = 0; r < rows; r++) {
    let x = -rnd() * n * 0.5;
    while (x < n) {
      const len = n * (0.35 + rnd() * 0.5);
      const l = 62 + rnd() * 8, sat = 28 + rnd() * 10;
      g.fillStyle = `hsl(33 ${sat}% ${l}%)`;
      g.fillRect(x, r * ph, len, ph);
      // grain
      for (let k = 0; k < 14; k++) {
        const y0 = r * ph + rnd() * ph, a = 0.05 + rnd() * 0.08;
        g.strokeStyle = `rgba(90,60,30,${a})`;
        g.lineWidth = 0.6 + rnd() * 1.6;
        g.beginPath();
        for (let xx = x; xx <= x + len; xx += 16) {
          const y = y0 + Math.sin(xx * 0.01 + k) * 2.5;
          xx === x ? g.moveTo(xx, y) : g.lineTo(xx, y);
        }
        g.stroke();
      }
      g.fillStyle = 'rgba(60,40,20,0.35)';
      g.fillRect(x, r * ph, 2, ph);
      x += len;
    }
    g.fillStyle = 'rgba(60,40,20,0.3)';
    g.fillRect(0, r * ph, n, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function placardTexture(lines) {
  const W = 640, H = 320;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#fbfaf7';
  g.fillRect(0, 0, W, H);
  const fit = (text, font, max) => {
    g.font = font;
    let t = String(text);
    while (t.length > 1 && g.measureText(t).width > max) t = t.slice(0, -2) + '…';
    return t;
  };
  g.fillStyle = '#1f1d1a';
  g.fillText(fit(lines[0], '600 52px system-ui, sans-serif', W - 64), 32, 86);
  g.fillStyle = '#5c574f';
  lines.slice(1).forEach((l, i) => g.fillText(fit(l, '34px system-ui, sans-serif', W - 64), 32, 150 + i * 50));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ----------------------------------------------------------------- view --

const EYE = 1600;           // eye height
const ROOM_H = 3600;
const SHADOW_LIGHTS = 3;    // only the nearest pieces cast shadows
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrapAngle = a => Math.atan2(Math.sin(a), Math.cos(a));
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export class Gallery {
  constructor(el, hooks = {}) {
    this.el = el;
    this.hooks = hooks;
    this.viewEl = el.querySelector('.g-view');
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.2;
    r.outputColorSpace = THREE.SRGBColorSpace;
    this.viewEl.appendChild(r.domElement);
    this.canvas = r.domElement;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#202020');
    this.camera = new THREE.PerspectiveCamera(58, 1, 20, 80000);
    this.camera.rotation.order = 'YXZ';
    this.orbit = new OrbitControls(this.camera, this.canvas);
    this.orbit.enabled = false;
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.08;
    this.orbit.enablePan = false;

    this.woodTex = woodTexture();
    this.plasterTex = plasterTexture();
    this.floorTex = floorTexture();
    let wall = '#efece6';
    try { wall = localStorage.getItem(WALL_KEY) || wall; } catch { /* ignore */ }
    if (!WALL_COLOURS.some(([c]) => c === wall)) wall = '#efece6';
    this.wallColour = wall;
    this.wallMat = new THREE.MeshStandardMaterial({ color: wall, roughness: 0.95, bumpMap: this.plasterTex, bumpScale: 0.8 });
    this.trimMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(wall).multiplyScalar(0.82), roughness: 0.7 });

    this.room = new THREE.Group();
    this.scene.add(this.room);
    this.scene.add(new THREE.HemisphereLight('#fffdf8', '#d8cdbd', 1.7));

    this.yaw = 0; this.pitch = 0;
    this.pos = new THREE.Vector3(0, EYE, 0);
    this.keys = new Set();
    this.stick = { x: 0, y: 0 };
    this.pieces = [];
    this.anim = null;
    this.orbitP = null;
    this.tour = false;
    this.tourNext = 0;
    this.cur = -1;
    this.zoom = 1;
    this.dirty = true;
    this.open = false;
    this.lastT = 0;

    new ResizeObserver(() => this.resize()).observe(this.viewEl);
    this.bindInput();
  }

  // ------------------------------------------------------------- room --

  clearRoom() {
    this.room.traverse(o => {
      if (o.isMesh) {
        o.geometry.dispose();
        for (const m of [].concat(o.material)) {
          if (m.map && m.map !== this.woodTex && m.map !== this.plasterTex && m.map !== this.floorTex) m.map.dispose();
          if (m !== this.wallMat && m !== this.trimMat) m.dispose();
        }
      }
      if (o.isLight && o.shadow && o.shadow.map) o.shadow.map.dispose();
    });
    this.room.clear();
    this.pieces = [];
  }

  setItems(items) {
    this.items = items;
    this.clearRoom();
    const built = [];
    items.forEach((item, idx) => {
      try {
        const s = item.state;
        const sculpt = buildSculpture(s);
        if (!sculpt.layers.length) return;
        const { group, bounds } = sculptureGroup(this.woodTex, sculpt, s);
        built.push({
          idx, item, s, sculpt, group, bounds,
          w: bounds.maxX - bounds.minX, h: bounds.maxY - bounds.minY,
          depth: bounds.depth,
          stand: item.place === 'stand',
        });
      } catch (e) { console.warn('gallery: could not build', item.name, e); }
    });
    this.layout(built);
    this.pieces = built;
    this.cur = -1;
    this.assignShadows(true);
    this.dirty = true;
  }

  layout(pieces) {
    const wallP = pieces.filter(p => !p.stand), standP = pieces.filter(p => p.stand);
    const slot = p => Math.max(p.w + 1100, 1700);
    const sslot = p => Math.max(p.w + 1900, 3000);
    const standLen = standP.reduce((a, p) => a + sslot(p), 0);
    const M = 900;
    let W = Math.max(8000, standLen + 3200), D = Math.max(7000, W * 0.7);
    const frames = (W, D) => [
      { th: 0, half: D / 2, len: W - 2 * M },
      { th: -Math.PI / 2, half: W / 2, len: D - 2 * M },
      { th: Math.PI, half: D / 2, len: W - 2 * M },
      { th: Math.PI / 2, half: W / 2, len: D - 2 * M },
    ];
    const fill = (W, D) => {
      const walls = frames(W, D).map(f => ({ ...f, items: [], used: 0 }));
      let wi = 0;
      for (const p of wallP) {
        const sl = slot(p);
        while (wi < 4 && walls[wi].used + sl > walls[wi].len) wi++;
        if (wi >= 4) return null;
        walls[wi].items.push(p);
        walls[wi].used += sl;
      }
      return walls;
    };
    let walls;
    while (!(walls = fill(W, D))) { W += 1500; D = Math.max(D, W * 0.7); }
    this.W = W; this.D = D;
    this.buildShell(W, D, walls);

    let order = 0;
    for (const wall of walls) {
      const along = new THREE.Vector3(Math.cos(wall.th), 0, -Math.sin(wall.th));
      const normal = new THREE.Vector3(Math.sin(wall.th), 0, Math.cos(wall.th));
      const c = normal.clone().multiplyScalar(-wall.half);
      let t = -wall.used / 2;
      for (const p of wall.items) {
        const sl = slot(p);
        const tc = t + sl / 2;
        t += sl;
        const hy = clamp(Math.max(1500, p.h / 2 + 700), 0, ROOM_H - 350 - p.h / 2);
        const at = c.clone().addScaledVector(along, tc).setY(hy);
        p.normal = normal; p.th = wall.th;
        p.center = at.clone().addScaledVector(normal, (p.depth || 30) / 2);
        p.order = order++;
        const holder = new THREE.Group();
        holder.position.copy(at);
        holder.rotation.y = wall.th;
        const cx = (p.bounds.minX + p.bounds.maxX) / 2, cy = (p.bounds.minY + p.bounds.maxY) / 2;
        p.group.position.set(-cx, -cy, 0);
        holder.add(p.group);
        const plac = this.placard(p);
        plac.position.set(p.w / 2 + 300, 1300 - hy, 4);
        holder.add(plac);
        holder.traverse(o => { o.userData.piece = p; });
        this.room.add(holder);
        p.holder = holder;
        // a spotlight on the ceiling track in front of the piece
        const lp = at.clone().addScaledVector(normal, 1500).setY(ROOM_H - 160);
        this.addSpot(p, lp, at, Math.max(p.w, p.h));
      }
    }

    // stands down the middle, turned a little so they invite walking round
    const sTotal = standP.reduce((a, p) => a + sslot(p), 0);
    let x = -sTotal / 2;
    standP.forEach((p, i) => {
      const sl = sslot(p);
      const px = x + sl / 2;
      x += sl;
      const th = i % 2 ? -0.38 : 0.38;
      const pw = clamp(p.w * 0.55, 320, 700), ph = 820, pd = 380;
      const cyAbs = ph + 200 + p.h / 2;
      const holder = new THREE.Group();
      holder.position.set(px, 0, 0);
      holder.rotation.y = th;
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, pd), new THREE.MeshStandardMaterial({ color: '#f3f1ec', roughness: 0.85 }));
      plinth.position.y = ph / 2;
      plinth.castShadow = true; plinth.receiveShadow = true;
      holder.add(plinth);
      const span = Math.max(4, (p.depth || 30) - (p.s.standoff || 0));
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, cyAbs - ph, 12), new THREE.MeshStandardMaterial({ color: '#2b2b2b', metalness: 0.7, roughness: 0.35 }));
      rod.position.set(0, ph + (cyAbs - ph) / 2, -span / 2 - 7);
      rod.castShadow = true;
      holder.add(rod);
      const cx = (p.bounds.minX + p.bounds.maxX) / 2, cy = (p.bounds.minY + p.bounds.maxY) / 2;
      p.group.position.set(-cx, cyAbs - cy, -(p.s.standoff || 0) - span / 2);
      holder.add(p.group);
      const plac = this.placard(p);
      plac.scale.setScalar(0.9);
      plac.position.set(0, ph - 150, pd / 2 + 1);
      holder.add(plac);
      holder.traverse(o => { o.userData.piece = p; });
      this.room.add(holder);
      p.holder = holder;
      p.th = th;
      p.normal = new THREE.Vector3(Math.sin(th), 0, Math.cos(th));
      p.center = new THREE.Vector3(px, cyAbs, 0);
      p.radius = Math.max(pw, pd, p.w * 0.9) / 2 + 380;
      p.order = order++;
      const front = p.normal.clone();
      const side = new THREE.Vector3(Math.cos(th), 0, -Math.sin(th));
      const lp = p.center.clone().addScaledVector(front, 1700).addScaledVector(side, -700).setY(ROOM_H - 160);
      this.addSpot(p, lp, p.center, Math.max(p.w, p.h));
    });
    // walking order: around the walls, then the stands
    this.walkOrder = pieces.slice().sort((a, b) => a.order - b.order);
  }

  buildShell(W, D, walls) {
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ map: this.floorTex, roughness: 0.55 }));
    this.floorTex.repeat.set(W / 1500, D / 1500);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.room.add(floor);
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ color: '#f2f0eb', roughness: 1, emissive: '#d9d6cf', emissiveIntensity: 0.55 }));
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = ROOM_H;
    this.room.add(ceil);
    // soft skylights
    const sky = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#fffaf0', emissiveIntensity: 0.9 });
    for (const sx of [-W / 4, W / 4]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(W / 4, D / 3), sky);
      p.rotation.x = Math.PI / 2;
      p.position.set(sx, ROOM_H - 2, 0);
      this.room.add(p);
    }
    this.plasterTex.repeat.set(6, 3);
    for (const wall of walls) {
      const len = wall.th === 0 || wall.th === Math.PI ? W : D;
      const normal = new THREE.Vector3(Math.sin(wall.th), 0, Math.cos(wall.th));
      const m = new THREE.Mesh(new THREE.PlaneGeometry(len, ROOM_H), this.wallMat);
      m.position.copy(normal.clone().multiplyScalar(-wall.half)).setY(ROOM_H / 2);
      m.rotation.y = wall.th;
      m.receiveShadow = true;
      this.room.add(m);
      const base = new THREE.Mesh(new THREE.BoxGeometry(len, 110, 16), this.trimMat);
      base.position.copy(normal.clone().multiplyScalar(-wall.half + 8)).setY(55);
      base.rotation.y = wall.th;
      this.room.add(base);
      // lighting track
      const track = new THREE.Mesh(new THREE.BoxGeometry(len - 400, 24, 40), new THREE.MeshStandardMaterial({ color: '#2a2a2a', roughness: 0.5 }));
      track.position.copy(normal.clone().multiplyScalar(-wall.half + 1500)).setY(ROOM_H - 30);
      track.rotation.y = wall.th;
      this.room.add(track);
    }
  }

  placard(p) {
    const s = p.s;
    const inch = s.units === 'in';
    const len = mm => (inch ? `${(mm / INCH).toFixed(1)} in` : `${Math.round(mm)} mm`);
    const mat = (MATERIALS[s.material] || MATERIALS.birch).name.replace(/\s*\(.*\)$/, '');
    const n = p.sculpt.layers.length;
    const lines = [
      p.item.name || 'Untitled form',
      `${mat}, ${n} ${s.mode === 'segment' ? 'rings' : 'layers'}${s.mirror ? ' ×2' : ''}`,
      `${len(p.w)} × ${len(p.h)} × ${len(p.depth || 0)}`,
    ];
    const tex = placardTexture(lines);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(220, 110), new THREE.MeshBasicMaterial({ map: tex, color: '#d9d6d0' }));
    m.userData.placard = true;
    return m;
  }

  addSpot(p, from, to, size) {
    const spot = new THREE.SpotLight('#fff4e2', 2.2, 0, 0.5, 0.85, 0);
    spot.position.copy(from);
    spot.target.position.copy(to);
    const dist = from.distanceTo(to);
    spot.angle = clamp(Math.atan((size / 2) * 1.8 / dist + 0.12), 0.22, 0.95);
    spot.shadow.mapSize.set(1024, 1024);
    spot.shadow.bias = -0.0005;
    spot.shadow.normalBias = 0.8;
    spot.shadow.camera.near = 200;
    spot.shadow.camera.far = dist * 2.5;
    spot.castShadow = false;
    this.room.add(spot, spot.target);
    const can = new THREE.Mesh(new THREE.CylinderGeometry(38, 46, 150, 16), new THREE.MeshStandardMaterial({ color: '#262626', roughness: 0.4, metalness: 0.4 }));
    can.position.copy(from);
    can.lookAt(to);
    can.rotateX(Math.PI / 2);
    this.room.add(can);
    p.spot = spot;
  }

  // Shadows are costly: give them to the pieces nearest the visitor.
  assignShadows(force) {
    if (!this.pieces.length) return;
    const cam = this.camera.position;
    const near = this.pieces.slice().sort((a, b) => a.center.distanceToSquared(cam) - b.center.distanceToSquared(cam)).slice(0, SHADOW_LIGHTS);
    let changed = false;
    for (const p of this.pieces) {
      const want = near.includes(p);
      if (p.spot.castShadow !== want) { p.spot.castShadow = want; changed = true; }
    }
    if (changed || force) this.dirty = true;
  }

  setWallColour(c) {
    this.wallColour = c;
    this.wallMat.color.set(c);
    this.trimMat.color.set(c).multiplyScalar(0.82);
    try { localStorage.setItem(WALL_KEY, c); } catch { /* ignore */ }
    this.dirty = true;
  }

  // --------------------------------------------------------- movement --

  start() {
    this.pos.set(0, EYE, this.D / 2 - 1500);
    this.yaw = 0; this.pitch = 0.02;
    this.applyCamera();
    this.assignShadows(true);
  }

  applyCamera() {
    this.camera.position.copy(this.pos);
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    this.dirty = true;
  }

  collide() {
    const m = 450;
    this.pos.x = clamp(this.pos.x, -this.W / 2 + m, this.W / 2 - m);
    this.pos.z = clamp(this.pos.z, -this.D / 2 + m, this.D / 2 - m);
    for (const p of this.pieces) {
      if (!p.stand) continue;
      const dx = this.pos.x - p.center.x, dz = this.pos.z - p.center.z;
      const d = Math.hypot(dx, dz);
      if (d < p.radius) {
        const k = d > 1 ? p.radius / d : 0;
        this.pos.x = p.center.x + (k ? dx * k : p.radius);
        this.pos.z = p.center.z + (k ? dz * k : 0);
      }
    }
  }

  // Where to stand to look at a piece. angle turns the view off-axis.
  viewpoint(p, angle = 0) {
    const big = Math.max(p.w, p.h * 1.25);
    const room = p.stand ? Math.min(this.W, this.D) / 2 - 700 : (p.th === 0 || p.th === Math.PI ? this.D : this.W) - 1200;
    const d = clamp(big * 1.25 + 350, 950, Math.max(950, room));
    const dir = p.normal.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), angle);
    const pos = p.center.clone().addScaledVector(dir, d).setY(EYE);
    const look = p.center.clone().sub(pos);
    return {
      pos,
      yaw: Math.atan2(-look.x, -look.z),
      pitch: Math.atan2(look.y, Math.hypot(look.x, look.z)),
    };
  }

  goTo(p, { angle = p.stand ? 0.45 : 0, dur } = {}) {
    if (!p) return;
    if (this.orbitP) this.endOrbit(false);
    const to = this.viewpoint(p, angle);
    const dist = to.pos.distanceTo(this.pos);
    this.anim = {
      t0: performance.now(),
      dur: dur || clamp(dist / 2.2, 700, 3200),
      from: { pos: this.pos.clone(), yaw: this.yaw, pitch: this.pitch },
      to,
    };
    this.cur = p.order;
    this.showCard(p);
  }

  step(d) {
    if (!this.walkOrder || !this.walkOrder.length) return;
    const n = this.walkOrder.length;
    const i = this.cur < 0 ? (d > 0 ? 0 : n - 1) : (((this.cur + d) % n) + n) % n;
    this.goTo(this.walkOrder[i]);
  }

  setTour(on) {
    this.tour = !!on;
    this.tourNext = performance.now() + 400;
    if (this.hooks.onTour) this.hooks.onTour(this.tour);
  }

  stopAuto() {
    this.anim = null;
    if (this.tour) this.setTour(false);
  }

  startOrbit(p) {
    if (!p) return;
    this.stopAuto();
    const vp = this.viewpoint(p, p.stand ? 0.45 : 0.25);
    if (this.camera.position.distanceTo(p.center) > 4500) { this.pos.copy(vp.pos); this.yaw = vp.yaw; this.pitch = vp.pitch; this.applyCamera(); }
    this.orbitP = p;
    const o = this.orbit;
    o.target.copy(p.center);
    const big = Math.max(p.w, p.h);
    o.minDistance = Math.max(250, big * 0.45);
    const room = p.stand ? Math.min(this.W, this.D) / 2 - 500 : 3600;
    o.maxDistance = Math.max(o.minDistance + 200, Math.min(room, big * 4 + 1200));
    o.minPolarAngle = 0.35;
    o.maxPolarAngle = 1.95;
    if (p.stand) { o.minAzimuthAngle = -Infinity; o.maxAzimuthAngle = Infinity; }
    else {
      const th = Math.atan2(p.normal.x, p.normal.z);
      o.minAzimuthAngle = wrapAngle(th - 1.3);
      o.maxAzimuthAngle = wrapAngle(th + 1.3);
    }
    o.enabled = true;
    o.update();
    this.el.classList.add('orbiting');
    this.cardStale = true;
    this.showCard(p);
    this.dirty = true;
  }

  endOrbit(glide = true) {
    if (!this.orbitP) return;
    this.orbit.enabled = false;
    const p = this.orbitP;
    this.orbitP = null;
    this.el.classList.remove('orbiting');
    const cam = this.camera.position.clone();
    const look = p.center.clone().sub(cam);
    this.pos.copy(cam);
    this.yaw = Math.atan2(-look.x, -look.z);
    this.pitch = Math.atan2(look.y, Math.hypot(look.x, look.z));
    if (glide) {
      const to = { pos: cam.clone().setY(EYE), yaw: this.yaw, pitch: 0 };
      const save = this.pos.clone();
      this.pos.copy(to.pos); this.collide(); to.pos.copy(this.pos); this.pos.copy(save);
      to.pitch = Math.atan2(p.center.y - EYE, Math.hypot(p.center.x - to.pos.x, p.center.z - to.pos.z));
      this.anim = { t0: performance.now(), dur: 700, from: { pos: this.pos.clone(), yaw: this.yaw, pitch: this.pitch }, to };
    }
    this.cardStale = true;
    this.showCard(p);
  }

  update(dt, now) {
    let moved = false;
    if (this.orbitP) {
      if (this.orbit.update()) moved = true;
    } else {
      let f = 0, r = 0, turn = 0;
      const k = this.keys;
      if (k.has('w') || k.has('arrowup')) f += 1;
      if (k.has('s') || k.has('arrowdown')) f -= 1;
      if (k.has('a')) r -= 1;
      if (k.has('d')) r += 1;
      if (k.has('arrowleft') || k.has('q')) turn += 1;
      if (k.has('arrowright') || k.has('e')) turn -= 1;
      f -= this.stick.y; r += this.stick.x;
      if (f || r || turn) {
        this.stopAuto();
        const speed = k.has('shift') ? 3000 : 1500;
        this.yaw += turn * 1.7 * dt;
        const len = Math.max(1, Math.hypot(f, r));
        const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
        const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
        this.pos.addScaledVector(fwd, (f / len) * speed * dt).addScaledVector(right, (r / len) * speed * dt);
        this.collide();
        moved = true;
      }
      if (this.anim) {
        const a = this.anim;
        const u = clamp((now - a.t0) / a.dur, 0, 1), e = ease(u);
        this.pos.lerpVectors(a.from.pos, a.to.pos, e);
        this.yaw = a.from.yaw + wrapAngle(a.to.yaw - a.from.yaw) * e;
        this.pitch = a.from.pitch + (a.to.pitch - a.from.pitch) * e;
        moved = true;
        if (u >= 1) { this.anim = null; if (this.tour) this.tourNext = now + 6500; }
      } else if (this.tour && now > this.tourNext) {
        this.step(1);
      }
      if (moved) this.applyCamera();
    }
    if (moved) this.dirty = true;
    if (now - (this.lastShadow || 0) > 400) { this.lastShadow = now; this.assignShadows(); }
    if (now - (this.lastCard || 0) > 300) { this.lastCard = now; if (!this.anim && !this.orbitP) this.pickCardPiece(); }
  }

  // The piece the visitor is looking at, for the info card.
  pickCardPiece() {
    const cam = this.camera.position;
    const fwd = new THREE.Vector3();
    this.camera.getWorldDirection(fwd);
    let best = null, bestScore = Infinity;
    for (const p of this.pieces) {
      const to = p.center.clone().sub(cam);
      const d = to.length();
      if (d > 6000) continue;
      const ang = to.normalize().angleTo(fwd);
      if (ang > 0.6) continue;
      const score = d * (1 + ang * 2);
      if (score < bestScore) { bestScore = score; best = p; }
    }
    if (best) this.cur = best.order;
    this.showCard(best);
  }

  showCard(p) {
    if (this.cardPiece === p && !this.cardStale) return;
    this.cardPiece = p;
    this.cardStale = false;
    if (this.hooks.onCard) this.hooks.onCard(p, !!this.orbitP);
  }

  // ---------------------------------------------------------- input --

  bindInput() {
    const cv = this.canvas;
    cv.style.touchAction = 'none';
    let drag = null;
    const pointers = new Map();
    cv.addEventListener('pointerdown', e => {
      pointers.set(e.pointerId, e);
      drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), id: e.pointerId, moved: false };
      if (!this.orbitP) cv.setPointerCapture(e.pointerId);
    });
    cv.addEventListener('pointermove', e => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX; drag.y = e.clientY;
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 6) drag.moved = true;
      if (this.orbitP || pointers.size > 1) return;
      this.stopAuto();
      const k = e.pointerType === 'touch' ? 0.0055 : 0.0035;
      this.yaw += dx * k;
      this.pitch = clamp(this.pitch + dy * k, -1.2, 1.2);
      this.applyCamera();
    });
    const up = e => {
      pointers.delete(e.pointerId);
      if (!drag || e.pointerId !== drag.id) return;
      const click = !drag.moved && performance.now() - drag.t < 600;
      drag = null;
      if (click) this.pickAt(e.clientX, e.clientY);
    };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', e => { pointers.delete(e.pointerId); drag = null; });
    cv.addEventListener('wheel', e => {
      if (this.orbitP) return;
      e.preventDefault();
      this.stopAuto();
      const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      this.pos.addScaledVector(fwd, clamp(-e.deltaY * 2.5, -600, 600));
      this.collide();
      this.applyCamera();
    }, { passive: false });
    this.onKey = e => {
      if (!this.open) return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
      const k = e.key.toLowerCase();
      if (e.type === 'keydown') {
        if (['w', 'a', 's', 'd', 'q', 'e', 'shift', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
          if (!e.metaKey && !e.ctrlKey) { this.keys.add(k); e.preventDefault(); }
        } else if (k === '+' || k === '=') this.zoomStep(1);
        else if (k === '-' || k === '_') this.zoomStep(-1);
        else if (k === '0') this.zoomStep(0);
        else if (k === 'n' || k === ']') this.step(1);
        else if (k === 'p' || k === '[') this.step(-1);
      } else this.keys.delete(k);
    };
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKey);
    window.addEventListener('blur', () => this.keys.clear());

    // on-screen joystick for touch screens
    const stick = this.el.querySelector('.g-stick');
    if (stick) {
      const knob = stick.querySelector('.knob');
      let id = null;
      const set = e => {
        const r = stick.getBoundingClientRect();
        let x = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
        let y = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
        const l = Math.hypot(x, y);
        if (l > 1) { x /= l; y /= l; }
        this.stick.x = Math.abs(x) < 0.12 ? 0 : x;
        this.stick.y = Math.abs(y) < 0.12 ? 0 : y;
        knob.style.transform = `translate(${x * 34}px, ${y * 34}px)`;
      };
      stick.addEventListener('pointerdown', e => { id = e.pointerId; stick.setPointerCapture(id); set(e); e.preventDefault(); });
      stick.addEventListener('pointermove', e => { if (e.pointerId === id) set(e); });
      const end = e => { if (e.pointerId !== id) return; id = null; this.stick.x = this.stick.y = 0; knob.style.transform = ''; };
      stick.addEventListener('pointerup', end);
      stick.addEventListener('pointercancel', end);
    }
  }

  pickAt(cx, cy) {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const targets = this.pieces.map(p => p.holder);
    const hit = ray.intersectObjects(targets, true)[0];
    const p = hit && hit.object.userData.piece;
    if (!p) return;
    if (this.orbitP === p) return;
    this.stopAuto();
    this.goTo(p);
  }

  // ------------------------------------------------------------ loop --

  resize() {
    const w = this.viewEl.clientWidth || 1, h = this.viewEl.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  show() {
    this.open = true;
    this.resize();
    this.lastT = performance.now();
    this.renderer.setAnimationLoop(() => {
      const now = performance.now();
      const dt = Math.min(0.05, (now - this.lastT) / 1000);
      this.lastT = now;
      this.update(dt, now);
      if (this.dirty) { this.dirty = false; this.renderer.render(this.scene, this.camera); }
    });
  }

  hide() {
    this.open = false;
    this.keys.clear();
    this.stopAuto();
    if (this.orbitP) this.endOrbit(false);
    this.renderer.setAnimationLoop(null);
  }

  pieceById(id) { return this.pieces.find(p => p.item.id === id); }

  // Zoom crops the view tighter or wider (a longer or shorter lens), so the
  // visitor stays put and the piece stays centred. 1 = normal.
  setZoom(z) {
    this.zoom = clamp(z, 0.75, 5);
    const base = 58 * Math.PI / 180;
    this.camera.fov = (2 * Math.atan(Math.tan(base / 2) / this.zoom) * 180) / Math.PI;
    this.camera.updateProjectionMatrix();
    // centre the piece being looked at, if there is one
    const p = this.orbitP || this.cardPiece;
    if (p && !this.orbitP && !this.anim) {
      const look = p.center.clone().sub(this.pos);
      this.yaw = Math.atan2(-look.x, -look.z);
      this.pitch = Math.atan2(look.y, Math.hypot(look.x, look.z));
      this.applyCamera();
    }
    this.dirty = true;
    if (this.hooks.onZoom) this.hooks.onZoom(this.zoom);
    return this.zoom;
  }

  zoomStep(dir) { return dir === 0 ? this.setZoom(1) : this.setZoom((this.zoom || 1) * (dir > 0 ? 1.25 : 0.8)); }
}

export function thumbFor(canvas, item) {
  try { drawThumb(canvas, buildSculpture(item.state), item.state); } catch (e) { console.warn(e); }
}
