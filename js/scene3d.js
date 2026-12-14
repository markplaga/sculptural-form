// Three.js view of the assembled sculpture hanging on a wall.
import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';

export const MATERIALS = {
  mahogany: { name: 'Mahogany ply (laser-burned edges)', kind: 'wood', face: '#c0927d', edge: '#3a2219' },
  birch: { name: 'Birch ply', kind: 'wood', face: '#e3c9a1', edge: '#5a3d24' },
  walnut: { name: 'Walnut', kind: 'wood', face: '#6e4b35', edge: '#24150d' },
  cherry: { name: 'Cherry', kind: 'wood', face: '#b0674a', edge: '#3b1c10' },
  maple: { name: 'Maple', kind: 'wood', face: '#ecd9b6', edge: '#6b4f30' },
  clear: { name: 'Clear acrylic', kind: 'acrylic', face: '#e8f4ff', opacity: 0.22, rough: 0.05 },
  frosted: { name: 'Frosted acrylic', kind: 'acrylic', face: '#f4f7fa', opacity: 0.55, rough: 0.7 },
  tinted: { name: 'Tinted acrylic (colour A)', kind: 'acrylic', useA: true, opacity: 0.45, rough: 0.05 },
  gradientAcrylic: { name: 'Acrylic gradient (A → B)', kind: 'acrylic', gradient: true, opacity: 0.5, rough: 0.05 },
  painted: { name: 'Painted gradient (A → B)', kind: 'paint', gradient: true },
  alternate: { name: 'Alternate: wood + acrylic (A)', kind: 'alternate' },
};

export function woodTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 1024, 1024);
  // long, gently waving grain lines in light greys (multiplied by the wood colour)
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 260; i++) {
    const y0 = rnd() * 1024, amp = 4 + rnd() * 14, f = 0.002 + rnd() * 0.006, ph = rnd() * 6.28;
    const shade = 200 + Math.floor(rnd() * 50);
    g.strokeStyle = `rgba(${shade},${shade - 8},${shade - 16},${0.25 + rnd() * 0.4})`;
    g.lineWidth = 0.6 + rnd() * 2.6;
    g.beginPath();
    for (let x = -10; x <= 1034; x += 8) {
      const y = y0 + Math.sin(x * f + ph) * amp + Math.sin(x * f * 3.1 + ph * 2) * amp * 0.25;
      x < 0 ? g.moveTo(x, y) : g.lineTo(x, y);
    }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function plasterTexture() {
  const n = 512;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d');
  const img = g.createImageData(n, n);
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // blotchy value noise: sum of a few octaves of blurred random grids
  const field = new Float32Array(n * n);
  for (const [cell, w] of [[64, 0.5], [16, 0.3], [4, 0.15], [1, 0.05]]) {
    const gw = Math.ceil(n / cell) + 1;
    const grid = Array.from({ length: gw * gw }, rnd);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const gx = x / cell, gy = y / cell, ix = Math.floor(gx), iy = Math.floor(gy);
      const fx = gx - ix, fy = gy - iy;
      const s = (a, b) => grid[((b % (gw - 1)) * gw) + (a % (gw - 1))];
      const v = s(ix, iy) * (1 - fx) * (1 - fy) + s(ix + 1, iy) * fx * (1 - fy) + s(ix, iy + 1) * (1 - fx) * fy + s(ix + 1, iy + 1) * fx * fy;
      field[y * n + x] += v * w;
    }
  }
  for (let i = 0; i < n * n; i++) {
    const v = 215 + field[i] * 40;
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function materialsFor(woodTex, s, layerIdx, n) {
  const t = n > 1 ? layerIdx / (n - 1) : 0;
  let spec = MATERIALS[s.material] || MATERIALS.mahogany;
  if (spec.kind === 'alternate') {
    spec = layerIdx % 2 === 0 ? MATERIALS[s.altWood || 'mahogany'] : MATERIALS.tinted;
  }
  const colA = new THREE.Color(s.colorA), colB = new THREE.Color(s.colorB);
  const grad = colA.clone().lerp(colB, t);
  if (spec.kind === 'wood') {
    const tex = woodTex.clone();
    tex.needsUpdate = true;
    tex.repeat.set(1 / 260, 1 / 260);
    tex.offset.set(Math.sin(layerIdx * 12.9898) * 0.5, Math.cos(layerIdx * 78.233) * 0.5);
    const face = new THREE.MeshStandardMaterial({ color: spec.face, map: tex, roughness: 0.78 });
    const edge = new THREE.MeshStandardMaterial({ color: s.burnEdges ? spec.edge : spec.face, roughness: 0.9, map: s.burnEdges ? null : tex });
    return [face, edge];
  }
  if (spec.kind === 'paint') {
    const face = new THREE.MeshStandardMaterial({ color: grad, roughness: 0.6 });
    const edge = new THREE.MeshStandardMaterial({ color: grad.clone().multiplyScalar(0.8), roughness: 0.6 });
    return [face, edge];
  }
  // acrylic: see-through faces, brighter edges (acrylic carries light to its cut edges)
  const base = spec.useA ? colA : spec.gradient ? grad : new THREE.Color(spec.face);
  const face = new THREE.MeshPhysicalMaterial({
    color: base, roughness: spec.rough, metalness: 0, transparent: true, opacity: spec.opacity,
    clearcoat: spec.rough < 0.3 ? 1 : 0, clearcoatRoughness: 0.05, depthWrite: false, side: THREE.DoubleSide,
  });
  const edgeCol = base.clone();
  const hsl = {}; edgeCol.getHSL(hsl);
  edgeCol.setHSL(hsl.h, Math.min(1, hsl.s * 1.3), Math.min(0.75, hsl.l * 0.85));
  const edge = new THREE.MeshPhysicalMaterial({
    color: edgeCol, roughness: 0.2, transparent: true, opacity: Math.min(0.95, spec.opacity + 0.4),
    emissive: edgeCol, emissiveIntensity: 0.12, depthWrite: false,
  });
  return [face, edge];
}

// The meshes of one sculpture (and its mirror twin), in mm, with the wall at
// z = 0 and the layers stacking toward +z. Returns the group and its bounds.
export function sculptureGroup(woodTex, sculpt, s, { shadows = true } = {}) {
  const makeOne = () => {
    const g = new THREE.Group();
    const n = sculpt.layers.length;
    for (const L of sculpt.layers) {
      const shapes = L.local.map(r => {
        const sh = new THREE.Shape(r.outer.map(([x, y]) => new THREE.Vector2(x, y)));
        for (const h of r.holes) sh.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
        return sh;
      });
      if (!shapes.length) continue;
      const geo = new THREE.ExtrudeGeometry(shapes, { depth: s.thickness, bevelEnabled: false, curveSegments: 1 });
      const mesh = new THREE.Mesh(geo, materialsFor(woodTex, s, L.i, n));
      const z = s.standoff + L.zIndex * (s.thickness + s.gap) * (1 + s.explode);
      mesh.position.set(L.transform.ox, L.transform.oy, z);
      mesh.rotation.z = L.transform.angle;
      mesh.castShadow = shadows;
      mesh.receiveShadow = shadows;
      mesh.userData = { exportable: true, finalZ: z, zIndex: L.zIndex };
      mesh.renderOrder = L.zIndex;
      g.add(mesh);
    }
    return g;
  };
  const group = new THREE.Group();
  group.add(makeOne());
  const b = sculpt.bounds;
  let minX = b.minX, maxX = b.maxX;
  if (s.mirror) {
    const g2 = makeOne();
    const axis = b.maxX + s.mirrorGap / 2;
    g2.scale.x = -1;
    g2.position.x = 2 * axis;
    group.add(g2);
    maxX = 2 * axis - b.minX;
  }
  return { group, bounds: { minX, maxX, minY: b.minY, maxY: b.maxY, depth: sculpt.stats.depth } };
}

export class SculptureView {
  constructor(container) {
    this.container = container;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(r.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(32, 1, 1, 50000);
    this.camera.position.set(0, 0, 1200);
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minAzimuthAngle = -1.45;
    this.controls.maxAzimuthAngle = 1.45;
    this.controls.minPolarAngle = 0.15;
    this.controls.maxPolarAngle = Math.PI - 0.15;
    this.controls.addEventListener('change', () => { this.dirty = true; });
    // once the visitor moves the camera, stop re-framing it for them
    this.controls.addEventListener('start', () => { this.autoFrame = false; });

    this.woodTex = woodTexture();
    this.plasterTex = plasterTexture();

    const wallMat = this.wallMat = new THREE.MeshStandardMaterial({ color: '#8fa9a8', roughness: 0.95, map: this.plasterTex, bumpMap: this.plasterTex, bumpScale: 1.5 });
    this.plasterTex.repeat.set(8, 8);
    this.wall = new THREE.Mesh(new THREE.PlaneGeometry(8000, 8000), wallMat);
    this.wall.receiveShadow = true;
    this.scene.add(this.wall);

    this.hemi = new THREE.HemisphereLight('#ffffff', '#8a7a6a', 1.1);
    this.scene.add(this.hemi);
    const key = this.key = new THREE.DirectionalLight('#fff6ea', 2.4);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.6;
    key.shadow.radius = 4;
    this.scene.add(key, key.target);
    const fill = new THREE.DirectionalLight('#dde8ff', 0.35);
    fill.position.set(800, -300, 900);
    this.scene.add(fill);

    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.lightAngle = 35;

    this.anim = null;
    this.sway = false;
    this.dirty = true;
    this.clock = new THREE.Clock();
    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    const loop = () => {
      requestAnimationFrame(loop);
      this.tick();
    };
    loop();
  }

  resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.camera.aspect = w / h;
    // keep the sculpture centred in the part of the view not covered by overlays
    const top = this.insetTop || 0, bottom = this.insetBottom || 0;
    if (top || bottom) this.camera.setViewOffset(w, h + Math.abs(bottom - top), 0, Math.max(0, bottom - top), w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    // keep the piece framed when the screen turns or resizes
    if (this.autoFrame && this.lastView && this.bounds) this.setView(this.lastView, true);
    this.dirty = true;
  }

  materialsFor(s, layerIdx, n) { return materialsFor(this.woodTex, s, layerIdx, n); }

  update(sculpt, s) {
    // dispose old
    this.root.traverse(o => {
      if (o.isMesh) {
        o.geometry.dispose();
        for (const m of [].concat(o.material)) { m.map && m.map !== this.woodTex && m.map.dispose(); m.dispose(); }
      }
    });
    this.root.clear();
    this.wallMat.color.set(s.wallColor);
    this.scene.background = new THREE.Color(s.wallColor).multiplyScalar(0.8);

    const { group, bounds } = sculptureGroup(this.woodTex, sculpt, s);
    this.root.add(group);
    this.bounds = bounds;
    this.placeLight();
    if (!this.framed) { this.setView('angled'); this.framed = true; }
    // a display keeps the piece filling the screen as it changes size
    else if (this.keepFramed && this.autoFrame && this.lastView) this.setView(this.lastView, true);
    this.dirty = true;
  }

  placeLight() {
    const b = this.bounds;
    if (!b) return;
    const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
    const R = Math.max(b.maxX - b.minX, b.maxY - b.minY) * 0.75 + 100;
    // raking light from the upper left; lightAngle is the angle above the wall plane
    const a = (this.lightAngle * Math.PI) / 180;
    const dir = new THREE.Vector3(-0.55, 0.85, 0).normalize().multiplyScalar(Math.cos(a));
    dir.z = Math.sin(a);
    dir.normalize();
    this.key.position.set(cx + dir.x * R * 4, cy + dir.y * R * 4, dir.z * R * 4);
    this.key.target.position.set(cx, cy, 0);
    const cam = this.key.shadow.camera;
    cam.left = -R * 1.5; cam.right = R * 1.5; cam.top = R * 1.5; cam.bottom = -R * 1.5;
    cam.near = 1; cam.far = R * 10;
    cam.updateProjectionMatrix();
    this.dirty = true;
  }

  setInset(bottom, top = 0) { this.insetBottom = bottom; this.insetTop = top; this.resize(); }

  setLightAngle(deg) { this.lightAngle = deg; this.placeLight(); }

  setView(kind, auto = false) {
    const b = this.bounds;
    if (!b) return;
    this.lastView = kind;
    if (!auto) this.autoFrame = true;
    const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2, cz = b.depth / 2;
    const size = Math.max(b.maxX - b.minX, (b.maxY - b.minY) * this.camera.aspect) ;
    const dist = (size / 2) / Math.tan((this.camera.fov * Math.PI) / 360) / Math.min(1, this.camera.aspect) * (this.frameScale || 1.25) + 50;
    const target = new THREE.Vector3(cx, cy, cz);
    const dirs = {
      front: [0, 0, 1],
      angled: [-0.45, 0.25, 0.86],
      side: [0.93, -0.1, 0.36],
      low: [0.15, -0.75, 0.64],
    };
    const d = new THREE.Vector3(...(dirs[kind] || dirs.front)).normalize().multiplyScalar(dist);
    this.controls.target.copy(target);
    this.camera.position.copy(target).add(d);
    this.camera.up.set(0, 1, 0);
    this.controls.update();
    this.dirty = true;
  }

  playBuild() {
    const meshes = [];
    this.root.traverse(o => { if (o.isMesh) meshes.push(o); });
    this.anim = { start: performance.now(), meshes, per: Math.max(120, Math.min(400, 3500 / Math.max(1, meshes.length / ((this.root.children[0] && this.root.children[0].children.length) || 1)))) };
    this.dirty = true;
  }

  tick() {
    const now = performance.now();
    if (this.anim) {
      const { start, meshes, per } = this.anim;
      let done = true;
      for (const m of meshes) {
        const t0 = start + m.userData.zIndex * per;
        const u = Math.max(0, Math.min(1, (now - t0) / (per * 1.6)));
        if (u < 1) done = false;
        m.visible = now >= t0;
        const e = 1 - Math.pow(1 - u, 3);
        m.position.z = m.userData.finalZ + (1 - e) * 120;
      }
      if (done) this.anim = null;
      this.dirty = true;
    }
    if (this.sway && this.bounds) {
      const t = now / 1000;
      const target = this.controls.target;
      const off = this.camera.position.clone().sub(target);
      const r = Math.hypot(off.x, off.z);
      const az = Math.sin(t * 0.35) * 0.75;
      off.x = Math.sin(az) * r; off.z = Math.cos(az) * r;
      this.camera.position.copy(target).add(off);
      this.dirty = true;
    }
    this.controls.update();
    if (this.dirty) {
      this.dirty = false;
      this.renderer.render(this.scene, this.camera);
    }
  }

  snapshot(scale = 2) {
    const r = this.renderer;
    const old = r.getPixelRatio();
    r.setPixelRatio(scale);
    this.resize();
    r.render(this.scene, this.camera);
    const url = r.domElement.toDataURL('image/png');
    r.setPixelRatio(old);
    this.resize();
    return url;
  }
}
