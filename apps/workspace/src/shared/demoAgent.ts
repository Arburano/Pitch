import { ukPlural } from "@study/agent-module";
import {
  type ChatReply,
  type ChatRequest,
  type ChatToolCall,
  type ChatTurn,
  NetworkError,
  QuotaExceeded,
  ScriptedChatLlm,
} from "@study/providers";

/**
 * Демо-модель браузера без ключа Gemini: `ScriptedChatLlm` з детермінованими сценаріями,
 * щоб UI агента можна було показати й перевірити e2e. Сценарії (за словами останнього
 * повідомлення користувача, українською чи англійською):
 *  - «створи 3 задачі для чанків у Minecraft Rust» → `ws.project.list` → 3 × `ws.task.add` (пропозиції);
 *  - «сплануй день» / «plan my day» → `ws.today` → план текстом з `[[посиланням]]`;
 *  - «що я записав про чанки» / «find notes about chunks» → `notes.search` → нотатки з `[[…]]`;
 *  - «огляд за тиждень» / «review of the week» → `ws.review.summary` → текст огляду;
 *  - «посунь …» / «move …» → `ws.day.plan` → `agent.ask` з варіантами (пізніше / завтра / не
 *    сьогодні) і діями `ws.day.move` / `ws.day.skip`; відповідь «Обрано: …» → підтвердження;
 *  - «ліміт» / «quota» і «офлайн» / «offline» — помилки квоти й мережі (стани UI);
 *  - інше — пояснення, що вміє демо.
 * Модель без стану: кожен крок вирішується з історії запиту (повідомлення й результати інструментів).
 */

type Lang = "uk" | "en";

interface ToolOutput {
  name: string;
  status: string;
  data: unknown;
  raw: string;
}

const CYRILLIC = /[Ѐ-ӿ]/;

/** Останнє повідомлення користувача (не подія) і результати інструментів після нього. */
export function lastExchange(turns: readonly ChatTurn[]): {
  text: string;
  calls: ChatToolCall[];
  outputs: ToolOutput[];
} {
  let start = -1;
  for (let i = turns.length - 1; i >= 0; i--) {
    if (turns[i]?.role === "user") {
      start = i;
      break;
    }
  }
  const userTurn = turns[start];
  const raw = userTurn?.role === "user" ? userTurn.text : "";
  // Злиті сусідні рядки: події (`<event>…</event>`) — не запит користувача.
  const text = raw
    .split("\n\n")
    .filter((p) => !p.startsWith("<event>"))
    .join("\n\n")
    .trim();
  const calls: ChatToolCall[] = [];
  const outputs: ToolOutput[] = [];
  for (const turn of turns.slice(start + 1)) {
    if (turn.role === "assistant") calls.push(...(turn.toolCalls ?? []));
    if (turn.role === "tool") {
      for (const r of turn.results) {
        const out = r.output;
        const rawData = typeof out.data === "string" ? out.data : "";
        outputs.push({
          name: r.name,
          status: typeof out.status === "string" ? out.status : "",
          data: parseToolData(rawData),
          raw: rawData,
        });
      }
    }
  }
  return { text, calls, outputs };
}

/** `<tool_data source="…">\n{json}\n</tool_data>` → значення; обрізаний JSON → null. */
export function parseToolData(wrapped: string): unknown {
  const open = wrapped.indexOf("\n");
  const close = wrapped.lastIndexOf("\n</tool_data>");
  if (open < 0 || close <= open) return null;
  try {
    return JSON.parse(wrapped.slice(open + 1, close));
  } catch {
    return null;
  }
}

/** Назви з (можливо обрізаного) JSON результату. */
function titlesIn(raw: string): string[] {
  const out: string[] = [];
  for (const m of raw.matchAll(/"title":"((?:[^"\\]|\\.)*)"/g)) {
    try {
      out.push(JSON.parse(`"${m[1]}"`) as string);
    } catch {
      out.push(m[1] ?? "");
    }
  }
  return out;
}

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

let callSeq = 0;
const call = (name: string, args: Record<string, unknown>): ChatToolCall => ({
  id: `call-${callSeq++}`,
  name,
  args,
});
const say = (text: string): ChatReply => ({ text, toolCalls: [] });
const tools = (...calls: ChatToolCall[]): ChatReply => ({ text: "", toolCalls: calls });

const CHUNK_TASKS: Record<Lang, string[]> = {
  uk: [
    "Генерація висот чанка шумом Перліна",
    "Збереження чанків у region-файли",
    "Підвантаження чанків навколо гравця",
    "Кеш мешів чанків на клієнті",
    "Бенчмарк генерації 1000 чанків",
  ],
  en: [
    "Chunk height generation with Perlin noise",
    "Save chunks to region files",
    "Load chunks around the player",
    "Client-side chunk mesh cache",
    "Benchmark generating 1000 chunks",
  ],
};

const WORD_NUMBERS: Record<string, number> = {
  дві: 2,
  два: 2,
  три: 3,
  чотири: 4,
  "п'ять": 5,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
};

function countIn(text: string): number {
  const digit = /\b([1-5])\b/.exec(text);
  if (digit) return Number(digit[1]);
  for (const [w, n] of Object.entries(WORD_NUMBERS)) if (text.includes(w)) return n;
  return 3;
}

function createTasks(text: string, lang: Lang, outputs: ToolOutput[]): ChatReply {
  const proposed = outputs.filter((o) => o.name === "ws__task__add");
  if (proposed.length > 0) {
    const n = proposed.filter((o) => o.status === "proposed").length;
    return say(
      lang === "uk"
        ? `Підготував ${n} ${ukPlural(n, ["задачу", "задачі", "задач"])} — нічого не змінено, доки ви не підтвердите картку нижче. Можна зняти галочку з зайвих або змінити задачу перед збереженням.`
        : `I prepared ${n} task${n === 1 ? "" : "s"}. Nothing changes until you confirm the card below; untick the ones you don't need or edit a task first.`,
    );
  }
  const projects = outputs.find((o) => o.name === "ws__project__list");
  if (!projects) return tools(call("ws__project__list", { all: true }));
  const lower = text.toLowerCase();
  const list = arr(projects.data).map(obj);
  const project = list.find((p) => {
    const name = str(p.name).toLowerCase();
    return name !== "" && lower.includes(name);
  });
  const n = Math.min(5, countIn(lower));
  const titles = /чанк|chunk/.test(lower)
    ? CHUNK_TASKS[lang].slice(0, n)
    : Array.from({ length: n }, (_, i) => (lang === "uk" ? `Задача ${i + 1}` : `Task ${i + 1}`));
  return {
    text: lang === "uk" ? "Пропоную такі задачі." : "Proposing these tasks.",
    toolCalls: titles.map((title, i) =>
      call("ws__task__add", {
        title,
        ...(project ? { projectId: str(project.id) } : {}),
        priority: i === 0 ? 2 : 3,
      }),
    ),
  };
}

function planDay(lang: Lang, outputs: ToolOutput[]): ChatReply {
  const today = outputs.find((o) => o.name === "ws__today");
  if (!today) return tools(call("ws__today", {}));
  const d = obj(today.data);
  type Row = { title: string; time: string | null };
  const rows = (k: string): Row[] =>
    arr(d[k])
      .map(obj)
      .map((x) => ({ title: str(x.title), time: str(x.dueLocalTime) || null }));
  let overdue = rows("overdue");
  let todays = rows("today");
  if (!today.data) {
    // Обрізаний результат — беремо назви як є.
    todays = titlesIn(today.raw).map((title) => ({ title, time: null }));
    overdue = [];
  }
  const timed = todays
    .filter((r) => r.time)
    .sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""));
  const free = todays.filter((r) => !r.time);
  const uk = lang === "uk";
  const lines: string[] = [];
  if (today.data) {
    lines.push(
      uk
        ? `На сьогодні **${todays.length}** ${ukPlural(todays.length, ["задача", "задачі", "задач"])}, прострочено — **${overdue.length}**.`
        : `**${todays.length}** task${todays.length === 1 ? "" : "s"} today, **${overdue.length}** overdue.`,
    );
  } else {
    lines.push(uk ? "План на сьогодні:" : "Plan for today:");
  }
  lines.push("");
  let i = 1;
  for (const r of overdue.slice(0, 2)) {
    lines.push(
      `${i++}. ${uk ? "Спершу закрити прострочене" : "First, the overdue one"}: ${r.title}`,
    );
  }
  for (const r of free.slice(0, 3)) {
    lines.push(`${i++}. ${uk ? "Зранку" : "Morning"}: ${r.title}`);
  }
  for (const r of timed) lines.push(`${i++}. **${r.time}** — ${r.title}`);
  if (i === 1) lines.push(uk ? "Вільний день — можна взяти щось із «Без дати»." : "A free day.");
  if ([...todays, ...overdue].some((r) => /чанк|chunk/i.test(r.title))) {
    lines.push("");
    lines.push(
      uk
        ? "Для чанків нотатка поруч: [[Формат чанків]]."
        : "For the chunks, keep [[Формат чанків]] open.",
    );
  }
  lines.push("");
  lines.push(
    uk
      ? "_Це демо-модель без ключа Gemini: план складено за простими правилами._"
      : "_Demo model without a Gemini key: the plan follows simple rules._",
  );
  return say(lines.join("\n"));
}

/** «Сплануй мій тиждень»: завантаження днів із `ws.review.summary`. */
function planWeek(text: string, lang: Lang, outputs: ToolOutput[]): ChatReply {
  const summary = outputs.find((o) => o.name === "ws__review__summary");
  const date = /\d{4}-\d{2}-\d{2}/.exec(text)?.[0];
  if (!summary) {
    return tools(call("ws__review__summary", { period: "week", ...(date ? { date } : {}) }));
  }
  const uk = lang === "uk";
  const num = (v: unknown) => (typeof v === "number" ? v : 0);
  const days = arr(obj(summary.data).days)
    .map(obj)
    .map((d) => ({ date: str(d.date), open: num(d.planned) - num(d.plannedDone) }))
    .sort((a, b) => b.open - a.open);
  const left = days.reduce((a, d) => a + d.open, 0);
  const full = days[0];
  return say(
    [
      uk ? `На цей тиждень лишилося задач: **${left}**.` : `Tasks left for this week: **${left}**.`,
      ...(full && full.open > 0
        ? [
            uk
              ? `Найбільше — ${full.date} (${full.open}): нових туди краще не ставити.`
              : `The fullest day is ${full.date} (${full.open}): better keep it as it is.`,
          ]
        : []),
      uk
        ? "Прострочене розкладіть по вільніших днях."
        : "Spread the overdue tasks over the freer days.",
      "",
      uk ? "_Це демо-модель без ключа Gemini._" : "_Demo model without a Gemini key._",
    ].join("\n"),
  );
}

function findNotes(text: string, lang: Lang, outputs: ToolOutput[]): ChatReply {
  const search = outputs.find((o) => o.name === "notes__search");
  if (!search) {
    const lower = text.toLowerCase();
    const query = /чанк|chunk/.test(lower)
      ? "чанк"
      : (lower
          .replace(/[^\p{L}\p{N}\s-]/gu, " ")
          .split(/\s+/)
          .filter((w) => w.length > 3)
          .at(-1) ?? lower);
    return tools(call("notes__search", { query, limit: 10 }));
  }
  const hits = arr(obj(search.data).hits).map(obj);
  const titles = hits.length ? hits.map((h) => str(h.title)) : titlesIn(search.raw);
  if (titles.length === 0) {
    return say(lang === "uk" ? "Не знайшов нотаток про це." : "I found no notes about it.");
  }
  const uk = lang === "uk";
  return say(
    [
      uk
        ? `Знайшов ${titles.length} ${ukPlural(titles.length, ["нотатку", "нотатки", "нотаток"])}:`
        : `Found ${titles.length} note${titles.length === 1 ? "" : "s"}:`,
      "",
      ...titles.slice(0, 6).map((t) => `- [[${t}]]`),
      "",
      uk
        ? "Найповніше — у першій; відкрийте посилання, щоб прочитати."
        : "The first one is the most complete; open a link to read it.",
    ].join("\n"),
  );
}

/** Порядок важливий: «тиждень» містить «день». */
const PERIODS: Array<[RegExp, "day" | "week" | "month"]> = [
  [/місяц|month/, "month"],
  [/тижд|week/, "week"],
  [/день|сьогодн|day|today/, "day"],
];

function review(text: string, lang: Lang, outputs: ToolOutput[]): ChatReply {
  const lower = text.toLowerCase();
  const period = PERIODS.find(([re]) => re.test(lower))?.[1] ?? "week";
  const date = /\d{4}-\d{2}-\d{2}/.exec(text)?.[0];
  const summary = outputs.find((o) => o.name === "ws__review__summary");
  if (!summary) return tools(call("ws__review__summary", { period, ...(date ? { date } : {}) }));
  const s = obj(summary.data);
  const num = (v: unknown) => (typeof v === "number" ? v : 0);
  const planned = num(s.planned);
  const done = num(s.plannedDone);
  const streak = num(s.streak);
  const hours = Math.round(num(s.focusMinutes) / 6) / 10;
  const top = arr(s.focus)
    .map(obj)
    .filter((f) => str(f.name))
    .slice(0, 2)
    .map((f) => str(f.name));
  const uk = lang === "uk";
  const label = uk
    ? { day: "день", week: "тиждень", month: "місяць" }[period]
    : { day: "day", week: "week", month: "month" }[period];
  return say(
    uk
      ? [
          `**Огляд за ${label}.** Виконано ${done} із ${planned} запланованих, у фокусі — ${hours} год.`,
          top.length ? `Найбільше часу пішло на ${top.map((x) => `«${x}»`).join(" і ")}.` : "",
          streak > 0 ? `Серія — ${streak} дн. поспіль із виконаною задачею.` : "",
          planned > done
            ? "\n\nЩо далі:\n- Перенести незавершене\n- Лишити вечір під одну велику задачу"
            : "\n\nЩо далі:\n- Спланувати наступний тиждень",
        ]
          .filter(Boolean)
          .join(" ")
      : [
          `**Review of the ${label}.** Done ${done} of ${planned} planned, ${hours} h in focus.`,
          top.length ? `Most time went to ${top.join(" and ")}.` : "",
          streak > 0 ? `Streak: ${streak} days in a row with a finished task.` : "",
          planned > done
            ? "\n\nNext:\n- Move what is left\n- Keep one evening for a big task"
            : "\n\nNext:\n- Plan the next week",
        ]
          .filter(Boolean)
          .join(" "),
  );
}

function help(lang: Lang): ChatReply {
  return say(
    lang === "uk"
      ? [
          "Я демо-агент без ключа Gemini: відповідаю за кількома сценаріями. Спробуйте:",
          "",
          "- «Спланувати день»",
          "- «Що я записав про чанки?»",
          "- «Створи 3 задачі для чанків у Minecraft Rust»",
          "- «Огляд за тиждень»",
          "",
          "Справжня модель — після ключа в Налаштуваннях.",
        ].join("\n")
      : [
          "I'm the demo agent without a Gemini key and answer a few scenarios. Try:",
          "",
          "- “Plan my day”",
          "- “Find notes about chunks”",
          "- “Create 3 tasks for chunks in Minecraft Rust”",
          "- “Review of the week”",
          "",
          "Add a key in Settings for the real model.",
        ].join("\n"),
  );
}

const clip = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1)}…`);

/** «Посунь …»: план дня → питання з трьома варіантами для найближчої задачі плану. */
function moveAsk(lang: Lang, outputs: ToolOutput[], now: () => Date): ChatReply {
  const plan = outputs.find((o) => o.name === "ws__day__plan");
  if (!plan) return tools(call("ws__day__plan", {}));
  const uk = lang === "uk";
  const next = arr(obj(plan.data).items)
    .map(obj)
    .find((x) => Date.parse(str(x.endAt)) > now().getTime());
  if (!next) {
    return say(
      uk
        ? "У плані на сьогодні вже немає задач, які можна посунути."
        : "There is nothing left in today's plan to move.",
    );
  }
  const taskId = str(next.taskId);
  const title = clip(str(next.title), 60);
  return {
    text: uk ? "Є три варіанти. Що обираєш?" : "There are three options. Which one?",
    toolCalls: [
      call("agent__ask", {
        question: uk ? `Як посунути «${title}»?` : `How should I move “${title}”?`,
        defaultId: "later",
        options: [
          {
            id: "later",
            label: uk ? "Пізніше сьогодні" : "Later today",
            detail: uk ? `${title} → приблизно за годину` : `${title} → in about an hour`,
            action: { command: "ws.day.move", input: { taskId, to: "later" } },
          },
          {
            id: "tomorrow",
            label: uk ? "На завтра" : "Tomorrow",
            detail: uk
              ? `${title} → завтра, термін не змінюється`
              : `${title} → tomorrow, due date stays`,
            action: { command: "ws.day.move", input: { taskId, to: "tomorrow" } },
          },
          {
            id: "skip",
            label: uk ? "Сьогодні без неї" : "Not today",
            detail: uk
              ? "Прибрати з плану, задача лишається відкритою"
              : "Remove from today's plan, the task stays open",
            action: { command: "ws.day.skip", input: { taskId } },
          },
        ],
      }),
    ],
  };
}

/** Один крок демо-моделі за історією запиту. */
export function demoReply(req: ChatRequest, now: () => Date = () => new Date()): ChatReply {
  const { text, outputs } = lastExchange(req.turns);
  const lower = text.toLowerCase();
  const lang: Lang = CYRILLIC.test(text) ? "uk" : "en";
  if (/ліміт|quota/.test(lower)) {
    throw new QuotaExceeded("Demo quota", new Date(now().getTime() + 60_000));
  }
  if (/офлайн|offline/.test(lower)) throw new NetworkError("Demo network error");
  // Відповідь на питання (`agent.answer` → новий хід): «Обрано: …».
  // Сусідні повідомлення користувача зливаються: дивимось на останній абзац (без службових `[…]`).
  const tail =
    lower
      .split("\n\n")
      .filter((x) => !x.startsWith("["))
      .at(-1) ?? lower;
  if (/^(обрано|chosen|інше|other):/.test(tail)) {
    return say(
      lang === "uk" || /^(обрано|інше):/.test(tail)
        ? "Готово — план оновлено. Подивитись можна в «План дня» на вкладці «Сьогодні»."
        : "Done, the plan is updated. See «Day plan» on the Today tab.",
    );
  }
  if (/(^|\s)(створ\p{L}*|додай|create|add)(\s|$)/u.test(lower) && /(задач|task)/.test(lower)) {
    return createTasks(text, lang, outputs);
  }
  if (/(огляд|підсум|review|summary)/.test(lower)) return review(text, lang, outputs);
  if (/(сплануй мій тиждень|plan my week)/.test(lower)) return planWeek(text, lang, outputs);
  if (/(план|plan)/.test(lower)) return planDay(lang, outputs);
  // «Посунь англійську» — без слова «план» (запит «Спланувати день» каже «перенести»).
  if (/(посун|перенес|зсун|\bmove\b|reschedule)/.test(lower)) return moveAsk(lang, outputs, now);

  if (/(чанк|chunk|нотат|note|знайд|find|записав)/.test(lower)) {
    return findNotes(text, lang, outputs);
  }
  return help(lang);
}

/** Демо-модель з невеликою затримкою (видно «друкує…»). */
export function createDemoLlm(opts: { delayMs?: number; now?: () => Date } = {}): ScriptedChatLlm {
  const delay = opts.delayMs ?? 450;
  return new ScriptedChatLlm([], {
    model: "demo",
    fallback: async (req) => {
      if (delay > 0) await new Promise((r) => setTimeout(r, delay));
      return demoReply(req, opts.now);
    },
  });
}
