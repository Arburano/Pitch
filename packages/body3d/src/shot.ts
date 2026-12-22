import type { ClipId, PropKind } from "./clips";
import type { BodyGroup } from "./parts";
import type { Pose, Posture, Vec3 } from "./pose";

/** Навантаження групи: 0 — білий м'яз, 2 — допоміжний, 4 — працює. */
export type Level = 0 | 1 | 2 | 3 | 4;
export type Levels = Partial<Record<BodyGroup, Level>>;

/** Що й звідки показати. Без `clip` і `pose` — вільна стійка. */
export interface Shot {
  clip?: ClipId;
  /** Момент руху, 0..1. */
  t?: number;
  pose?: Pose;
  posture?: Posture;
  levels?: Levels;
  /** Окремі м'язи за частиною англійської назви (дрібні м'язи стопи, малогомілкові). */
  parts?: Record<string, Level>;
  /** Скелет: видно кістки й лише м'язи, що працюють. */
  skeleton?: boolean;
  /** Азимут і висота камери, градуси. */
  az?: number;
  el?: number;
  /** Висота кадру в метрах; без неї — увесь рух. */
  h?: number;
  zoom?: number;
  at?: Vec3;
  /** Суглоб у центрі кадру (замість `at`) і зсув від нього. */
  joint?: string;
  off?: Vec3;
  floor?: boolean;
  /** Інше знаряддя, ніж у кліпі (гантелі замість штанги). */
  props?: readonly PropKind[];
}

/** Точки кадру в пікселях полотна: суглоби (`T8`, `foot_l`) і групи (`chest-r`). */
export type Points = Record<string, readonly [number, number]>;

export interface Colors {
  /** М'яз за рівнем 0..4. */
  heat: readonly [string, string, string, string, string];
  bone: string;
  tendon: string;
  prop: string;
}
