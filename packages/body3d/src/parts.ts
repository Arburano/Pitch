import data from "../assets/parts.json";

/** Групи м'язів — ті самі ідентифікатори, що в модулі Sport (`MUSCLE_GROUPS`). */
export type BodyGroup =
  | "chest"
  | "delts"
  | "biceps"
  | "triceps"
  | "forearms"
  | "abs"
  | "obliques"
  | "traps"
  | "lats"
  | "lowerback"
  | "glutes"
  | "quads"
  | "adductors"
  | "hamstrings"
  | "calves";

export interface BodyPart {
  /** Ідентифікатор Foundational Model of Anatomy. */
  fma: string;
  /** Англійська назва без сторони. */
  name: string;
  side: "l" | "r" | "c";
  layer: "muscle" | "tendon" | "bone" | "cartilage";
  /** Група м'язів; `other` — решта м'язів; для кісток — шар. */
  group: BodyGroup | "other" | "bone" | "tendon" | "cartilage";
}

/** Порядок збігається з `_PART` у `body.glb`. */
export const PARTS = data as BodyPart[];
