// Рух фігури для вправи бібліотеки: за англійською назвою (free-exercise-db) і обладнанням.
// Краще без руху, ніж із чужим: незнайома вправа показує фігуру стоячи з потрібними м'язами.

import type { ClipId, PropKind } from "@study/body3d";
import type { Shot } from "@study/body3d/view";
import type { MuscleGroup } from "@study/sport-module";

export interface ExerciseLike {
  name?: string | null;
  exerciseName?: string | null;
  equipment?: string | null;
  primary: readonly MuscleGroup[];
  secondary: readonly MuscleGroup[];
}

/** Назви, де знайоме слово означає інший рух. */
const OTHER =
  /stretch|smr|sled|tire|jerk|snatch|clean|throw|medicine|sprint|walk|carry|around the world|jump|hop|bound|box|step.?up|kettlebell|windmill|chain|partner|hack|one.arm (?!dumbbell)|single.arm|alternat|jefferson|zercher|sissy|overhead squat|pistol|good morning.*pins|behind the (neck|back)|neck press|guillotine|floor press|board press|pin press|lying (row|high)|cambered|machine squat|to upright|with leg|twist|kneeling|one.leg (?!balance)|(chair|sit) squat|rear pull|goblet|cable (deadlift|incline)|leverage|rickshaw|parallel bars|leg press|front leg|bodyweight fly|weighted ball|reverse hyper|superman|bent.over.*tricep|to side plank|machine bicep|reverse triceps bench|clock|side split|suspended|one.arm dumbbell bench|single.leg|and pullover|ring|elevated|pass through|plate movers|towel/;

const RULES: readonly [RegExp, ClipId][] = [
  [/chin tuck/, "chinTuck"],
  [/wall (angel|slide)/, "wallAngel"],
  [/bird.?dog/, "birdDog"],
  [/^cat|cat.?cow/, "catCow"],
  [/dead bug/, "deadBug"],
  [/ankle eversion|foot eversion/, "footEversion"],
  [/short foot|toe curl/, "toeCurl"],
  [/(single|one).leg balance/, "singleLegBalance"],
  [/side (plank|bridge)/, "sidePlank"],
  [/^plank/, "plank"],
  [/pull.?apart/, "pullApart"],
  [/hyperextension|back extension|superman/, "backExtension"],
  [/romanian|stiff.?leg(ged)?.*(deadlift|barbell|dumbbell)|^good morning/, "hinge"],
  [/deadlift/, "deadlift"],
  [/lunge|split squat/, "lunge"],
  [/squat/, "squat"],
  [/glute bridge|hip (thrust|lift)|butt lift/, "bridge"],
  [/(leg|knee|hip) raise.*(hang|bar)|hanging (leg|pike|knee)/, "legRaise"],
  [/^(crunch|sit.?up|weighted crunch|3\/4 sit)/, "crunch"],
  [/leg extensions?$/, "legExtension"],
  [/(lying|seated|prone).*leg curl/, "legCurl"],
  [/standing.*calf raise|^calf raise|calf press on/, "calfRaise"],
  [/standing hip abduct|hip abduction/, "hipAbduction"],
  [/(rear|reverse|bent over).*(fly|flye|lateral|delt raise)|bent over.*rear/, "rearFly"],
  [/(side|standing|seated|cable).*lateral.*raise|^lateral raise|side laterals/, "lateralRaise"],
  [/front.*raise/, "frontRaise"],
  [/shrug/, "shrug"],
  [/push.?ups?\b/, "pushUp"],
  [/\bdips?\b/, "dip"],
  [/pull.?ups?\b|chin.?ups?\b/, "pullUp"],
  [/pull.?down/, "pulldown"],
  [/seated.*(cable )?rows?$/, "seatedRow"],
  [/bent over.*row|bent-over.*row|^barbell row|pendlay/, "row"],
  [/pushdown/, "pushdown"],
  [/(overhead|standing|seated).*triceps? (extension|press)/, "triceps"],
  [/(hammer|dumbbell|barbell|bicep|cable|ez.bar|drag).*curl|standing.*curl/, "curl"],
  [/bench press|chest press/, "benchPress"],
  [/flye?s?\b/, "fly"],
  [/(shoulder|military|overhead|arnold).*press/, "overheadPress"],
];

/** Нахил лави, ролик чи положення, якого в русі немає. */
const VARIANT: Partial<Record<ClipId, RegExp>> = {
  benchPress: /incline|decline|machine|leverage|smith|cable|band/,
  fly: /incline|decline|cable|machine|crossover|band|butterfly/,
  curl: /preacher|concentration|lying|incline|wrist|reverse|spider|leg curl|seated|prone|overhead|high/,
  overheadPress: /seated|machine|cable|smith|leverage|band/,
  pushUp: /decline|incline|suspended|handstand|clap|plyo|feet|close.triceps|side/,
  squat: /machine|smith|bench|suspended|wall|ball|plie|speed|frankenstein|narrow stance hack/,
  row: /smith|two.arm|long bar|incline/,
  dip: /machine|bench dip/,
  crunch: /decline|cross|legs up|ball|rope|hands overhead|feet/,
  pullUp: /band|gironda|side.to.side|rocky|scapular/,
  pulldown: /straight.arm|rope|triceps|kneeling|v.bar push/,
  shrug: /machine|leverage|smith|cable/,
  lunge: /crossover|smith|curtsy/,
  lateralRaise: /seated|lying|leaning|incline/,
  frontRaise: /incline|lying/,
  rearFly: /machine|cable|band|incline|lying|head on/,
  calfRaise: /seated|donkey|smith/,
  legCurl: /seated|ball|standing/,
  seatedRow: /machine|leverage/,
  legRaise: /oblique|toes/,
  triceps: /lying|decline|incline|cable|rope/,
  bridge: /barbell|ball|raised/,
  deadlift: /sumo|deficit|rack|axle|trap|band|smith|car/,
  hinge: /one|band|deficit/,
  plank: /ball/,
};

const nameOf = (e: ExerciseLike) => (e.name ?? e.exerciseName ?? "").toLowerCase();

export function clipFor(e: ExerciseLike): ClipId | null {
  const name = nameOf(e);
  if (!name || OTHER.test(name)) return null;
  const clip = RULES.find(([re]) => re.test(name))?.[1] ?? null;
  return clip && !VARIANT[clip]?.test(name) ? clip : null;
}

/** Знаряддя за обладнанням вправи: гантелі замість штанги, порожні руки замість гантелей. */
function propsFor(clip: ClipId, equipment: string | null | undefined): PropKind[] | undefined {
  const bench: PropKind[] = clip === "benchPress" || clip === "fly" ? ["bench"] : [];
  const swap = [
    "squat",
    "deadlift",
    "hinge",
    "benchPress",
    "overheadPress",
    "row",
    "lunge",
    "curl",
    "shrug",
    "triceps",
    "lateralRaise",
    "frontRaise",
    "rearFly",
  ];
  if (!swap.includes(clip)) return undefined;
  if (equipment === "barbell" || equipment === "e-z curl bar") return ["barbell", ...bench];
  if (equipment === "dumbbell") return ["dumbbells", ...bench];
  if (equipment === "cable") return ["bar", ...bench];
  return bench;
}

export function levelsOf(
  primary: readonly MuscleGroup[],
  secondary: readonly MuscleGroup[] = [],
): NonNullable<Shot["levels"]> {
  const out: NonNullable<Shot["levels"]> = {};
  for (const m of secondary) out[m] = 2;
  for (const m of primary) out[m] = 4;
  return out;
}

/** Групи, які краще видно зі спини. */
export const BACK = new Set<MuscleGroup>([
  "lats",
  "traps",
  "lowerback",
  "glutes",
  "hamstrings",
  "calves",
  "triceps",
]);

/** Групи нижньої половини тіла (близька камера дивиться на ноги). */
export const LOWER = new Set<MuscleGroup>(["quads", "hamstrings", "glutes", "adductors", "calves"]);

/** Свій ракурс: стопи, шия й плечі зблизька. М'язи стопи не входять у групи Sport — за назвою. */
const CLOSE: Partial<Record<ClipId, Shot>> = {
  footEversion: {
    parts: { fibularis: 4, "extensor digitorum longus": 2 },
    joint: "foot_l",
    off: [-0.07, 0.12, 0.02],
    h: 0.46,
    az: 38,
    el: 10,
    props: [],
  },
  toeCurl: {
    parts: { "flexor digitorum brevis": 4, "abductor hallucis": 4, "flexor hallucis brevis": 4 },
    joint: "foot_l",
    off: [-0.06, 0.06, 0.05],
    h: 0.34,
    az: -60,
    el: 8,
  },
  singleLegBalance: { parts: { fibularis: 2 } },
  chinTuck: { h: 0.75, at: [0, 1.36, 0], az: 80 },
  wallAngel: { h: 1.25, at: [0, 1.42, 0] },
};

/** Найвиразніша мить руху для картинки (решта — середина). */
const BEST: Partial<Record<ClipId, number>> = {
  deadlift: 0.12,
  benchPress: 0.35,
  fly: 0.4,
  overheadPress: 0.45,
  pushUp: 0.4,
  birdDog: 0.25,
};

/** Кадр вправи: рух (якщо є) і м'язи. */
export function exerciseShot(e: ExerciseLike): Shot {
  const levels = levelsOf(e.primary, e.secondary);
  const clip = clipFor(e);
  if (!clip) {
    const back = e.primary.some((m) => BACK.has(m)) && !e.primary.includes("chest");
    return { levels, az: back ? 200 : 20, h: 1.78, at: [0, 0.86, 0], floor: false };
  }
  const props = propsFor(clip, e.equipment);
  return { clip, t: BEST[clip] ?? 0.5, levels, ...(props ? { props } : {}), ...CLOSE[clip] };
}
