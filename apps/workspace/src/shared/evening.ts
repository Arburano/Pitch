import {
  addDays,
  type EveningGroups,
  type EveningReview,
  eveningGroups,
  isOfDay,
  localDateOf,
  MIRROR_FILE,
  type TaskView,
  timeOn,
  zonedToUtc,
} from "@study/workspace-module";
import type { Locale, TFunction } from "../i18n";
import type { EveningNote, EveningSection } from "../platform/notify";
import { counted } from "./sayText";

/**
 * Вечірній план (PROACTIVE.md, «Вечірній план»): тексти збираються з даних на пристрої, без
 * моделі й мережі, тож сповіщення приходить і тоді, коли застосунок закрито.
 */

type Review = EveningGroups<TaskView> & Pick<EveningReview, "date" | "target" | "skipped">;

const NAME_MAX = 60;
const clip = (s: string) => (s.length > NAME_MAX ? `${s.slice(0, NAME_MAX - 1)}…` : s);
/** Скільки задач кожного списку бачить модель. */
const CONTEXT_MAX = 25;

/** Нотатки, що чекають розбору: без `Задачі.md` — це дзеркало самих задач. */
export const inboxNotes = <N extends { path: string }>(notes: readonly N[]): N[] =>
  notes.filter((n) => n.path !== MIRROR_FILE && !n.path.endsWith(`/${MIRROR_FILE}`));

export const onTomorrow = (r: Pick<Review, "tomorrow" | "skipped">) =>
  r.tomorrow.filter((x) => !r.skipped.includes(x.id));

/** Вечір якого дня вже настав; `null` — ще рано. Опівночі вечір минув. */
export function eveningDue(now: number, time: string, timeZone: string): string | null {
  const date = localDateOf(now, timeZone);
  return now >= zonedToUtc(date, time, timeZone) ? date : null;
}

function sections(r: Review, notes: number, t: TFunction): EveningSection[] {
  const items = (xs: readonly TaskView[]) =>
    xs.map((x) => {
      const time = timeOn(x, r.target);
      return { taskId: x.id, name: time ? `${time} ${clip(x.title)}` : clip(x.title) };
    });
  return [
    {
      short: t("evening.short.tomorrow"),
      label: t("evening.tomorrow"),
      empty: t("evening.nothing"),
      items: items(onTomorrow(r)),
    },
    {
      short: t("evening.short.left"),
      label: t("evening.left"),
      empty: "",
      items: items(r.left),
    },
    {
      short: t("evening.short.inbox"),
      label: t("evening.inbox"),
      empty: "",
      items: items(r.inbox),
    },
    // Сповіщення показує `empty` рядком як є — кількість нотаток, а не список.
    ...(notes
      ? [{ short: "", label: "", empty: t("evening.notes", { n: notes }), items: [] }]
      : []),
  ];
}

/** Вечірні сповіщення на кілька днів уперед: застосунок можуть довго не відкривати. */
export function eveningNotes(input: {
  /** Плани послідовних днів — з них лише дата й прибрані задачі. */
  days: readonly { date: string; skipped: readonly { taskId: string }[] }[];
  tasks: readonly TaskView[];
  /** Нотаток у «Вхідних» зараз. */
  notes: number;
  time: string;
  timeZone: string;
  now: number;
  t: TFunction;
}): EveningNote[] {
  const { days, tasks, notes, time, timeZone, now, t } = input;
  return days.flatMap(({ date }, i) => {
    const at = zonedToUtc(date, time, timeZone);
    if (at <= now) return [];
    const skipped = (days[i + 1]?.skipped ?? []).map((x) => x.taskId);
    const r = { ...eveningGroups(tasks, date), date, target: addDays(date, 1), skipped };
    return [{ date, at, title: t("evening.title"), sections: sections(r, notes, t) }];
  });
}

/** Повідомлення Іскри: «На завтра вже є 3 задачі, не зроблено — 2, у «Вхідних» — 4.» */
export function eveningSay(
  r: Review,
  notes: number,
  today: string,
  locale: Locale,
  t: TFunction,
): string {
  // Сповіщення відкрили вже після півночі.
  const day = t(r.target === today ? "evening.day.today" : "evening.day.tomorrow");
  const n = onTomorrow(r).length;
  const parts = [
    n
      ? t("evening.say.tomorrow", { day, tasks: counted("say.tasks", n, locale, t) })
      : t("evening.say.nothing", { day }),
    ...(r.left.length ? [t("evening.say.left", { n: r.left.length })] : []),
    ...(r.inbox.length ? [t("evening.say.inbox", { n: r.inbox.length })] : []),
    ...(notes
      ? [t(r.inbox.length ? "evening.say.notesToo" : "evening.say.notes", { n: notes })]
      : []),
  ];
  const any = n + r.left.length + r.inbox.length > 0;
  return [
    t("evening.say.start", { day }),
    `${parts.join(", ")}.`,
    t(any ? "evening.say.pick" : "evening.say.write"),
  ].join(" ");
}

/** Ті самі списки для моделі, якщо власник відповість текстом. */
export function eveningContext(r: Review, notes: { folder: string; count: number }): string {
  const list = (label: string, xs: readonly TaskView[]) => {
    const rows = xs
      .slice(0, CONTEXT_MAX)
      .map((x) => `${JSON.stringify(x.title.slice(0, 120))} (id ${x.id}, P${x.priority})`);
    const more = xs.length > CONTEXT_MAX ? `; and ${xs.length - CONTEXT_MAX} more` : "";
    return `${label}: ${rows.join("; ") || "none"}${more}`;
  };
  return [
    `[planning ${r.target}: the user picks tasks for it in a card below this message; to add one, propose ws.day.move {taskId, to: "${r.target}"}]`,
    list(`Already on ${r.target}`, onTomorrow(r)),
    list(`Not done by ${r.date}`, r.left),
    list("Inbox without a date", r.inbox),
    `Inbox notes: ${notes.count}${notes.count ? ` (notes.list {folder: ${JSON.stringify(notes.folder)}})` : ""}`,
  ].join("\n");
}

/**
 * Що позначено в картці спершу: усе, що вже на завтра, і незроблене саме сьогодні. Давно
 * прострочене й «Вхідні» власник вибирає сам — інакше завтра знову буде завалене.
 */
export function eveningPicks(r: Review): Set<string> {
  return new Set(
    [...r.tomorrow, ...r.left.filter((x) => isOfDay(x, r.date))]
      .map((x) => x.id)
      .filter((id) => !r.skipped.includes(id)),
  );
}

/** Вибір → вхід `ws.day.compose`: непозначене з плану й незробленого завтра не з'являється. */
export function composeInput(r: Review, picked: ReadonlySet<string>) {
  const ids = [...r.tomorrow, ...r.left, ...r.inbox].map((x) => x.id);
  // Звичайні «Вхідні» без позначки просто лишаються; важливі планер інакше додав би сам.
  const stays = new Set(r.inbox.filter((x) => x.priority > 2).map((x) => x.id));
  return {
    date: r.target,
    add: ids.filter((id) => picked.has(id)),
    drop: ids.filter((id) => !picked.has(id) && !stays.has(id)),
  };
}
