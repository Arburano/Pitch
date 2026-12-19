// Карта мʼязів Sport (спереду / ззаду) — типізована копія design/sport/body/bodymap.mjs
// (власна робота LifeOS, намальована з нуля; ліцензія — як у репозиторію). Лише дані й шляхи:
// рендер — React-компонент BodyMap. Змінюєш форму — зміни й макет (design/sport/build.mjs).

export type Pt = [number, number] | [number, number, number];
export type BodyView = "front" | "back";
export type CropName = "full" | "upper" | "torso" | "lower" | "legs";
export type Muscle = (typeof MUSCLES)[number];
interface MuscleShape {
  id: string;
  muscle: Muscle;
  kind: "pair" | "sym";
  pts: Pt[];
  grow?: number;
}
export interface MusclePath {
  /** `front-pec-l`, `back-lat-r` (-l / -r — ліва / права сторона фігури). */
  id: string;
  muscle: Muscle;
  d: string;
}

export const VIEW_W = 120;
export const VIEW_H = 300;

/** Muscle groups (data-muscle values) — the UI groups of docs/sport/PLAN.md. */
export const MUSCLES = [
  "chest",
  "delts",
  "biceps",
  "triceps",
  "forearms",
  "abs",
  "obliques",
  "traps",
  "lats",
  "lowerback",
  "glutes",
  "quads",
  "adductors",
  "hamstrings",
  "calves",
] as const;

/** Ready-made view boxes for cropped maps (mini map in the exercise list, ~40–60 px). */
export const CROPS: Record<CropName, readonly [number, number, number, number]> = {
  full: [0, 0, VIEW_W, VIEW_H],
  upper: [18, 42, 84, 84],
  torso: [24, 66, 72, 72],
  lower: [22, 138, 76, 76],
  legs: [24, 140, 72, 150],
};

const f = (n: number) => (Math.round(n * 10) / 10).toString();
const mirrorPt = ([x, y, r]: Pt): Pt => (r === undefined ? [VIEW_W - x, y] : [VIEW_W - x, y, r]);

/** Closed smooth path through the points (Catmull-Rom → cubic Bézier). A third value r on a point
 *  tightens its corner: 0 — sharp, small values — a tighter bend than the default. */
export function smooth(pts: readonly Pt[]): string {
  const n = pts.length;
  const at = (i: number) => pts[(i + n) % n] as Pt;
  const tan = pts.map((v, i): [number, number] => {
    const p = at(i - 1);
    const q = at(i + 1);
    const k = v[2] === undefined ? 1 : Math.min(1, v[2] / 6);
    return [((q[0] - p[0]) / 6) * k, ((q[1] - p[1]) / 6) * k];
  });
  const t = (i: number) => tan[(i + n) % n] as [number, number];
  let d = `M${f(at(0)[0])} ${f(at(0)[1])}`;
  for (let i = 0; i < n; i++) {
    const a = at(i);
    const b = at(i + 1);
    const ta = t(i);
    const tb = t(i + 1);
    d += `C${f(a[0] + ta[0])} ${f(a[1] + ta[1])} ${f(b[0] - tb[0])} ${f(b[1] - tb[1])} ${f(b[0])} ${f(b[1])}`;
  }
  return `${d}Z`;
}

/** Symmetric shape from its left half: first and last points lie on the centre line. */
const sym = (half: readonly Pt[]): Pt[] => [...half, ...half.slice(1, -1).reverse().map(mirrorPt)];

/** B-spline curves sit inside their control polygon; muscles are drawn as polygons and grown about
 *  their centroid so the smoothed shapes nearly touch (the stroke then leaves an even gap). */
const GROW = 1;
const grow = (pts: readonly Pt[], g = GROW): Pt[] => {
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  return pts.map(([x, y, r]): Pt => {
    const q: Pt = [cx + (x - cx) * g, cy + (y - cy) * g];
    return r === undefined ? q : [...q, r];
  });
};

// ── silhouette (shared by both views) ──
// kind: "pair" — drawn for the left half and mirrored; "sym" — left half of a symmetric shape.
const SILHOUETTE: { kind: "sym" | "pair"; pts: Pt[] }[] = [
  {
    kind: "sym",
    pts: [
      [60, 3],
      [54, 4],
      [50.2, 9],
      [49.4, 17],
      [50.4, 26],
      [53, 33],
      [56.5, 38],
      [60, 39.5],
    ],
  }, // head
  {
    kind: "sym",
    pts: [
      [60, 33],
      [54.6, 35],
      [54.2, 42],
      [52, 47],
      [60, 50],
    ],
  }, // neck
  {
    kind: "sym",
    pts: [
      [60, 42.5],
      [54.5, 43.2],
      [48, 46.8],
      [40, 48.6],
      [34, 50.4],
      [33, 56],
      [33.2, 66],
      [34.4, 78],
      [36.4, 92],
      [39.2, 104],
      [40.8, 114],
      [40.2, 124],
      [38.6, 134],
      [38.4, 146],
      [41, 156],
      [50, 160],
      [60, 161.5],
    ],
  }, // torso
  {
    kind: "pair",
    pts: [
      [38, 48.6],
      [31, 49.2],
      [26.4, 52.4],
      [23.6, 58.6],
      [22.8, 66],
      [22.3, 76],
      [21.6, 88],
      [20.9, 98],
      [19.9, 106],
      [18.4, 116],
      [16.9, 126],
      [15.9, 136],
      [15.4, 145],
      [17.8, 147.4],
      [20.8, 146.2],
      [22, 138],
      [23.8, 128],
      [26, 118],
      [27.8, 110],
      [29.2, 102],
      [30.8, 93],
      [32.4, 84],
      [33.8, 74],
      [35, 62],
      [36.6, 54],
    ],
  }, // arm
  {
    kind: "pair",
    pts: [
      [15.2, 145],
      [13.6, 150],
      [12.6, 157],
      [13, 164],
      [15, 169.6],
      [17.6, 170.6],
      [19.8, 167],
      [21.2, 160],
      [21.6, 152],
      [21, 145],
    ],
  }, // hand
  {
    kind: "pair",
    pts: [
      [39, 140],
      [37, 150],
      [36.2, 162],
      [36.2, 176],
      [37.4, 190],
      [39.6, 202],
      [41.4, 212],
      [40.6, 220],
      [39, 230],
      [39, 242],
      [41, 254],
      [43.4, 264],
      [44.2, 272],
      [47.2, 274],
      [50.2, 272],
      [50.8, 264],
      [52.2, 254],
      [54.2, 244],
      [55.2, 232],
      [54.8, 222],
      [54.2, 214],
      [56.2, 205],
      [57.4, 194],
      [58.6, 180],
      [59.4, 168],
      [60, 162],
      [56, 150],
      [48, 143],
    ],
  }, // leg
  {
    kind: "pair",
    pts: [
      [44, 266],
      [43, 276],
      [41.6, 284],
      [42.2, 289.4],
      [46.4, 290.6],
      [50.6, 289.6],
      [51.6, 284],
      [51, 276],
      [50.4, 266],
    ],
  }, // foot
];

// ── muscles ──
// { id, muscle, kind: "pair" | "sym", pts } — points lie on the outline. "pair" ids get -r / -l
// suffixes (figure's right = left half of the picture).
const FOREARM_OUTER: Pt[] = [
  [21, 104.6],
  [20, 110],
  [19.2, 118],
  [18, 128],
  [17.2, 138],
  [17.4, 143],
  [18.8, 142],
  [20.2, 134],
  [21.6, 124],
  [23, 114],
  [23.6, 106.5],
];
const FOREARM_INNER: Pt[] = [
  [25, 106],
  [24.6, 112],
  [23.6, 120],
  [22.2, 130],
  [20.6, 140],
  [21, 143.4],
  [22.4, 140],
  [23.8, 131],
  [25.4, 121],
  [26.6, 112],
  [26.8, 107],
];

const FRONT: MuscleShape[] = [
  {
    id: "traps",
    muscle: "traps",
    kind: "pair",
    pts: [
      [54.4, 43.8],
      [49, 46.6],
      [42, 48.8],
      [48, 50],
      [54.6, 48.6],
    ],
  },
  {
    id: "delt",
    muscle: "delts",
    kind: "pair",
    pts: [
      [37.6, 50],
      [31.4, 50.2],
      [26.6, 53.4],
      [24.4, 59],
      [23.8, 66],
      [24.4, 74],
      [26.6, 74.6],
      [30, 69.6],
      [34, 65.6],
      [37.2, 61.4],
      [38.4, 55.4],
    ],
  },
  {
    id: "pec",
    muscle: "chest",
    kind: "pair",
    pts: [
      [59, 53, 2],
      [52, 51.6],
      [44, 52.4],
      [39.6, 55.4],
      [37.4, 61],
      [37, 68],
      [40, 75.4],
      [46, 79.6],
      [52, 81],
      [56.8, 80.4],
      [59, 78, 2],
    ],
  },
  {
    id: "biceps",
    muscle: "biceps",
    kind: "pair",
    pts: [
      [33, 68],
      [29.6, 70.4],
      [26.4, 75.6],
      [24.4, 83],
      [24, 92],
      [25.2, 100],
      [27.6, 102.4],
      [30, 99],
      [31.4, 91],
      [32.4, 80],
    ],
  },
  { id: "brachioradialis", muscle: "forearms", kind: "pair", pts: FOREARM_OUTER },
  { id: "flexors", muscle: "forearms", kind: "pair", pts: FOREARM_INNER },
  {
    id: "serratus-1",
    muscle: "obliques",
    kind: "pair",
    pts: [
      [36.6, 76],
      [41.6, 78],
      [41.8, 81.8, 3],
      [37.4, 81, 3],
    ],
  },
  {
    id: "serratus-2",
    muscle: "obliques",
    kind: "pair",
    pts: [
      [37.6, 83.4],
      [42.4, 85],
      [42.6, 88.8, 3],
      [38.4, 88.2, 3],
    ],
  },
  {
    id: "serratus-3",
    muscle: "obliques",
    kind: "pair",
    pts: [
      [38.8, 90.6],
      [43.2, 91.8],
      [43.4, 95.4, 3],
      [39.6, 95.2, 3],
    ],
  },
  {
    id: "oblique",
    muscle: "obliques",
    kind: "pair",
    pts: [
      [40.6, 99],
      [45, 96.6],
      [49.8, 90.6],
      [50.6, 100],
      [50.8, 112],
      [50.6, 124],
      [49.6, 135],
      [46.4, 131.4],
      [43.2, 123],
      [41.8, 111],
    ],
  },
  {
    id: "abs-1",
    muscle: "abs",
    kind: "pair",
    pts: [
      [52, 84, 2],
      [59, 83.2, 2],
      [59, 94.6, 2],
      [52.2, 95.6, 2],
    ],
  },
  {
    id: "abs-2",
    muscle: "abs",
    kind: "pair",
    pts: [
      [52.2, 97.6, 2],
      [59, 97, 2],
      [59, 107.8, 2],
      [52.4, 108.6, 2],
    ],
  },
  {
    id: "abs-3",
    muscle: "abs",
    kind: "pair",
    pts: [
      [52.4, 110.6, 2],
      [59, 110.2, 2],
      [59, 120.8, 2],
      [52.6, 121.4, 2],
    ],
  },
  {
    id: "abs-4",
    muscle: "abs",
    kind: "pair",
    pts: [
      [52.8, 123.4, 2],
      [59, 123.2, 2],
      [59, 141, 2],
      [57, 140],
      [54.6, 133],
    ],
  },
  {
    id: "hipflexor",
    muscle: "glutes",
    kind: "pair",
    pts: [
      [40.4, 141.4],
      [43, 138.2],
      [45.6, 141.6],
      [45.2, 150],
      [42.8, 157.6],
      [40.2, 156.8],
      [39.6, 148],
    ],
  },
  {
    id: "vastus-lateralis",
    muscle: "quads",
    kind: "pair",
    pts: [
      [39.6, 160],
      [42.4, 154],
      [45.6, 158],
      [47.4, 168],
      [47.6, 182],
      [46.8, 196],
      [45, 207],
      [42.2, 208],
      [39.8, 198],
      [38, 184],
      [37.8, 170],
    ],
  },
  {
    id: "rectus-femoris",
    muscle: "quads",
    kind: "pair",
    pts: [
      [47.2, 146],
      [50.6, 148],
      [53, 156],
      [54, 168],
      [53.4, 182],
      [51.6, 194],
      [49.8, 200],
      [48.6, 194],
      [48.6, 180],
      [48, 166],
      [46.4, 154],
    ],
  },
  {
    id: "vastus-medialis",
    muscle: "quads",
    kind: "pair",
    pts: [
      [54, 180],
      [55.8, 188],
      [55.8, 198],
      [54.8, 205.4],
      [52.4, 210.4],
      [48.6, 208.4],
      [49.4, 202],
      [52, 194],
    ],
  },
  {
    id: "adductors",
    muscle: "adductors",
    kind: "pair",
    pts: [
      [52.8, 150],
      [56.6, 153.6],
      [58.6, 160],
      [58, 170],
      [56.4, 180],
      [54.6, 184],
      [54, 172],
      [53.4, 160],
    ],
  },
  {
    id: "tibialis",
    muscle: "calves",
    kind: "pair",
    pts: [
      [41.4, 221],
      [44.2, 219.4],
      [46, 226],
      [46, 240],
      [45.2, 254],
      [44.2, 264],
      [43, 262],
      [42.4, 250],
      [41, 236],
      [40.6, 226],
    ],
  },
  {
    id: "calf-inner",
    muscle: "calves",
    kind: "pair",
    pts: [
      [48.8, 221],
      [52.6, 219.4],
      [54.2, 226],
      [54.2, 236],
      [53, 246],
      [50.8, 254],
      [49, 248],
      [48.2, 236],
      [48, 227],
    ],
  },
];

const BACK: MuscleShape[] = [
  {
    id: "traps-upper",
    muscle: "traps",
    kind: "pair",
    pts: [
      [57.4, 38.6],
      [55.6, 42.4],
      [51.6, 46],
      [45, 48.6],
      [38.4, 50.6],
      [44, 52.2],
      [51, 52.4],
      [57, 50.6],
      [58.6, 45],
    ],
  },
  {
    id: "traps-mid",
    muscle: "traps",
    kind: "sym",
    pts: [
      [60, 52.6],
      [53, 54],
      [46, 54.8],
      [40.4, 55.6],
      [44, 61],
      [49.4, 69],
      [54, 79],
      [57.4, 90],
      [60, 99],
    ],
  },
  {
    id: "rear-delt",
    muscle: "delts",
    kind: "pair",
    pts: [
      [38.6, 52.2],
      [33, 50.6],
      [27.4, 52.6],
      [24.4, 58.4],
      [23.8, 66],
      [24.4, 74],
      [26.8, 74.6],
      [30, 69.4],
      [34, 65],
      [37.6, 61],
      [39.4, 56.4],
    ],
  },
  {
    id: "triceps-lateral",
    muscle: "triceps",
    kind: "pair",
    pts: [
      [24.6, 76],
      [23, 84],
      [22.6, 92],
      [23.4, 100],
      [25.4, 103.4],
      [27.6, 100],
      [28.4, 90],
      [27.6, 80],
    ],
  },
  {
    id: "triceps-long",
    muscle: "triceps",
    kind: "pair",
    pts: [
      [30.8, 72],
      [28.8, 78],
      [28.4, 88],
      [28.6, 97],
      [30, 103.4],
      [31.6, 99],
      [32.4, 90],
      [32.8, 80],
      [32.6, 73],
    ],
  },
  { id: "forearm-extensors", muscle: "forearms", kind: "pair", pts: FOREARM_OUTER },
  { id: "forearm-flexors", muscle: "forearms", kind: "pair", pts: FOREARM_INNER },
  {
    id: "lat",
    muscle: "lats",
    kind: "pair",
    pts: [
      [37.4, 62.6],
      [35.2, 70],
      [35.6, 82],
      [38, 94],
      [41, 104],
      [44.8, 113],
      [49.4, 118.6],
      [53, 114],
      [54.8, 106],
      [55.8, 98],
      [53.6, 87],
      [49.8, 77],
      [45.4, 67.6],
      [41.6, 61.6],
    ],
  },
  {
    id: "erector",
    muscle: "lowerback",
    kind: "pair",
    pts: [
      [55.8, 101, 2],
      [58.8, 100, 2],
      [58.8, 137, 2],
      [56, 139.4],
      [54.2, 130],
      [54.4, 112],
    ],
  },
  {
    id: "lowerback",
    muscle: "lowerback",
    kind: "pair",
    pts: [
      [45, 119.4],
      [49.6, 121.4],
      [52.4, 125],
      [52.6, 131],
      [52.2, 137],
      [47.6, 135.6],
      [43.2, 130.6],
      [42.2, 124.6],
    ],
  },
  {
    id: "glute-med",
    muscle: "glutes",
    kind: "pair",
    pts: [
      [41, 132.6],
      [44.4, 134.8],
      [47.4, 138.6],
      [44, 141.8],
      [40.4, 142.8],
      [39.8, 137.6],
    ],
  },
  {
    id: "glute-max",
    muscle: "glutes",
    kind: "pair",
    pts: [
      [58.8, 141, 2],
      [54, 139],
      [47.6, 139.8],
      [42.8, 143.6],
      [40, 149.4],
      [39.8, 157],
      [41.6, 164.4],
      [46.4, 169.4],
      [52.6, 170.6],
      [58.8, 168, 2],
    ],
  },
  {
    id: "biceps-femoris",
    muscle: "hamstrings",
    kind: "pair",
    pts: [
      [40.4, 174],
      [44.8, 173.2],
      [47.6, 180],
      [48, 192],
      [46.8, 203],
      [44.4, 211],
      [41.8, 208],
      [39.8, 198],
      [39.4, 186],
    ],
  },
  {
    id: "semitendinosus",
    muscle: "hamstrings",
    kind: "pair",
    pts: [
      [49.6, 174],
      [54.4, 172.8],
      [57.2, 176.4],
      [57, 188],
      [55.4, 200],
      [52.4, 210],
      [49.6, 208],
      [48.8, 198],
      [48.8, 186],
    ],
  },
  {
    id: "calf-lateral",
    muscle: "calves",
    kind: "pair",
    pts: [
      [41.2, 218.4],
      [44.4, 216],
      [47, 220],
      [47.4, 230],
      [46.4, 241],
      [44, 249],
      [41.6, 246],
      [40.4, 236],
      [40.6, 226],
    ],
  },
  {
    id: "calf-medial",
    muscle: "calves",
    kind: "pair",
    pts: [
      [48.6, 217],
      [52, 216.4],
      [54, 222],
      [54.4, 232],
      [53, 242],
      [50.4, 250],
      [48, 246],
      [47.6, 234],
      [47.8, 224],
    ],
  },
  {
    id: "soleus",
    muscle: "calves",
    kind: "pair",
    pts: [
      [43.4, 251.6],
      [46.6, 253.4],
      [50, 251.8],
      [49.8, 260],
      [47.6, 266],
      [45, 265.6],
      [43.6, 259],
    ],
  },
];

const VIEWS: Record<BodyView, MuscleShape[]> = { front: FRONT, back: BACK };

/** Silhouette paths (both halves), in drawing order. */
export function silhouette(): string[] {
  const out: string[] = [];
  for (const s of SILHOUETTE) {
    if (s.kind === "sym") out.push(smooth(sym(s.pts)));
    else out.push(smooth(s.pts), smooth(s.pts.map(mirrorPt)));
  }
  return out;
}

/** Muscle paths of a view: [{ id, muscle, d }] with mirrored pairs expanded (-l = figure's left). */
export function paths(view: BodyView): MusclePath[] {
  const set = VIEWS[view];
  if (!set) throw new Error(`unknown body view: ${view}`);
  const out: MusclePath[] = [];
  for (const m of set) {
    if (m.kind === "sym")
      out.push({ id: `${view}-${m.id}`, muscle: m.muscle, d: smooth(grow(sym(m.pts), m.grow)) });
    else {
      // left half of the picture = figure's right side
      const pts = grow(m.pts, m.grow);
      out.push({ id: `${view}-${m.id}-r`, muscle: m.muscle, d: smooth(pts) });
      out.push({ id: `${view}-${m.id}-l`, muscle: m.muscle, d: smooth(pts.map(mirrorPt)) });
    }
  }
  return out;
}
