/**
 * `Задачі.md` — дзеркало задач проєкту в синтаксисі Obsidian Tasks (PROACTIVE, рішення 29).
 * Чисті функції без БД і ФС: проєкція задачі в поля файлу, рядок задачі ↔ поля, документ ↔
 * розбір, генерація з тих самих даних дає ті самі байти (немає часу генерації).
 */
import { DATE_RE, isValidDate, localDateOf, TIME_RE } from "./dates";
import { formatRepeat, parseRepeat, type RepeatRule, WEEKDAYS, type Weekday } from "./repeat";

export const MIRROR_SCHEMA_VERSION = 1;
export const MIRROR_FILE = "Задачі.md";
export const INBOX_FOLDER = "Вхідні";
/** Ключ проєкту в front matter і стані для задач без проєкту. */
export const INBOX_KEY = "inbox";
export const OPEN_HEADING = "## Відкриті";
export const DONE_HEADING = "## Готово (30 днів)";
export const DONE_WINDOW_DAYS = 30;
export const MIRROR_NOTICE =
  "> Цей файл веде Pitch. Можна відмічати, змінювати назву, дати й пріоритет, додавати рядки. Не змінюй `^ws-…` у кінці рядка.";

export type MirrorStatus = "todo" | "doing" | "done" | "cancelled";

/** Поля задачі, які живуть у файлі. Решта (нагадування, чекліст, нотатка…) — лише в застосунку. */
export interface MirrorFields {
  status: MirrorStatus;
  title: string;
  /** 1…4. */
  priority: number;
  dueDate: string | null;
  dueTime: string | null;
  planDate: string | null;
  /** Канонічне RRULE (`formatRepeat`) або null. */
  repeat: string | null;
}

export const MIRROR_FIELDS = [
  "status",
  "title",
  "priority",
  "dueDate",
  "dueTime",
  "planDate",
  "repeat",
] as const satisfies readonly (keyof MirrorFields)[];
export type MirrorField = (typeof MIRROR_FIELDS)[number];

/** Мінімум рядка `ws_task`, потрібний генератору. */
export interface MirrorTaskInput {
  id: string;
  parentId: string | null;
  title: string;
  status: MirrorStatus;
  priority: number;
  dueLocalDate: string | null;
  dueLocalTime: string | null;
  repeatRule: string | null;
  /** Колонка з W8d; поки її немає — undefined. */
  planDate?: string | null | undefined;
  timeZone: string | null;
  sortKey: string;
  createdAt: number;
  updatedAt: number;
  completedAt: number | null;
}

// ---------- повтор ----------

const DAY_NAMES: Record<Weekday, string> = {
  MO: "Monday",
  TU: "Tuesday",
  WE: "Wednesday",
  TH: "Thursday",
  FR: "Friday",
  SA: "Saturday",
  SU: "Sunday",
};

function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${{ 1: "st", 2: "nd", 3: "rd" }[n % 10] ?? "th"}`;
}

/** RRULE підмножини → текст Obsidian Tasks (`every week on Monday`). */
export function repeatToText(rule: string | RepeatRule): string {
  const r = typeof rule === "string" ? parseRepeat(rule) : rule;
  const unit = { DAILY: "day", WEEKLY: "week", MONTHLY: "month" }[r.freq];
  let s = r.interval === 1 ? `every ${unit}` : `every ${r.interval} ${unit}s`;
  if (r.byDay.length) s += ` on ${r.byDay.map((d) => DAY_NAMES[d]).join(", ")}`;
  if (r.byMonthDay !== null) s += ` on the ${ordinal(r.byMonthDay)}`;
  return s;
}

/**
 * Текст повтору Obsidian Tasks → канонічне RRULE, або null, якщо текст поза підмножиною
 * (`every weekday`, `when done`, …) — тоді імпорт повтор не змінює.
 */
export function repeatFromText(text: string): string | null {
  const m =
    /^every\s+(?:(\d{1,3})\s+)?(day|week|month)s?(?:\s+on\s+(?:the\s+(\d{1,2})(?:st|nd|rd|th)|([a-z,\s]+)))?$/i.exec(
      text.trim().replace(/\s+/g, " "),
    );
  if (!m) return null;
  const interval = m[1] ? Number(m[1]) : 1;
  if (interval < 1) return null;
  const unit = (m[2] as string).toLowerCase();
  const freq = unit === "day" ? "DAILY" : unit === "week" ? "WEEKLY" : "MONTHLY";
  // «every 2 day» / «every days» — не з нашого генератора, але Tasks теж їх не пише.
  const byDay: Weekday[] = [];
  if (m[4] !== undefined) {
    if (freq !== "WEEKLY") return null;
    for (const raw of m[4].split(",")) {
      const name = raw.trim().toLowerCase();
      if (!name) continue;
      const d = WEEKDAYS.find((w) => DAY_NAMES[w].toLowerCase() === name);
      if (!d) return null;
      if (!byDay.includes(d)) byDay.push(d);
    }
    if (!byDay.length) return null;
    byDay.sort((a, b) => WEEKDAYS.indexOf(a) - WEEKDAYS.indexOf(b));
  }
  let byMonthDay: number | null = null;
  if (m[3] !== undefined) {
    if (freq !== "MONTHLY") return null;
    byMonthDay = Number(m[3]);
    if (byMonthDay < 1 || byMonthDay > 31) return null;
  }
  return formatRepeat({ freq, interval, byDay, byMonthDay });
}

// ---------- рядок задачі ----------

const PRIORITY_MARK: Record<number, string> = { 1: "🔺", 2: "⏫", 3: "🔼" };
const MARK_PRIORITY: Record<string, number> = { "🔺": 1, "⏫": 2, "🔼": 3, "🔽": 4, "⏬": 4 };
const STATUS_CHAR: Record<MirrorStatus, string> = {
  todo: " ",
  doing: "/",
  done: "x",
  cancelled: "-",
};
const CHAR_STATUS: Record<string, MirrorStatus> = {
  " ": "todo",
  "/": "doing",
  x: "done",
  X: "done",
  "-": "cancelled",
};

/** Назва в один рядок: переноси й повторні пробіли → один пробіл. */
export const mirrorTitle = (title: string) => title.replace(/\s+/g, " ").trim();

/** Поля задачі з БД, як їх побачить файл. */
export function projectTask(t: MirrorTaskInput): MirrorFields {
  let repeat: string | null = null;
  if (t.repeatRule) {
    try {
      repeat = formatRepeat(parseRepeat(t.repeatRule));
    } catch {
      // Правило поза підмножиною з іншого пристрою — у файл не пишемо.
      repeat = null;
    }
  }
  return {
    status: t.status,
    title: mirrorTitle(t.title),
    priority: t.priority >= 1 && t.priority <= 3 ? t.priority : 4,
    dueDate: t.dueLocalDate,
    dueTime: t.dueLocalDate ? t.dueLocalTime : null,
    planDate: t.planDate ?? null,
    repeat,
  };
}

export interface TaskLineExtras {
  /** Дата ✅ (YYYY-MM-DD) для виконаних. */
  doneDate?: string | null | undefined;
  /** Дата ❌ для скасованих. */
  cancelledDate?: string | null | undefined;
  /** Глибина вкладеності (2 пробіли на рівень). */
  depth?: number | undefined;
}

/** Один рядок задачі: `- [ ] Назва ⏰ 20:00 🔺 🔁 every day ⏳ … 📅 … ✅ … ^ws-<id>`. */
export function formatTaskLine(id: string | null, f: MirrorFields, x: TaskLineExtras = {}): string {
  const parts = [`${"  ".repeat(x.depth ?? 0)}- [${STATUS_CHAR[f.status]}] ${f.title}`];
  if (f.dueDate && f.dueTime) parts.push(`⏰ ${f.dueTime}`);
  const mark = PRIORITY_MARK[f.priority];
  if (mark) parts.push(mark);
  if (f.repeat) parts.push(`🔁 ${repeatToText(f.repeat)}`);
  if (f.planDate) parts.push(`⏳ ${f.planDate}`);
  if (f.dueDate) parts.push(`📅 ${f.dueDate}`);
  if (f.status === "cancelled" && x.cancelledDate) parts.push(`❌ ${x.cancelledDate}`);
  if (f.status === "done" && x.doneDate) parts.push(`✅ ${x.doneDate}`);
  if (id) parts.push(`^ws-${id}`);
  return parts.join(" ");
}

export interface ParsedTaskLine {
  raw: string;
  /** Ширина відступу (таб = 2 пробіли). */
  indent: number;
  /** `^ws-<id>` або null для нового рядка. */
  id: string | null;
  /** null — невідомий символ у `[ ]` (напр. `[>]`): статус не змінюється. */
  status: MirrorStatus | null;
  title: string;
  priority: number;
  dueDate: string | null;
  dueTime: string | null;
  planDate: string | null;
  /** RRULE; `undefined` — 🔁 є, але текст поза підмножиною (повтор не змінюється). */
  repeat: string | null | undefined;
  repeatText: string | null;
  doneDate: string | null;
  cancelledDate: string | null;
}

const TASK_RE = /^([ \t]*)[-*+] \[(.)\](?: (.*))?$/;
const ID_RE =
  /\s\^ws-([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$/;
const VS = "\\uFE0F?";
const FIELD_RES: { key: string; re: RegExp }[] = [
  { key: "priority", re: new RegExp(`\\s(🔺|⏫|🔼|🔽|⏬)${VS}$`, "u") },
  { key: "📅", re: new RegExp(`\\s📅${VS} ?(\\d{4}-\\d{2}-\\d{2})$`, "u") },
  { key: "⏳", re: new RegExp(`\\s⏳${VS} ?(\\d{4}-\\d{2}-\\d{2})$`, "u") },
  { key: "✅", re: new RegExp(`\\s✅${VS} ?(\\d{4}-\\d{2}-\\d{2})$`, "u") },
  { key: "❌", re: new RegExp(`\\s❌${VS} ?(\\d{4}-\\d{2}-\\d{2})$`, "u") },
  { key: "🔁", re: new RegExp(`\\s🔁${VS} ?([a-zA-Z0-9, !]+)$`, "u") },
];
const TIME_TAIL = new RegExp(`\\s⏰${VS} ?(\\d{1,2}:\\d{2})$`, "u");

const indentWidth = (s: string) => [...s].reduce((n, c) => n + (c === "\t" ? 2 : 1), 0);
const validDate = (d: string | undefined) => (d && DATE_RE.test(d) && isValidDate(d) ? d : null);

/** Розбір рядка-задачі; null — це не задача (звичайний текст, заголовок…). */
export function parseTaskLine(raw: string): ParsedTaskLine | null {
  const m = TASK_RE.exec(raw.replace(/\s+$/, ""));
  if (!m) return null;
  let rest = ` ${m[3] ?? ""}`.replace(/\s+$/, "");
  let id: string | null = null;
  const idm = ID_RE.exec(rest);
  if (idm) {
    id = (idm[1] as string).toLowerCase();
    rest = rest.slice(0, idm.index);
  }
  const seen = new Map<string, string>();
  for (;;) {
    rest = rest.replace(/\s+$/, "");
    const hit = FIELD_RES.map((f) => ({ f, m: f.re.exec(rest) })).find((x) => x.m);
    if (!hit?.m || seen.has(hit.f.key)) break;
    seen.set(hit.f.key, hit.m[1] as string);
    rest = rest.slice(0, hit.m.index);
  }
  const dueDate = validDate(seen.get("📅"));
  let dueTime: string | null = null;
  // Час без дати — частина назви (у застосунку час без дати не існує).
  const tm = dueDate ? TIME_TAIL.exec(rest) : null;
  if (tm) {
    const t = (tm[1] as string).padStart(5, "0");
    if (TIME_RE.test(t)) {
      dueTime = t;
      rest = rest.slice(0, tm.index);
    }
  }
  const repeatText = seen.get("🔁")?.trim() ?? null;
  return {
    raw,
    indent: indentWidth(m[1] as string),
    id,
    status: CHAR_STATUS[m[2] as string] ?? null,
    title: mirrorTitle(rest),
    priority: MARK_PRIORITY[seen.get("priority") ?? ""] ?? 4,
    dueDate,
    dueTime,
    planDate: validDate(seen.get("⏳")),
    repeat: repeatText === null ? null : (repeatFromText(repeatText) ?? undefined),
    repeatText,
    doneDate: validDate(seen.get("✅")),
    cancelledDate: validDate(seen.get("❌")),
  };
}

// ---------- документ ----------

/** Вміст, який веде користувач і який генератор переносить без змін. */
export interface PreservedContent {
  /** Рядки між шапкою і «Відкриті» (крім назви й пояснення). */
  preamble: string[];
  /** Нетаскові рядки всередині «Відкриті» (і задачі без id, що ще не імпортовані). */
  openExtra: string[];
  /** Рядки без `^ws-` всередині «Готово». */
  doneExtra: string[];
  /** Власні розділи користувача (від заголовка до наступного заголовка) у порядку файлу. */
  sections: string[][];
}

export const emptyPreserved = (): PreservedContent => ({
  preamble: [],
  openExtra: [],
  doneExtra: [],
  sections: [],
});

export type LineSection = "open" | "done" | "other";

export interface DocTaskLine extends ParsedTaskLine {
  section: LineSection;
  /** Номер рядка у файлі (з 0). */
  lineNo: number;
}

export interface ParsedMirror {
  /** Front matter `key: value`; null — немає. */
  frontmatter: Record<string, string> | null;
  /** `lifeos: tasks` у front matter. */
  isMirror: boolean;
  schemaVersion: number | null;
  /** `project:` — id проєкту або `inbox`. */
  projectKey: string | null;
  /** Усі рядки з `^ws-` (будь-де) і нові рядки-задачі в «Відкриті». */
  tasks: DocTaskLine[];
  preserved: PreservedContent;
}

const HEADING_RE = /^#{1,6}\s/;
const isOpenHeading = (l: string) => l.trim() === OPEN_HEADING;
const isDoneHeading = (l: string) => /^## Готово(\s|$)/.test(l.trim());

function trimBlank(lines: string[]): string[] {
  let a = 0;
  let b = lines.length;
  while (a < b && !lines[a]?.trim()) a++;
  while (b > a && !lines[b - 1]?.trim()) b--;
  return lines.slice(a, b);
}

/** Розбір файлу. Не кидає: невідомі рядки потрапляють у `preserved`. */
export function parseMirror(content: string): ParsedMirror {
  const lines = content.replace(/^\uFEFF/, "").split(/\r?\n/);
  let i = 0;
  let frontmatter: Record<string, string> | null = null;
  if (lines[0]?.trim() === "---") {
    const end = lines.findIndex((l, n) => n > 0 && l.trim() === "---");
    if (end > 0) {
      frontmatter = {};
      for (const l of lines.slice(1, end)) {
        const kv = /^([A-Za-z][\w-]*):\s*(.*?)\s*$/.exec(l);
        if (kv) frontmatter[kv[1] as string] = (kv[2] as string).replace(/^["']|["']$/g, "");
      }
      i = end + 1;
    }
  }
  const preserved = emptyPreserved();
  const tasks: DocTaskLine[] = [];
  let section: "preamble" | LineSection = "preamble";
  let current: string[] | null = null;
  let titleSeen = false;
  for (; i < lines.length; i++) {
    const line = lines[i] as string;
    if (isOpenHeading(line) || isDoneHeading(line)) {
      section = isOpenHeading(line) ? "open" : "done";
      current = null;
      continue;
    }
    if (HEADING_RE.test(line)) {
      if (section === "preamble" && !titleSeen && /^# /.test(line)) {
        titleSeen = true;
        continue;
      }
      section = "other";
      current = [line];
      preserved.sections.push(current);
      continue;
    }
    const task = parseTaskLine(line);
    if (task && (task.id || section === "open")) {
      tasks.push({ ...task, section: section === "preamble" ? "other" : section, lineNo: i });
      if (section === "open" && !task.id) preserved.openExtra.push(line);
      continue;
    }
    if (section === "preamble") {
      if (
        line.trim() === MIRROR_NOTICE ||
        /^> Цей файл веде (?:Pitch|Workspace)\./.test(line.trim())
      ) {
        continue;
      }
      preserved.preamble.push(line);
    } else if (section === "open") {
      if (line.trim()) preserved.openExtra.push(line);
    } else if (section === "done") {
      if (line.trim()) preserved.doneExtra.push(line);
    } else current?.push(line);
  }
  preserved.preamble = trimBlank(preserved.preamble);
  preserved.sections = preserved.sections.map(trimBlank);
  const version = Number(frontmatter?.schemaVersion);
  return {
    frontmatter,
    isMirror: frontmatter?.lifeos === "tasks",
    schemaVersion: Number.isInteger(version) ? version : null,
    projectKey: frontmatter?.project || null,
    tasks,
    preserved,
  };
}

export interface GenerateInput {
  /** Id проєкту або `INBOX_KEY`. */
  projectKey: string;
  /** Назва проєкту (для інбоксу — «Вхідні»). */
  name: string;
  /** Не видалені задачі цього проєкту (усі статуси). */
  tasks: readonly MirrorTaskInput[];
  /** «Зараз» — лише для вікна «Готово (30 днів)». */
  nowMs: number;
  /** Пояс для дат ✅ / ❌, якщо в задачі немає свого. */
  timeZone: string;
  preserved?: PreservedContent | undefined;
}

export interface GeneratedLine {
  id: string;
  line: string;
}

export interface GeneratedMirror {
  content: string;
  /** Рядок кожної задачі, що потрапила у файл (база для 3-стороннього імпорту). */
  lines: GeneratedLine[];
}

const byManual = (a: MirrorTaskInput, b: MirrorTaskInput) =>
  a.sortKey.localeCompare(b.sortKey) || a.createdAt - b.createdAt || a.id.localeCompare(b.id);

const finishedAt = (t: MirrorTaskInput) =>
  t.status === "done" ? (t.completedAt ?? t.updatedAt) : t.updatedAt;

const byFinished = (a: MirrorTaskInput, b: MirrorTaskInput) =>
  finishedAt(b) - finishedAt(a) || a.id.localeCompare(b.id);

/** Дерево в межах розділу: підзадача вкладена, лише якщо її батько в тому самому розділі. */
function tree(
  items: MirrorTaskInput[],
  cmp: (a: MirrorTaskInput, b: MirrorTaskInput) => number,
): { task: MirrorTaskInput; depth: number }[] {
  const ids = new Set(items.map((t) => t.id));
  const kids = new Map<string, MirrorTaskInput[]>();
  const roots: MirrorTaskInput[] = [];
  for (const t of items) {
    if (t.parentId && t.parentId !== t.id && ids.has(t.parentId)) {
      kids.set(t.parentId, [...(kids.get(t.parentId) ?? []), t]);
    } else roots.push(t);
  }
  const out: { task: MirrorTaskInput; depth: number }[] = [];
  const seen = new Set<string>();
  const walk = (t: MirrorTaskInput, depth: number) => {
    if (seen.has(t.id)) return;
    seen.add(t.id);
    out.push({ task: t, depth });
    for (const k of (kids.get(t.id) ?? []).sort(cmp)) walk(k, depth + 1);
  };
  for (const r of roots.sort(cmp)) walk(r, 0);
  // Цикл батьків (битий синк) — решту виводимо коренями, щоб не загубити.
  for (const t of [...items].sort(cmp)) walk(t, 0);
  return out;
}

/** Генерація файлу. Однакові дані → однакові байти (без часу генерації). */
export function generateMirror(input: GenerateInput): GeneratedMirror {
  const keep = input.preserved ?? emptyPreserved();
  const from = input.nowMs - DONE_WINDOW_DAYS * 86_400_000;
  const open = input.tasks.filter((t) => t.status === "todo" || t.status === "doing");
  const done = input.tasks.filter(
    (t) => (t.status === "done" || t.status === "cancelled") && finishedAt(t) >= from,
  );
  const lines: GeneratedLine[] = [];
  const render = (rows: { task: MirrorTaskInput; depth: number }[]) =>
    rows.map(({ task, depth }) => {
      const tz = task.timeZone ?? input.timeZone;
      const date = localDateOf(finishedAt(task), tz);
      const line = formatTaskLine(task.id, projectTask(task), {
        depth,
        doneDate: task.status === "done" ? date : null,
        cancelledDate: task.status === "cancelled" ? date : null,
      });
      lines.push({ id: task.id, line });
      return line;
    });
  const block = (taskLines: string[], extra: string[]) =>
    taskLines.length && extra.length ? [...taskLines, "", ...extra] : [...taskLines, ...extra];
  const out = [
    "---",
    "lifeos: tasks",
    `schemaVersion: ${MIRROR_SCHEMA_VERSION}`,
    `project: ${input.projectKey}`,
    "---",
    `# ${mirrorTitle(input.name)} — задачі`,
    "",
    MIRROR_NOTICE,
    "",
  ];
  if (keep.preamble.length) out.push(...keep.preamble, "");
  out.push(OPEN_HEADING, "");
  const openBody = block(render(tree(open, byManual)), keep.openExtra);
  if (openBody.length) out.push(...openBody, "");
  out.push(DONE_HEADING, "");
  const doneBody = block(render(tree(done, byFinished)), keep.doneExtra);
  if (doneBody.length) out.push(...doneBody, "");
  for (const s of keep.sections) if (s.length) out.push(...s, "");
  while (out.length && out[out.length - 1] === "") out.pop();
  return { content: `${out.join("\n")}\n`, lines };
}

/** Тека й файл дзеркала відносно сховища нотаток. */
export const mirrorPath = (folder: string) =>
  `${folder.replace(/^\/+|\/+$/g, "")}/${MIRROR_FILE}`.replace(/^\//, "");

// ---------- злиття ----------

export interface FieldConflict {
  field: MirrorField;
  /** Чия версія лишилась. */
  kept: "file" | "app";
  fileValue: MirrorFields[MirrorField];
  appValue: MirrorFields[MirrorField];
}

export interface MergeResult {
  /** Поля, які треба записати в задачу (значення з файлу). */
  patch: Partial<MirrorFields>;
  conflicts: FieldConflict[];
  warnings: string[];
}

/** Значення поля у файлі; null — файл поле не визначає (невідомий статус / повтор). */
function fileValue(f: ParsedTaskLine, field: MirrorField): MirrorFields[MirrorField] | undefined {
  if (field === "status") return f.status ?? undefined;
  if (field === "title") return f.title || undefined;
  if (field === "repeat") return f.repeat;
  return f[field];
}

/**
 * Злиття поле за полем (рішення 30). `base` — останній експортований рядок (null — стан
 * втрачено: кожна різниця вирішується як конфлікт). `appChanged` — задача змінилась після
 * експорту (rev ≠ exported_rev). `fileNewer` — файл змінено пізніше за `updated_at` задачі.
 */
export function mergeFields(args: {
  base: MirrorFields | null;
  file: ParsedTaskLine;
  app: MirrorFields;
  appChanged: boolean;
  fileNewer: boolean;
}): MergeResult {
  const { base, file, app, appChanged, fileNewer } = args;
  const patch: Partial<MirrorFields> = {};
  const conflicts: FieldConflict[] = [];
  const warnings: string[] = [];
  if (file.status === null) warnings.push(`unknown status in "${file.raw.trim()}"`);
  if (file.repeat === undefined) {
    warnings.push(`unsupported repeat "${file.repeatText ?? ""}": repeat left unchanged`);
  }
  if (!file.title) warnings.push("empty title: title left unchanged");
  for (const field of MIRROR_FIELDS) {
    const fv = fileValue(file, field);
    if (fv === undefined) continue;
    const av = app[field];
    if (fv === av) continue;
    const fileChanged = base ? fv !== base[field] : true;
    if (!fileChanged) continue;
    const appFieldChanged = base ? appChanged && av !== base[field] : true;
    if (!appFieldChanged) {
      (patch as Record<string, unknown>)[field] = fv;
      continue;
    }
    const kept = fileNewer ? "file" : "app";
    if (kept === "file") (patch as Record<string, unknown>)[field] = fv;
    conflicts.push({ field, kept, fileValue: fv, appValue: av });
  }
  // Час без дати не існує: якщо в результаті дата зникла — час теж.
  if (patch.dueDate === null && app.dueTime !== null) patch.dueTime = null;
  return { patch, conflicts, warnings };
}

/** Поля, що описує рядок файлу (для бази з останнього експорту). */
export function lineFields(line: string): MirrorFields | null {
  const p = parseTaskLine(line);
  if (!p?.status) return null;
  return {
    status: p.status,
    title: p.title,
    priority: p.priority,
    dueDate: p.dueDate,
    dueTime: p.dueTime,
    planDate: p.planDate,
    repeat: p.repeat ?? null,
  };
}
