// One WebGL canvas, moved into whichever pinned section is on screen. Only one
// scene is ever drawn, and nothing is drawn when no 3D section is visible.
import * as THREE from 'three';

export const ORANGE = 0xf07a1e;
export const STUDIO = 0xdfe3e9;
export const NIGHT = 0x140607;
export const GREEN = 0x3fcf8e;
export const RED = 0xff4a3d;

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (x: number) => { const t = clamp(x); return t * t * (3 - 2 * t); };
export const ramp = (x: number, a: number, b: number) => smooth((x - a) / (b - a));
export const rnd = (i: number, s = 0) => { const x = Math.sin(i * 127.1 + s * 311.7 + 3) * 43758.5453; return x - Math.floor(x); };

export interface Frame { t: number; dt: number; aspect: number; narrow: boolean }
export interface View {
  host: HTMLElement;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  update(f: Frame): void;
}

export const coarse = matchMedia('(pointer: coarse)').matches;
export const still = matchMedia('(prefers-reduced-motion: reduce)');

export function createStage() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const canvas = renderer.domElement;
  canvas.className = 'stage';
  canvas.setAttribute('aria-hidden', 'true');

  const views: View[] = [];
  let current: View | null = null;
  let last = 0;
  let w = 0;
  let h = 0;
  // Slow graphics chips get fewer pixels, not fewer frames.
  let quality = 1;
  let pace = 1 / 60;
  let settled = 0;

  const visible = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
  };

  function tick(now: number) {
    requestAnimationFrame(tick);
    let best: View | null = null;
    let area = 1;
    for (const v of views) {
      const a = visible(v.host);
      if (a > area) { area = a; best = v; }
    }
    if (!best) { last = now; return; }
    if (best !== current) {
      current = best;
      best.host.prepend(canvas);
      w = 0;
      settled = 0;
    }
    const cw = best.host.clientWidth;
    const ch = best.host.clientHeight;
    if (cw !== w || ch !== h) {
      w = cw; h = ch;
      renderer.setPixelRatio(Math.min(devicePixelRatio, coarse ? 1.6 : 1.8) * quality);
      renderer.setSize(w, h, false);
    }
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    pace += (dt - pace) * 0.05;
    if (++settled > 90 && pace > 1 / 36 && quality > 0.6) {
      quality = Math.max(0.6, quality * 0.8);
      w = 0;
      settled = 0;
    }
    best.camera.aspect = w / h;
    best.update({ t: now / 1000, dt, aspect: w / h, narrow: w / h < 0.95 });
    best.camera.updateProjectionMatrix();
    renderer.render(best.scene, best.camera);
    best.host.classList.add('live');
  }

  return {
    renderer,
    add(v: View) { views.push(v); },
    start() { requestAnimationFrame(tick); },
    /** Compile shaders and upload textures before the section scrolls in. */
    async warm() { for (const v of views) await renderer.compileAsync(v.scene, v.camera); },
  };
}

// ---------- light

type Box = [x: number, y: number, z: number, w: number, h: number, power: number, color?: number];

function environment(renderer: THREE.WebGLRenderer, base: number, boxes: Box[]) {
  const pm = new THREE.PMREMGenerator(renderer);
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(20), new THREE.MeshBasicMaterial({ color: new THREE.Color().setScalar(base), side: THREE.BackSide })));
  for (const [x, y, z, w, h, power, color = 0xffffff] of boxes) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    s.add(m);
  }
  const t = pm.fromScene(s, 0.015).texture;
  pm.dispose();
  return t;
}

export const daylight = (r: THREE.WebGLRenderer) =>
  environment(r, 0.62, [[0, 12, 2, 14, 9, 3.2], [-11, 3, 3, 3, 14, 3.4], [11, 2, -2, 4, 12, 0.02], [-4, 1, 11, 2, 12, 0.03], [8, 5, 8, 4, 6, 2.6], [0, 3, -12, 16, 3, 1.8]]);
export const nightlight = (r: THREE.WebGLRenderer) =>
  environment(r, 0.012, [[-10, 3, 4, 2.2, 13, 9], [10, 4, 2, 1.6, 13, 7], [0, 11, 0, 9, 3, 5], [4, 2, -11, 10, 1.2, 5, ORANGE], [-6, 1, -10, 1, 8, 4]]);

/** A flat colour that catches shadows, so the floor has no edge and matches the page exactly. */
export function backdrop(scene: THREE.Scene, color: number, shadow: number, opacity: number) {
  scene.background = new THREE.Color(color);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.ShadowMaterial({ color: shadow, opacity }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  return floor;
}

export function sun(scene: THREE.Scene, x: number, y: number, z: number, power: number, reach: number) {
  const l = new THREE.DirectionalLight(0xffffff, power);
  l.position.set(x, y, z);
  l.castShadow = true;
  l.shadow.mapSize.setScalar(coarse ? 1024 : 2048);
  l.shadow.bias = -0.0005;
  l.shadow.normalBias = 0.03;
  l.shadow.radius = 5;
  const c = l.shadow.camera;
  c.left = c.bottom = -reach; c.right = c.top = reach; c.near = 1; c.far = 50;
  scene.add(l, l.target);
  return l;
}

// ---------- shapes

export function roundRect(w: number, h: number, r: number) {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
  s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false);
  s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

export function slab(w: number, h: number, d: number, r: number, bevel = 0.03, segments = 4, curve = segments * 3) {
  const g = new THREE.ExtrudeGeometry(roundRect(w - 2 * bevel, h - 2 * bevel, r), { depth: d - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: segments, curveSegments: curve });
  g.translate(0, 0, -(d - 2 * bevel) / 2);
  return g;
}

export function face(w: number, h: number, r: number) {
  const g = new THREE.ShapeGeometry(roundRect(w, h, r), 14);
  const p = g.attributes.position as THREE.BufferAttribute;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h + 0.5);
  return g;
}

export function mesh(g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, shadow = true) {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.castShadow = shadow;
  o.receiveShadow = shadow;
  return o;
}

// ---------- phone

export const SCREEN_W = 1.42;
export const SCREEN_H = (1.42 * 844) / 390;
const TEX_W = 780;
const TEX_H = 1688;

const base = import.meta.env.BASE_URL;
const images = new Map<string, HTMLImageElement>();
export async function loadScreens(names: string[]) {
  await Promise.all(names.filter((n) => !images.has(n)).map(async (n) => {
    const i = new Image();
    i.src = `${base}site/ui/${n}.webp`;
    await i.decode();
    images.set(n, i);
  }));
}

export interface Mark { rect: number[]; color: string; amount: number }

export class Phone {
  readonly root = new THREE.Group();
  private ctx: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private key = '';

  constructor(body: number, roughness: number, renderer: THREE.WebGLRenderer) {
    const metal = new THREE.MeshPhysicalMaterial({ color: body, metalness: 0.92, roughness, clearcoat: 0.35, clearcoatRoughness: 0.3 });
    const glass = new THREE.MeshPhysicalMaterial({ color: 0x050608, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.04 });
    const add = (m: THREE.Mesh) => { this.root.add(m); return m; };
    add(mesh(slab(1.6, 3.25, 0.17, 0.21, 0.035), metal));
    add(mesh(face(1.525, 3.175, 0.2), glass, 0, 0, 0.0855, false));
    const c = document.createElement('canvas');
    c.width = TEX_W; c.height = TEX_H;
    this.ctx = c.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(c);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const screen = new THREE.MeshPhysicalMaterial({ color: 0, emissive: 0xffffff, emissiveMap: this.tex, emissiveIntensity: 1.04, roughness: 0.1, specularIntensity: 0.7 });
    add(mesh(face(SCREEN_W, SCREEN_H, 0.16), screen, 0, 0, 0.0875, false));
    for (const [x, y, h] of [[-0.803, 0.75, 0.26], [-0.803, 0.38, 0.26], [0.803, 0.6, 0.42]] as const) add(mesh(slab(0.03, h, 0.07, 0.01, 0.004, 2), metal, x, y, 0));
    add(mesh(slab(0.66, 0.66, 0.06, 0.16, 0.02), metal, 0.36, 1.17, -0.11));
    for (const [x, y] of [[0.22, 1.31], [0.5, 1.31], [0.22, 1.03]] as const) add(mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.05, 32), glass, x, y, -0.15)).rotation.x = Math.PI / 2;
  }

  pose(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
    this.root.position.set(x, y, z);
    this.root.rotation.set(rx, ry, rz, 'YXZ');
    this.root.updateMatrixWorld(true);
  }

  /** A point on the glass, in world space. u and v run 0..1 from the top left. */
  at(u: number, v: number, lift: number, out: THREE.Vector3) {
    return out.set((u - 0.5) * SCREEN_W, (0.5 - v) * SCREEN_H, lift).applyMatrix4(this.root.matrixWorld);
  }

  /** Show `to`, sliding in over `from` as p goes 0..1. */
  show(from: string, to: string, p: number, marks: Mark[] = []) {
    const q = from === to ? 1 : clamp(p);
    const lit = marks.filter((m) => m.amount > 0.02);
    const key = `${q <= 0 ? from : q >= 1 ? to : from + to + q.toFixed(3)}${lit.map((m) => m.rect[1] + m.amount.toFixed(2)).join()}`;
    if (key === this.key) return;
    const a = images.get(from);
    const b = images.get(to);
    if (!a || !b) return;
    this.key = key;
    const g = this.ctx;
    g.fillStyle = '#0a0c11';
    g.fillRect(0, 0, TEX_W, TEX_H);
    if (q < 1) {
      g.drawImage(a, -q * TEX_W * 0.3, 0, TEX_W, TEX_H);
      g.fillStyle = `rgba(10,12,17,${q * 0.6})`;
      g.fillRect(0, 0, TEX_W, TEX_H);
    }
    if (q > 0) g.drawImage(b, (1 - q) * TEX_W, 0, TEX_W, TEX_H);
    for (const m of lit) {
      const [x, y, w, h] = m.rect;
      g.globalAlpha = m.amount;
      g.fillStyle = m.color + '38';
      g.strokeStyle = m.color;
      g.lineWidth = 5;
      g.beginPath();
      g.roundRect(x * TEX_W - 4, y * TEX_H - 4, w * TEX_W + 8, h * TEX_H + 8, 18);
      g.fill();
      g.stroke();
      g.globalAlpha = 1;
    }
    this.tex.needsUpdate = true;
  }
}
