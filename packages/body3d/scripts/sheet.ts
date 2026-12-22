// Контактний аркуш для перевірки очима: кожна вправа у двох крайніх позах.
import {
  Color,
  DirectionalLight,
  HemisphereLight,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from "three";
import { CLIPS, type ClipId, poseAt } from "../src/clips";
import { BodyModel } from "../src/model";

const q = new URLSearchParams(location.search);
const ids = (q.get("ids")?.split(",") ?? Object.keys(CLIPS)) as ClipId[];
const layer = q.get("layer") ?? "muscles";
const posture = JSON.parse(q.get("posture") ?? "{}");
const W = Number(q.get("w") ?? 210);
const H = Number(q.get("h") ?? 300);
const cols = Math.floor(innerWidth / W);
const model = await BodyModel.load("/assets/body.glb");
model.setPalette({
  part: (p) =>
    p.layer === "muscle"
      ? layer === "bones"
        ? null
        : "#b8443f"
      : layer === "bones" && p.layer === "tendon"
        ? null
        : "#e4dcc4",
  tendon: "#e8e2d2",
  prop: "#8a8f98",
});
const scene = new Scene();
scene.background = new Color("#1a1a1f");
scene.add(new HemisphereLight("#fff", "#667", 2));
const sun = new DirectionalLight("#fff", 2.4);
scene.add(sun, model.root);
const r = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
r.setSize(innerWidth, innerHeight);
document.body.append(r.domElement);
r.setScissorTest(true);
let i = 0;
for (const id of ids) {
  const clip = CLIPS[id];
  model.setProps(("props" in clip ? clip.props : undefined) ?? []);
  for (const t of [0, 1 / clip.keys.length]) {
    const s = model.setPose(poseAt(clip, t), posture);
    const x = (i % cols) * W;
    const y = innerHeight - (Math.floor(i / cols) + 1) * H;
    const az = (Number(q.get("az") ?? clip.view) * Math.PI) / 180;
    const focus = "focus" in clip ? clip.focus : undefined;
    const f = model.bounds(clip.keys);
    const c = f.center.clone();
    if (focus === "feet") c.copy(s.at.foot_l ?? c);
    if (focus === "upper") c.y = 1.25;
    const d =
      focus === "feet"
        ? 1.1
        : focus === "upper"
          ? 2.6
          : (f.radius / Math.sin(14 * (Math.PI / 180))) * 1.15;
    const cam = new PerspectiveCamera(28, W / H, 0.05, 20);
    cam.position.set(c.x + Math.sin(az) * d, c.y + 0.12 * d, c.z + Math.cos(az) * d);
    cam.lookAt(c);
    sun.position.copy(cam.position).add(c.clone().setY(3));
    r.setViewport(x, y, W, H);
    r.setScissor(x, y, W, H);
    r.render(scene, cam);
    const label = document.createElement("div");
    label.textContent = `${id}${s.miss > 0.005 ? ` miss ${(s.miss * 100).toFixed(1)}cm` : ""}`;
    label.style.cssText = `position:absolute;left:${x + 6}px;top:${innerHeight - y - H + 4}px`;
    document.body.append(label);
    i++;
  }
}
Object.assign(window, { done: 1 });
