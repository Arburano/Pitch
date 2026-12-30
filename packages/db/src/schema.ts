/**
 * Схема локальної SQLite. Опис полів — docs/ARCHITECTURE.md §4.
 * Зміна схеми: відредагувати цей файл → `pnpm --filter @study/db generate` → нова міграція в migrations/.
 * Нову синхронізовану таблицю також додати в SYNCED_TABLES (tables.ts) і перевірити gas-connector.
 */
import { sql } from "drizzle-orm";
import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

/** Службові колонки кожної синхронізованої таблиці. */
const syncColumns = () => ({
  id: text("id").primaryKey(), // UUIDv7
  createdAt: integer("created_at").notNull(), // мс UTC
  updatedAt: integer("updated_at").notNull(),
  rev: text("rev").notNull(), // HLC — порівнюється для LWW
  deviceId: text("device_id").notNull(),
  isDeleted: integer("is_deleted", { mode: "boolean" }).notNull().default(false),
});

// ── Медіа ────────────────────────────────────────────────────────────────

export const media = sqliteTable("media", {
  ...syncColumns(),
  kind: text("kind", { enum: ["movie", "series", "anime", "youtube", "local", "url"] }).notNull(),
  title: text("title").notNull(),
  year: integer("year"),
  tmdbId: integer("tmdb_id"),
  anilistId: integer("anilist_id"),
  youtubeId: text("youtube_id"),
  posterUrl: text("poster_url"),
  /** Як знайти джерело знову: URL для `url`, «ім'я|розмір» файлу для `local`. */
  sourceRef: text("source_ref"),
});

export const mediaEpisode = sqliteTable(
  "media_episode",
  {
    ...syncColumns(),
    mediaId: text("media_id").notNull(),
    season: integer("season"),
    number: integer("number"),
    title: text("title"),
    durationMs: integer("duration_ms"),
  },
  (t) => [index("media_episode_media_idx").on(t.mediaId)],
);

export const mediaProgress = sqliteTable("media_progress", {
  ...syncColumns(),
  episodeId: text("episode_id").notNull(),
  positionMs: integer("position_ms").notNull().default(0),
  finished: integer("finished", { mode: "boolean" }).notNull().default(false),
  lastWatchedAt: integer("last_watched_at"),
});

// ── Словник і FSRS ───────────────────────────────────────────────────────

export const vocabWord = sqliteTable(
  "vocab_word",
  {
    ...syncColumns(),
    lemma: text("lemma").notNull(),
    lang: text("lang").notNull().default("en"),
    pos: text("pos"),
    cefr: text("cefr"),
    freqRank: integer("freq_rank"),
    status: text("status", { enum: ["unknown", "learning", "known", "ignored"] })
      .notNull()
      .default("learning"),
    isPhrase: integer("is_phrase", { mode: "boolean" }).notNull().default(false),
    /** Значення, яке людина побачила й зберегла (з офлайн-словника, розбору пісні або своє). */
    meaning: text("meaning"),
    ipa: text("ipa"),
  },
  (t) => [index("vocab_word_lemma_idx").on(t.lang, t.lemma)],
);

export const vocabContext = sqliteTable(
  "vocab_context",
  {
    ...syncColumns(),
    wordId: text("word_id").notNull(),
    surface: text("surface").notNull(),
    sentence: text("sentence").notNull(),
    translation: text("translation"),
    episodeId: text("episode_id"),
    startMs: integer("start_ms"),
    endMs: integer("end_ms"),
    /** Де трапилось: video / song / book + id запису; назва — щоб показати й на іншому пристрої. */
    sourceKind: text("source_kind", { enum: ["video", "song", "book"] }),
    sourceId: text("source_id"),
    sourceTitle: text("source_title"),
    /** Кадр у сховищі файлів пристрою (не синхронізується). */
    frameRef: text("frame_ref"),
    audioRef: text("audio_ref"),
  },
  (t) => [index("vocab_context_word_idx").on(t.wordId)],
);

export const srsCard = sqliteTable(
  "srs_card",
  {
    ...syncColumns(),
    /** word — слово чи вираз (`word_id` → vocab_word); mark — цитата (→ book_mark); text — лише front/back. */
    kind: text("kind", { enum: ["word", "mark", "text"] })
      .notNull()
      .default("word"),
    /** Id того, про що картка (історична назва: спершу були лише слова). */
    wordId: text("word_id").notNull(),
    front: text("front"),
    back: text("back"),
    due: integer("due").notNull(),
    stability: real("stability").notNull().default(0),
    difficulty: real("difficulty").notNull().default(0),
    elapsedDays: integer("elapsed_days").notNull().default(0),
    scheduledDays: integer("scheduled_days").notNull().default(0),
    reps: integer("reps").notNull().default(0),
    lapses: integer("lapses").notNull().default(0),
    state: integer("state").notNull().default(0),
    lastReview: integer("last_review"),
    learningSteps: integer("learning_steps").notNull().default(0),
  },
  (t) => [index("srs_card_due_idx").on(t.due), index("srs_card_ref_idx").on(t.wordId)],
);

/** Append-only: тільки INSERT. */
export const srsReviewLog = sqliteTable("srs_review_log", {
  ...syncColumns(),
  cardId: text("card_id").notNull(),
  rating: integer("rating").notNull(),
  reviewedAt: integer("reviewed_at").notNull(),
  snapshot: text("snapshot").notNull(), // JSON полів FSRS після відповіді
});

/** Append-only: хвилини навчання (барчарт, серія, ціль дня). */
export const activityLog = sqliteTable(
  "activity_log",
  {
    ...syncColumns(),
    kind: text("kind").notNull(),
    minutes: real("minutes").notNull(),
    refId: text("ref_id"),
    at: integer("at").notNull(),
  },
  (t) => [index("activity_log_at_idx").on(t.at)],
);

/** Append-only: спроби тренувань (увага, пам'ять, логіка, швидкість). */
export const trainingAttempt = sqliteTable(
  "training_attempt",
  {
    ...syncColumns(),
    exercise: text("exercise").notNull(), // ExerciseId з @study/core
    score: real("score").notNull(), // одиниця — у каталозі вправ (секунди / span / правильні)
    level: integer("level"),
    mistakes: integer("mistakes").notNull().default(0),
    durationMs: integer("duration_ms").notNull(),
    at: integer("at").notNull(),
  },
  (t) => [index("training_attempt_exercise_idx").on(t.exercise, t.at)],
);

/** Append-only: пройдені тести уроків. Самі уроки — у @study/courses, у базі лише id. */
export const lessonAttempt = sqliteTable(
  "lesson_attempt",
  {
    ...syncColumns(),
    course: text("course").notNull(),
    lesson: text("lesson").notNull(),
    correct: integer("correct").notNull(),
    total: integer("total").notNull(),
    at: integer("at").notNull(),
  },
  (t) => [index("lesson_attempt_course_idx").on(t.course, t.lesson)],
);

// ── Книги ────────────────────────────────────────────────────────────────

/** Книга чи документ. Сам текст — лише на пристрої (`book_section`); файл впізнаємо за хешем. */
export const book = sqliteTable(
  "book",
  {
    ...syncColumns(),
    title: text("title").notNull(),
    author: text("author"),
    format: text("format", { enum: ["epub", "fb2", "pdf", "docx", "md", "txt"] }).notNull(),
    /** sha256 файла: та сама книга на іншому пристрої продовжується з того ж місця. */
    fileHash: text("file_hash").notNull(),
    lang: text("lang"),
    words: integer("words").notNull().default(0),
    sections: integer("sections").notNull().default(0),
    /** Де зупинився: розділ і блок у ньому. */
    positionSection: integer("position_section").notNull().default(0),
    positionBlock: integer("position_block").notNull().default(0),
    /** Прочитано за словами, 0..1. */
    progress: real("progress").notNull().default(0),
    lastReadAt: integer("last_read_at"),
    finished: integer("finished", { mode: "boolean" }).notNull().default(false),
    /** false — розділи цієї книги ніколи не надсилаються в Gemini. */
    aiAllowed: integer("ai_allowed", { mode: "boolean" }).notNull().default(true),
  },
  (t) => [index("book_hash_idx").on(t.fileHash)],
);

/**
 * Позначка в книзі: виділена цитата з видом і (за бажанням) нотаткою, або нотатка без цитати —
 * до розділу (`section` є) чи до книги загалом (`section` = null).
 */
export const bookMark = sqliteTable(
  "book_mark",
  {
    ...syncColumns(),
    bookId: text("book_id").notNull(),
    section: integer("section"),
    startBlock: integer("start_block"),
    startOffset: integer("start_offset"),
    endBlock: integer("end_block"),
    endOffset: integer("end_offset"),
    quote: text("quote"),
    kind: text("kind", { enum: ["thought", "fact", "term", "question", "note"] }).notNull(),
    note: text("note"),
  },
  (t) => [index("book_mark_book_idx").on(t.bookId)],
);

/** Append-only: спроби скорочитання. Швидкість без перевірки розуміння — `total` = 0. */
export const readingAttempt = sqliteTable(
  "reading_attempt",
  {
    ...syncColumns(),
    mode: text("mode").notNull(), // ReadingModeId з @study/core
    wpm: real("wpm").notNull(),
    words: integer("words").notNull(),
    correct: integer("correct").notNull().default(0),
    total: integer("total").notNull().default(0),
    sourceKind: text("source_kind", { enum: ["builtin", "book"] }).notNull(),
    sourceId: text("source_id"),
    durationMs: integer("duration_ms").notNull(),
    at: integer("at").notNull(),
  },
  (t) => [index("reading_attempt_at_idx").on(t.at)],
);

/** Append-only: результат одного тесту перевірки здібностей; `run_id` об'єднує тести однієї перевірки. */
export const benchmarkResult = sqliteTable(
  "benchmark_result",
  {
    ...syncColumns(),
    runId: text("run_id").notNull(),
    test: text("test").notNull(), // BenchmarkId з @study/core
    value: real("value").notNull(),
    /** Стандартна похибка показника всередині перевірки. */
    spread: real("spread").notNull().default(0),
    trials: integer("trials").notNull(),
    /** touch / mouse: час реакції на різних пристроях не порівнюємо. */
    input: text("input").notNull(),
    at: integer("at").notNull(),
  },
  (t) => [index("benchmark_result_run_idx").on(t.runId)],
);

// ── Finance ──────────────────────────────────────────────────────────────
// Суми — цілі в мінімальних одиницях (`*_minor`); дати `local_date` / `*_on` — YYYY-MM-DD.

export const finAccount = sqliteTable("fin_account", {
  ...syncColumns(),
  name: text("name").notNull(),
  kind: text("kind", { enum: ["card", "cash", "deposit", "broker", "crypto", "other"] }).notNull(),
  currency: text("currency").notNull(),
  openingBalanceMinor: integer("opening_balance_minor").notNull().default(0),
  institution: text("institution"),
  icon: text("icon").notNull().default("wallet"),
  sort: integer("sort").notNull().default(0),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
  /** Ставка депозиту в базисних пунктах. */
  rateBp: integer("rate_bp"),
  maturesOn: text("matures_on"),
});

export const finCategory = sqliteTable("fin_category", {
  ...syncColumns(),
  name: text("name").notNull(),
  kind: text("kind", { enum: ["expense", "income"] }).notNull(),
  parentId: text("parent_id"),
  icon: text("icon").notNull().default("tag"),
  /** Слот палітри --c-cat-1..8. */
  colorSlot: integer("color_slot").notNull().default(1),
  sort: integer("sort").notNull().default(0),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
});

export const finTx = sqliteTable(
  "fin_tx",
  {
    ...syncColumns(),
    kind: text("kind", { enum: ["expense", "income", "transfer"] }).notNull(),
    amountMinor: integer("amount_minor").notNull(),
    currency: text("currency").notNull(),
    accountId: text("account_id").notNull(),
    categoryId: text("category_id"),
    toAccountId: text("to_account_id"),
    toAmountMinor: integer("to_amount_minor"),
    /** Знімок суми в базовій валюті на момент операції. */
    baseAmountMinor: integer("base_amount_minor").notNull(),
    fxRate: text("fx_rate"),
    title: text("title").notNull(),
    note: text("note"),
    counterparty: text("counterparty"),
    tag: text("tag"),
    subscriptionId: text("subscription_id"),
    occurredAt: integer("occurred_at").notNull(), // мс UTC
    localDate: text("local_date").notNull(),
  },
  (t) => [
    index("fin_tx_local_date_idx").on(t.localDate),
    index("fin_tx_account_idx").on(t.accountId),
    index("fin_tx_category_idx").on(t.categoryId),
  ],
);

export const finSubscription = sqliteTable("fin_subscription", {
  ...syncColumns(),
  title: text("title").notNull(),
  amountMinor: integer("amount_minor").notNull(),
  currency: text("currency").notNull(),
  accountId: text("account_id").notNull(),
  categoryId: text("category_id"),
  period: text("period", { enum: ["week", "month", "quarter", "year"] }).notNull(),
  every: integer("every").notNull().default(1),
  nextChargeOn: text("next_charge_on").notNull(),
  remindDaysBefore: integer("remind_days_before").notNull().default(1),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  note: text("note"),
});

/** Унікальність (month, category_id) — на читанні за найновішим rev, не індексом. */
export const finBudget = sqliteTable("fin_budget", {
  ...syncColumns(),
  month: text("month").notNull(), // YYYY-MM
  /** null — ліміт на весь місяць. */
  categoryId: text("category_id"),
  limitMinor: integer("limit_minor").notNull(),
});

export const finHolding = sqliteTable("fin_holding", {
  ...syncColumns(),
  accountId: text("account_id").notNull(),
  symbol: text("symbol").notNull(),
  asset: text("asset", { enum: ["stock", "etf", "fund", "crypto", "bond"] }).notNull(),
  /** Десятковий рядок (дробові частки). */
  quantity: text("quantity").notNull(),
  costMinor: integer("cost_minor"),
  currency: text("currency").notNull(),
});

/** Унікальність key — на читанні за найновішим rev. */
export const finSetting = sqliteTable("fin_setting", {
  ...syncColumns(),
  key: text("key").notNull(),
  value: text("value").notNull(), // JSON
});

// ── Workspace ────────────────────────────────────────────────────────────
// Дати `due_local_date` — YYYY-MM-DD, `due_local_time` — HH:MM (null — на весь день); JSON-колонки — рядки.

/**
 * Налаштування Workspace і агента (не секрети): `agent.model`, `agent.backgroundModel`,
 * `agent.modelsCache`, `agent.experimentalModels`, `ws.eveningTime`.
 * id — UUIDv5 від `ws:set:<key>`; унікальність key — на читанні за найновішим rev.
 */
export const wsSetting = sqliteTable("ws_setting", {
  ...syncColumns(),
  key: text("key").notNull(),
  valueJson: text("value_json").notNull(),
});

export const wsProject = sqliteTable("ws_project", {
  ...syncColumns(),
  name: text("name").notNull(),
  goal: text("goal"),
  status: text("status", { enum: ["active", "paused", "done"] })
    .notNull()
    .default("active"),
  sortKey: text("sort_key").notNull().default(""),
  /** Шлях теки нотаток відносно vault. */
  notesFolder: text("notes_folder"),
  icon: text("icon"),
  dueDate: text("due_date"), // YYYY-MM-DD
});

export const wsTask = sqliteTable(
  "ws_task",
  {
    ...syncColumns(),
    /** null — «Вхідні». */
    projectId: text("project_id"),
    parentId: text("parent_id"),
    title: text("title").notNull(),
    noteMd: text("note_md"),
    status: text("status", { enum: ["todo", "doing", "done", "cancelled"] })
      .notNull()
      .default("todo"),
    /** 1 (найвищий) … 4 (звичайний). */
    priority: integer("priority").notNull().default(4),
    dueAt: text("due_at"), // UTC ISO 8601
    dueLocalDate: text("due_local_date"),
    dueLocalTime: text("due_local_time"),
    timeZone: text("time_zone"), // IANA
    /** JSON: number[] — хвилини до терміну, напр. [0,30,60]. */
    remindersJson: text("reminders_json").notNull().default("[]"),
    /** Підмножина RRULE. */
    repeatRule: text("repeat_rule"),
    /** JSON: {id,text,done}[]. */
    checklistJson: text("checklist_json").notNull().default("[]"),
    /** JSON: {kind:'note'|'archive'|'finance',ref,title}[]. */
    linksJson: text("links_json").notNull().default("[]"),
    sortKey: text("sort_key").notNull().default(""),
    completedAt: integer("completed_at"), // мс UTC
    source: text("source", { enum: ["user", "agent", "quick"] })
      .notNull()
      .default("user"),
    /** Оцінка, хв (5…600); null — планувальник бере 30. Міграція 0010 (W8d). */
    estimateMin: integer("estimate_min"),
    /** «Зробити цього дня» (YYYY-MM-DD) — план, не термін. */
    planDate: text("plan_date"),
    /** «О цій годині» (HH:MM), лише разом із `plan_date`. */
    planTime: text("plan_time"),
  },
  (t) => [
    index("ws_task_project_idx").on(t.projectId),
    index("ws_task_due_local_date_idx").on(t.dueLocalDate),
    index("ws_task_status_idx").on(t.status),
  ],
);

/**
 * Запис тайм-трекера. Активний (running/paused) — `ended_at` null; `paused_at` non-null, поки
 * на паузі. Тривалість = (ended_at ?? now) − started_at − paused_ms − (paused_at ? now − paused_at : 0).
 * Час — UTC ISO 8601.
 */
export const wsTimeEntry = sqliteTable(
  "ws_time_entry",
  {
    ...syncColumns(),
    taskId: text("task_id"),
    projectId: text("project_id"),
    kind: text("kind", { enum: ["pomodoro", "stopwatch"] }).notNull(),
    /** Лише для pomodoro: 25, 50 або довільне. */
    plannedMinutes: integer("planned_minutes"),
    startedAt: text("started_at").notNull(),
    endedAt: text("ended_at"),
    /** Сумарно призупинено, мс (без поточної паузи). */
    pausedMs: integer("paused_ms").notNull().default(0),
    pausedAt: text("paused_at"),
    note: text("note"),
    source: text("source", { enum: ["user", "agent", "quick"] })
      .notNull()
      .default("user"),
  },
  (t) => [
    index("ws_time_entry_started_idx").on(t.startedAt),
    index("ws_time_entry_project_idx").on(t.projectId),
    index("ws_time_entry_task_idx").on(t.taskId),
  ],
);

/**
 * «Чим я зайнятий» (W8f, docs/workspace/PROACTIVE.md, сигнал T3) — журнал: діє найновіший за
 * `started_at` рядок, поки не минув `until`; `clear` — «завершити раніше» (`until` = `started_at`).
 */
export const wsCheckin = sqliteTable(
  "ws_checkin",
  {
    ...syncColumns(),
    kind: text("kind", { enum: ["working", "rest", "dnd", "clear"] }).notNull(),
    /** «Працюю над…» — лише для `working`. */
    text: text("text"),
    /** UTC ISO 8601. */
    startedAt: text("started_at").notNull(),
    until: text("until").notNull(),
    source: text("source", { enum: ["app", "notification"] })
      .notNull()
      .default("app"),
  },
  (t) => [index("ws_checkin_started_idx").on(t.startedAt)],
);

/**
 * Шаблон дня (W8d, docs/workspace/PROACTIVE.md рішення 1–2): блоки дня для планувальника й
 * підказок. JSON-колонки — рядки; формат перевіряє `modules/workspace` (dayTemplate.ts).
 */
export const wsDayTemplate = sqliteTable("ws_day_template", {
  ...syncColumns(),
  name: text("name").notNull(),
  /** JSON: number[] — дні тижня, 1 = пн … 7 = нд; день належить щонайбільше одному шаблону. */
  weekdaysJson: text("weekdays_json").notNull().default("[]"),
  wakeTime: text("wake_time").notNull().default("08:00"),
  sleepTime: text("sleep_time").notNull().default("23:30"),
  morningOffsetMin: integer("morning_offset_min").notNull().default(10),
  /** JSON: {id,kind,start,end,label?,projectIds?,nudge?,days?}[]. */
  blocksJson: text("blocks_json").notNull().default("[]"),
  /** JSON: {start,end} — тихі години. */
  quietJson: text("quiet_json").notNull().default("{}"),
  /** JSON: {cooldownMin,maxPerDay,freeBlocks,workBlocks,checkIns}. */
  nudgeJson: text("nudge_json").notNull().default("{}"),
  sortKey: text("sort_key").notNull().default(""),
});

/**
 * Знімок плану дня: рядок на дату, id `uuidv5("ws:day:<date>")`. Воля користувача — у
 * `blocks_json` (правки дня), `skip_json` і полях задач; `items_json` — кеш розрахунку.
 */
export const wsDayPlan = sqliteTable(
  "ws_day_plan",
  {
    ...syncColumns(),
    localDate: text("local_date").notNull(),
    templateId: text("template_id"),
    /** JSON: блоки дня або null — блоки шаблону. */
    blocksJson: text("blocks_json"),
    /** JSON: string[] — id задач, прибраних з цього дня. */
    skipJson: text("skip_json").notNull().default("[]"),
    /** JSON: останній `DayPlan` (кеш). */
    itemsJson: text("items_json"),
    status: text("status", { enum: ["draft", "accepted"] })
      .notNull()
      .default("draft"),
    acceptedAt: text("accepted_at"), // UTC ISO
    summary: text("summary"),
    summaryModel: text("summary_model"),
  },
  (t) => [index("ws_day_plan_date_idx").on(t.localDate)],
);

/** Цілі на рік, квартал і тиждень; `periodKey` — `2026`, `2026-Q4`, `2026-W53`. LWW. */
export const wsGoal = sqliteTable(
  "ws_goal",
  {
    ...syncColumns(),
    period: text("period", { enum: ["year", "quarter", "week"] }).notNull(),
    periodKey: text("period_key").notNull(),
    title: text("title").notNull(),
    doneAt: text("done_at"), // UTC ISO 8601
    sortKey: text("sort_key").notNull().default(""),
  },
  (t) => [index("ws_goal_period_idx").on(t.periodKey)],
);

// ── Агент ────────────────────────────────────────────────────────────────
// Історія чату агента й пропозиції (docs/workspace/PLAN.md, рішення 8). JSON-колонки — рядки.

export const agentThread = sqliteTable("agent_thread", {
  ...syncColumns(),
  title: text("title").notNull(),
  /** Перевизначення моделі розмови (`gemini:<id>` / `groq:<id>`); null — глобальна модель чату. */
  model: text("model"),
  /** Агент команди (`agent_profile`); null — головна Іскра. */
  agentId: text("agent_id"),
});

/** Спеціалізований агент команди: назва, колір фігурки, інструкція. */
export const agentProfile = sqliteTable("agent_profile", {
  ...syncColumns(),
  name: text("name").notNull(),
  color: text("color").notNull().default("violet"),
  shape: text("shape").notNull().default("star"),
  role: text("role").notNull().default(""),
  instructions: text("instructions").notNull().default(""),
});

export const agentMessage = sqliteTable(
  "agent_message",
  {
    ...syncColumns(),
    threadId: text("thread_id").notNull(),
    /** `tool` — службова подія в розмові (напр. рішення щодо пропозиції), не вихід інструмента. */
    role: text("role", { enum: ["user", "assistant", "tool"] }).notNull(),
    text: text("text").notNull().default(""),
    /** Позиція в розмові (мс UTC + лічильник) — для порядку, коли created_at однаковий. */
    seq: integer("seq").notNull().default(0),
    /** JSON: TraceEntry[] — рядки активності інструментів, ліміти, помилки. */
    traceJson: text("trace_json").notNull().default("[]"),
    /** JSON: string[] — id рядків agent_proposal, створених цією відповіддю. */
    proposalIdsJson: text("proposal_ids_json").notNull().default("[]"),
    /** Модель, що відповідала (`gemini:<id>` / `groq:<id>`, `scripted` у демо); null — користувач / подія. */
    model: text("model"),
    /** Відповідь на питання агента: id рядка agent_question (W8b). */
    answerOf: text("answer_of"),
    /** JSON: `{ optionIds, other? }` — копія відповіді, щоб вона пережила LWW рядка питання. */
    answerJson: text("answer_json"),
  },
  (t) => [index("agent_message_thread_idx").on(t.threadId, t.seq)],
);

export const agentProposal = sqliteTable(
  "agent_proposal",
  {
    ...syncColumns(),
    /** Id команди, напр. `ws.task.add`. */
    command: text("command").notNull(),
    /** JSON: розібраний вхід команди. */
    inputJson: text("input_json").notNull(),
    summary: text("summary").notNull(),
    reason: text("reason"),
    status: text("status", { enum: ["pending", "applied", "rejected"] })
      .notNull()
      .default("pending"),
    decidedAt: text("decided_at"), // UTC ISO 8601
    /** JSON: вихід команди після застосування (обрізаний). */
    resultJson: text("result_json"),
    /** Розмова, у якій агент запропонував зміну (null — CLI чи інше джерело). */
    threadId: text("thread_id"),
  },
  (t) => [index("agent_proposal_status_idx").on(t.status)],
);

/**
 * Рішення щодо пропозиції — журнал (append): рядок на (пропозиція, статус) з id
 * `uuidv5("decision:<proposal>:<status>")`. Рядок `agent_proposal` синкається LWW, і «відхилено»
 * з іншого пристрою могло б перезаписати «застосовано»; журнал зберігає обидва рішення, а
 * ефективний статус = найвищий за правилом applied > rejected > pending.
 */
export const agentProposalDecision = sqliteTable(
  "agent_proposal_decision",
  {
    ...syncColumns(),
    proposalId: text("proposal_id").notNull(),
    status: text("status", { enum: ["applied", "rejected"] }).notNull(),
    decidedAt: text("decided_at").notNull(), // UTC ISO 8601
    /** JSON: вихід команди (валідний JSON; завеликий — `{truncated, preview}`). */
    resultJson: text("result_json"),
    /** Напр. `policy` — відхилено автоматично: команда поза політикою агента. */
    note: text("note"),
  },
  (t) => [index("agent_proposal_decision_proposal_idx").on(t.proposalId)],
);

/**
 * Питання агента з варіантами (`agent.ask`, docs/workspace/PROACTIVE.md рішення 20–22). LWW;
 * ефективний статус — найвищий за правилом answered > expired > superseded > open з урахуванням
 * повідомлення-відповіді (`agent_message.answer_of`): відповідь з іншого пристрою не губиться.
 */
export const agentQuestion = sqliteTable(
  "agent_question",
  {
    ...syncColumns(),
    threadId: text("thread_id").notNull(),
    /** Повідомлення асистента, під яким показується картка питання. */
    messageId: text("message_id"),
    question: text("question").notNull(),
    /** JSON: `{ id, label, detail?, action?, proposalId? }[]` — 2…6 варіантів. */
    optionsJson: text("options_json").notNull(),
    multi: integer("multi", { mode: "boolean" }).notNull().default(false),
    allowOther: integer("allow_other", { mode: "boolean" }).notNull().default(false),
    expiresAt: text("expires_at"), // UTC ISO 8601
    defaultId: text("default_id"),
    status: text("status", { enum: ["open", "answered", "expired", "superseded"] })
      .notNull()
      .default("open"),
    /** JSON: `{ optionIds, other? }`. */
    answerJson: text("answer_json"),
    answeredAt: text("answered_at"), // UTC ISO 8601
    origin: text("origin", { enum: ["agent", "planner"] })
      .notNull()
      .default("agent"),
  },
  (t) => [index("agent_question_thread_idx").on(t.threadId, t.status)],
);

// ── Sport ────────────────────────────────────────────────────────────────
// docs/sport/PLAN.md «Модель даних». Вага — ціле `*_g` (грами), довжини — цілі (`value_int` у мм),
// час — мс UTC + `local_date` (YYYY-MM-DD); JSON-колонки — рядки. Рекорди й e1RM не зберігаються.

/** Рядок для бібліотечної вправи (`fedb:<id>`) — лише надбудова; власна — `custom:<uuid>`. */
export const spExercise = sqliteTable(
  "sp_exercise",
  {
    ...syncColumns(),
    key: text("key").notNull(),
    source: text("source", { enum: ["library", "custom"] }).notNull(),
    name: text("name").notNull(),
    nameUk: text("name_uk"),
    /** JSON: string[] — основні мʼязи (17 мʼязів free-exercise-db). */
    primaryJson: text("primary_json").notNull().default("[]"),
    /** JSON: string[] — допоміжні мʼязи. */
    secondaryJson: text("secondary_json").notNull().default("[]"),
    equipment: text("equipment"),
    mechanic: text("mechanic"),
    mode: text("mode", { enum: ["reps", "time", "distance"] })
      .notNull()
      .default("reps"),
    /** JSON: string[] — синоніми для пошуку й зіставлення імпорту. */
    aliasesJson: text("aliases_json").notNull().default("[]"),
    /** Крок прогресії, г; null — з налаштувань. */
    incrementG: integer("increment_g"),
    notes: text("notes"),
    archived: integer("archived", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [index("sp_exercise_key_idx").on(t.key)],
);

/** Активний план — найновіший `rev` зі статусом `active`; `source_text` — незмінний оригінал ШІ. */
export const spPlan = sqliteTable(
  "sp_plan",
  {
    ...syncColumns(),
    name: text("name").notNull(),
    nameUk: text("name_uk"),
    goal: text("goal"),
    source: text("source", { enum: ["starter", "llm", "manual", "agent"] }).notNull(),
    status: text("status", { enum: ["draft", "active", "archived"] })
      .notNull()
      .default("draft"),
    units: text("units", { enum: ["kg", "lb"] })
      .notNull()
      .default("kg"),
    lengthWeeks: integer("length_weeks").notNull().default(1),
    daysPerWeek: integer("days_per_week"),
    /** JSON: тижні блоку (deload, setsFactor, loadFactor, rirDelta) — формат lifeos.sport-plan. */
    weeksJson: text("weeks_json").notNull().default("[]"),
    /** JSON: типова прогресія плану (double / linear / rir / none). */
    progressionJson: text("progression_json").notNull().default("{}"),
    startDate: text("start_date"), // YYYY-MM-DD
    notes: text("notes"),
    /** Версія формату lifeos.sport-plan, з якого імпортовано. */
    schemaVersion: integer("schema_version").notNull().default(1),
    sourceText: text("source_text"),
  },
  (t) => [index("sp_plan_status_idx").on(t.status)],
);

export const spPlanDay = sqliteTable(
  "sp_plan_day",
  {
    ...syncColumns(),
    planId: text("plan_id").notNull(),
    /** Ключ дня з плану (`A`, `push`…). */
    key: text("key").notNull(),
    name: text("name").notNull(),
    nameUk: text("name_uk"),
    ord: integer("ord").notNull().default(0),
    /** 1 (пн) … 7 (нд); null — без привʼязки до дня тижня. */
    weekday: integer("weekday"),
    notes: text("notes"),
  },
  (t) => [index("sp_plan_day_plan_idx").on(t.planId)],
);

/** RPE з імпорту зберігається як RIR (`10 − RPE`). */
export const spPlanItem = sqliteTable(
  "sp_plan_item",
  {
    ...syncColumns(),
    dayId: text("day_id").notNull(),
    ord: integer("ord").notNull().default(0),
    exerciseKey: text("exercise_key").notNull(),
    /** Суперсет / коло: однакова мітка — одна група. */
    groupLabel: text("group_label"),
    sets: integer("sets").notNull(),
    repsMin: integer("reps_min"),
    repsMax: integer("reps_max"),
    durationMinS: integer("duration_min_s"),
    durationMaxS: integer("duration_max_s"),
    rirMin: integer("rir_min"),
    rirMax: integer("rir_max"),
    restS: integer("rest_s"),
    warmupSets: integer("warmup_sets").notNull().default(0),
    technique: text("technique"),
    /** JSON: стартова вага (`{kind:'kg'|'lb'|'percent1rm'|'bodyweight'|'rir',…}`); null — підібрати. */
    loadJson: text("load_json"),
    /** JSON: прогресія вправи; null — прогресія плану. */
    progressionJson: text("progression_json"),
    notes: text("notes"),
  },
  (t) => [index("sp_plan_item_day_idx").on(t.dayId)],
);

export const spWorkout = sqliteTable(
  "sp_workout",
  {
    ...syncColumns(),
    /** null — вільне тренування поза планом. */
    planId: text("plan_id"),
    dayId: text("day_id"),
    weekIndex: integer("week_index"),
    title: text("title").notNull(),
    localDate: text("local_date").notNull(),
    timeZone: text("time_zone"), // IANA
    startedAt: integer("started_at"), // мс UTC
    endedAt: integer("ended_at"),
    status: text("status", { enum: ["active", "done", "abandoned", "skipped"] })
      .notNull()
      .default("active"),
    /** RPE сесії 1–10. */
    sessionRpe: integer("session_rpe"),
    note: text("note"),
    source: text("source", { enum: ["session", "manual", "import"] })
      .notNull()
      .default("session"),
  },
  (t) => [
    index("sp_workout_local_date_idx").on(t.localDate),
    index("sp_workout_plan_idx").on(t.planId),
  ],
);

/** Append-mostly: правка — новий `rev` того ж рядка, видалення — мʼяке (LWW, рішення 10). */
export const spSet = sqliteTable(
  "sp_set",
  {
    ...syncColumns(),
    workoutId: text("workout_id").notNull(),
    exerciseKey: text("exercise_key").notNull(),
    planItemId: text("plan_item_id"),
    ord: integer("ord").notNull().default(0),
    kind: text("kind", { enum: ["warmup", "work", "drop", "amrap"] })
      .notNull()
      .default("work"),
    groupLabel: text("group_label"),
    loadG: integer("load_g"),
    reps: integer("reps"),
    durationS: integer("duration_s"),
    distanceM: integer("distance_m"),
    rir: integer("rir"),
    /** Вага тіла на момент підходу, г — для вправ `load: bodyweight`. */
    bodyweightG: integer("bodyweight_g"),
    completedAt: integer("completed_at"), // мс UTC
  },
  (t) => [
    index("sp_set_workout_idx").on(t.workoutId),
    index("sp_set_exercise_idx").on(t.exerciseKey),
  ],
);

/** Append-only (як `activity_log`): `value_int` — г (weight), мм (обміри) або ‰ (bodyfat). */
export const spBodyMetric = sqliteTable(
  "sp_body_metric",
  {
    ...syncColumns(),
    kind: text("kind", {
      enum: ["weight", "waist", "chest", "arm_l", "arm_r", "thigh", "hips", "neck", "bodyfat"],
    }).notNull(),
    valueInt: integer("value_int").notNull(),
    localDate: text("local_date").notNull(),
    measuredAt: integer("measured_at").notNull(), // мс UTC
    note: text("note"),
  },
  (t) => [index("sp_body_metric_kind_date_idx").on(t.kind, t.localDate)],
);

/** Синхронізуються лише метадані; байти фото лишаються на пристрої `device_id_origin` (рішення 9). */
export const spPhoto = sqliteTable(
  "sp_photo",
  {
    ...syncColumns(),
    localDate: text("local_date").notNull(),
    pose: text("pose", { enum: ["front", "side", "back"] }).notNull(),
    /** Шлях у приватній теці додатка на пристрої-власнику. */
    fileRef: text("file_ref").notNull(),
    width: integer("width"),
    height: integer("height"),
    deviceIdOrigin: text("device_id_origin").notNull(),
  },
  (t) => [index("sp_photo_local_date_idx").on(t.localDate)],
);

/** id — UUIDv5 від `sp:set:<key>`; унікальність key — на читанні за найновішим rev. */
export const spSetting = sqliteTable("sp_setting", {
  ...syncColumns(),
  key: text("key").notNull(),
  valueJson: text("value_json").notNull(),
});

// ── Локальні (не синхронізуються) ────────────────────────────────────────

/** Черга змін для відправки. Один запис на кожну локальну зміну. */
export const syncOutbox = sqliteTable(
  "sync_outbox",
  {
    seq: integer("seq").primaryKey({ autoIncrement: true }),
    tableName: text("table_name").notNull(),
    rowId: text("row_id").notNull(),
    rev: text("rev").notNull(),
  },
  (t) => [uniqueIndex("sync_outbox_row_rev").on(t.tableName, t.rowId, t.rev)],
);

/**
 * Офлайн-словник (пакет `dict-en`, Wiktionary + wordfreq). Локальний: його завантажує кожен
 * пристрій, не синхронізується. Одна стаття — одне слово/фраза в одній частині мови.
 */
export const dictionaryEntry = sqliteTable(
  "dictionary_entry",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    word: text("word").notNull(),
    pos: text("pos").notNull(),
    ipa: text("ipa"),
    /** JSON string[] — тлумачення англійською (до 3). */
    glosses: text("glosses").notNull(),
    /** JSON string[] — переклади українською. */
    translations: text("translations"),
    /** Ранг частоти (1 — найчастіше), null — фраза. */
    rank: integer("rank"),
  },
  (t) => [index("dictionary_entry_word_idx").on(t.word)],
);

/** Форма → лема (caught → catch, went → go). */
export const dictionaryForm = sqliteTable(
  "dictionary_form",
  {
    form: text("form").notNull(),
    lemma: text("lemma").notNull(),
  },
  (t) => [primaryKey({ columns: [t.form, t.lemma] })],
);

/** Текст розділу книги, готовий до показу (JSON блоків). Локальний: чужі тексти не синхронізуємо. */
export const bookSection = sqliteTable(
  "book_section",
  {
    bookId: text("book_id").notNull(),
    idx: integer("idx").notNull(),
    title: text("title").notNull(),
    level: integer("level").notNull().default(1),
    words: integer("words").notNull(),
    blocks: text("blocks").notNull(),
  },
  (t) => [primaryKey({ columns: [t.bookId, t.idx] })],
);

/** Пісня з текстом. Локальна: тексти пісень захищені авторським правом і не покидають пристрій. */
export const song = sqliteTable("song", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  artist: text("artist").notNull().default(""),
  lang: text("lang").notNull().default("en"),
  /** Ключ аудіофайла у сховищі пристрою або `youtube:<id>`; null — лише текст. */
  audioRef: text("audio_ref"),
  durationMs: integer("duration_ms"),
  /** JSON Cue[]; без часу — start = end = 0. */
  lines: text("lines").notNull(),
  timed: integer("timed", { mode: "boolean" }).notNull().default(false),
  /** own / file / lrclib / groq — звідки текст. */
  source: text("source").notNull(),
  /** JSON розбору рядків (переклад, вислови) від Gemini. */
  analysis: text("analysis"),
  positionMs: integer("position_ms").notNull().default(0),
  addedAt: integer("added_at").notNull(),
  openedAt: integer("opened_at").notNull(),
});

/** Відповіді ШІ, щоб не питати двічі. Локальний кеш. */
export const aiCache = sqliteTable("ai_cache", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  createdAt: integer("created_at").notNull(),
});

/** Кеш котирувань і курсів на календарний день. Локальний, не синхронізується. */
export const finMarketCache = sqliteTable("fin_market_cache", {
  key: text("key").primaryKey(),
  payload: text("payload").notNull(),
  fetchedAt: integer("fetched_at").notNull(),
  source: text("source").notNull(),
});

/**
 * Використання застосунків на цьому пристрої (W8j, плагін `lifeos-usage`): сеанси на передньому
 * плані. Приватні дані — лише локально: немає службових колонок, поза `SYNCED_TABLES` і
 * `sync_outbox`. Android тримає події кілька днів, тож застосунок зберігає їх тут.
 */
export const wsAppSession = sqliteTable(
  "ws_app_session",
  {
    /** Назва пакета Android, напр. `com.google.android.youtube`. */
    pkg: text("pkg").notNull(),
    startMs: integer("start_ms").notNull(), // мс UTC
    endMs: integer("end_ms").notNull(),
    /** Назва застосунку на момент імпорту (його можуть видалити з телефона). */
    label: text("label").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.pkg, t.startMs] }),
    index("ws_app_session_start_idx").on(t.startMs),
    index("ws_app_session_end_idx").on(t.endMs),
  ],
);

/** Службові значення пристрою: device_id, останній HLC, курсор синхронізації. */
export const localMeta = sqliteTable("local_meta", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: integer("updated_at").notNull().default(sql`(unixepoch() * 1000)`),
});
