import { type Leg, mix, type Pose, type Target } from "./pose";

export type PropKind = "barbell" | "dumbbells" | "bar" | "bench" | "seat" | "mat";
export interface Clip {
  /** Крайні пози; рух іде по колу: 0 → 1 → … → 0. */
  keys: Pose[];
  /** Тривалість кола, с. */
  seconds: number;
  props?: PropKind[];
  /** Кут камери: 0 — спереду, 90 — з лівого боку фігури, 180 — ззаду. */
  view: number;
  /** Наблизити до частини тіла. */
  focus?: "feet" | "upper";
}

const DOWN = [0, -1, 0] as [number, number, number];
const FWD = [0, 0, 1] as [number, number, number];
const BACK = [0, 0, -1] as [number, number, number];

const feet = { at: [0.1, 0.062, 0.07], yaw: 8 } as const;
/** Руки вздовж тіла, долоні до стегон. */
const atSides = { raise: 7, plane: -130, elbow: 0, pron: 20, wrist: 12 };
/** Струнка стійка: так фігура стоїть усюди, де немає вправи. */
export const STAND: Pose = { arm: { ...atSides }, grip: 0.02 };
const stand: Pose = { foot: { at: [...feet.at], yaw: 8 }, arm: { ...atSides }, grip: 0.02 };
const wide = {
  foot: { at: [0.15, 0.062, 0.07], yaw: 18, bend: [0.45, 0, 1] },
} satisfies Pose;
const rack = { arm: { raise: 42, plane: 125, rot: 60, elbow: 138 }, grip: 0.9 } satisfies Pose;

/** Лежачи на лаві (висота 0,45 м), голова — у бік −Z. */
const onBench: Pose = {
  pelvis: [0, -0.255, 0],
  pitch: -90,
  foot: { at: [0.2, 0.062, 0.4], yaw: 12, bend: [0.3, 1, 0.6] },
  grip: 0.95,
};
/** Лежачи на спині на підлозі. */
const supine: Pose = { pelvis: [0, -0.725, 0], pitch: -90 };
const bentKnees = { at: [0.1, 0.062, 0.52], bend: [0, 1, 0.4] } satisfies Pose["foot"];
/** Рачки: коліна під тазом, долоні під плечима. */
const palmDown = { palm: DOWN, fingers: FWD, bend: [0.3, 0, -1] } satisfies Partial<Target>;
const onHand = { at: [0.17, 0.05, 0.4], ...palmDown } satisfies Target;
const onHandR = { ...onHand, at: [-0.17, 0.05, 0.4], bend: [-0.3, 0, -1] } satisfies Target;
const reach = (x: number): Target => ({ ...palmDown, at: [x, 0.55, 0.9] });
const knees = { hip: 82, knee: 88, ankle: -72 } satisfies Leg;
const four: Pose = {
  pelvis: [0, -0.385, -0.15],
  pitch: 82,
  neck: -8,
  leg: knees,
  hand: onHand,
  grip: 0,
};
const hang = {
  hand: { at: [0.3, 2.12, 0.1], palm: FWD, bend: [1, -0.6, 0.2] },
  grip: 0.95,
} satisfies Pose;

export const CLIPS = {
  squat: {
    keys: [
      { ...wide, ...rack, pitch: 4 },
      { ...wide, ...rack, pelvis: [0, -0.37, -0.2], pitch: 38, lumbar: -4 },
    ],
    seconds: 3.4,
    props: ["barbell"],
    view: 50,
  },
  deadlift: {
    keys: [
      {
        pelvis: [0, -0.27, -0.24],
        pitch: 58,
        foot: { at: [0.1, 0.062, 0.07], yaw: 8 },
        hand: { at: [0.21, 0.33, 0.2], palm: BACK },
        grip: 0.95,
        neck: -12,
      },
      {
        foot: { at: [0.1, 0.062, 0.07], yaw: 8 },
        hand: { at: [0.21, 0.87, 0.16], palm: BACK },
        grip: 0.95,
      },
    ],
    seconds: 3.6,
    props: ["barbell"],
    view: 60,
  },
  hinge: {
    keys: [
      {
        foot: { at: [0.1, 0.062, 0.07], yaw: 6 },
        hand: { at: [0.21, 0.87, 0.16], palm: BACK },
        grip: 0.95,
      },
      {
        pelvis: [0, -0.07, -0.24],
        pitch: 72,
        neck: -12,
        foot: { at: [0.1, 0.062, 0.07], yaw: 6 },
        hand: { at: [0.21, 0.49, 0.22], palm: BACK },
        grip: 0.95,
      },
    ],
    seconds: 3.6,
    props: ["barbell"],
    view: 70,
  },
  lunge: {
    keys: [
      { pelvis: [0, -0.1, 0.04], pitch: 4 },
      { pelvis: [0, -0.35, 0.04], pitch: 8 },
    ].map((p) => ({
      ...(p as Pose),
      foot: {
        l: { at: [0.09, 0.062, 0.42] as [number, number, number] },
        r: { at: [-0.09, 0.062, -0.3] as [number, number, number], pitch: 48 },
      },
      arm: { raise: 6, plane: 90, elbow: 6 },
      grip: 0.95,
    })),
    seconds: 3.2,
    props: ["dumbbells"],
    view: 65,
  },
  benchPress: {
    keys: [
      { ...onBench, hand: { at: [0.27, 1.09, -0.36], palm: FWD, bend: [1, -1, 0.4] } },
      { ...onBench, hand: { at: [0.31, 0.79, -0.27], palm: FWD, bend: [1, -1, 0.4] } },
    ],
    seconds: 3,
    props: ["barbell", "bench"],
    view: 40,
  },
  fly: {
    keys: [
      { ...onBench, hand: { at: [0.09, 1.09, -0.36], palm: [-1, 0, 0], bend: [1, -0.6, 0] } },
      { ...onBench, hand: { at: [0.6, 0.72, -0.36], palm: [0, 1, 0], bend: [0.6, -1, 0] } },
    ],
    seconds: 3.4,
    props: ["dumbbells", "bench"],
    view: 25,
  },
  overheadPress: {
    keys: [
      {
        foot: { ...stand.foot },
        hand: { at: [0.26, 1.33, 0.22], palm: FWD, bend: [0.5, -1, 0] },
        grip: 0.95,
      },
      {
        foot: { ...stand.foot },
        hand: { at: [0.27, 1.83, 0.09], palm: FWD, bend: [1, -0.3, 0.3] },
        grip: 0.95,
      },
    ].map((p) => p as Pose),
    seconds: 3,
    props: ["barbell"],
    view: 35,
  },
  pushUp: {
    keys: [
      { pelvis: [0, -0.44, -0.13], pitch: 72 },
      { pelvis: [0, -0.64, -0.09], pitch: 86 },
    ].map((p) => ({
      ...(p as Pose),
      neck: -10,
      foot: { at: [0.07, 0.062, -0.885] as [number, number, number], pitch: 78, bend: DOWN },
      hand: {
        at: [0.27, 0.06, 0.4] as [number, number, number],
        palm: DOWN,
        fingers: FWD,
        bend: [0.8, 0.4, -1] as [number, number, number],
      },
      grip: 0,
    })),
    seconds: 2.8,
    view: 65,
  },
  dip: {
    keys: [
      { pelvis: [0, 0.35, 0], pitch: 10 },
      { pelvis: [0, 0.12, 0], pitch: 22 },
    ].map((p) => ({
      ...(p as Pose),
      leg: { hip: 15, knee: 80, ankle: -30 },
      hand: {
        at: [0.27, 1.17, 0.07] as [number, number, number],
        palm: [-1, 0, 0] as [number, number, number],
        bend: [0.3, 0, -1] as [number, number, number],
      },
      grip: 0.95,
    })),
    seconds: 3,
    view: 60,
  },
  row: {
    keys: [
      { hand: { at: [0.2, 0.44, 0.29], palm: BACK, bend: [0.4, 1, -1] } },
      { hand: { at: [0.22, 0.75, 0.16], palm: BACK, bend: [0.4, 1, -1] }, retract: 14 },
    ].map((p) => ({
      ...(p as Pose),
      pelvis: [0, -0.1, -0.2],
      pitch: 62,
      neck: -14,
      foot: { at: [0.1, 0.062, 0.07] as [number, number, number], yaw: 8 },
      grip: 0.95,
    })),
    seconds: 2.8,
    props: ["barbell"],
    view: 60,
  },
  pullUp: {
    keys: [
      { ...hang, pelvis: [0, 0.27, 0], leg: { hip: 8, knee: 55, ankle: -30 } },
      {
        ...hang,
        pelvis: [0, 0.6, -0.06],
        pitch: -8,
        thorax: -8,
        retract: 14,
        leg: { hip: 8, knee: 60, ankle: -30 },
      },
    ],
    seconds: 3.4,
    props: ["bar"],
    view: 150,
  },
  pulldown: {
    keys: [
      { pitch: -4, hand: { at: [0.33, 1.6, 0.1], palm: FWD, bend: [1, -0.6, 0.2] } },
      {
        pitch: -12,
        thorax: -8,
        retract: 14,
        hand: { at: [0.31, 1.17, 0.16], palm: FWD, bend: [1, -1, -0.4] },
      },
    ].map((p) => ({
      ...(p as Pose),
      pelvis: [0, -0.26, 0],
      leg: { hip: 82, knee: 88 },
      grip: 0.95,
    })),
    seconds: 3.2,
    props: ["bar", "seat"],
    view: 150,
  },
  seatedRow: {
    keys: [
      { pitch: 8, hand: { at: [0.1, 0.96, 0.56], palm: [-1, 0, 0], bend: [0.4, -1, -0.4] } },
      {
        pitch: -4,
        retract: 16,
        hand: { at: [0.17, 0.83, 0.17], palm: [-1, 0, 0], bend: [0.5, -0.4, -1] },
      },
    ].map((p) => ({
      ...(p as Pose),
      pelvis: [0, -0.26, 0],
      leg: { hip: 80, knee: 50, ankle: 6 },
      grip: 0.95,
    })),
    seconds: 3,
    props: ["seat"],
    view: 115,
  },
  legRaise: {
    keys: [
      { ...hang, pelvis: [0, 0.27, 0], leg: { hip: 2, knee: 4, ankle: -30 } },
      {
        ...hang,
        pelvis: [0, 0.29, 0.06],
        pitch: -24,
        lumbar: 18,
        leg: { hip: 78, knee: 10, ankle: -30 },
      },
    ],
    seconds: 3,
    props: ["bar"],
    view: 60,
  },
  curl: {
    keys: [
      { ...stand, arm: { raise: 4, elbow: 8, pron: -70 }, grip: 0.95 },
      { ...stand, arm: { raise: 14, elbow: 132, pron: -70 }, grip: 0.95 },
    ],
    seconds: 2.6,
    props: ["dumbbells"],
    view: 40,
    focus: "upper",
  },
  pushdown: {
    keys: [
      { ...stand, pitch: 6, arm: { raise: 14, elbow: 112, pron: 50 }, grip: 0.95 },
      { ...stand, pitch: 6, arm: { raise: 10, elbow: 8, pron: 50 }, grip: 0.95 },
    ],
    seconds: 2.6,
    props: ["bar"],
    view: 110,
    focus: "upper",
  },
  triceps: {
    keys: [
      { ...stand, arm: { raise: 165, plane: 30, elbow: 118 }, grip: 0.95 },
      { ...stand, arm: { raise: 168, plane: 30, elbow: 10 }, grip: 0.95 },
    ],
    seconds: 2.8,
    props: ["dumbbells"],
    view: 130,
    focus: "upper",
  },
  lateralRaise: {
    keys: [
      { ...stand, arm: { raise: 8, plane: 80, elbow: 14 }, grip: 0.95 },
      { ...stand, arm: { raise: 88, plane: 78, elbow: 14 }, grip: 0.95 },
    ],
    seconds: 2.8,
    props: ["dumbbells"],
    view: 15,
    focus: "upper",
  },
  frontRaise: {
    keys: [
      { ...stand, arm: { raise: 6, plane: 5, elbow: 8, pron: 45 }, grip: 0.95 },
      { ...stand, arm: { raise: 90, plane: 5, elbow: 8, pron: 45 }, grip: 0.95 },
    ],
    seconds: 2.8,
    props: ["dumbbells"],
    view: 60,
    focus: "upper",
  },
  rearFly: {
    keys: [
      { arm: { raise: 62, plane: 0, elbow: 14 } },
      { arm: { raise: 84, plane: 84, elbow: 14 }, retract: 18 },
    ].map((p) => ({
      ...(p as Pose),
      pelvis: [0, -0.1, -0.2],
      pitch: 62,
      neck: -14,
      foot: { at: [0.1, 0.062, 0.07] as [number, number, number], yaw: 8 },
      grip: 0.95,
    })),
    seconds: 2.8,
    props: ["dumbbells"],
    view: 150,
  },
  shrug: {
    keys: [
      { ...stand, grip: 0.95 },
      { ...stand, shrug: 16, grip: 0.95 },
    ],
    seconds: 2.4,
    props: ["dumbbells"],
    view: 160,
    focus: "upper",
  },
  legExtension: {
    keys: [
      { pelvis: [0, -0.26, 0], pitch: -8, leg: { hip: 82, knee: 88 } },
      { pelvis: [0, -0.26, 0], pitch: -8, leg: { hip: 82, knee: 6, ankle: 8 } },
    ].map((p) => ({ ...(p as Pose), arm: { raise: 0, elbow: 16 }, grip: 0.7 })),
    seconds: 2.8,
    props: ["seat"],
    view: 55,
  },
  legCurl: {
    keys: [{ leg: { hip: 0, knee: 6 } }, { leg: { hip: 0, knee: 112 } }].map((p) => ({
      ...(p as Pose),
      pelvis: [0, -0.24, 0],
      pitch: 90,
      neck: -6,
      arm: { raise: 70, plane: 40, elbow: 70 },
      grip: 0.9,
    })),
    seconds: 2.8,
    props: ["bench"],
    view: 115,
  },
  calfRaise: {
    keys: [
      { ...stand },
      { ...stand, pelvis: [0, 0.066, 0.05], foot: { at: [0.1, 0.062, 0.07], yaw: 8, pitch: 42 } },
    ],
    seconds: 2.4,
    view: 140,
  },
  hipAbduction: {
    keys: [
      { leg: { l: { abd: 0 }, r: { abd: 2 } } },
      { leg: { l: { abd: 34 }, r: { abd: 2 } }, roll: -3 },
    ].map((p) => ({ ...(p as Pose), arm: { raise: 26, plane: 88, elbow: 96, rot: -40 } })),
    seconds: 2.8,
    view: 10,
  },
  bridge: {
    keys: [
      {
        ...supine,
        foot: bentKnees,
        hand: { at: [0.3, 0.06, -0.02], palm: DOWN, fingers: FWD, bend: [1, 0.5, 0] },
      },
      {
        pelvis: [0, -0.49, -0.05],
        pitch: -114,
        neck: 26,
        foot: bentKnees,
        hand: { at: [0.3, 0.06, -0.02], palm: DOWN, fingers: FWD, bend: [1, 0.5, 0] },
      },
    ],
    seconds: 3,
    props: ["mat"],
    view: 65,
  },
  crunch: {
    keys: [
      { ...supine, foot: bentKnees, arm: { raise: 62, elbow: 118, rot: -55 } },
      {
        ...supine,
        lumbar: 12,
        thorax: 34,
        neck: 18,
        foot: bentKnees,
        arm: { raise: 62, elbow: 118, rot: -55 },
      },
    ],
    seconds: 2.8,
    props: ["mat"],
    view: 65,
  },
  plank: {
    keys: [
      { pelvis: [0, -0.565, -0.09], pitch: 84 },
      { pelvis: [0, -0.56, -0.09], pitch: 84, thorax: 2 },
    ].map((p) => ({
      ...(p as Pose),
      neck: -8,
      foot: { at: [0.07, 0.062, -0.885] as [number, number, number], pitch: 78, bend: DOWN },
      hand: {
        at: [0.13, 0.06, 0.63] as [number, number, number],
        palm: [-1, 0, 0] as [number, number, number],
        bend: [0.1, -1, -0.4] as [number, number, number],
      },
      grip: 0.9,
    })),
    seconds: 4,
    props: ["mat"],
    view: 65,
  },
  sidePlank: {
    keys: [
      { pelvis: [0, -0.55, 0], roll: 76, bend: -14 },
      { pelvis: [0, -0.5, 0], roll: 70 },
    ].map((p) => ({
      ...(p as Pose),
      leg: { l: { abd: -4 }, r: { abd: 0 } },
      hand: {
        l: {
          at: [0.42, 0.05, 0.27] as [number, number, number],
          palm: DOWN,
          bend: [0, -1, -0.2] as [number, number, number],
        },
      },
      arm: { r: { raise: 4, elbow: 6 } },
    })),
    seconds: 4,
    view: 10,
  },
  birdDog: {
    keys: [
      four,
      {
        ...four,
        leg: { l: knees, r: { hip: -4, knee: 4 } },
        hand: { l: reach(0.17), r: onHandR },
      },
      four,
      {
        ...four,
        leg: { r: knees, l: { hip: -4, knee: 4 } },
        hand: { l: onHand, r: reach(-0.17) },
      },
    ],
    seconds: 7,
    props: ["mat"],
    view: 60,
  },
  catCow: {
    keys: [
      { ...four, pitch: 92, leg: { ...knees, hip: 92 }, lumbar: -16, thorax: -10, neck: -22 },
      { ...four, pitch: 60, leg: { ...knees, hip: 60 }, lumbar: 24, thorax: 28, neck: 24 },
    ],
    seconds: 5,
    props: ["mat"],
    view: 70,
  },
  deadBug: {
    keys: [
      { ...supine, leg: { hip: 90, knee: 90 }, arm: { raise: 90 } },
      {
        ...supine,
        leg: { l: { hip: 90, knee: 90 }, r: { hip: 12, knee: 6 } },
        arm: { r: { raise: 90 }, l: { raise: 165 } },
      },
      { ...supine, leg: { hip: 90, knee: 90 }, arm: { raise: 90 } },
      {
        ...supine,
        leg: { r: { hip: 90, knee: 90 }, l: { hip: 12, knee: 6 } },
        arm: { l: { raise: 90 }, r: { raise: 165 } },
      },
    ],
    seconds: 7,
    props: ["mat"],
    view: 55,
  },
  backExtension: {
    keys: [
      { arm: { raise: 165, plane: 60, elbow: 8 } },
      {
        arm: { raise: 150, plane: 70, elbow: 20 },
        lumbar: -14,
        thorax: -14,
        neck: -4,
        retract: 16,
        leg: { hip: -8 },
      },
    ].map((p) => ({ ...(p as Pose), pelvis: [0, -0.69, 0], pitch: 90, neck: p.neck ?? -4 })),
    seconds: 3.6,
    props: ["mat"],
    view: 70,
  },
  chinTuck: {
    keys: [
      { ...stand, neck: 24, nod: -26, thorax: 8 },
      { ...stand, neck: 0, nod: 5, thorax: 0 },
    ],
    seconds: 3.6,
    view: 80,
    focus: "upper",
  },
  wallAngel: {
    keys: [
      { ...stand, arm: { raise: 78, plane: 90, elbow: 92, rot: 78 }, retract: 12, grip: 0 },
      { ...stand, arm: { raise: 150, plane: 88, elbow: 34, rot: 78 }, retract: 6, grip: 0 },
    ],
    seconds: 4,
    view: 20,
    focus: "upper",
  },
  pullApart: {
    keys: [
      { ...stand, arm: { raise: 86, plane: 4, elbow: 6 }, grip: 0.95 },
      { ...stand, arm: { raise: 86, plane: 84, elbow: 8 }, retract: 20, grip: 0.95 },
    ],
    seconds: 3,
    view: 155,
    focus: "upper",
  },
  footEversion: {
    keys: [{ evert: -8 }, { evert: 24 }].map((p) => ({
      pelvis: [0, -0.26, 0],
      leg: { hip: 78, knee: 52, ankle: 0, evert: p.evert },
      arm: { raise: 10, elbow: 30 },
    })) as Pose[],
    seconds: 2.8,
    props: ["seat"],
    view: 15,
    focus: "feet",
  },
  toeCurl: {
    keys: [
      { ...stand, toes: 14 },
      { ...stand, toes: -34 },
    ],
    seconds: 2.6,
    view: 60,
    focus: "feet",
  },
  singleLegBalance: {
    keys: [
      {
        roll: -2,
        leg: { l: { abd: -4 }, r: { hip: 42, knee: 72 } },
        arm: { raise: 24, plane: 90, elbow: 12 },
      },
      {
        roll: 2,
        bend: -3,
        leg: { l: { abd: -4 }, r: { hip: 50, knee: 78 } },
        arm: { raise: 34, plane: 90, elbow: 12 },
      },
    ],
    seconds: 4,
    view: 30,
  },
} satisfies Record<string, Clip>;

export type ClipId = keyof typeof CLIPS;
export const CLIP_IDS = Object.keys(CLIPS) as ClipId[];

/** Поза в момент `t` (0..1 кола): плавний розгін і гальмування між ключами. */
export function poseAt(clip: Clip, t: number): Pose {
  const n = clip.keys.length;
  const x = (((t % 1) + 1) % 1) * n;
  const i = Math.floor(x);
  const k = x - i;
  const ease = (1 - Math.cos(Math.PI * k)) / 2;
  return mix(clip.keys[i] as Pose, clip.keys[(i + 1) % n] as Pose, ease);
}
