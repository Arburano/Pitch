import { Matrix4, Quaternion, Vector3 } from "three";

/**
 * Поза тіла в анатомічних величинах. Простір моделі: метри, +Y угору, +Z уперед, +X — ліва
 * сторона фігури. Кути — градуси; правий бік у парних полях — дзеркало лівого.
 */
export type Vec3 = [number, number, number];

/** Стопа чи кисть, поставлена в точку: коліно або лікоть рахується саме (IK). */
export interface Target {
  /** Зап'ястя; для стопи — щиколотка, коли стопа стоїть пласко (підйом п'яти — через носок). */
  at: Vec3;
  /** Куди дивиться коліно / лікоть. */
  bend?: Vec3;
  /** Стопа: підйом п'яти (додатне) або носка (від'ємне). */
  pitch?: number;
  /** Стопа: носок назовні. */
  yaw?: number;
  /** Стопа: на внутрішній (додатне) чи зовнішній (від'ємне) край. */
  roll?: number;
  /** Кисть: куди дивиться долоня. */
  palm?: Vec3;
  /** Кисть: куди дивляться пальці (долоня на підлозі); без цього — вздовж передпліччя. */
  fingers?: Vec3;
}

export interface Leg {
  hip?: number;
  abd?: number;
  rot?: number;
  knee?: number;
  ankle?: number;
  /** Еверсія стопи: зовнішній край угору. */
  evert?: number;
}

export interface Arm {
  /** Підйом плеча від «руки вздовж тіла». */
  raise?: number;
  /** Площина підйому: 0 — вперед, 90 — убік, −90 — назад. */
  plane?: number;
  /** Обертання плеча назовні. */
  rot?: number;
  elbow?: number;
  /** 0 — долоня до стегна; назад / донизу (додатне), вперед / угору (від'ємне). */
  pron?: number;
  /** Розгинання зап'ястя. */
  wrist?: number;
}

/** Одне значення — для обох боків (правий дзеркальний); `{ l, r }` — кожен бік окремо. */
export type Pair<T> = T | { l?: T; r?: T };

export interface Pose {
  /** Зсув таза від положення стоячи, м. */
  pelvis?: Vec3;
  /** Нахил таза: 90 — обличчям донизу, −90 — на спині. */
  pitch?: number;
  /** Нахил таза вбік (ліворуч — додатне) і поворот. */
  roll?: number;
  yaw?: number;
  /** Згинання вперед (додатне) відділів хребта. */
  lumbar?: number;
  thorax?: number;
  neck?: number;
  /** Кивок голови: підборіддя донизу. */
  nod?: number;
  /** Бічний нахил ліворуч і поворот тулуба ліворуч. */
  bend?: number;
  twist?: number;
  /** Лопатки: зведення (додатне) й підняття. */
  retract?: number;
  shrug?: number;
  leg?: Pair<Leg>;
  foot?: Pair<Target>;
  arm?: Pair<Arm>;
  hand?: Pair<Target>;
  /** 0 — пальці прямі, 1 — кулак. */
  grip?: number;
  toes?: number;
}

/** Прив'язка скелета: суглоб → батько і положення в стійці. */
export interface Rig {
  names: string[];
  parent: Record<string, string | null>;
  rest: Record<string, Vector3>;
}

/** Викривлення: дуга між хребцями в площині спереду (сколіоз) і надлишок кіфозу / лордозу. */
export interface Curve {
  /** Від якого до якого хребця, згори вниз: "T5".."T11". */
  from: string;
  to: string;
  /** Кут за Коббом. */
  deg: number;
  /** Опуклість дуги. */
  side: "l" | "r";
}
export interface Posture {
  curves?: Curve[];
  /** Додатковий грудний кіфоз (сутулість), градуси. */
  kyphosis?: number;
  /** Голова вперед, градуси нахилу шиї. */
  headForward?: number;
}

const D = Math.PI / 180;
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
const rot = (axis: Vector3, deg: number) => new Quaternion().setFromAxisAngle(axis, deg * D);
const vec = (v: Vec3) => new Vector3(v[0], v[1], v[2]);

/** Хребці згори вниз. */
export const SPINE = [
  ...Array.from({ length: 7 }, (_, i) => `C${i + 1}`),
  ...Array.from({ length: 12 }, (_, i) => `T${i + 1}`),
  ...Array.from({ length: 5 }, (_, i) => `L${i + 1}`),
];

/** Кут кожного хребця у фронтальній площині: верх дуги нахилений проти низу на кут Кобба. */
export function curveAngles(curves: readonly Curve[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of curves) {
    const a = SPINE.indexOf(c.from);
    const b = SPINE.indexOf(c.to);
    if (a < 0 || b <= a) continue;
    const n = b - a;
    const sign = c.side === "l" ? 1 : -1;
    // Нижній кінець відхиляється на пів кута вбік опуклості, далі дуга рівномірно повертає назад.
    for (let i = a; i < b; i++) {
      const v = SPINE[i] as string;
      out[v] = (out[v] ?? 0) - (sign * c.deg) / n;
    }
    const low = SPINE[b] as string;
    out[low] = (out[low] ?? 0) + (sign * c.deg) / 2;
    const above = SPINE[a - 1];
    if (above) out[above] = (out[above] ?? 0) + (sign * c.deg) / 2;
  }
  return out;
}

/** Ортонормований базис: вісь сегмента й напрям, куди згинається суглоб. */
function basis(dir: Vector3, bend: Vector3): Quaternion {
  const d = dir.clone().normalize();
  const side = new Vector3().crossVectors(d, bend).normalize();
  const f = new Vector3().crossVectors(side, d);
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(side, d, f));
}

const sided = <T>(p: Pair<T> | undefined): p is { l?: T; r?: T } =>
  !!p && typeof p === "object" && ("l" in p || "r" in p);
const pick = <T>(p: Pair<T> | undefined, s: "l" | "r"): T | undefined =>
  sided(p) ? p[s] : (p as T | undefined);

export interface Solved {
  /** Місцеві повороти суглобів. */
  local: Record<string, Quaternion>;
  pelvis: Vector3;
  /** Світові положення суглобів — для снарядів і перевірок. */
  at: Record<string, Vector3>;
  world: Record<string, Quaternion>;
  /** Найбільший промах стопи / кисті повз ціль, м. */
  miss: number;
}

export function solve(rig: Rig, pose: Pose, posture: Posture = {}): Solved {
  const local: Record<string, Quaternion> = {};
  const at: Record<string, Vector3> = {};
  const world: Record<string, Quaternion> = {};
  let miss = 0;
  const rest = (n: string) => rig.rest[n] as Vector3;
  const offset = (n: string) => {
    const p = rig.parent[n];
    return p ? rest(n).clone().sub(rest(p)) : rest(n).clone();
  };
  const place = (n: string, q: Quaternion) => {
    const p = rig.parent[n] as string;
    local[n] = q;
    world[n] = (world[p] as Quaternion).clone().multiply(q);
    at[n] = offset(n)
      .applyQuaternion(world[p] as Quaternion)
      .add(at[p] as Vector3);
  };
  const placeWorld = (n: string, w: Quaternion) =>
    place(n, (world[rig.parent[n] as string] as Quaternion).clone().invert().multiply(w));

  const pelvis = rest("pelvis")
    .clone()
    .add(vec(pose.pelvis ?? [0, 0, 0]));
  local.pelvis = rot(Y, pose.yaw ?? 0)
    .multiply(rot(X, pose.pitch ?? 0))
    .multiply(rot(Z, -(pose.roll ?? 0)));
  world.pelvis = local.pelvis.clone();
  at.pelvis = pelvis;

  // Хребет: рух ділиться між хребцями відділу, викривлення додається до кожного.
  const lateral = curveAngles(posture.curves ?? []);
  for (const n of [...SPINE].reverse()) {
    const part = n[0];
    const i = Number(n.slice(1));
    let flex = 0;
    let bend = 0;
    let twist = 0;
    if (part === "L") {
      flex = (pose.lumbar ?? 0) / 5;
      bend = ((pose.bend ?? 0) * 0.5) / 5;
      twist = ((pose.twist ?? 0) * 0.15) / 5;
    } else if (part === "T") {
      flex = ((pose.thorax ?? 0) + (posture.kyphosis ?? 0)) / 12;
      bend = ((pose.bend ?? 0) * 0.5) / 12;
      twist = ((pose.twist ?? 0) * 0.85) / 12;
    } else {
      const low = i >= 5;
      // Голова вперед: низ шиї нахилений уперед, верх повертає погляд назад.
      const fwd = posture.headForward ?? 0;
      flex = (pose.neck ?? 0) / 7 + (low ? fwd / 3 : -(fwd + (posture.kyphosis ?? 0) * 0.8) / 4);
    }
    place(
      n,
      rot(Y, twist)
        .multiply(rot(Z, -bend - (lateral[n] ?? 0)))
        .multiply(rot(X, flex)),
    );
  }
  place("head", rot(X, pose.nod ?? 0));

  for (const s of ["l", "r"] as const) {
    const sg = s === "l" ? 1 : -1;
    const flip = (v: Vec3, p: Pair<unknown> | undefined) =>
      s === "r" && !sided(p) ? new Vector3(-v[0], v[1], v[2]) : vec(v);

    // ---- нога
    const foot = pick(pose.foot, s);
    const F = `femur_${s}`;
    const K = `tibia_${s}`;
    const A = `foot_${s}`;
    if (foot) {
      const target = flip(foot.at, pose.foot);
      const yaw = rot(Y, sg * (foot.yaw ?? 0));
      const pole = foot.bend ? flip(foot.bend, pose.foot) : Z.clone().applyQuaternion(yaw);
      if ((foot.pitch ?? 0) > 0) {
        const ball = offset(`toes_${s}`);
        const up = yaw.clone().multiply(rot(X, foot.pitch as number));
        target.add(ball.clone().applyQuaternion(yaw)).sub(ball.clone().applyQuaternion(up));
      }
      limb(F, K, A, target, pole, Z);
      placeWorld(A, yaw.multiply(rot(X, foot.pitch ?? 0)).multiply(rot(Z, sg * (foot.roll ?? 0))));
      place(`toes_${s}`, rot(X, -Math.max(0, foot.pitch ?? 0) - (pose.toes ?? 0)));
    } else {
      const g = pick(pose.leg, s) ?? {};
      place(
        F,
        rot(X, -(g.hip ?? 0))
          .multiply(rot(Z, sg * (g.abd ?? 0)))
          .multiply(rot(Y, sg * (g.rot ?? 0))),
      );
      place(K, rot(X, g.knee ?? 0));
      place(A, rot(X, -(g.ankle ?? 0)).multiply(rot(Z, sg * (g.evert ?? 0))));
      place(`toes_${s}`, rot(X, -(pose.toes ?? 0)));
    }

    // ---- плечовий пояс і рука
    const C = `clavicle_${s}`;
    const P = `scapula_${s}`;
    const H = `humerus_${s}`;
    const U = `ulna_${s}`;
    const R = `radius_${s}`;
    const W = `hand_${s}`;
    const thorax = world.T3 as Quaternion;
    const hand = pick(pose.hand, s);
    const arm = pick(pose.arm, s) ?? {};
    const girdle = (raise: number, plane: number) => {
      const up = Math.max(0, raise - 30);
      const fwd = Math.cos(plane * D) * Math.min(1, raise / 90);
      place(
        C,
        rot(Z, sg * (up * 0.1 + (pose.shrug ?? 0))).multiply(
          rot(Y, sg * ((pose.retract ?? 0) * 0.8 - fwd * 10)),
        ),
      );
      place(P, rot(Z, sg * up * 0.27).multiply(rot(Y, sg * ((pose.retract ?? 0) * 0.5 - fwd * 6))));
    };
    if (hand) {
      const target = flip(hand.at, pose.hand);
      // Напрям руки відносно грудної клітки → ритм лопатки, потім точне плече.
      const guess = offset(C)
        .applyQuaternion(thorax)
        .add(at.T3 as Vector3);
      const d = target.clone().sub(guess).applyQuaternion(thorax.clone().invert()).normalize();
      const raise = Math.acos(Math.max(-1, Math.min(1, -d.y))) / D;
      girdle(raise, Math.atan2(d.x * sg, d.z) / D);
      const pole = hand.bend ? flip(hand.bend, pose.hand) : new Vector3(0, -1, -1);
      limb(H, U, W, target, pole, Z.clone().negate());
      const palm = hand.palm ? flip(hand.palm, pose.hand) : null;
      forearm(palm, 0, 0);
      if (hand.fingers && palm) {
        const dir = rest(`f3a_${s}`).clone().sub(rest(W));
        const from = basis(dir, PALM.clone().multiply(new Vector3(sg, 1, 1)));
        placeWorld(W, basis(flip(hand.fingers, pose.hand), palm).multiply(from.invert()));
      }
    } else {
      const raise = arm.raise ?? 0;
      const plane = arm.plane ?? 0;
      girdle(raise, plane);
      const swing = rot(Y, sg * plane)
        .multiply(rot(X, -raise))
        .multiply(rot(Y, -sg * plane))
        .multiply(rot(Y, sg * (arm.rot ?? 0)));
      placeWorld(H, thorax.clone().multiply(swing));
      place(U, rot(X, -(arm.elbow ?? 0)));
      forearm(null, arm.pron ?? 0, arm.wrist ?? 0);
    }
    const g = (pose.grip ?? 0.15) * 80;
    for (let i = 2; i <= 5; i++) {
      curl(`f${i}a_${s}`, g);
      curl(`f${i}b_${s}`, g * 1.25);
    }
    curl(`f1a_${s}`, g * 0.35);
    curl(`f1b_${s}`, g * 0.5);

    /** Два сегменти до цілі: теорема косинусів, згин у площині `pole`. */
    function limb(
      a: string,
      b: string,
      end: string,
      target: Vector3,
      pole: Vector3,
      back: Vector3,
    ) {
      const parent = rig.parent[a] as string;
      const from = offset(a)
        .applyQuaternion(world[parent] as Quaternion)
        .add(at[parent] as Vector3);
      const r1 = rest(b).clone().sub(rest(a));
      const r2 = rest(end).clone().sub(rest(b));
      const l1 = r1.length();
      const l2 = r2.length();
      const to = target.clone().sub(from);
      const len = Math.min(to.length(), (l1 + l2) * 0.9995);
      miss = Math.max(miss, to.length() - len);
      const dir = to.normalize();
      const cos = (l1 * l1 + len * len - l2 * l2) / (2 * l1 * len);
      const h = Math.acos(Math.max(-1, Math.min(1, cos)));
      const p = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
      const joint = dir
        .clone()
        .multiplyScalar(Math.cos(h) * l1)
        .addScaledVector(p, Math.sin(h) * l1);
      const second = dir.clone().multiplyScalar(len).sub(joint);
      // Напрям згину кожного сегмента — перпендикуляр у тій самій площині.
      placeWorld(a, basis(joint, p).multiply(basis(r1, back).invert()));
      placeWorld(b, basis(second, p).multiply(basis(r2, back).invert()));
    }

    function forearm(palm: Vector3 | null, pron: number, wrist: number) {
      const axis = rest(W).clone().sub(rest(R)).normalize();
      // Скільки повернути променеву кістку навколо її осі, щоб долоня дивилась у потрібний бік.
      const to = palm
        ? palm.clone().applyQuaternion((world[U] as Quaternion).clone().invert())
        : NEUTRAL.clone().multiply(new Vector3(sg, 1, 1));
      const flat = (v: Vector3) => v.addScaledVector(axis, -v.dot(axis)).normalize();
      const n = flat(PALM.clone().multiply(new Vector3(sg, 1, 1)));
      const m = flat(to);
      const turn = Math.atan2(new Vector3().crossVectors(n, m).dot(axis), n.dot(m)) / D - sg * pron;
      place(R, rot(axis, turn));
      place(W, rot(curlAxis(), -wrist));
    }

    function curl(n: string, deg: number) {
      place(n, rot(curlAxis(), deg));
    }

    function curlAxis() {
      const dir = rest(`f3a_${s}`).clone().sub(rest(W));
      return new Vector3()
        .crossVectors(dir, PALM.clone().multiply(new Vector3(sg, 1, 1)))
        .normalize();
    }
  }
  return { local, pelvis, at, world, miss };
}

/** Нормаль лівої долоні в моделі: у BodyParts3D руки розвернуті долонями вперед. */
export const PALM = new Vector3(0.12, 0.27, 0.955).normalize();
/** Куди дивиться ліва долоня при `pron: 0`: до стегна. */
const NEUTRAL = new Vector3(-1, 0, 0);

/** Проміжна поза: числа й точки — лінійно; чого в одній позі немає — нуль (для точок — та сама). */
export function mix(a: Pose, b: Pose, k: number): Pose {
  const from: Record<string, unknown> = { ...a, pelvis: a.pelvis ?? [0, 0, 0] };
  const to: Record<string, unknown> = { ...b, pelvis: b.pelvis ?? [0, 0, 0] };
  // Один бік задано окремо лише в одній позі — розкладаємо по боках обидві.
  for (const f of ["leg", "foot", "arm", "hand"] as const) {
    if (sided<unknown>(a[f]) === sided<unknown>(b[f])) continue;
    if (sided<unknown>(a[f])) to[f] = bothSides(b[f]);
    else from[f] = bothSides(a[f]);
  }
  return blend(from, to, k) as Pose;
}
function bothSides(p: unknown): unknown {
  if (!p) return p;
  const right = Object.fromEntries(
    Object.entries(p).map(([k, v]) => [k, Array.isArray(v) ? [-v[0], v[1], v[2]] : v]),
  );
  return { l: p, r: right };
}
function blend(a: unknown, b: unknown, k: number): unknown {
  if (Array.isArray(a) || Array.isArray(b)) {
    const p = (a ?? b) as number[];
    const q = (b ?? a) as number[];
    return p.map((v, i) => v + ((q[i] as number) - v) * k);
  }
  if ((a && typeof a === "object") || (b && typeof b === "object")) {
    const p = (a ?? {}) as Record<string, unknown>;
    const q = (b ?? {}) as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of new Set([...Object.keys(p), ...Object.keys(q)]))
      out[key] = blend(p[key], q[key], k);
    return out;
  }
  const x = (a as number | undefined) ?? 0;
  const y = (b as number | undefined) ?? 0;
  return x + (y - x) * k;
}
