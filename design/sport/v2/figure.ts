import { AmbientLight, Color, DirectionalLight, HemisphereLight, Mesh, PCFSoftShadowMap, PerspectiveCamera, PlaneGeometry, Scene, ShadowMaterial, Vector3, WebGLRenderer } from "three";
import { CLIPS, poseAt } from "../../../packages/body3d/src/clips";
import { BodyModel } from "../../../packages/body3d/src/model";
import { PARTS } from "../../../packages/body3d/src/parts";
const o = JSON.parse(decodeURIComponent(location.hash.slice(1)));
const model = await BodyModel.load("/assets/body.glb");
const pr = new Set(o.main ?? []), se = new Set(o.sec ?? []);
const hit = (p: any, s: Set<string>) => s.has(p.group) || [...s].some((x) => x.startsWith("~") && p.name.includes(x.slice(1)) && (!p.name.includes("hand") || x.includes("hand")));
model.setPalette({
  part: (p) => {
    const bone = p.layer !== "muscle";
    if (bone && (o.bones ?? []).some((x: string) => p.name.includes(x))) return "#ff6410"; if (o.only && !(o.only as string[]).some((x) => p.name.includes(x))) return null;
    if (bone) return o.xray && p.layer === "tendon" ? null : "#ece8dc";
    const lv = o.lv?.[p.group];
    if (lv !== undefined) return ["#cfcdc8", "#ffd0b0", "#ffa06a", "#ff7f38", "#ff6410"][lv]!;
    if (hit(p, pr)) return "#ff6410";
    if (hit(p, se)) return "#ffa477";
    return o.xray ? null : "#cfcdc8";
  },
  tendon: "#f4f2ee", prop: "#6d7278",
});
const scene = new Scene();
scene.add(new HemisphereLight("#ffffff", "#50545c", 0.95), new AmbientLight("#fff", 0.12));
const key = new DirectionalLight("#fff6ec", 3.1), rim = new DirectionalLight("#cfe0ff", 1.5);
key.castShadow = true; key.shadow.mapSize.set(4096, 4096); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.004; key.shadow.radius = 5;
Object.assign(key.shadow.camera, { left: -1.4, right: 1.4, top: 1.4, bottom: -1.4, near: 0.1, far: 9 });
scene.add(key, key.target, rim, rim.target, model.root);
const clip = o.clip ? (CLIPS as any)[o.clip] : null;
model.setProps(o.props === false ? [] : (clip?.props ?? []));
const pose = clip ? poseAt(clip, o.t ?? 0) : (o.pose ?? { arm: { raise: 14, plane: 0, elbow: 8 } });
const s = model.setPose(pose, o.posture);
model.root.traverse((m: any) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
if (o.floor !== false) { const f = new Mesh(new PlaneGeometry(12, 12), new ShadowMaterial({ opacity: 0.38 })); f.rotation.x = -Math.PI / 2; f.position.y = -0.012; f.receiveShadow = true; scene.add(f); }
const b = model.bounds(clip ? clip.keys : [pose]);
const c = o.at ? new Vector3(...(o.at as [number, number, number])) : o.joint ? s.at[o.joint]!.clone() : b.center;
if (o.off) c.add(new Vector3(...(o.off as [number, number, number])));
const h = o.h ?? b.radius * 2 * (o.zoom ?? 1); const fov = 22; const d = h / 2 / Math.tan((fov / 2) * Math.PI / 180);
const cam = new PerspectiveCamera(fov, innerWidth / innerHeight, 0.05, 40);
const az = ((o.az ?? clip?.view ?? 20) * Math.PI) / 180, el = ((o.el ?? 6) * Math.PI) / 180;
cam.position.set(c.x + Math.sin(az) * Math.cos(el) * d, c.y + Math.sin(el) * d, c.z + Math.cos(az) * Math.cos(el) * d);
cam.lookAt(c);
const L = (a: number, y: number, r: number) => new Vector3(Math.sin(az + a) * r, y, Math.cos(az + a) * r).add(new Vector3(c.x, 0, c.z));
key.position.copy(L(-0.75, 3.1, 2.6)); key.target.position.copy(c); rim.position.copy(L(2.5, 2.2, 3)); rim.target.position.copy(c);
const r = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
r.setPixelRatio(devicePixelRatio); r.setSize(innerWidth, innerHeight); r.shadowMap.enabled = true; r.shadowMap.type = PCFSoftShadowMap;
document.body.append(r.domElement); scene.updateMatrixWorld(true); r.render(scene, cam);
const px = (v: Vector3) => { const p = v.clone().project(cam); return [Math.round((p.x + 1) / 2 * innerWidth), Math.round((1 - p.y) / 2 * innerHeight)]; };
const pts: any = {};
for (const [n, v] of Object.entries(s.at)) pts[n] = px(v as Vector3);
const sum: any = {};
model.root.traverse((m: any) => { if (m.name !== "muscles") return; const a = m.geometry.attributes._part; const v = new Vector3();
  for (let i = 0; i < a.count; i += 7) { const p = PARTS[a.getX(i)]!; if (p.group === "other") continue; m.getVertexPosition(i, v); const k = `${p.group}-${p.side}`; (sum[k] ??= [new Vector3(), 0]); sum[k][0].add(v); sum[k][1]++; } });
for (const [k, [v, n]] of Object.entries(sum) as any) pts[k] = px(v.divideScalar(n));
(window as any).done = pts;
