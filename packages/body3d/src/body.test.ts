import { readFileSync } from "node:fs";
import { Matrix4, type Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { CLIP_IDS, CLIPS, poseAt, STAND } from "./clips";
import { PARTS } from "./parts";
import { type Curve, curveAngles, PALM, type Rig, solve } from "./pose";

/** Мінімальний читач body.glb: вузли скелета й атрибути м'язів. */
function readGlb() {
  const file = readFileSync(new URL("../assets/body.glb", import.meta.url));
  const jsonLen = file.readUInt32LE(12);
  const doc = JSON.parse(file.subarray(20, 20 + jsonLen).toString());
  const bin = file.subarray(28 + jsonLen);
  const rig: Rig = { names: [], parent: {}, rest: {} };
  const walk = (i: number, parent: string | null, base: Vector3) => {
    const n = doc.nodes[i];
    const at = base.clone().add(new Vector3(...n.translation));
    rig.names.push(n.name);
    rig.parent[n.name] = parent;
    rig.rest[n.name] = at;
    for (const c of n.children ?? []) walk(c, n.name, at);
  };
  walk(0, null, new Vector3());
  const joints = doc.skins[0].joints.map((j: number) => doc.nodes[j].name) as string[];
  const read = (index: number, width: number) => {
    const a = doc.accessors[index];
    const v = doc.bufferViews[a.bufferView];
    const size = a.componentType === 5123 ? 2 : a.componentType === 5126 ? 4 : 1;
    const step = v.byteStride ?? size * width;
    const out = new Float64Array(a.count * width);
    for (let i = 0; i < a.count; i++)
      for (let k = 0; k < width; k++) {
        const o = v.byteOffset + i * step + k * size;
        out[i * width + k] =
          size === 2 ? bin.readUInt16LE(o) : size === 4 ? bin.readFloatLE(o) : bin.readUInt8(o);
      }
    return out;
  };
  const ibm = read(doc.skins[0].inverseBindMatrices, 16);
  const mesh = doc.meshes.map((m: { primitives: { attributes: Record<string, number> }[] }) => {
    const at = m.primitives[0]?.attributes as Record<string, number>;
    return {
      position: read(at.POSITION as number, 3),
      joints: read(at.JOINTS_0 as number, 4),
      weights: read(at.WEIGHTS_0 as number, 4),
      part: read(at._PART as number, 2),
    };
  });
  return { rig, joints, ibm, mesh };
}
const body = readGlb();

/** Найнижча точка кожної частини тіла в позі (скінінг, як у three). */
function lowest(pose: Parameters<typeof solve>[1]) {
  const s = solve(body.rig, pose);
  const m = body.joints.map((n, i) => {
    const w = new Matrix4().compose(
      s.at[n] as Vector3,
      s.world[n] as Quaternion,
      new Vector3(1, 1, 1),
    );
    return w.multiply(new Matrix4().fromArray(Array.from(body.ibm.slice(i * 16, i * 16 + 16))));
  });
  const low = new Map<number, number>();
  for (const g of body.mesh) {
    for (let i = 0; i < g.part.length / 2; i++) {
      const x = g.position[i * 3] / 65535;
      const y = g.position[i * 3 + 1] / 65535;
      const z = g.position[i * 3 + 2] / 65535;
      let h = 0;
      for (let k = 0; k < 4; k++) {
        const e = (m[g.joints[i * 4 + k]] as Matrix4).elements;
        h += (g.weights[i * 4 + k] / 255) * (e[1] * x + e[5] * y + e[9] * z + e[13]);
      }
      const p = g.part[i * 2];
      if (h < (low.get(p) ?? Number.POSITIVE_INFINITY)) low.set(p, h);
    }
  }
  return low;
}

describe("body model", () => {
  it("has every muscle group on both sides", () => {
    const groups = new Set(
      PARTS.filter((p) => p.layer !== "bone").map((p) => `${p.group}-${p.side}`),
    );
    for (const g of ["chest", "lats", "abs", "quads", "calves", "traps", "lowerback"])
      for (const s of ["l", "r"]) expect(groups).toContain(`${g}-${s}`);
  });

  it("stands with straight arms and palms to the thighs", () => {
    const s = solve(body.rig, STAND);
    for (const [side, sg] of [
      ["l", 1],
      ["r", -1],
    ] as const) {
      const rest = body.rig.rest;
      const hand = rest[`hand_${side}`] as Vector3;
      // Тильний бік кисті в моделі — від зап'ястя до пальців; PALM має бути до нього перпендикуляром.
      const a = (rest[`f2a_${side}`] as Vector3).clone().sub(hand);
      const b = (rest[`f5a_${side}`] as Vector3).clone().sub(hand);
      const back = new Vector3().crossVectors(a, b).normalize().multiplyScalar(-sg);
      const palm = PALM.clone().multiply(new Vector3(sg, 1, 1));
      expect(back.dot(palm)).toBeGreaterThan(0.95);
      palm.applyQuaternion(s.world[`hand_${side}`] as Quaternion);
      expect(palm.x * sg).toBeLessThan(-0.85);
      const arm = (s.at[`hand_${side}`] as Vector3).clone().sub(s.at[`humerus_${side}`] as Vector3);
      expect(-arm.normalize().y).toBeGreaterThan(0.98);
    }
  });

  it("stands on the floor and is about 1.65 m tall", () => {
    const low = Math.min(...lowest({}).values());
    expect(low).toBeGreaterThan(-0.02);
    expect((body.rig.rest.head as Vector3).y).toBeGreaterThan(1.4);
  });

  it.each(CLIP_IDS)("%s: hands and feet reach, nothing falls through the floor", (id) => {
    const clip = CLIPS[id];
    for (let i = 0; i < clip.keys.length * 2; i++) {
      const pose = poseAt(clip, i / (clip.keys.length * 2));
      expect(solve(body.rig, pose).miss).toBeLessThan(0.02);
      const under = [...lowest(pose)]
        .filter(([, y]) => y < -0.045)
        .map(([p, y]) => `${PARTS[p]?.name} ${PARTS[p]?.side} ${(y * 100).toFixed(1)} cm`);
      expect(under, `at ${i}`).toEqual([]);
    }
  });
});

describe("spine curve", () => {
  const lean = (curves: Curve[], a: string, b: string) => {
    const s = solve(body.rig, {}, { curves });
    const tilt = (n: string) => {
      const v = new Vector3(0, 1, 0).applyQuaternion(s.world[n] as Quaternion);
      return (Math.atan2(v.x, v.y) * 180) / Math.PI;
    };
    return { cobb: tilt(b) - tilt(a), s };
  };

  it("tilts the end vertebrae by the Cobb angle and bulges to its side", () => {
    const { cobb, s } = lean([{ from: "T5", to: "T11", deg: 30, side: "r" }], "T5", "T11");
    expect(Math.abs(cobb)).toBeCloseTo(30, 0);
    const straight = solve(body.rig, {});
    const x = (n: string) => (s.at[n] as Vector3).x - (straight.at[n] as Vector3).x;
    expect(x("T8")).toBeLessThan(-0.005);
    expect(x("L3")).toBeCloseTo(0);
  });

  it("keeps the head level above the curve", () => {
    const { s } = lean([{ from: "T5", to: "T11", deg: 40, side: "l" }], "T5", "T11");
    const up = new Vector3(0, 1, 0).applyQuaternion(s.world.head as Quaternion);
    expect(up.x).toBeCloseTo(0, 5);
  });

  it("ignores unknown or reversed ranges", () => {
    expect(curveAngles([{ from: "L3", to: "T5", deg: 20, side: "l" }])).toEqual({});
  });
});
