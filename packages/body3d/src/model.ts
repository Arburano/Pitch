import {
  type Bone,
  Box3,
  BufferAttribute,
  type BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  Quaternion,
  type SkinnedMesh,
  Vector3,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { PropKind } from "./clips";
import { type BodyPart, PARTS } from "./parts";
import { type Pose, type Posture, type Rig, type Solved, solve } from "./pose";

export interface Palette {
  /** Колір частини тіла; `null` — не показувати. */
  part(part: BodyPart, index: number): string | null;
  tendon: string;
  prop: string;
}

const UP = new Vector3(0, 1, 0);

/** Скелет із `Rig` за вузлами сцени (вузли в стійці не мають поворотів). */
export function rigOf(root: Object3D): Rig {
  const rig: Rig = { names: [], parent: {}, rest: {} };
  const walk = (o: Object3D, parent: string | null, base: Vector3) => {
    const at = base.clone().add(o.position);
    rig.names.push(o.name);
    rig.parent[o.name] = parent;
    rig.rest[o.name] = at;
    for (const c of o.children) walk(c, o.name, at);
  };
  walk(root, null, new Vector3());
  return rig;
}

export class BodyModel {
  readonly root = new Group();
  readonly rig: Rig;
  private readonly bones: Record<string, Object3D> = {};
  private readonly meshes: SkinnedMesh[] = [];
  private readonly faces = new Map<SkinnedMesh, ArrayLike<number>>();
  private readonly props = new Group();
  private readonly propMaterial = new MeshStandardMaterial({ roughness: 0.5, metalness: 0.2 });
  private kinds: readonly PropKind[] = [];

  static async load(url: string): Promise<BodyModel> {
    const gltf = await new GLTFLoader().loadAsync(url);
    return new BodyModel(gltf.scene);
  }

  private constructor(scene: Object3D) {
    const pelvis = scene.getObjectByName("pelvis") as Bone;
    this.rig = rigOf(pelvis);
    for (const n of this.rig.names) this.bones[n] = scene.getObjectByName(n) as Object3D;
    scene.traverse((o) => {
      const m = o as SkinnedMesh;
      if (!m.isSkinnedMesh) return;
      m.frustumCulled = false;
      m.material = new MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.62,
        side: DoubleSide,
      });
      const g = m.geometry as BufferGeometry;
      const count = (g.attributes.position as BufferAttribute).count;
      g.setAttribute("color", new BufferAttribute(new Uint8Array(count * 4), 4, true));
      this.faces.set(m, (g.index as BufferAttribute).array.slice());
      this.meshes.push(m);
    });
    this.root.add(scene, this.props);
  }

  setPalette(palette: Palette): void {
    const tendon = new Color(palette.tendon);
    const colors = PARTS.map((p, i) => {
      const c = palette.part(p, i);
      return c === null ? null : new Color(c);
    });
    this.propMaterial.color.set(palette.prop);
    const mixed = new Color();
    for (const m of this.meshes) {
      const part = m.geometry.attributes._part as BufferAttribute;
      const color = m.geometry.attributes.color as BufferAttribute;
      for (let i = 0; i < part.count; i++) {
        const c = colors[part.getX(i)];
        if (!c) continue;
        mixed.copy(c).lerp(tendon, m.name === "muscles" ? (part.getY(i) / 255) * 0.9 : 0);
        color.setXYZW(i, mixed.r, mixed.g, mixed.b, 1);
      }
      color.needsUpdate = true;
      // Сховані частини не малюються і не ловлять натискань.
      const all = this.faces.get(m) as ArrayLike<number>;
      const index = m.geometry.index as BufferAttribute;
      let n = 0;
      for (let i = 0; i < all.length; i += 3) {
        if (!colors[part.getX(all[i] as number)]) continue;
        index.array[n++] = all[i] as number;
        index.array[n++] = all[i + 1] as number;
        index.array[n++] = all[i + 2] as number;
      }
      index.needsUpdate = true;
      m.geometry.setDrawRange(0, n);
    }
  }

  setProps(kinds: readonly PropKind[]): void {
    this.kinds = kinds;
    for (const c of [...this.props.children]) {
      c.traverse((o) => (o as Mesh).geometry?.dispose());
      this.props.remove(c);
    }
    const rod = (r: number, len: number, sides = 20) => {
      const m = new Mesh(new CylinderGeometry(r, r, len, sides), this.propMaterial);
      this.props.add(m);
      return m;
    };
    for (const kind of kinds) {
      if (kind === "barbell") {
        for (const [r, len] of [
          [0.013, 1.7],
          [0.17, 0.05],
          [0.17, 0.05],
        ] as const)
          rod(r, len, 28).userData.kind = "bar";
      } else if (kind === "bar") rod(0.014, 0.9).userData.kind = "bar";
      else if (kind === "dumbbells") {
        for (const s of ["l", "r"])
          for (const [r, len] of [
            [0.013, 0.16],
            [0.045, 0.05],
            [0.045, 0.05],
          ] as const)
            Object.assign(rod(r, len).userData, { kind: "dumbbell", s });
      } else {
        // Лава, сидіння й килимок — плоскі блоки під тулубом.
        const [w, h, d, y, z] =
          kind === "bench"
            ? [0.28, 0.07, 1.25, 0.43, -0.28]
            : kind === "seat"
              ? [0.4, 0.07, 0.42, 0.4, 0.06]
              : [0.7, 0.012, 1.9, -0.006, -0.05];
        const m = rod(Math.SQRT1_2, 1, 4);
        m.rotation.y = Math.PI / 4;
        const box = new Group();
        this.props.add(box);
        box.add(m);
        box.scale.set(w as number, h as number, d as number);
        box.position.set(0, y as number, z as number);
        if (kind !== "seat") box.userData.kind = "under";
      }
    }
  }

  setPose(pose: Pose, posture?: Posture): Solved {
    const s = solve(this.rig, pose, posture);
    for (const n of this.rig.names) {
      const q = s.local[n];
      const b = this.bones[n];
      if (q && b) b.quaternion.copy(q);
    }
    this.bones.pelvis?.position.copy(s.pelvis);
    if (this.kinds.length) this.placeProps(s);
    return s;
  }

  private placeProps(s: Solved): void {
    const at = (n: string) => s.at[n] as Vector3;
    /** Середина хвата: між основою пальців і їхнім згином, з боку долоні. */
    const grip = (k: string) =>
      at(`f3a_${k}`)
        .clone()
        .lerp(at(`f3b_${k}`), 0.75);
    const across = (k: string) =>
      at(`f2a_${k}`)
        .clone()
        .sub(at(`f5a_${k}`))
        .normalize();
    const put = (m: Object3D, p: Vector3, axis: Vector3) => {
      m.position.copy(p);
      m.quaternion.copy(new Quaternion().setFromUnitVectors(UP, axis));
    };
    // Лава й килимок — під тулубом, хоч головою вперед, хоч назад.
    for (const c of this.props.children)
      if (c.userData.kind === "under") c.position.z = at("pelvis").z * 0.45 + at("T4").z * 0.55;
    const l = grip("l");
    const r = grip("r");
    const bar = this.props.children.filter((c) => c.userData.kind === "bar");
    const axis = l.clone().sub(r).normalize();
    const mid = l.clone().add(r).multiplyScalar(0.5);
    bar.forEach((m, i) => {
      put(m, mid.clone().addScaledVector(axis, i === 0 ? 0 : i === 1 ? 0.72 : -0.72), axis);
    });
    for (const k of ["l", "r"] as const) {
      const a = across(k);
      this.props.children
        .filter((c) => c.userData.s === k)
        .forEach((m, i) => {
          put(
            m,
            grip(k)
              .clone()
              .addScaledVector(a, i === 0 ? 0 : i === 1 ? 0.075 : -0.075),
            a,
          );
        });
    }
  }

  /** Куля, у яку вміщається весь рух: центр і радіус за суглобами. */
  bounds(poses: readonly Pose[]): { center: Vector3; radius: number } {
    const box = new Box3();
    for (const p of poses)
      for (const v of Object.values(solve(this.rig, p).at)) box.expandByPoint(v);
    const center = box.getCenter(new Vector3());
    return { center, radius: box.getSize(new Vector3()).length() / 2 + 0.08 };
  }

  dispose(): void {
    this.setProps([]);
    for (const m of this.meshes) {
      m.geometry.dispose();
      m.skeleton.dispose();
      (m.material as MeshStandardMaterial).dispose();
    }
    this.propMaterial.dispose();
  }
}
