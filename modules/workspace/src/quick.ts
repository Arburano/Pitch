import { slugify } from "./context";
import { addDays, addMonths, makeDate, wallOf, weekdayOf } from "./dates";
import { formatRepeat, nextByRule, parseRepeat, WEEKDAYS, type Weekday } from "./repeat";

/**
 * Розбір однорядкової фрази швидкого додавання (українською й англійською) у чернетку задачі.
 * Чиста функція: «зараз», пояс і список проєктів передаються явно. Кожна розпізнана частина
 * стає токеном з позицією в оригінальному тексті (UI показує їх чипами), решта — назва.
 */

export type QuickTokenKind = "date" | "time" | "project" | "priority" | "reminder" | "repeat";

export interface QuickToken {
  kind: QuickTokenKind;
  /** Фрагмент оригінального тексту. */
  text: string;
  /** Індекси в оригінальному тексті: [start, end). */
  start: number;
  end: number;
  /** Нормалізоване значення: YYYY-MM-DD, HH:MM, id проєкту або тег, 1–4, хвилини, RRULE. */
  value: string;
}

export interface QuickDraft {
  title: string;
  projectId: string | null;
  dueDate: string | null;
  dueTime: string | null;
  priority: 1 | 2 | 3 | 4;
  reminders: number[];
  repeat: string | null;
}

export interface QuickResult {
  draft: QuickDraft;
  tokens: QuickToken[];
  /** `#тег`, що не збігся з жодним проєктом (без `#`), — підказка «створити проєкт?». */
  unknownProject: string | null;
}

export interface QuickOptions {
  now: Date | number;
  timeZone: string;
  projects?: readonly { id: string; name: string }[];
}

const L = String.raw`(?<![\p{L}\p{N}_])`;
const R = String.raw`(?![\p{L}\p{N}_])`;
const AP = "['’ʼ]?";

const WEEKDAY_WORDS: Record<Weekday, string> = {
  MO: "понеділок|понеділка|понеділки|понеділках|пн|monday|mon",
  TU: "вівторок|вівторка|вівторки|вівторках|вт|tuesday|tues|tue",
  WE: "середа|середу|середи|середах|ср|wednesday|wed",
  TH: "четвер|четверга|четверги|четвергах|чт|thursday|thurs|thu",
  FR: `п${AP}ятниця|п${AP}ятницю|п${AP}ятниці|п${AP}ятницях|пт|friday|fri`,
  SA: "субота|суботу|суботи|суботах|сб|saturday",
  SU: "неділя|неділю|неділі|неділях|нд|sunday",
};
const WEEKDAY_ANY = Object.values(WEEKDAY_WORDS).join("|");
const WEEKDAY_RES = WEEKDAYS.map(
  (d) => [d, new RegExp(`^(?:${WEEKDAY_WORDS[d]})$`, "iu")] as const,
);
const weekdayOfWord = (w: string): Weekday | null =>
  WEEKDAY_RES.find(([, re]) => re.test(w.trim()))?.[0] ?? null;

const EVERY_WEEKDAY: Record<string, Weekday> = {
  понеділка: "MO",
  вівторка: "TU",
  середи: "WE",
  четверга: "TH",
  пятниці: "FR",
  суботи: "SA",
  неділі: "SU",
};

const UK_MONTHS = [
  "січня",
  "лютого",
  "березня",
  "квітня",
  "травня",
  "червня",
  "липня",
  "серпня",
  "вересня",
  "жовтня",
  "листопада",
  "грудня",
];
const EN_MONTHS = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];
const EN_MONTH =
  "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const monthOfWord = (w: string): number => {
  const s = w.toLocaleLowerCase();
  const uk = UK_MONTHS.indexOf(s);
  return uk >= 0 ? uk + 1 : EN_MONTHS.indexOf(s.slice(0, 3)) + 1;
};

const MINUTES: [RegExp, number][] = [
  [/^(хв|хвилин[уиа]?|m|mins?|minutes?)$/iu, 1],
  [/^(год|годин[уиа]?|h|hrs?|hours?)$/iu, 60],
  [/^(день|дні|днів|дня|добу|доби|d|days?)$/iu, 1440],
  [/^(тиждень|тижні|тижнів|тижня|w|weeks?)$/iu, 10080],
];
const unitMinutes = (u: string) => MINUTES.find(([re]) => re.test(u))?.[1] ?? null;
const countOf = (s: string | undefined) =>
  s === undefined || /^(an?|one|одну|один)$/iu.test(s) ? 1 : Number(s);

const pad = (n: number) => String(n).padStart(2, "0");

/** Година з урахуванням am/pm і «ранку/дня/вечора/ночі»; null — неможливий час. */
function hourOf(h: number, mod: string | undefined): number | null {
  const m = mod?.toLocaleLowerCase().replace(/\./g, "");
  if (m === "am" || m === "pm") {
    if (h < 1 || h > 12) return null;
    if (m === "am") return h === 12 ? 0 : h;
    return h === 12 ? 12 : h + 12;
  }
  if (h > 23) return null;
  if (m === "вечора") return h < 12 ? h + 12 : h;
  if (m === "дня") return h >= 1 && h <= 6 ? h + 12 : h;
  if (m === "ночі") return h === 12 ? 0 : h >= 9 && h <= 11 ? h + 12 : h;
  return h;
}

interface State {
  today: string;
  nowTime: string;
  nowMs: number;
  timeZone: string;
  work: string;
  tokens: QuickToken[];
  draft: Omit<QuickDraft, "title">;
  unknownProject: string | null;
  byDay: Weekday[];
}

type Handler = (m: RegExpExecArray, s: State) => string | null;

/** Прогнати регулярку по ще не розібраному тексту; прийняті збіги стають токенами. */
function scan(s: State, kind: QuickTokenKind, source: string, handle: Handler) {
  const re = new RegExp(`${L}(?:${source})${R}`, "giu");
  const accepted: [number, number, string][] = [];
  for (let m = re.exec(s.work); m; m = re.exec(s.work)) {
    if (!m[0]) {
      re.lastIndex++;
      continue;
    }
    const value = handle(m, s);
    if (value !== null) accepted.push([m.index, m.index + m[0].length, value]);
  }
  for (const [start, end, value] of accepted) {
    s.work = s.work.slice(0, start) + "\u0000".repeat(end - start) + s.work.slice(end);
    s.tokens.push({ kind, text: "", start, end, value });
  }
}

/** Як `scan`, але без обмеження «межа слова» (для `!1`, `!!!`). */
function scanRaw(s: State, kind: QuickTokenKind, re: RegExp, handle: Handler) {
  const accepted: [number, number, string][] = [];
  for (let m = re.exec(s.work); m; m = re.exec(s.work)) {
    const value = handle(m, s);
    if (value !== null) accepted.push([m.index, m.index + m[0].length, value]);
  }
  for (const [start, end, value] of accepted) {
    s.work = s.work.slice(0, start) + "\u0000".repeat(end - start) + s.work.slice(end);
    s.tokens.push({ kind, text: "", start, end, value });
  }
}

function setDate(s: State, date: string | null): string | null {
  if (!date || s.draft.dueDate) return null;
  s.draft.dueDate = date;
  return date;
}

function setTime(s: State, h: number | null, mi: number): string | null {
  if (h === null || mi > 59 || s.draft.dueTime) return null;
  s.draft.dueTime = `${pad(h)}:${pad(mi)}`;
  return s.draft.dueTime;
}

function setRepeat(s: State, rule: string, byDay: Weekday[] = []): string | null {
  if (s.draft.repeat) return null;
  s.draft.repeat = rule;
  s.byDay = byDay;
  return rule;
}

function weekdaysIn(text: string): Weekday[] {
  const out: Weekday[] = [];
  for (const w of text.split(/\s*(?:,|\s)\s*/u)) {
    const d = weekdayOfWord(w);
    if (d && !out.includes(d)) out.push(d);
  }
  return out.sort((a, b) => WEEKDAYS.indexOf(a) - WEEKDAYS.indexOf(b));
}

/** Дата з дня й місяця; без року — найближча в майбутньому (сьогодні включно). */
function dayMonth(s: State, d: number, mo: number, y?: number): string | null {
  if (y !== undefined) return makeDate(y < 100 ? 2000 + y : y, mo, d);
  const year = Number(s.today.slice(0, 4));
  const date = makeDate(year, mo, d);
  if (date && date < s.today) return makeDate(year + 1, mo, d);
  return date ?? (mo === 2 && d === 29 ? makeDate(year + 1, mo, d) : null);
}

/** Наступний такий день тижня строго після сьогодні (`orToday` — сьогодні теж). */
function nextWeekday(today: string, d: Weekday, orToday = false): string {
  const diff = (WEEKDAYS.indexOf(d) - weekdayOf(today) + 7) % 7;
  return addDays(today, diff === 0 && !orToday ? 7 : diff);
}

const DATE_PREFIX = String.raw`(?:(?:на|до|у|в|во|on|by|next|this|цього|цієї|цю|цей|наступн\p{L}*)\s+){0,2}`;
/** «цього понеділка», «this monday» — сьогодні теж підходить. */
const THIS_RE = /(?:^|\s)(?:цього|цієї|цю|цей|this)\s/iu;

export function parseQuick(text: string, opts: QuickOptions): QuickResult {
  const nowMs = opts.now instanceof Date ? opts.now.getTime() : opts.now;
  const wall = wallOf(nowMs, opts.timeZone);
  const s: State = {
    today: wall.date,
    nowTime: wall.time,
    nowMs,
    timeZone: opts.timeZone,
    work: text,
    tokens: [],
    draft: {
      projectId: null,
      dueDate: null,
      dueTime: null,
      priority: 4,
      reminders: [],
      repeat: null,
    },
    unknownProject: null,
    byDay: [],
  };

  // ── Нагадування ──
  scan(
    s,
    "reminder",
    String.raw`(?:нагадай(?:те)?|нагадати|нагадування)(?:\s+мені)?\s+за\s+(?:(\d{1,4}|одну|один)\s*)?(хв|хвилин[уиа]?|год|годин[уиа]?|день|дні|днів|добу|тиждень|тижні)`,
    (m, st) => {
      const unit = unitMinutes(m[2] ?? "");
      if (unit === null) return null;
      const v = countOf(m[1]) * unit;
      st.draft.reminders.push(v);
      return String(v);
    },
  );
  scan(
    s,
    "reminder",
    String.raw`remind(?:\s+me)?\s+(\d{1,4}|an?|one)\s*(m|mins?|minutes?|h|hrs?|hours?|d|days?|w|weeks?)(?:\s+(?:before|earlier))?`,
    (m, st) => {
      const unit = unitMinutes(m[2] ?? "");
      if (unit === null) return null;
      const v = countOf(m[1]) * unit;
      st.draft.reminders.push(v);
      return String(v);
    },
  );
  scan(s, "reminder", String.raw`нагадай(?:те)?(?:\s+мені)?|remind\s+me`, (_m, st) => {
    st.draft.reminders.push(0);
    return "0";
  });

  // ── Повтор ──
  scan(
    s,
    "repeat",
    String.raw`(?:кожні|кожних|every)\s+(\d{1,3})\s+(днів|дні|дня|days?|тижні|тижнів|weeks?|місяці|місяців|months?)`,
    (m, st) => {
      const n = Number(m[1]);
      if (n < 1) return null;
      const u = (m[2] ?? "").toLocaleLowerCase();
      const freq = /^(д|day)/u.test(u) ? "DAILY" : /^(т|week)/u.test(u) ? "WEEKLY" : "MONTHLY";
      return setRepeat(st, formatRepeat({ freq, interval: n, byDay: [], byMonthDay: null }));
    },
  );
  scan(
    s,
    "repeat",
    String.raw`щодня|щоденно|(?:кожного|кожен|кожний)\s+дн(?:я|ь)|every\s*day|daily`,
    (_m, st) => setRepeat(st, "FREQ=DAILY"),
  );
  scan(s, "repeat", String.raw`по\s+буднях|щобудня|(?:every\s+)?weekdays`, (_m, st) =>
    setRepeat(st, "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", ["MO", "TU", "WE", "TH", "FR"]),
  );
  scan(
    s,
    "repeat",
    `що(понеділка|вівторка|середи|четверга|п${AP}ятниці|суботи|неділі)`,
    (m, st) => {
      const d = EVERY_WEEKDAY[(m[1] ?? "").toLocaleLowerCase().replace(/['’ʼ]/g, "")];
      return d ? setRepeat(st, `FREQ=WEEKLY;BYDAY=${d}`, [d]) : null;
    },
  );
  scan(
    s,
    "repeat",
    String.raw`(?:кожен|кожний|кожного|кожну|кожної|по|every)\s+((?:${WEEKDAY_ANY})(?:\s*(?:,|і|й|та|and|&)\s*(?:${WEEKDAY_ANY}))*)`,
    (m, st) => {
      const days = weekdaysIn((m[1] ?? "").replace(/\s(?:і|й|та|and|&)\s/giu, " "));
      if (!days.length) return null;
      return setRepeat(st, `FREQ=WEEKLY;BYDAY=${days.join(",")}`, days);
    },
  );
  scan(
    s,
    "repeat",
    String.raw`щотижня|щотижнево|(?:кожного|кожен|кожний)\s+тиж(?:ня|день)|every\s+week|weekly`,
    (_m, st) => setRepeat(st, "FREQ=WEEKLY"),
  );
  scan(
    s,
    "repeat",
    String.raw`щомісяця|щомісячно|(?:кожного|кожен|кожний)\s+місяц(?:я|ь)|every\s+month|monthly`,
    (_m, st) => setRepeat(st, "FREQ=MONTHLY"),
  );

  // ── Проєкт: лише перший #тег ──
  scan(
    s,
    "project",
    String.raw`#([\p{L}\p{N}_][\p{L}\p{N}_'’ʼ.-]*[\p{L}\p{N}_]|[\p{L}\p{N}_])`,
    (m, st) => {
      if (st.draft.projectId || st.unknownProject !== null) return null;
      const tag = m[1] ?? "";
      const slug = slugify(tag);
      const p = opts.projects?.find((x) => slugify(x.name) === slug);
      if (p) {
        st.draft.projectId = p.id;
        return p.id;
      }
      st.unknownProject = tag;
      return tag;
    },
  );

  // ── Пріоритет: !1…!4, !!!, !!, ! — окремим словом ──
  scanRaw(s, "priority", /(?<!\S)(?:!([1-4])|(!{1,3}))(?!\S)/gu, (m, st) => {
    if (st.tokens.some((t) => t.kind === "priority")) return null;
    const p = m[1] ?? String(4 - (m[2]?.length ?? 1));
    st.draft.priority = Number(p) as 1 | 2 | 3 | 4;
    return p;
  });

  // ── Відносний час: «через 2 год», «in 30 minutes» — дата й час разом ──
  scan(
    s,
    "date",
    String.raw`(?:через\s+(?:(\d{1,3}|одну|один)\s*)?(хв|хвилин[уиа]?|год|годин[уиа]?)|in\s+(\d{1,3}|an?|one)\s+(mins?|minutes?|h|hrs?|hours?))`,
    (m, st) => {
      if (st.draft.dueDate || st.draft.dueTime) return null;
      const unit = unitMinutes(m[2] ?? m[4] ?? "");
      if (unit === null) return null;
      const at = st.nowMs + countOf(m[1] ?? m[3]) * unit * 60_000;
      const w = wallOf(at, st.timeZone);
      st.draft.dueDate = w.date;
      st.draft.dueTime = w.time;
      return `${w.date}T${w.time}`;
    },
  );

  // ── Час із прийменником: «о 20», «об 11:30», «at 8pm», «в 9:15», «опівдні» ──
  scan(
    s,
    "time",
    String.raw`(?:о|об|at|@)\s*(\d{1,2})(?::(\d{2}))?(?![.]\d)(?:\s*(am|pm|a\.m\.|p\.m\.|ранку|вечора|дня|ночі))?|(?:в|на|до)\s+(\d{1,2}):(\d{2})`,
    (m, st) => {
      const h = Number(m[1] ?? m[4]);
      return setTime(st, hourOf(h, m[3]), Number(m[2] ?? m[5] ?? 0));
    },
  );
  scan(s, "time", "опівдні|noon", (_m, st) => setTime(st, 12, 0));

  // ── Дати ──
  scan(s, "date", `${DATE_PREFIX}(сьогодні|today|tonight)`, (_m, st) => setDate(st, st.today));
  scan(s, "date", `${DATE_PREFIX}(післязавтра|day\\s+after\\s+tomorrow)`, (_m, st) =>
    setDate(st, addDays(st.today, 2)),
  );
  scan(s, "date", `${DATE_PREFIX}(завтра|tomorrow|tmrw)`, (_m, st) =>
    setDate(st, addDays(st.today, 1)),
  );
  scan(
    s,
    "date",
    String.raw`(?:через\s+(?:(\d{1,3}|один|одну)\s*)?(день|дні|днів|тиждень|тижні|тижнів|місяць|місяці|місяців)|in\s+(\d{1,3}|an?|one)\s+(days?|weeks?|months?))`,
    (m, st) => {
      const n = countOf(m[1] ?? m[3]);
      const u = (m[2] ?? m[4] ?? "").toLocaleLowerCase();
      if (/^(д|day)/u.test(u)) return setDate(st, addDays(st.today, n));
      if (/^(т|week)/u.test(u)) return setDate(st, addDays(st.today, 7 * n));
      return setDate(st, addMonths(st.today, n));
    },
  );
  scan(s, "date", String.raw`(\d{4})-(\d{2})-(\d{2})`, (m, st) =>
    setDate(st, makeDate(Number(m[1]), Number(m[2]), Number(m[3]))),
  );
  scan(
    s,
    "date",
    String.raw`${DATE_PREFIX}(\d{1,2})[./](\d{1,2})(?:[./](\d{4}|\d{2}))?(?![./]\d)`,
    (m, st) =>
      setDate(
        st,
        dayMonth(st, Number(m[1]), Number(m[2]), m[3] === undefined ? undefined : Number(m[3])),
      ),
  );
  scan(
    s,
    "date",
    String.raw`${DATE_PREFIX}(\d{1,2})\s+(${UK_MONTHS.join("|")})(?:\s+(\d{4}))?`,
    (m, st) =>
      setDate(
        st,
        dayMonth(
          st,
          Number(m[1]),
          monthOfWord(m[2] ?? ""),
          m[3] === undefined ? undefined : Number(m[3]),
        ),
      ),
  );
  scan(
    s,
    "date",
    String.raw`${DATE_PREFIX}(?:(\d{1,2})\s+${EN_MONTH}|${EN_MONTH}\s+(\d{1,2}))(?:,?\s+(\d{4}))?`,
    (m, st) => {
      const day = Number(m[1] ?? m[4]);
      const mo = monthOfWord(m[2] ?? m[3] ?? "");
      return setDate(st, dayMonth(st, day, mo, m[5] === undefined ? undefined : Number(m[5])));
    },
  );
  scan(s, "date", `${DATE_PREFIX}(${WEEKDAY_ANY})`, (m, st) => {
    const d = weekdayOfWord(m[1] ?? "");
    return d ? setDate(st, nextWeekday(st.today, d, THIS_RE.test(` ${m[0]}`))) : null;
  });

  // ── Час без прийменника: «20:30», «8pm», «7 ранку» ──
  scan(
    s,
    "time",
    String.raw`(\d{1,2}):(\d{2})(?:\s*(am|pm))?|(\d{1,2})\s*(am|pm|ранку|вечора|ночі)`,
    (m, st) => {
      if (m[1] !== undefined) return setTime(st, hourOf(Number(m[1]), m[3]), Number(m[2]));
      return setTime(st, hourOf(Number(m[4]), m[5]), 0);
    },
  );

  // ── Типові дати ──
  const d = s.draft;
  if (!d.dueDate && d.repeat && s.byDay.length) {
    // «кожен понеділок» — найближчий такий день (сьогодні, якщо час ще не минув).
    const todayFits =
      s.byDay.includes(WEEKDAYS[weekdayOf(s.today)] as Weekday) &&
      (!d.dueTime || d.dueTime > s.nowTime);
    d.dueDate = todayFits ? s.today : nextByRule(s.today, parseRepeat(d.repeat));
  }
  if (!d.dueDate && d.dueTime) {
    d.dueDate = d.dueTime > s.nowTime ? s.today : addDays(s.today, 1);
  }
  if (!d.dueDate && (d.repeat || d.reminders.length)) d.dueDate = s.today;
  d.reminders = [...new Set(d.reminders)].sort((a, b) => a - b);

  // ── Назва — усе, що лишилось ──
  const tokens = s.tokens
    .map((t) => ({ ...t, text: text.slice(t.start, t.end) }))
    .sort((a, b) => a.start - b.start);
  let title = "";
  let pos = 0;
  for (const t of tokens) {
    title += `${text.slice(pos, t.start)} `;
    pos = t.end;
  }
  title += text.slice(pos);
  title = title
    .replace(/\s+/gu, " ")
    .replace(/^[\s,;:–—-]+|[\s,;:–—-]+$/gu, "")
    .replace(/\s+([,;:.!?])/gu, "$1");

  return { draft: { title, ...d }, tokens, unknownProject: s.unknownProject };
}
