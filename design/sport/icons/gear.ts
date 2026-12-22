// 3D-інвентар для іконки Sport: гантель, гиря, диск, штанга, терези й фігура з packages/body3d.
// Рендер: ./render.mjs (назва сцени — у hash).
import {
  BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, DirectionalLight, ExtrudeGeometry, Group, HemisphereLight, LatheGeometry,
  Mesh, MeshBasicMaterial, MeshPhysicalMaterial, PCFSoftShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Scene, ShadowMaterial, Shape, SphereGeometry,
  TubeGeometry, Vector2, Vector3, WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { CLIPS } from "../../../packages/body3d/src/clips";
import { digits } from "./digits.mjs";
import { BodyModel } from "../../../packages/body3d/src/model";
import type { Pose } from "../../../packages/body3d/src/pose";

const mat = (c: string, roughness = 0.62, metalness = 0) => new MeshPhysicalMaterial({ color: c, roughness, metalness });
const W = mat("#e4e2dc"), O = mat("#ff5a08", 0.5), K = mat("#41464c", 0.5, 0.2), S = mat("#b9bdc2", 0.32, 0.75);
type M = MeshPhysicalMaterial;
const mesh = (g: BufferGeometry, m: M) => new Mesh(g, m);
const V = (x: number, y: number, z: number) => new Vector3(x, y, z);

/** Тіло обертання навколо Y із заокругленими кутами. */
const disc = (r: number, h: number, b: number, m: M, hole = 0) => {
  const p: Vector2[] = [];
  const arc = (cx: number, cy: number, rr: number, a0: number, a1: number) => {
    for (let i = 0; i <= 10; i++) { const a = a0 + ((a1 - a0) * i) / 10; p.push(new Vector2(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr)); }
  };
  p.push(new Vector2(hole, -h / 2)); arc(r - b, -h / 2 + b, b, -Math.PI / 2, 0); arc(r - b, h / 2 - b, b, 0, Math.PI / 2); p.push(new Vector2(hole, h / 2));
  if (hole) p.push(new Vector2(hole, -h / 2));
  return mesh(new LatheGeometry(p, 96), m);
};
const bar = (r: number, len: number, m: M) => mesh(new CylinderGeometry(r, r, len, 40), m);

/** Млинець: борт, заглиблення й втулка; вісь — Y. */
const plate = (r: number, h: number, m: M, hub: M = S) => {
  const g = new Group(), p: Vector2[] = [];
  const q: [number, number][] = [[0.16, 0.5], [0.3, 0.5], [0.34, 0.3], [0.7, 0.3], [0.76, 0.5], [0.95, 0.5], [0.985, 0.44], [1, 0.3], [1, -0.3], [0.985, -0.44], [0.95, -0.5], [0.76, -0.5], [0.7, -0.3], [0.34, -0.3], [0.3, -0.5], [0.16, -0.5]];
  for (const [x, y] of q.reverse()) p.push(new Vector2(x * r, y * h));
  const body = mesh(new LatheGeometry(p, 128), m); body.material = m;
  g.add(body, disc(r * 0.17, h * 1.12, h * 0.06, hub, r * 0.08));
  return g;
};

/** Шестигранна гантель; вісь — X. */
const dumbbell = (head: M, head2: M = head, k = 1) => {
  const g = new Group();
  const hex = new Shape(); const r = 0.4 * k;
  for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; hex[i ? "lineTo" : "moveTo"](Math.cos(a) * r, Math.sin(a) * r); }
  hex.closePath();
  for (const s of [-1, 1]) {
    const e = new ExtrudeGeometry(hex, { depth: 0.36 * k, bevelEnabled: true, bevelSize: 0.07 * k, bevelThickness: 0.07 * k, bevelSegments: 8, curveSegments: 1 });
    e.translate(0, 0, -0.18 * k); e.rotateY(Math.PI / 2);
    const h = mesh(e, s < 0 ? head : head2); h.position.x = s * 0.62 * k;
    const cap = disc(0.2 * k, 0.06 * k, 0.02 * k, S); cap.rotation.z = Math.PI / 2; cap.position.x = s * 0.88 * k;
    g.add(h, cap);
  }
  const p: Vector2[] = []; for (let i = 0; i <= 24; i++) { const t = i / 24 - 0.5; p.push(new Vector2((0.105 + 0.022 * Math.cos(t * Math.PI * 2)) * k, t * 0.84 * k)); }
  const grip = mesh(new LatheGeometry(p, 48), S); grip.rotation.z = Math.PI / 2; g.add(grip);
  return g;
};

/** Гиря; дно на y = 0, висота ≈ 1,5. */
const kettlebell = (body: M, handle: M = body, k = 1) => {
  const g = new Group(), p: Vector2[] = [new Vector2(0, 0.02), new Vector2(0.3, 0.02), new Vector2(0.34, 0.045)];
  for (let i = 0; i <= 40; i++) { const a = -0.86 + (i / 40) * (Math.PI / 2 + 0.86); p.push(new Vector2(Math.max(0, Math.cos(a) * 0.55), 0.5 + Math.sin(a) * 0.55)); }
  g.add(mesh(new LatheGeometry(p, 96), body));
  const c = new CatmullRomCurve3([V(-0.3, 0.78, 0), V(-0.385, 1.06, 0), V(-0.34, 1.32, 0), V(-0.16, 1.43, 0), V(0.16, 1.43, 0), V(0.34, 1.32, 0), V(0.385, 1.06, 0), V(0.3, 0.78, 0)]);
  g.add(mesh(new TubeGeometry(c, 90, 0.098, 28), handle));
  g.scale.setScalar(k);
  return g;
};

const put = <T extends Group | Mesh>(o: T, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => { o.position.set(x, y, z); o.rotation.set(rx, ry, rz); return o; };
/** Нитка або ланцюг між точками. */
const cord = (a: Vector3, b: Vector3, r: number, m: M = S) => {
  const o = bar(r, a.distanceTo(b), m); o.position.copy(a).add(b).multiplyScalar(0.5); o.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize()); return o;
};
/** Шалька на трьох нитках: чаша радіуса r під точкою a на відстані d. */
const pan = (a: Vector3, r: number, d: number, m: M = W, t = 0.012) => {
  const g = new Group(), p: Vector2[] = [];
  for (let i = 0; i <= 20; i++) { const x = i / 20; p.push(new Vector2(x * r, 0.2 * r * x ** 3)); }
  for (let i = 20; i >= 0; i--) { const x = i / 20; p.push(new Vector2(x * r * 0.97, 0.2 * r * x ** 3 + 0.05 * r)); }
  g.add(put(mesh(new LatheGeometry(p, 96), m), a.x, a.y - d, a.z));
  for (const q of [30, 150, 270]) { const s = (q * Math.PI) / 180; g.add(cord(a, V(a.x + Math.cos(s) * r * 0.97, a.y - d + 0.22 * r, a.z + Math.sin(s) * r * 0.97), t)); }
  return g;
};

const scene = new Scene(), root = new Group(); scene.add(root);
const name = decodeURIComponent(location.hash.slice(1));
const cam = { fov: 20, at: V(0, 0, 0), h: 2, az: 0, el: 8, floor: 0 as number | null, light: 1, high: 1.3 };

/** Людина: пофарбовані групи — помаранчеві, решта — гіпс. */
const human = async (pose: Pose, hot: string[]) => {
  const m = await BodyModel.load("/assets/body.glb");
  m.setPalette({ part: (p) => (p.layer !== "muscle" ? "#ece8dc" : hot.includes(p.group) ? "#ff6410" : "#d6d4cf"), tendon: "#f4f2ee", prop: "#6d7278" });
  m.setProps([]); const s = m.setPose(pose); root.add(m.root); return s.at as Record<string, Vector3>;
};

const lying = (disk: M, bell: M) => {
  root.add(put(plate(0.66, 0.2, disk), 0.56, 0.1, -0.62), put(kettlebell(O, O, 0.98), -0.56, 0.54, 0.36, -Math.PI / 2, 0, 0.16), put(dumbbell(bell, bell, 0.66), 0.5, 0.42, 0.16, 0, 0.2, 0));
  Object.assign(cam, { at: V(0.02, 0, 0.3), h: 3.95, el: 89.9, light: 0.62, high: 2.6 });
};

const scenes: Record<string, () => void | Promise<void>> = {
  dumbbell() {
    root.add(put(dumbbell(O, W), 0, 0, 0, 0.35, -0.62, 0.5)); Object.assign(cam, { at: V(0, 0.09, 0), h: 2.3, el: 10, floor: null });
  },
  kettlebell() {
    root.add(put(kettlebell(O, W), 0, 0, 0, 0, -0.35, 0)); Object.assign(cam, { at: V(0, 0.75, 0), h: 2.08, el: 7 });
  },
  set() {
    root.add(put(plate(0.74, 0.2, W), 0.3, 0.73, -0.62, Math.PI / 2 - 0.1, 0, 0));
    root.add(put(kettlebell(O, O, 0.92), -0.38, 0, 0, 0, 0.3, 0), put(dumbbell(K, K, 0.66), 0.42, 0.27, 0.5, 0, 0.42, 0));
    Object.assign(cam, { at: V(0.02, 0.68, 0), h: 2.35, el: 11 });
  },
  scales() {
    root.add(put(disc(0.46, 0.13, 0.05, W), 0, 0.065, 0), put(disc(0.27, 0.12, 0.05, W), 0, 0.18, 0), put(bar(0.07, 1.4, S), 0, 0.86, 0), put(mesh(new SphereGeometry(0.13, 40, 30), W), 0, 1.6, 0));
    const t = 0.16, L = 0.8, l = V(-L * Math.cos(t), 1.5 - L * Math.sin(t), 0), r = V(L * Math.cos(t), 1.5 + L * Math.sin(t), 0);
    root.add(cord(l, r, 0.062, W)); for (const e of [l, r]) root.add(put(mesh(new SphereGeometry(0.09, 30, 20), S), e.x, e.y, 0));
    root.add(pan(l, 0.42, 0.9, W, 0.018), pan(r, 0.42, 0.9, W, 0.018));
    root.add(put(kettlebell(O, O, 0.5), l.x, l.y - 0.88, 0, 0, 0.3, 0), put(dumbbell(W, W, 0.36), r.x, r.y - 0.71, 0, 0, 0.5, 0));
    Object.assign(cam, { at: V(0, 0.86, 0), h: 2.75, el: 7 });
  },
  async humanscales() {
    const at = await human({ arm: { raise: 97, plane: 88, elbow: 4, pron: 10 }, foot: { at: [0.13, 0.062, 0.03], yaw: 14 }, grip: 0.9 }, ["delts", "traps", "chest"]);
    const hang = (n: string) => at[n]!.clone().add(V(Math.sign(at[n]!.x) * 0.07, -0.03, 0)), l = hang("hand_l"), r = hang("hand_r");
    root.add(pan(l, 0.27, 0.7, W, 0.011), pan(r, 0.27, 0.7, W, 0.011));
    root.add(put(kettlebell(O, O, 0.34), l.x, l.y - 0.69, 0, 0, 0.3, 0), put(dumbbell(O, O, 0.235), r.x, r.y - 0.57, 0, 0, 0.45, 0));
    Object.assign(cam, { at: V(0, 0.9, 0), h: 2.42, el: 4 });
  },
  /** Коромисло на плечах: штанга замість балки терезів. */
  async yoke() {
    const at = await human(CLIPS.squat!.keys[0]!, ["delts", "chest", "quads"]);
    const h = at.f3a_l!, y = h.y, z = h.z, l = V(0.62, y, z), r = V(-0.62, y, z);
    root.add(cord(V(-0.7, y, z), V(0.7, y, z), 0.022, S)); for (const e of [l, r]) root.add(put(mesh(new SphereGeometry(0.045, 30, 20), W), e.x, e.y, e.z));
    root.add(pan(l, 0.27, 0.62, W, 0.011), pan(r, 0.27, 0.62, W, 0.011));
    root.add(put(kettlebell(O, O, 0.35), l.x, y - 0.61, z, 0, 0.3, 0), put(dumbbell(O, O, 0.24), r.x, y - 0.49, z, 0, 0.45, 0));
    Object.assign(cam, { at: V(0, 1.12, 0), h: 1.98, el: 3, floor: null });
  },
  /** Інвентар лежить на вагах, вигляд рівно згори; самі ваги — тло зі scales.mjs. */
  top: () => lying(K, K), // темний млинець і гантель на білому склі
  topwhite: () => lying(W, W), // білі на чорному
  /** Набір стоїть на вагах, вигляд спереду згори. */
  onscale() {
    const sq = new Shape(), a = 1.12, q = 0.3;
    sq.moveTo(-a + q, -a); sq.lineTo(a - q, -a); sq.quadraticCurveTo(a, -a, a, -a + q); sq.lineTo(a, a - q); sq.quadraticCurveTo(a, a, a - q, a); sq.lineTo(-a + q, a); sq.quadraticCurveTo(-a, a, -a, a - q); sq.lineTo(-a, -a + q); sq.quadraticCurveTo(-a, -a, -a + q, -a);
    const e = new ExtrudeGeometry(sq, { depth: 0.09, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 8, curveSegments: 24 }); e.rotateX(-Math.PI / 2);
    root.add(put(mesh(e, mat("#d2d0cb", 0.35)), 0, 0.03, 0));
    const led = new MeshBasicMaterial({ color: "#ff5a08" }), T = 0.155;
    for (const p of digits("61.50", 0.31, 0.52, 0.085)) { const g = new ExtrudeGeometry(new Shape(p.map(([x, y]: number[]) => new Vector2(x!, -y!))), { depth: 0.002, bevelEnabled: false }); g.rotateX(-Math.PI / 2); const m = put(new Mesh(g, led), 0, T, 0.72); m.userData.flat = true; root.add(m); }
    const set = new Group();
    set.add(put(plate(0.6, 0.17, W), 0.24, 0.59, -0.62, Math.PI / 2 - 0.1, 0, 0), put(kettlebell(O, O, 0.76), -0.36, 0, -0.12, 0, 0.3, 0), put(dumbbell(K, K, 0.5), 0.42, 0.2, 0.12, 0, 0.42, 0));
    set.scale.setScalar(0.95); root.add(put(set, 0, 0.15, -0.2)); Object.assign(cam, { at: V(0, 0.33, -0.02), h: 2.95, el: 46, light: 0.72, high: 1.8 });
  },
  async barbell() {
    await human({ foot: { at: [0.16, 0.062, 0.03], yaw: 16 }, hand: { at: [0.4, 1.86, 0.06], palm: [0, 0, 1], bend: [1, -1, 0] }, grip: 0.95 }, ["delts", "chest", "quads"]);
    const g = new Group(); g.add(put(bar(0.02, 1.86, S), 0, 0, 0, 0, 0, Math.PI / 2));
    for (const s of [-1, 1]) g.add(put(plate(0.34, 0.09, O), s * 0.64, 0, 0, 0, 0, Math.PI / 2), put(plate(0.24, 0.07, W), s * 0.74, 0, 0, 0, 0, Math.PI / 2));
    root.add(put(g, 0, 1.89, 0.08)); Object.assign(cam, { at: V(0, 1.06, 0), h: 2.8, el: 3, az: 28 });
  },
  async carry() {
    const at = await human({ foot: { at: [0.13, 0.062, 0.03], yaw: 14 }, arm: { raise: 19, plane: 90, elbow: 6 }, grip: 0.95 }, ["traps", "delts", "quads"]);
    for (const n of ["l", "r"]) { const h = at[`hand_${n}`]!; root.add(put(kettlebell(O, O, 0.36), h.x + Math.sign(h.x) * 0.03, h.y - 0.6, h.z, 0, 1.2, 0)); }
    Object.assign(cam, { at: V(0, 0.9, 0), h: 2.16, el: 3 });
  },
};
await scenes[name]!();

const r = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
r.setPixelRatio(1); r.setSize(innerWidth, innerHeight); r.shadowMap.enabled = true; r.shadowMap.type = PCFSoftShadowMap; document.body.append(r.domElement);
scene.environment = new PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.42;
scene.add(new HemisphereLight("#ffffff", "#50545c", 0.5));
const az = (cam.az * Math.PI) / 180, el = (cam.el * Math.PI) / 180, k = cam.h;
const key = new DirectionalLight("#fff4e8", 2.45), rim = new DirectionalLight(new Color("#cfe0ff"), 1.7);
const dir = (a: number, y: number, d: number) => V(Math.sin(az + a) * d, y, Math.cos(az + a) * d).multiplyScalar(k).add(cam.at);
key.intensity *= cam.light; key.position.copy(dir(-0.75, cam.high, 1.3)); rim.position.copy(dir(2.5, 1.1, 1.5));
for (const l of [key, rim]) { l.target.position.copy(cam.at); scene.add(l, l.target); }
key.castShadow = true; key.shadow.mapSize.set(4096, 4096); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.004 * k; key.shadow.radius = 6;
Object.assign(key.shadow.camera, { left: -k, right: k, top: k, bottom: -k, near: 0.05, far: k * 5 });
root.traverse((m) => { if (m instanceof Mesh && !m.userData.flat) { m.castShadow = true; m.receiveShadow = true; } });
if (cam.floor !== null) { const f = new Mesh(new PlaneGeometry(k * 8, k * 8), new ShadowMaterial({ opacity: 0.42 })); f.rotation.x = -Math.PI / 2; f.position.y = cam.floor; f.receiveShadow = true; scene.add(f); }
const d = cam.h / 2 / Math.tan((cam.fov * Math.PI) / 360), c = new PerspectiveCamera(cam.fov, innerWidth / innerHeight, 0.05, 60);
c.position.set(cam.at.x + Math.sin(az) * Math.cos(el) * d, cam.at.y + Math.sin(el) * d, cam.at.z + Math.cos(az) * Math.cos(el) * d); c.lookAt(cam.at);
scene.updateMatrixWorld(true); r.render(scene, c);
Object.assign(window, { done: true });
