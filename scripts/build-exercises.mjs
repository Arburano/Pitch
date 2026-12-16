// Бібліотека вправ Sport із закріпленого релізу free-exercise-db (Unlicense; docs/sport/PLAN.md, рішення 3).
// Пише:
//   modules/sport/data/exercises.json    — компактні записи без інструкцій (вбудовуються в бандл)
//   modules/sport/data/instructions.json — англійські інструкції { "fedb:<id>": string[] }, вантажаться ліниво
// Фото не завантажуються й не згадуються: поле `images` відкидається (їхня ліцензія не Unlicense).
// Українські назви (modules/sport/data/uk.json) пишемо самі; скрипт лише перевіряє, що їхні ключі існують.
//
// Використання:
//   node scripts/build-exercises.mjs                    # завантажити закріплений файл (jsDelivr, запасний — GitHub raw)
//   node scripts/build-exercises.mjs --input <file>     # взяти вже завантажену копію (sha256 перевіряється так само)
// Оновлення версії: змінити SOURCE.tag/commit/sha256 на нові й перезапустити.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const SOURCE = {
  repo: "yuhonas/free-exercise-db",
  tag: "v1.1.0",
  commit: "583f22e9361376e76762d4bb95129254717a6cb5",
  path: "dist/exercises.json",
  sha256: "11a126919fd0778c7fc9b696ecee9f003876bd854f830d9def5fe02727884755",
  license: "Unlicense",
};

const URLS = [
  `https://cdn.jsdelivr.net/gh/${SOURCE.repo}@${SOURCE.commit}/${SOURCE.path}`,
  `https://raw.githubusercontent.com/${SOURCE.repo}/${SOURCE.commit}/${SOURCE.path}`,
];

const MAX_BYTES = 8 * 1024 * 1024;

/** 17 мʼязів free-exercise-db → групи UI / `data-muscle` карти тіла (PLAN «Групи мʼязів у UI»). */
export const MUSCLE_MAP = {
  abdominals: "abs",
  abductors: "glutes",
  adductors: "adductors",
  biceps: "biceps",
  calves: "calves",
  chest: "chest",
  forearms: "forearms",
  glutes: "glutes",
  hamstrings: "hamstrings",
  lats: "lats",
  "lower back": "lowerback",
  "middle back": "lats",
  neck: "traps",
  quadriceps: "quads",
  shoulders: "delts",
  traps: "traps",
  triceps: "triceps",
};

const ENUMS = {
  force: new Set(["push", "pull", "static"]),
  level: new Set(["beginner", "intermediate", "expert"]),
  mechanic: new Set(["compound", "isolation"]),
  equipment: new Set([
    "body only",
    "barbell",
    "other",
    "dumbbell",
    "cable",
    "machine",
    "kettlebells",
    "bands",
    "medicine ball",
    "exercise ball",
    "foam roll",
    "e-z curl bar",
  ]),
  category: new Set([
    "strength",
    "stretching",
    "plyometrics",
    "powerlifting",
    "olympic weightlifting",
    "cardio",
    "strongman",
  ]),
};

/** Вправи, де результат — відстань (переноски, сани), а не повтори. */
const DISTANCE_IDS = new Set([
  "Farmers_Walk",
  "Yoke_Walk",
  "Rickshaw_Carry",
  "Conans_Wheel",
  "Sled_Push",
  "Sled_Drag_-_Harness",
  "Backward_Drag",
  "Bear_Crawl_Sled_Drags",
  "Forward_Drag_with_Press",
  "Prowler_Sprint",
]);
/** Кардіо, яке рахують повторами. */
const REPS_CARDIO_IDS = new Set(["Burpees", "Jumping_Jacks"]);

export function exerciseMode(raw) {
  if (DISTANCE_IDS.has(raw.id)) return "distance";
  if (raw.category === "stretching") return "time";
  if (raw.category === "cardio") return REPS_CARDIO_IDS.has(raw.id) ? "reps" : "time";
  if (raw.force === "static") return "time";
  return "reps";
}

function fail(id, msg) {
  throw new Error(`free-exercise-db ${id ?? "?"}: ${msg}`);
}

function text(id, value, field, max) {
  if (typeof value !== "string" || value.length === 0 || value.length > max) {
    fail(id, `bad ${field}`);
  }
  return value;
}

function enumOrNull(id, value, field) {
  if (value === null || value === undefined) return null;
  if (!ENUMS[field].has(value)) fail(id, `unknown ${field} ${JSON.stringify(value)}`);
  return value;
}

function groups(id, list, field) {
  if (!Array.isArray(list)) fail(id, `bad ${field}`);
  const out = [];
  for (const m of list) {
    const g = MUSCLE_MAP[m];
    if (!g) fail(id, `unknown muscle ${JSON.stringify(m)}`);
    if (!out.includes(g)) out.push(g);
  }
  return out;
}

/** Нормалізує один запис джерела у форму Sport. Невідомі значення — помилка, а не мовчазний пропуск. */
export function normalizeExercise(raw) {
  if (typeof raw !== "object" || raw === null) fail(null, "record is not an object");
  const id = raw.id;
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(id)) {
    fail(JSON.stringify(id), "bad id");
  }
  const primary = groups(id, raw.primaryMuscles, "primaryMuscles");
  if (primary.length === 0) fail(id, "no primary muscles");
  const secondary = groups(id, raw.secondaryMuscles, "secondaryMuscles").filter(
    (g) => !primary.includes(g),
  );
  if (!Array.isArray(raw.instructions)) fail(id, "bad instructions");
  // У джерелі трапляються порожні рядки між кроками — пропускаємо їх.
  const instructions = raw.instructions
    .filter((s) => s !== "")
    .map((s, i) => text(id, s, `instructions[${i}]`, 2000));
  const exercise = {
    key: `fedb:${id}`,
    name: text(id, raw.name, "name", 120),
    force: enumOrNull(id, raw.force, "force"),
    level: enumOrNull(id, raw.level, "level") ?? fail(id, "no level"),
    mechanic: enumOrNull(id, raw.mechanic, "mechanic"),
    equipment: enumOrNull(id, raw.equipment, "equipment"),
    category: enumOrNull(id, raw.category, "category") ?? fail(id, "no category"),
    primary,
    secondary,
    mode: exerciseMode(raw),
  };
  return { exercise, instructions };
}

export function buildLibrary(rawList) {
  if (!Array.isArray(rawList)) throw new Error("free-exercise-db: root is not an array");
  const seen = new Set();
  const exercises = [];
  const instructions = {};
  for (const raw of rawList) {
    const { exercise, instructions: steps } = normalizeExercise(raw);
    if (seen.has(exercise.key)) fail(exercise.key, "duplicate id");
    seen.add(exercise.key);
    exercises.push(exercise);
    instructions[exercise.key] = steps;
  }
  exercises.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const sortedInstructions = {};
  for (const e of exercises) sortedInstructions[e.key] = instructions[e.key];
  return { exercises, instructions: sortedInstructions };
}

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

async function download() {
  const errors = [];
  for (const url of URLS) {
    try {
      const res = await fetch(url, { redirect: "follow" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > MAX_BYTES) throw new Error(`too large: ${buf.length} bytes`);
      return buf;
    } catch (err) {
      errors.push(`${url}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  throw new Error(`download failed:\n${errors.join("\n")}`);
}

// Серіалізація у стилі `biome format` (lineWidth 100): обʼєкти — ключ на рядок,
// масиви — в один рядок, якщо влазять, інакше елемент на рядок. Так згенеровані
// файли проходять `biome check` і дають читабельний diff при зміні версії.
const LINE_WIDTH = 100;
function serialize(value, indent = "", prefixLen = 0) {
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    const flat = `[${value.map((v) => JSON.stringify(v)).join(", ")}]`;
    const scalar = value.every((v) => v === null || typeof v !== "object");
    if (scalar && indent.length + prefixLen + flat.length + 1 <= LINE_WIDTH) return flat;
    const inner = `${indent}  `;
    return `[\n${value.map((v) => inner + serialize(v, inner)).join(",\n")}\n${indent}]`;
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value);
    if (entries.length === 0) return "{}";
    const inner = `${indent}  `;
    const lines = entries.map(([k, v]) => {
      const key = `${JSON.stringify(k)}: `;
      return inner + key + serialize(v, inner, key.length);
    });
    return `{\n${lines.join(",\n")}\n${indent}}`;
  }
  return JSON.stringify(value);
}

async function main() {
  const args = process.argv.slice(2);
  const inputAt = args.indexOf("--input");
  const buf =
    inputAt >= 0
      ? readFileSync(args[inputAt + 1] ?? fail(null, "--input needs a path"))
      : await download();
  const hash = sha256(buf);
  if (hash !== SOURCE.sha256) {
    throw new Error(`sha256 mismatch: expected ${SOURCE.sha256}, got ${hash}`);
  }
  const { exercises, instructions } = buildLibrary(JSON.parse(buf.toString("utf8")));

  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const dataDir = join(root, "modules/sport/data");

  const ukPath = join(dataDir, "uk.json");
  const uk = JSON.parse(readFileSync(ukPath, "utf8"));
  const keys = new Set(exercises.map((e) => e.key));
  const unknown = Object.keys(uk).filter((k) => !keys.has(k));
  if (unknown.length > 0) throw new Error(`uk.json: unknown keys ${unknown.join(", ")}`);

  writeFileSync(join(dataDir, "exercises.json"), `${serialize(exercises)}\n`);
  writeFileSync(join(dataDir, "instructions.json"), `${serialize(instructions)}\n`);
  console.log(
    `free-exercise-db ${SOURCE.tag} (${SOURCE.commit.slice(0, 7)}): ${exercises.length} exercises, ` +
      `${Object.keys(uk).length} Ukrainian names`,
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
