// 3D-інвентар для іконки Sport: гантель, гиря, диск, штанга, терези й фігура з packages/body3d.
// Рендер: ./render.mjs (назва сцени — у hash).
import {
  BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, CylinderGeometry, DirectionalLight, ExtrudeGeometry, Group, HemisphereLight, LatheGeometry,
  Mesh, MeshBasicMaterial, MeshPhysicalMaterial, PCFSoftShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Scene, ShadowMaterial, Shape, SphereGeometry, SRGBColorSpace, TorusGeometry,
  TubeGeometry, Vector2, Vector3, WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { CLIPS } from "../../packages/body3d/src/clips";
import { digits } from "./digits.mjs";
import { BodyModel } from "../../packages/body3d/src/model";
import type { Pose } from "../../packages/body3d/src/pose";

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

const ACC = JSON.parse(new URLSearchParams(location.search).get("acc") ?? "{}") as Record<string, string>;
const scene = new Scene(), root = new Group(); scene.add(root);
const name = decodeURIComponent(location.hash.slice(1));
const cam = { fov: 20, at: V(0, 0, 0), h: 2, az: 0, el: 8, floor: 0 as number | null, light: 1, high: 1.3, env: 0.42 };

/** Людина: пофарбовані групи — помаранчеві, решта — гіпс. */
const human = async (pose: Pose, hot: string[]) => {
  const m = await BodyModel.load("/assets/body.glb");
  m.setPalette({ part: (p) => (p.layer !== "muscle" ? "#ece8dc" : hot.includes(p.group) ? "#ff6410" : "#d6d4cf"), tendon: "#f4f2ee", prop: "#6d7278" });
  m.setProps([]); const s = m.setPose(pose); root.add(m.root); return s.at as Record<string, Vector3>;
};

const P = mat("#e0ded8", 0.55), A = mat("#ffffff", 0.45), D = mat("#2f3338", 0.45, 0.15);
const TOP = { at: V(0.02, 0, 0.3), h: 3.95, el: 89.9, light: 0.44, high: 1.7, env: 0.28 };

/** Плитка з заокругленими кутами, лежить на y = 0; art малює на її верхній грані (координати 0…1 × 0…h/w). */
const slab = (w: number, d: number, t: number, r: number, m: M, art?: (c: CanvasRenderingContext2D) => void) => {
  const g = new Group(), b = Math.min(0.03, t / 3), x = w / 2 - b, y = d / 2 - b, q = Math.max(0.001, r - b), s = new Shape();
  s.moveTo(-x + q, -y); s.lineTo(x - q, -y); s.absarc(x - q, -y + q, q, -Math.PI / 2, 0, false); s.lineTo(x, y - q); s.absarc(x - q, y - q, q, 0, Math.PI / 2, false);
  s.lineTo(-x + q, y); s.absarc(-x + q, y - q, q, Math.PI / 2, Math.PI, false); s.lineTo(-x, -y + q); s.absarc(-x + q, -y + q, q, Math.PI, Math.PI * 1.5, false);
  const e = new ExtrudeGeometry(s, { depth: t - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 6, curveSegments: 20 });
  e.rotateX(-Math.PI / 2); e.translate(0, b, 0); g.add(mesh(e, m));
  if (art) {
    const cv = document.createElement("canvas"); cv.width = 1024; cv.height = Math.round((1024 * d) / w);
    const c = cv.getContext("2d")!; c.scale(1024, 1024); art(c);
    const map = new CanvasTexture(cv); map.colorSpace = SRGBColorSpace; map.anisotropy = 8;
    const p = new Mesh(new PlaneGeometry(w, d), new MeshPhysicalMaterial({ map, transparent: true, roughness: 0.6 })); p.rotation.x = -Math.PI / 2; p.position.y = t + 0.004; p.userData.decal = true; g.add(p);
  }
  return g;
};
const rr = (c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, color: string) => { c.fillStyle = color; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); };
const line = (c: CanvasRenderingContext2D, pts: number[], w: number, color: string) => {
  c.strokeStyle = color; c.lineWidth = w; c.lineCap = "round"; c.lineJoin = "round"; c.beginPath(); for (let i = 0; i < pts.length; i += 2) c[i ? "lineTo" : "moveTo"](pts[i]!, pts[i + 1]!); c.stroke();
};
const pencil = (m: M, len: number) => {
  const g = new Group(), body = mesh(new CylinderGeometry(0.075, 0.075, len, 6), m), tip = mesh(new CylinderGeometry(0.075, 0.018, 0.2, 24), A), lead = mesh(new CylinderGeometry(0.02, 0.004, 0.05, 16), D), cap = disc(0.076, 0.12, 0.02, S);
  tip.position.y = -len / 2 - 0.1; lead.position.y = -len / 2 - 0.215; cap.position.y = len / 2 + 0.05; g.add(body, tip, lead, cap); g.rotation.x = Math.PI / 2; const o = new Group(); o.add(g); return o;
};
const coin = (r: number, m: M) => {
  const g = new Group(), rim = mesh(new TorusGeometry(r * 0.93, r * 0.055, 16, 90), m); rim.rotation.x = Math.PI / 2; rim.position.y = 0.075;
  const sign = slab(r * 1.7, r * 1.7, 0.01, r * 0.8, m, (c) => { c.save(); c.scale(1 / 1024, 1 / 1024); c.font = "700 720px O"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillStyle = "#fff"; c.fillText("₴", 512, 540); c.restore(); });
  sign.children[0]!.visible = false; sign.position.y = 0.055; g.add(disc(r, 0.13, 0.03, m), rim, sign); return g;
};
const INK = "#2b2f34", SOFT = "#c3c6ca";
const font = (px: number) => `800 ${px}px F`;

const lying = (disk: M, bell: M) => {
  root.add(put(plate(0.66, 0.34, disk), 0.56, 0.17, -0.62), put(kettlebell(O, O, 0.98), -0.56, 0.54, 0.36, -Math.PI / 2, 0, 0.16), put(dumbbell(bell, bell, 0.66), 0.5, 0.42, 0.16, 0, 0.2, 0));
  Object.assign(cam, { at: V(0.02, 0, 0.3), ...TOP });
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
  topwhite: () => lying(P, P), // білі на чорному
  // — інші додатки екосистеми: ACC — акцент додатка, усе лежить на темному склі —
  finance() {
    const acc = mat(ACC.finance, 0.45);
    root.add(put(slab(1.72, 1.08, 0.07, 0.14, A, (c) => { rr(c, 0.09, 0.12, 0.15, 0.115, 0.03, "#aeb4ba"); line(c, [0.09, 0.42, 0.5, 0.42], 0.035, SOFT); line(c, [0.09, 0.51, 0.32, 0.51], 0.03, SOFT); }), -0.3, 0.02, -0.62, 0, 0.2, 0));
    const at: [number, number, number][] = [[0.62, 0, 0.18], [0.66, 0.13, 0.14], [0.6, 0.26, 0.17], [-0.42, 0.08, 0.34]];
    for (const [x, y, z] of at) root.add(put(coin(0.5, acc), x, y + 0.075, z)); Object.assign(cam, TOP);
  },
  finance2() {
    const acc = mat(ACC.finance, 0.45), key = [A, A, D, A, A, D, A, A, acc];
    key.forEach((m, i) => root.add(put(slab(0.8, 0.62, 0.2, 0.16, m, (c) => {
      const sign = "78+45−12="[i]!, color = i === 8 || i % 3 < 2 ? INK : "#fff";
      if (i % 3 < 2) { c.save(); c.scale(1 / 1024, 1 / 1024); c.font = font(560); c.textAlign = "center"; c.fillStyle = color; c.fillText(sign, 512, 595); c.restore(); }
      else if (i === 8) for (const y of [0.31, 0.48]) line(c, [0.34, y, 0.66, y], 0.075, color);
      else { line(c, [0.35, 0.39, 0.65, 0.39], 0.075, color); if (i === 2) line(c, [0.5, 0.24, 0.5, 0.54], 0.075, color); }
    }), ((i % 3) - 1) * 0.92, 0, Math.floor(i / 3) * 0.74 + 0.08)));
    Object.assign(cam, TOP);
  },
  workspace() {
    const g = ACC.workspace;
    root.add(put(slab(1.62, 1.95, 0.1, 0.16, A, (c) => { [0.3, 0.58, 0.86].forEach((y, i) => { if (i < 2) { rr(c, 0.1, y - 0.09, 0.18, 0.18, 0.05, g); line(c, [0.145, y, 0.18, y + 0.035, 0.24, y - 0.035], 0.034, "#fff"); } else { c.strokeStyle = "#8d949c"; c.lineWidth = 0.028; c.beginPath(); c.roundRect(0.114, y - 0.076, 0.152, 0.152, 0.04); c.stroke(); } line(c, [0.38, y, i === 1 ? 0.7 : 0.84, y], 0.055, i < 2 ? SOFT : INK); }); }), -0.28, 0, -0.18, 0, 0.07, 0));
    root.add(put(slab(0.62, 0.22, 0.2, 0.07, S), -0.36, 0.02, -1.13, 0, 0.07, 0), put(pencil(mat(g, 0.45), 1.35), 0.95, 0.1, -0.12, 0, -0.22, 0)); Object.assign(cam, TOP);
  },
  workspace2() {
    const g = ACC.workspace;
    root.add(put(disc(1.12, 0.24, 0.08, A), 0, 0.12, -0.14));
    const arc = new Shape(); arc.absarc(0, 0, 0.98, Math.PI / 2, Math.PI / 2 - Math.PI * 1.25, true); arc.absarc(0, 0, 0.68, Math.PI / 2 - Math.PI * 1.25, Math.PI / 2, false);
    const e = new ExtrudeGeometry(arc, { depth: 0.04, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, curveSegments: 90 }); e.rotateX(-Math.PI / 2); root.add(put(mesh(e, mat(g, 0.45)), 0, 0.24, -0.14));
    root.add(put(slab(0.84, 0.84, 0.02, 0.3, A, (c) => line(c, [0.24, 0.52, 0.43, 0.7, 0.78, 0.32], 0.14, INK)), 0, 0.235, -0.14)); Object.assign(cam, TOP);
  },
  study() {
    const g = ACC.study, page = (s: number) => {
      const p: Vector2[] = [], n = 24; for (let i = 0; i <= n; i++) { const x = i / n; p.push(new Vector2(x * 1.12, 0.09 + 0.2 * Math.sin(Math.min(1, x * 1.25) * Math.PI) * (1 - x * 0.55))); }
      const sh = new Shape(); sh.moveTo(0, 0); for (const q of p) sh.lineTo(q.x, q.y); sh.lineTo(1.12, 0); sh.closePath();
      const e = new ExtrudeGeometry(sh, { depth: 1.62, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2 }); e.translate(0, 0, -0.81); if (s < 0) e.rotateY(Math.PI);
      const o = new Group(); o.add(mesh(e, A)); return o;
    };
    const book = new Group(); book.add(put(slab(2.42, 1.8, 0.05, 0.1, mat(g, 0.45)), 0, 0, 0), put(page(1), 0.015, 0.05, 0), put(page(-1), -0.015, 0.05, 0));
    const lines = (left: boolean) => (c: CanvasRenderingContext2D) => { for (let i = 0; i < 5; i++) { const y = 0.24 + i * 0.235, hot = left ? i === 0 : i === 2; line(c, [left ? 0.13 : 0.24, y, (left ? 0.72 : 0.84) - (i === 4 ? 0.28 : 0), y], hot ? 0.105 : 0.07, hot ? g : SOFT); } };
    book.add(put(slab(1.04, 1.5, 0.002, 0.02, A, lines(true)), -0.58, 0.32, 0), put(slab(1.04, 1.5, 0.002, 0.02, A, lines(false)), 0.58, 0.32, 0)); for (const o of book.children.slice(-2)) o.children[0]!.visible = false;
    book.add(put(slab(0.15, 0.95, 0.02, 0.02, mat(g, 0.45)), 0, 0.24, 0.62));
    root.add(put(book, 0, 0, -0.26, 0, 0.0, 0)); Object.assign(cam, TOP);
  },
  study2() {
    const g = ACC.study, t = (s: string, color: string) => (c: CanvasRenderingContext2D) => { c.save(); c.scale(1 / 1024, 1 / 1024); c.font = font(760); c.textAlign = "center"; c.textBaseline = "alphabetic"; c.fillStyle = color; c.fillText(s, 512, 900); c.restore(); };
    root.add(put(slab(1.3, 1.62, 0.08, 0.2, A, t("Ї", INK)), 0.52, 0, -0.32, 0, -0.2, 0), put(slab(1.3, 1.62, 0.08, 0.2, mat(g, 0.45), t("A", "#fff")), -0.5, 0.12, -0.16, 0, 0.13, 0)); Object.assign(cam, TOP);
  },
  archive() {
    const g = ACC.archive;
    root.add(put(slab(1.28, 1.5, 0.05, 0.08, A, (c) => { for (let i = 0; i < 5; i++) line(c, [0.52, 0.2 + i * 0.17, i % 2 ? 0.78 : 0.88, 0.2 + i * 0.17], 0.05, SOFT); }), 0.66, 0, -0.42, 0, -0.2, 0));
    root.add(put(slab(1.42, 1.5, 0.06, 0.08, A, (c) => { rr(c, 0.07, 0.07, 0.86, 0.76, 0.03, "#dfe6ee"); c.save(); c.beginPath(); c.roundRect(0.07, 0.07, 0.86, 0.76, 0.03); c.clip(); c.fillStyle = "#fff"; c.beginPath(); c.arc(0.7, 0.27, 0.085, 0, 7); c.fill(); c.fillStyle = "#9fb4cc"; c.beginPath(); c.moveTo(0.3, 0.85); c.lineTo(0.68, 0.42); c.lineTo(1.1, 0.85); c.fill(); c.fillStyle = g; c.beginPath(); c.moveTo(-0.1, 0.85); c.lineTo(0.34, 0.33); c.lineTo(0.8, 0.85); c.fill(); c.restore(); }), -0.5, 0.07, -0.5, 0, 0.14, 0));
    root.add(put(slab(1.06, 0.76, 0.14, 0.2, mat(g, 0.45), (c) => { c.fillStyle = "#fff"; c.strokeStyle = "#fff"; c.lineWidth = 0.05; c.lineJoin = "round"; c.beginPath(); c.moveTo(0.41, 0.2); c.lineTo(0.41, 0.52); c.lineTo(0.66, 0.36); c.closePath(); c.fill(); c.stroke(); }), 0.5, 0.14, 0.36, 0, -0.06, 0)); Object.assign(cam, TOP);
  },
  archive2() {
    const g = ACC.archive, wall = (w: number, d: number, x: number, z: number) => put(slab(w, d, 0.5, 0.04, A), x, 0, z);
    root.add(put(slab(2.3, 1.7, 0.04, 0.1, mat("#8b9096")), 0, 0, -0.2), wall(2.34, 0.13, 0, -1.02), wall(2.34, 0.13, 0, 0.62), wall(0.13, 1.7, -1.11, -0.2), wall(0.13, 1.7, 1.11, -0.2));
    const cols = [A, mat(g, 0.45), A, mat("#7d848c"), mat(g, 0.45), A]; cols.forEach((m, i) => root.add(put(slab(1.86 - (i % 2) * 0.12, 0.2, 0.42 + i * 0.03, 0.05, m), 0, 0.02, -0.82 + i * 0.25)));
    Object.assign(cam, TOP);
  },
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
await Promise.all([document.fonts.load("800 40px F", "AЇ7"), document.fonts.load("800 40px F", "A7"), document.fonts.load("700 40px O", "₴")]); await scenes[name]!();

const r = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
r.setPixelRatio(1); r.setSize(innerWidth, innerHeight); r.shadowMap.enabled = true; r.shadowMap.type = PCFSoftShadowMap; document.body.append(r.domElement);
scene.environment = new PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = cam.env;
scene.add(new HemisphereLight("#ffffff", "#50545c", 0.5));
const az = (cam.az * Math.PI) / 180, el = (cam.el * Math.PI) / 180, k = cam.h;
const key = new DirectionalLight("#fff4e8", 2.45), rim = new DirectionalLight(new Color("#cfe0ff"), 1.7);
const dir = (a: number, y: number, d: number) => V(Math.sin(az + a) * d, y, Math.cos(az + a) * d).multiplyScalar(k).add(cam.at);
key.intensity *= cam.light; key.position.copy(dir(-0.75, cam.high, 1.3)); rim.position.copy(dir(2.5, 1.1, 1.5));
for (const l of [key, rim]) { l.target.position.copy(cam.at); scene.add(l, l.target); }
key.castShadow = true; key.shadow.mapSize.set(4096, 4096); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.004 * k; key.shadow.radius = 6;
Object.assign(key.shadow.camera, { left: -k, right: k, top: k, bottom: -k, near: 0.05, far: k * 5 });
root.traverse((m) => { if (m instanceof Mesh && !m.userData.flat) { m.castShadow = !m.userData.decal; m.receiveShadow = true; } });
if (cam.floor !== null) { const f = new Mesh(new PlaneGeometry(k * 8, k * 8), new ShadowMaterial({ opacity: 0.42 })); f.rotation.x = -Math.PI / 2; f.position.y = cam.floor; f.receiveShadow = true; scene.add(f); }
const d = cam.h / 2 / Math.tan((cam.fov * Math.PI) / 360), c = new PerspectiveCamera(cam.fov, innerWidth / innerHeight, 0.05, 60);
c.position.set(cam.at.x + Math.sin(az) * Math.cos(el) * d, cam.at.y + Math.sin(el) * d, cam.at.z + Math.cos(az) * Math.cos(el) * d); c.lookAt(cam.at);
scene.updateMatrixWorld(true); r.render(scene, c);
Object.assign(window, { done: true });
