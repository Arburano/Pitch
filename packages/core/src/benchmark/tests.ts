import { pick, type Rng, randInt, shuffle } from "../training/random";

// ── Реакція з вибором ─────────────────────────────────────────────────────
export const REACTION_WARMUP = 5;
export const REACTION_TRIALS = 36;
export interface ReactionTrial {
  cell: number;
  /** Пауза перед сигналом: стала, щоб не можна було натиснути в такт. */
  waitMs: number;
}
export function reactionTrials(
  rng: Rng,
  count = REACTION_WARMUP + REACTION_TRIALS,
): ReactionTrial[] {
  return Array.from({ length: count }, () => ({
    cell: randInt(rng, 0, 3),
    waitMs: randInt(rng, 350, 950),
  }));
}

// ── Стеження за кількома точками ──────────────────────────────────────────
export const TRACK_DOTS = 10;
export const TRACK_LOADS = [3, 3, 4, 4, 4, 5, 5, 5] as const;
export const TRACK_MS = 6000;
/** Поле 100×100. */
export const TRACK_RADIUS = 4;
const TRACK_SPEED = 24; // одиниць за секунду
export interface Dot {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export function trackDots(rng: Rng, count = TRACK_DOTS): Dot[] {
  // Клітинки 4×4 гарантують, що на старті точки не торкаються.
  return shuffle(
    rng,
    Array.from({ length: 16 }, (_, i) => i),
  )
    .slice(0, count)
    .map((cell) => {
      const angle = rng() * Math.PI * 2;
      return {
        x: (cell % 4) * 25 + 12.5 + (rng() - 0.5) * 12,
        y: Math.floor(cell / 4) * 25 + 12.5 + (rng() - 0.5) * 12,
        vx: Math.cos(angle) * TRACK_SPEED,
        vy: Math.sin(angle) * TRACK_SPEED,
      };
    });
}

/** Один крок руху: відбиття від стін і одна від одної. Швидкість стала. */
export function moveDots(dots: readonly Dot[], ms: number): Dot[] {
  const s = Math.min(ms, 50) / 1000;
  const lo = TRACK_RADIUS;
  const hi = 100 - TRACK_RADIUS;
  const out = dots.map((d) => {
    const m = { ...d, x: d.x + d.vx * s, y: d.y + d.vy * s };
    if (m.x < lo || m.x > hi) m.vx = m.x < lo ? Math.abs(m.vx) : -Math.abs(m.vx);
    if (m.y < lo || m.y > hi) m.vy = m.y < lo ? Math.abs(m.vy) : -Math.abs(m.vy);
    m.x = Math.min(hi, Math.max(lo, m.x));
    m.y = Math.min(hi, Math.max(lo, m.y));
    return m;
  });
  for (let i = 0; i < out.length; i++)
    for (let j = i + 1; j < out.length; j++) {
      const a = out[i] as Dot;
      const b = out[j] as Dot;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const near = Math.hypot(dx, dy) < TRACK_RADIUS * 2.4;
      const closing = (b.vx - a.vx) * dx + (b.vy - a.vy) * dy < 0;
      if (near && closing) {
        [a.vx, b.vx] = [b.vx, a.vx];
        [a.vy, b.vy] = [b.vy, a.vy];
      }
    }
  return out;
}

// ── Що змінилося (зорова пам'ять) ─────────────────────────────────────────
export const CHANGE_CELLS = 16; // поле 4×4
export const CHANGE_SHAPES = 8;
export const CHANGE_TRIALS = 32;
export const CHANGE_SHOW_MS = 700;
export const CHANGE_BLANK_MS = 900;
export interface ChangeTrial {
  size: number;
  items: { cell: number; shape: number }[];
  probe: { cell: number; shape: number };
  changed: boolean;
}
export function changeTrials(rng: Rng, count = CHANGE_TRIALS): ChangeTrial[] {
  const plan = Array.from({ length: count }, (_, i) => ({
    size: i % 2 === 0 ? 4 : 6,
    changed: i % 4 < 2,
  }));
  return shuffle(rng, plan).map(({ size, changed }) => {
    const cells = shuffle(
      rng,
      Array.from({ length: CHANGE_CELLS }, (_, i) => i),
    );
    const shapes = shuffle(
      rng,
      Array.from({ length: CHANGE_SHAPES }, (_, i) => i),
    );
    const items = Array.from({ length: size }, (_, i) => ({
      cell: cells[i] as number,
      shape: shapes[i] as number,
    }));
    const asked = pick(rng, items);
    // Нова фігура — та, якої на полі не було: інакше це вже пам'ять про місця.
    const shape = changed ? (shapes[size] as number) : asked.shape;
    return { size, items, probe: { cell: asked.cell, shape }, changed };
  });
}

// ── Ланцюжок 1-А-2-Б ──────────────────────────────────────────────────────
export const TRAILS_ROUNDS = 2;
/** 1-А-…-7-Ж-8: до літери «З» не доходимо, її не відрізнити від трійки. */
export const TRAILS_ITEMS = 15;
export interface TrailPoint {
  /** 0 → «1», 1 → «А», 2 → «2»… */
  order: number;
  /** Частка ширини й висоти поля. */
  x: number;
  y: number;
}
export function trailPoints(rng: Rng, cols: number, rows: number): TrailPoint[] {
  const cells = shuffle(
    rng,
    Array.from({ length: cols * rows }, (_, i) => i),
  );
  return Array.from({ length: TRAILS_ITEMS }, (_, order) => {
    const cell = cells[order] as number;
    return {
      order,
      x: ((cell % cols) + 0.5 + (rng() - 0.5) * 0.24) / cols,
      y: (Math.floor(cell / cols) + 0.5 + (rng() - 0.5) * 0.24) / rows,
    };
  });
}
export const trailLabel = (order: number, letters: string) =>
  order % 2 === 0 ? String(order / 2 + 1) : (letters[(order - 1) / 2] ?? "?");

// ── Поворот фігур ─────────────────────────────────────────────────────────
export const ROTATION_SECONDS = 90;
/** Фігури з клітинок, які не збігаються зі своїм відбитком за жодного повороту. */
export const ROTATION_FIGURES: readonly (readonly [number, number][])[] = [
  [
    [1, 0],
    [2, 0],
    [0, 1],
    [1, 1],
    [1, 2],
  ],
  [
    [0, 0],
    [0, 1],
    [0, 2],
    [0, 3],
    [1, 3],
  ],
  [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
    [0, 2],
  ],
  [
    [1, 0],
    [1, 1],
    [0, 2],
    [1, 2],
    [0, 3],
  ],
  [
    [0, 0],
    [0, 1],
    [0, 2],
    [0, 3],
    [1, 1],
  ],
];
export interface RotationTrial {
  figure: number;
  /** Повороти двох фігур, градуси. */
  left: number;
  right: number;
  mirrored: boolean;
}
export function rotationTrial(rng: Rng, last?: RotationTrial): RotationTrial {
  let figure = randInt(rng, 0, ROTATION_FIGURES.length - 1);
  while (figure === last?.figure) figure = randInt(rng, 0, ROTATION_FIGURES.length - 1);
  const left = randInt(rng, 0, 7) * 45;
  return {
    figure,
    left,
    right: (left + pick(rng, [45, 90, 135, 180, 225, 270, 315])) % 360,
    mirrored: rng() < 0.5,
  };
}

// ── Матриця фігур ─────────────────────────────────────────────────────────
export const FIGURE_SECONDS = 45;
/** Скільки ознак змінюється в кожному завданні: від легких до важких. */
export const FIGURE_PLAN = [1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4] as const;
export interface Figure {
  shape: number; // 0…3
  count: number; // 1…3
  fill: number; // 0 контур, 1 половина, 2 суцільна
  size: number; // 0…2
}
export interface FigureQuestion {
  /** Дев'ять клітинок по рядках; остання — відповідь. */
  cells: Figure[];
  options: Figure[];
}
type Attr = keyof Figure;
const ATTRS: readonly Attr[] = ["shape", "count", "fill", "size"];
const RANGE: Record<Attr, readonly number[]> = {
  shape: [0, 1, 2, 3],
  count: [1, 2, 3],
  fill: [0, 1, 2],
  size: [0, 1, 2],
};
export const sameFigure = (a: Figure, b: Figure) => ATTRS.every((k) => a[k] === b[k]);

export function figureQuestion(rng: Rng, varying: number): FigureQuestion {
  const active = shuffle(rng, ATTRS).slice(0, varying);
  // Правило ознаки: за стовпцем, за рядком або «кожне по разу» в рядку й стовпці.
  const rules = ATTRS.map((attr) => {
    const values = shuffle(rng, RANGE[attr]);
    const kind = !active.includes(attr)
      ? "same"
      : varying === 1
        ? pick(rng, ["col", "latin"])
        : pick(rng, ["col", "row", "latin", "latin"]);
    const step = rng() < 0.5 ? 1 : 2;
    return (r: number, c: number) => {
      const i = kind === "same" ? 0 : kind === "col" ? c : kind === "row" ? r : (r * step + c) % 3;
      return values[i] as number;
    };
  });
  const cells = Array.from({ length: 9 }, (_, i): Figure => {
    const [shape, count, fill, size] = rules.map((f) => f(Math.floor(i / 3), i % 3));
    return { shape, count, fill, size } as Figure;
  });
  const answer = cells[8] as Figure;
  const options = [answer];
  while (options.length < 6) {
    // Хибні варіанти відрізняються однією-двома ознаками, спершу тими, що справді змінюються.
    const wrong = { ...pick(rng, options) };
    const attr = pick(rng, rng() < 0.75 ? active : ATTRS);
    wrong[attr] = pick(rng, RANGE[attr]);
    if (!options.some((o) => sameFigure(o, wrong))) options.push(wrong);
  }
  return { cells, options: shuffle(rng, options) };
}
