import * as THREE from 'three';
import data from './qr.json';
import { GREEN, NIGHT, ORANGE, Phone, RED, SCREEN_W, STUDIO, backdrop, clamp, coarse, daylight, mesh, mix, nightlight, ramp, rnd, slab, smooth, still, sun, type Frame, type View } from './stage';

const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ---------- hero: a field of signal icons, and the hole you carry through it

export function signalField(host: HTMLElement, renderer: THREE.WebGLRenderer): View {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 90);
  backdrop(scene, ORANGE, 0x7a2c00, 0.42);
  scene.fog = new THREE.Fog(ORANGE, 14, 31);
  scene.environment = daylight(renderer);
  scene.environmentIntensity = 0.6;
  const light = sun(scene, 7, 11, 6, 2.5, 13);
  light.target.position.set(0, 0, -3);

  const COLS = coarse ? 13 : 23;
  const ROWS = coarse ? 11 : 15;
  const GX = 1.7;
  const GZ = 1.85;
  const count = COLS * ROWS * 4;
  const geo = slab(0.2, 1, 0.2, 0.03, 0.02, 2);
  geo.translate(0, 0.5, 0);
  const bars = new THREE.InstancedMesh(geo, new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.35, clearcoat: 0.4 }), count);
  bars.castShadow = bars.receiveShadow = true;
  bars.frustumCulled = false;
  scene.add(bars);
  const level = new Float32Array(count).fill(0);

  const phone = new Phone(ORANGE, 0.34, renderer);
  scene.add(phone.root);

  // The visitor's own dead zone. It starts at the phone and follows the pointer.
  const home = v3();
  const zone = v3(3, 0, 2);
  const aim = v3(3, 0, 2);
  const pointer = new THREE.Vector2(0.4, -0.1);
  let engaged = 0;
  const ray = new THREE.Raycaster();
  const ground = new THREE.Plane(v3(0, 1, 0), -0.4);
  const move = (e: PointerEvent) => {
    const r = host.getBoundingClientRect();
    pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
    engaged = 1;
  };
  host.addEventListener('pointermove', move, { passive: true });
  host.addEventListener('pointerdown', move, { passive: true });

  const dummy = new THREE.Object3D();
  const live = new THREE.Color(0xffffff);
  const dead = new THREE.Color(0xc9590c);
  const tint = new THREE.Color();
  let first = true;

  return {
    host, scene, camera,
    update({ t, dt, aspect, narrow }: Frame) {
      const calm = still.matches;
      const time = calm ? 4 : t;
      const px = narrow ? 0.55 : clamp(mix(2.1, 3.3, (aspect - 1.2) / 0.7), 1.6, 3.5);
      home.set(px, 0, narrow ? 1 : 1.1);
      camera.fov = narrow ? 40 : 30;
      // Look up enough that the words sit on open orange and the field fills the lower part.
      camera.position.set(pointer.x * 0.35 * engaged, narrow ? 3.4 : 2.9, narrow ? 13.4 : 11.6);
      camera.lookAt(narrow ? 0 : 0.2, narrow ? 3.7 : 2.72, 0);
      camera.updateMatrixWorld();

      if (engaged) {
        ray.setFromCamera(pointer, camera);
        if (!ray.ray.intersectPlane(ground, aim) || aim.z < -16) aim.copy(home);
      } else {
        aim.set(home.x + Math.sin(time * 0.5) * 3.4 - 2.4, 0, home.z - 3.4 + Math.cos(time * 0.37) * 1.6);
      }
      zone.lerp(aim, 1 - Math.exp(-dt * 7));

      const tilt = calm ? 0 : Math.sin(time * 0.8) * 0.03;
      phone.pose(home.x, 1.74 + (calm ? 0 : Math.sin(time * 1.1) * 0.05), home.z, -0.06, -0.3 + pointer.x * 0.12 * engaged + tilt, 0);
      // No service, then the payment, then the signed code: all without a network.
      const c = calm ? 7 : time % 11;
      const steps: [number, string, string][] = [[0, 'c_sig', 'c_hook4'], [3.2, 'c_hook4', 'c_conf0'], [7, 'c_conf0', 'c_sig']];
      let s = steps[0]!;
      for (const k of steps) if (c >= k[0]) s = k;
      phone.show(s[1], s[2], first ? 1 : smooth((c - s[0]) / 0.45));

      const k = first ? 1 : 1 - Math.exp(-dt * 9);
      let i = 0;
      for (let r = 0; r < ROWS; r++) for (let q = 0; q < COLS; q++) {
        const x = (q - (COLS - 1) / 2) * GX;
        const z = 4.2 - r * GZ;
        const d1 = Math.hypot(x - home.x, (z - home.z) * 0.9);
        const d2 = Math.hypot(x - zone.x, (z - zone.z) * 0.85);
        const dist = Math.min(d1 - 1.7, d2 - 2.4);
        const flicker = Math.sin(time * 1.3 + rnd(q, r) * 20) * 0.35;
        const signal = dist * 2.1 + flicker;
        for (let b = 0; b < 4; b++, i++) {
          const want = clamp(signal - b * 0.8 + 0.4);
          level[i] = mix(level[i]!, want, k);
          const on = level[i]!;
          const breathe = calm ? 0 : Math.sin(time * 2 - (x * 0.5 + z * 0.35) + b * 0.4) * 0.05;
          dummy.position.set(x + (b - 1.5) * 0.265, 0, z);
          dummy.scale.set(1, mix(0.05, (0.26 + b * 0.25) * (1 + breathe), on), 1);
          dummy.updateMatrix();
          bars.setMatrixAt(i, dummy.matrix);
          bars.setColorAt(i, tint.copy(dead).lerp(live, on));
        }
      }
      bars.instanceMatrix.needsUpdate = true;
      bars.instanceColor!.needsUpdate = true;
      first = false;
    },
  };
}

// ---------- the exchange: one payment, scrubbed by the scroll position

type Code = keyof Pick<typeof data, 'adr' | 'req' | 'sig'>;
const modules = (Object.keys({ adr: 0, req: 0, sig: 0 }) as Code[]).reduce((all, k) => {
  const { n, b } = data[k];
  all[k] = [];
  for (let i = 0; i < b.length; i++) if (b[i] === '1') all[k].push([i % n, Math.floor(i / n)]);
  return all;
}, {} as Record<Code, [number, number][]>);

const VIEWFINDER = [0.17, 0.29, 0.44, 0.205];

export function exchange(host: HTMLElement, renderer: THREE.WebGLRenderer, progress: () => number): View {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(33, 1, 0.1, 60);
  backdrop(scene, STUDIO, 0x20283a, 0.2);
  scene.environment = daylight(renderer);
  scene.environmentIntensity = 0.62;
  sun(scene, 5.5, 10, 7, 2.6, 7);

  const you = new Phone(ORANGE, 0.34, renderer);
  const shop = new Phone(0x30343c, 0.36, renderer);
  scene.add(you.root, shop.root);

  const max = Math.max(...Object.values(modules).map((m) => m.length));
  const cubes = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshPhysicalMaterial({ roughness: 0.4 }), max);
  cubes.castShadow = true;
  cubes.frustumCulled = false;
  scene.add(cubes);

  const a = v3(), b = v3(), na = v3(), nb = v3(), c1 = v3(), c2 = v3();
  const q = new THREE.Quaternion();
  const o = new THREE.Object3D();
  const ink = new THREE.Color(0x08090c);
  const hot = new THREE.Color(ORANGE);
  const col = new THREE.Color();

  /** Lift a code off one screen and set it down on the other. p runs 0..1. */
  function fly(code: Code, from: Phone, fr: number[], to: Phone, tr: number[], p: number) {
    const list = modules[code];
    const n = data[code].n + 6;
    cubes.visible = p > 0 && p < 1;
    if (!cubes.visible) return;
    cubes.count = list.length;
    na.set(0, 0, 1).applyQuaternion(from.root.quaternion);
    nb.set(0, 0, 1).applyQuaternion(to.root.quaternion);
    const s0 = (fr[2]! * SCREEN_W) / n;
    const s1 = (tr[2]! * SCREEN_W) / n;
    for (let i = 0; i < list.length; i++) {
      const [x, y] = list[i]!;
      const delay = rnd(i, 3) * 0.34 + (1 - y / n) * 0.16 + (x / n) * 0.06;
      const u = smooth((p - delay) / 0.44);
      from.at(fr[0]! + (fr[2]! * (x + 3.5)) / n, fr[1]! + (fr[3]! * (y + 3.5)) / n, 0.1, a);
      to.at(tr[0]! + (tr[2]! * (x + 3.5)) / n, tr[1]! + (tr[3]! * (y + 3.5)) / n, 0.1, b);
      const lift = (rnd(i, 5) - 0.5) * 1.1 + 0.5;
      const deep = (rnd(i, 6) - 0.5) * 1.3;
      c1.copy(a).addScaledVector(na, 2); c1.y += lift; c1.z += deep;
      c2.copy(b).addScaledVector(nb, 2); c2.y += lift; c2.z += deep;
      const w = 1 - u;
      o.position.set(0, 0, 0).addScaledVector(a, w * w * w).addScaledVector(c1, 3 * w * w * u).addScaledVector(c2, 3 * w * u * u).addScaledVector(b, u * u * u);
      const mid = Math.sin(Math.PI * u);
      o.quaternion.copy(q.copy(from.root.quaternion).slerp(to.root.quaternion, u));
      o.rotateX(mid * (rnd(i, 7) - 0.5) * 5);
      o.rotateY(mid * (rnd(i, 8) - 0.5) * 5);
      const size = u <= 0 || u >= 1 ? 0.00001 : mix(s0, s1, u) * (1 + mid * 1.7);
      o.scale.set(size, size, size * (0.25 + mid * 0.75));
      o.updateMatrix();
      cubes.setMatrixAt(i, o.matrix);
      cubes.setColorAt(i, col.copy(ink).lerp(hot, mid * 0.92));
    }
    cubes.instanceMatrix.needsUpdate = true;
    cubes.instanceColor!.needsUpdate = true;
  }

  const wink = new THREE.PointLight(GREEN, 0, 14, 2);
  scene.add(wink);
  let p = 0;
  const pos = v3(), look = v3();

  return {
    host, scene, camera,
    update({ t, dt, narrow }: Frame) {
      const target = progress() * 5;
      p = still.matches ? target : mix(p, target, 1 - Math.exp(-dt * 8));
      const s = Math.min(4, Math.floor(p));
      const u = p - s;
      const bob = still.matches ? 0 : 1;
      const near = narrow ? 1.36 : 2.05;
      const face = narrow ? 1.02 : 0.82;
      you.pose(mix(-near, -7.5, ramp(p, 4.02, 4.35)), 1.8 + Math.sin(t * 1.1) * 0.035 * bob, 0, 0, mix(face, 0.5, ramp(p, 2, 2.4) * (1 - ramp(p, 3, 3.3))));
      shop.pose(mix(near, 7.5, ramp(p, 1.95, 2.3) * (1 - ramp(p, 2.9, 3.2))), 1.8 + Math.sin(t * 1.1 + 2) * 0.035 * bob, 0, 0, mix(-face, -0.5, ramp(p, 4.1, 4.5)));

      const { rect, rows } = data;
      // 0 the shop reads your code, 1 it asks, 2 you check, 3 you approve, 4 it settles
      if (p < 1.05) you.show('c_home', 'c_scan', (p - 0.95) / 0.1);
      else if (p < 2.6) you.show('c_scan', 'c_conf0', (p - 1.9) / 0.12, (['r_ops', 'r_from', 'r_val', 'r_net'] as const).map((k, i) => ({ rect: rows[k], color: '#3fcf8e', amount: ramp(p, 2.12 + i * 0.1, 2.2 + i * 0.1) })));
      else you.show('c_conf0', 'c_sig', (p - 3.04) / 0.12, (['r_ops', 'r_from', 'r_val', 'r_net'] as const).map((k) => ({ rect: rows[k], color: '#3fcf8e', amount: 1 - ramp(p, 2.85, 3) })));
      if (p < 0.98) shop.show('s_scan', 's_chk3', (p - 0.76) / 0.12);
      else if (p < 2) shop.show('s_chk3', 's_req', (p - 1.02) / 0.1);
      else if (p < 4) shop.show('s_req', 's_scan2', (p - 3) / 0.12);
      else shop.show('s_scan2', 's_ok', (p - 4.12) / 0.14);

      if (s === 0) fly('adr', you, rect.c_home, shop, VIEWFINDER, ramp(u, 0.08, 0.72) * 0.999);
      else if (s === 1) fly('req', shop, rect.s_req, you, VIEWFINDER, clamp((u - 0.18) / 0.62));
      else if (s === 3) fly('sig', you, rect.c_sig, shop, VIEWFINDER, clamp((u - 0.22) / 0.62));
      else cubes.visible = false;

      const g = ramp(p, 4.2, 4.5);
      wink.position.set(1.2, 3.4, 3);
      wink.intensity = 22 * g;

      // Leave the left third to the words on wide screens, the lower third on tall ones.
      const onYou = ramp(p, 1.95, 2.3) * (1 - ramp(p, 2.95, 3.25));
      const onShop = ramp(p, 4.05, 4.4);
      const sway = Math.sin(p * 1.25) * 1.1;
      if (narrow) {
        pos.set(sway * 0.5, 2.1, 13.4); look.set(0, 1.55, 0);
        pos.lerp(v3(-0.5, 2.0, 9), onYou).lerp(v3(0.5, 2.0, 9), onShop);
        look.lerp(v3(-1.36, 1.6, 0), onYou).lerp(v3(1.36, 1.6, 0), onShop);
        camera.fov = 36;
      } else {
        pos.set(sway - 1.0, 2.25, 10.7); look.set(-1.45, 1.75, 0);
        pos.lerp(v3(-2.6, 2.15, 6.4), onYou).lerp(v3(0.6, 2.2, 6.4), onShop);
        look.lerp(v3(-3.3, 1.85, 0), onYou).lerp(v3(0.75, 1.85, 0), onShop);
        camera.fov = 33;
      }
      camera.position.copy(pos);
      camera.lookAt(look);
    },
  };
}

// ---------- the hidden operation: turn the payment around

function plate(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w * 230; c.height = h * 230;
  const g = c.getContext('2d')!;
  g.scale(230, 230);
  draw(g);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  const m = mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.55, transparent: true, roughness: 0.6, depthWrite: false }), 0, 0, 0, false);
  return m;
}

export function hidden(host: HTMLElement, renderer: THREE.WebGLRenderer, angle: () => number): View {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(33, 1, 0.1, 60);
  backdrop(scene, NIGHT, 0x000000, 0.55);
  scene.environment = nightlight(renderer);
  scene.environmentIntensity = 0.8;
  sun(scene, 4, 9, 7, 1.5, 6);
  const glow = new THREE.PointLight(RED, 0, 20, 2);
  glow.position.set(5, 4, -3);
  scene.add(glow);

  const text = (g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color: string, width: number, weight: number, align: CanvasTextAlign = 'left') => {
    g.font = `${weight} ${size}px "Archivo Variable"`;
    g.fontStretch = (width > 110 ? 'expanded' : 'normal') as CanvasFontStretch;
    g.fillStyle = color; g.textAlign = align;
    g.fillText(s, x, y);
  };
  const group = new THREE.Group();
  const front = mesh(slab(4.6, 2.5, 0.2, 0.18), new THREE.MeshPhysicalMaterial({ color: 0x1b2029, roughness: 0.62, specularIntensity: 0.4 }));
  const p1 = plate(4.2, 2.1, (g) => { text(g, 'Pay 2 XLM', 2.1, 0.74, 0.5, '#fff', 120, 860, 'center'); text(g, 'to the shop', 2.1, 1.12, 0.27, '#c4cad6', 100, 600, 'center'); });
  p1.position.z = 0.104;
  front.add(p1);
  const back = mesh(slab(4.6, 2.5, 0.2, 0.18), new THREE.MeshPhysicalMaterial({ color: 0xb01f14, roughness: 0.6, specularIntensity: 0.4, emissive: 0x5a0a05, emissiveIntensity: 0.6 }));
  back.position.z = -3;
  // Its text hugs whichever edge the visitor is looking past.
  const [backLeft, backRight] = (['left', 'right'] as const).map((side) => {
    const x = side === 'left' ? 0.34 : 3.86;
    const m = plate(4.2, 2.1, (g) => { text(g, 'Add signer', x, 0.62, 0.29, '#fff', 120, 860, side); text(g, 'the shop', x, 1.0, 0.27, '#ffd0cb', 100, 600, side); text(g, 'weight 255', x, 1.32, 0.27, '#ffd0cb', 100, 600, side); });
    m.position.z = 0.104;
    back.add(m);
    return m;
  }) as [THREE.Mesh, THREE.Mesh];
  group.add(front, back);

  // The signature on the front, and the bands that show how far it reaches.
  const orange = new THREE.MeshStandardMaterial({ color: 0, emissive: ORANGE, emissiveIntensity: 1.15 });
  const pts = [[10, 100], [45, 30], [78, 40], [60, 110], [90, 95], [140, 45], [152, 70], [150, 112], [190, 85], [222, 55], [215, 108], [250, 95], [305, 15], [300, 60], [285, 112], [330, 90], [375, 58], [372, 108], [410, 95], [450, 65], [455, 108], [500, 92], [580, 70], [690, 40]].map(([x, y]) => v3((x! - 350) * 0.0058, (70 - y!) * 0.0052 - 0.74, 0.15));
  group.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 320, 0.026, 8), orange));
  const depth = 3.42;
  const zc = -1.5;
  for (const x of [-1.98, 1.98]) group.add(
    mesh(new THREE.BoxGeometry(0.13, 2.72, 0.05), orange, x, 0, zc + depth / 2),
    mesh(new THREE.BoxGeometry(0.13, 2.72, 0.05), orange, x, 0, zc - depth / 2),
    mesh(new THREE.BoxGeometry(0.13, 0.05, depth), orange, x, 1.36, zc),
    mesh(new THREE.BoxGeometry(0.13, 0.05, depth), orange, x, -1.36, zc),
  );
  scene.add(group);
  let y = 0;

  return {
    host, scene, camera,
    update({ t, dt, narrow }: Frame) {
      y = mix(y, angle(), still.matches ? 1 : 1 - Math.exp(-dt * 9));
      const seen = ramp(Math.abs(y), 0.2, 0.75);
      const idle = still.matches ? 0 : Math.sin(t * 0.9) * 0.05 * (1 - seen);
      backRight.visible = y >= 0;
      backLeft.visible = y < 0;
      group.position.set(-0.85 * seen * Math.sign(y), 2.02 + (still.matches ? 0 : Math.sin(t) * 0.03), 1.1 * seen);
      group.rotation.set(0, -y - idle - 0.06, 0);
      glow.intensity = 70 * seen;
      camera.fov = narrow ? 44 : 33;
      camera.position.set(0, 2.7, narrow ? mix(13.6, 17, seen) : mix(9, 10.6, seen));
      camera.lookAt(0, narrow ? 1.1 : mix(1.45, 1.15, seen), 0);
    },
  };
}
