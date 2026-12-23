// Одна сцена й один WebGL-контекст на додаток: і живі рухи, і мініатюри малюються тут,
// а готовий кадр копіюється на звичайне 2D-полотно того, хто просив.
import {
  AmbientLight,
  type BufferAttribute,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Raycaster,
  Scene,
  ShadowMaterial,
  type SkinnedMesh,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { CLIPS, type Clip, poseAt } from "./clips";
import { BodyModel } from "./model";
import { type BodyGroup, type BodyPart, PARTS } from "./parts";
import type { Pose } from "./pose";
import type { Colors, Level, Points, Shot } from "./shot";

const FOV = 22;
const RAD = Math.PI / 180;
const STAND: Pose = { arm: { raise: 7, plane: 0, elbow: 10 } };

/** Рівень частини: назва м'яза важливіша за групу. М'язи кисті не плутати зі стопою. */
function levelOf(p: BodyPart, shot: Shot): Level {
  for (const [name, level] of Object.entries(shot.parts ?? {}))
    if (p.name.includes(name) && !p.name.includes("hand")) return level;
  return shot.levels?.[p.group as BodyGroup] ?? 0;
}

export class Studio {
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FOV, 1, 0.05, 40);
  private readonly key = new DirectionalLight("#fff6ec", 3.1);
  private readonly rim = new DirectionalLight("#cfe0ff", 1.5);
  private readonly floor: Mesh;
  private readonly renderer: WebGLRenderer;
  private readonly muscles: SkinnedMesh;
  private readonly samples: [string, number[]][];
  private painted = "";
  private equipped = "";
  private size = new Vector2(0, 0);
  private readonly framing = new Map<string, { center: Vector3; radius: number }>();

  static async open(url: string, colors: Colors): Promise<Studio> {
    // Спершу контекст: без WebGL модель вантажити немає сенсу.
    const renderer = new WebGLRenderer({ antialias: true, alpha: true });
    try {
      return new Studio(renderer, await BodyModel.load(url), colors);
    } catch (e) {
      renderer.dispose();
      throw e;
    }
  }

  private constructor(
    renderer: WebGLRenderer,
    private readonly model: BodyModel,
    private readonly colors: Colors,
  ) {
    this.renderer = renderer;
    renderer.setPixelRatio(1);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFSoftShadowMap;
    const { key, rim, scene } = this;
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.006;
    key.shadow.radius = 4;
    Object.assign(key.shadow.camera, {
      left: -1.4,
      right: 1.4,
      top: 1.4,
      bottom: -1.4,
      near: 0.1,
      far: 9,
    });
    this.floor = new Mesh(new PlaneGeometry(12, 12), new ShadowMaterial({ opacity: 0.38 }));
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.y = -0.012;
    this.floor.receiveShadow = true;
    scene.add(new HemisphereLight("#ffffff", "#50545c", 0.95), new AmbientLight("#ffffff", 0.12));
    scene.add(key, key.target, rim, rim.target, model.root, this.floor);
    this.muscles = model.root.getObjectByName("muscles") as SkinnedMesh;
    const part = this.muscles.geometry.attributes._part as BufferAttribute;
    const by = new Map<string, number[]>();
    for (let i = 0; i < part.count; i += 37) {
      const p = PARTS[part.getX(i)];
      if (!p || p.group === "other") continue;
      const k = `${p.group}-${p.side}`;
      const list = by.get(k);
      if (list) list.push(i);
      else by.set(k, [i]);
    }
    this.samples = [...by];
  }

  /** Ракурс і тривалість руху (0 — фігура стоїть). */
  clip(shot: Shot): { view: number; seconds: number } {
    return shot.clip ? CLIPS[shot.clip] : { view: 20, seconds: 0 };
  }

  /** Поставити фігуру, світло й камеру під кадр `w × h` CSS-пікселів. */
  private compose(shot: Shot, w: number, h: number) {
    const clip: Clip | null = shot.clip ? CLIPS[shot.clip] : null;
    const paint = JSON.stringify([shot.levels, shot.parts, shot.skeleton]);
    if (paint !== this.painted) {
      this.painted = paint;
      const { heat, bone, tendon, prop } = this.colors;
      this.model.setPalette({
        part: (p) => {
          if (p.layer !== "muscle") return shot.skeleton && p.layer === "tendon" ? null : bone;
          const level = levelOf(p, shot);
          return shot.skeleton && level === 0 ? null : heat[level];
        },
        tendon,
        prop,
      });
    }
    const props = shot.props ?? clip?.props ?? [];
    if (props.join() !== this.equipped) {
      this.equipped = props.join();
      this.model.setProps(props);
      this.model.root.traverse((o) => {
        o.castShadow = true;
        o.receiveShadow = true;
      });
    }
    const pose = clip ? poseAt(clip, shot.t ?? 0) : (shot.pose ?? STAND);
    const solved = this.model.setPose(pose, shot.posture);
    this.floor.visible = shot.floor ?? clip !== null;

    const frame = shot.clip ?? "";
    let bounds = this.framing.get(frame);
    if (!bounds) {
      bounds = this.model.bounds(clip ? clip.keys : [STAND]);
      this.framing.set(frame, bounds);
    }
    const c = shot.at ? new Vector3(...shot.at) : bounds.center.clone();
    if (shot.joint && solved.at[shot.joint]) c.copy(solved.at[shot.joint] as Vector3);
    if (shot.off) c.add(new Vector3(...shot.off));
    // Вузький кадр: відходимо, щоб рух вмістився і в ширину.
    const aspect = w / h;
    const fit = shot.h === undefined && aspect < 1 ? 1 / aspect : 1;
    const height = (shot.h ?? bounds.radius * 2 * fit) * (shot.zoom ?? 1);
    const d = height / 2 / Math.tan((FOV / 2) * RAD);
    const az = (shot.az ?? clip?.view ?? 20) * RAD;
    const el = (shot.el ?? 6) * RAD;
    const cam = this.camera;
    cam.aspect = aspect;
    cam.position.set(
      c.x + Math.sin(az) * Math.cos(el) * d,
      c.y + Math.sin(el) * d,
      c.z + Math.cos(az) * Math.cos(el) * d,
    );
    cam.lookAt(c);
    cam.updateProjectionMatrix();
    const side = (a: number, y: number, r: number) =>
      new Vector3(c.x + Math.sin(az + a) * r, y, c.z + Math.cos(az + a) * r);
    this.key.position.copy(side(-0.75, 3.1, 2.6));
    this.key.target.position.copy(c);
    this.rim.position.copy(side(2.5, 2.2, 3));
    this.rim.target.position.copy(c);
    this.scene.updateMatrixWorld(true);
    return solved;
  }

  /** Намалювати кадр на полотні; `density` — щільність пікселів. */
  draw(target: HTMLCanvasElement, shot: Shot, w: number, h: number, density: number): Points {
    const pw = Math.max(1, Math.round(w * density));
    const ph = Math.max(1, Math.round(h * density));
    const solved = this.compose(shot, w, h);
    // Буфер лише росте: зміна розміру щокадру дорога.
    if (pw > this.size.x || ph > this.size.y) {
      this.size.set(Math.max(pw, this.size.x), Math.max(ph, this.size.y));
      this.renderer.setSize(this.size.x, this.size.y, false);
    }
    this.renderer.setViewport(0, 0, pw, ph);
    this.renderer.setScissor(0, 0, pw, ph);
    this.renderer.setScissorTest(true);
    this.renderer.render(this.scene, this.camera);
    if (target.width !== pw || target.height !== ph) {
      target.width = pw;
      target.height = ph;
    }
    const ctx = target.getContext("2d");
    if (ctx) {
      ctx.clearRect(0, 0, pw, ph);
      ctx.drawImage(this.renderer.domElement, 0, this.size.y - ph, pw, ph, 0, 0, pw, ph);
    }
    const px = (v: Vector3) => {
      const p = v.clone().project(this.camera);
      return [((p.x + 1) / 2) * w, ((1 - p.y) / 2) * h] as const;
    };
    const out: Record<string, readonly [number, number]> = {};
    for (const [n, v] of Object.entries(solved.at)) out[n] = px(v);
    const v = new Vector3();
    for (const [k, ids] of this.samples) {
      const sum = new Vector3();
      for (const i of ids) sum.add(this.muscles.getVertexPosition(i, v));
      out[k] = px(sum.divideScalar(ids.length));
    }
    return out;
  }

  /** Яка група м'язів під точкою кадру. */
  pick(shot: Shot, w: number, h: number, x: number, y: number): BodyGroup | null {
    this.compose(shot, w, h);
    const ray = new Raycaster();
    ray.setFromCamera(new Vector2((x / w) * 2 - 1, 1 - (y / h) * 2), this.camera);
    this.muscles.boundingSphere = null;
    this.muscles.boundingBox = null;
    const part = this.muscles.geometry.attributes._part as BufferAttribute;
    for (const hit of ray.intersectObject(this.muscles)) {
      const p = hit.face ? PARTS[part.getX(hit.face.a)] : undefined;
      if (p && p.group !== "other") return p.group as BodyGroup;
    }
    return null;
  }
}
