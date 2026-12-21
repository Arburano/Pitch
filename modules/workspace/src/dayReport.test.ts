import { Registry } from "@study/commands";
import { getMeta, openStore, pendingCount, schema, setMeta } from "@study/db";
import { createNodeExecutor } from "@study/db/node";
import { describe, expect, it } from "vitest";
import {
  type AgentDayReport,
  buildDayReport,
  type DayReport,
  type DayReportInput,
  hourSpans,
  type ReportTask,
  type ReviewSummary,
  type TaskView,
  type TimeEntry,
  type UsageDay,
  type UsageImportResult,
  type UsageSettingsView,
  type WorkspaceCtx,
  WorkspaceError,
  workspaceCommands,
  zonedToUtc,
} from "./index";

const TZ = "Europe/Kyiv";
const DATE = "2026-12-21"; // понеділок
const at = (time: string, date = DATE) => zonedToUtc(date, time, TZ);
const iso = (time: string, date = DATE) => new Date(at(time, date)).toISOString();
const YT = "com.google.android.youtube";
const DOCS = "com.google.android.apps.docs";
const app = (pkg: string, from: string, to: string, label = pkg) => ({
  pkg,
  label,
  startMs: at(from),
  endMs: at(to),
});

const task = (id: string, patch: Partial<ReportTask> = {}): ReportTask => ({
  id,
  title: `T-${id}`,
  projectId: null,
  status: "todo",
  dueLocalDate: null,
  planDate: null,
  planTime: null,
  estimateMin: null,
  completedAt: null,
  ...patch,
});
const entry = (id: string, from: string, to: string | null, patch: Partial<TimeEntry> = {}) =>
  ({
    id,
    taskId: null,
    projectId: null,
    kind: "stopwatch",
    plannedMinutes: null,
    startedAt: iso(from),
    endedAt: to === null ? null : iso(to),
    pausedMs: 0,
    pausedAt: null,
    note: null,
    source: "user",
    createdAt: 0,
    updatedAt: 0,
    rev: "",
    deviceId: "d",
    isDeleted: false,
    ...patch,
  }) satisfies TimeEntry;
const block = (kind: "sleep" | "work" | "focus" | "meal", from: number, to: number) => ({
  kind,
  startAt: new Date(from).toISOString(),
  endAt: new Date(to).toISOString(),
});
const build = (patch: Partial<DayReportInput> = {}): DayReport =>
  buildDayReport({
    date: DATE,
    timeZone: TZ,
    nowMs: at("00:00", "2026-12-23"),
    entries: [],
    tasks: [],
    planItems: [],
    blocks: [],
    usage: { state: "full", sessions: [] },
    ...patch,
  });
const row = (r: DayReport, hour: string) => {
  const h = r.hours.find((x) => x.hour === hour);
  if (!h) throw new Error(`no hour ${hour}`);
  return h;
};

describe("buildDayReport", () => {
  it("puts timer, apps, done tasks and plan on one timeline and into hours", () => {
    const r = build({
      tasks: [task("a", { status: "done", completedAt: at("10:20"), projectId: "p" }), task("b")],
      projects: [{ id: "p", name: "Проєкт" }],
      entries: [entry("e1", "09:30", "10:15", { taskId: "a", projectId: "p" })],
      planItems: [
        { taskId: "a", startAt: iso("09:30"), endAt: iso("10:00") },
        { taskId: "b", startAt: iso("11:00"), endAt: iso("11:30") },
      ],
      usage: { state: "full", sessions: [app(YT, "10:30", "11:10", "YouTube")] },
    });
    expect(r.timeline.map((t) => [t.kind, t.startAt, t.endAt])).toEqual([
      ["plan", iso("09:30"), iso("10:00")],
      ["timer", iso("09:30"), iso("10:15")],
      ["done", iso("10:20"), iso("10:20")],
      ["app", iso("10:30"), iso("11:10")],
      ["plan", iso("11:00"), iso("11:30")],
    ]);
    expect(r.timeline[1]).toMatchObject({ title: "T-a", projectName: "Проєкт", minutes: 45 });
    expect(r.hours).toHaveLength(24);
    expect(row(r, "09:00")).toMatchObject({
      focusMinutes: 30,
      appMinutes: 0,
      planned: [{ taskId: "a", status: "done" }],
    });
    expect(row(r, "10:00")).toMatchObject({
      focusMinutes: 15,
      appMinutes: 30,
      distractingMinutes: 30,
      focus: [{ taskId: "a", title: "T-a", minutes: 15 }],
      apps: [{ label: "YouTube", minutes: 30 }],
      done: [{ taskId: "a", at: iso("10:20") }],
    });
    expect(row(r, "11:00")).toMatchObject({
      appMinutes: 10,
      planned: [{ taskId: "b", status: "missed" }],
    });
    expect(r.totals).toMatchObject({
      focusMinutes: 45,
      appMinutes: 40,
      planned: 2,
      plannedDone: 1,
      done: 1,
    });
  });

  it("gaps are gaps: an empty day has rows but no activity", () => {
    const r = build();
    expect(r.timeline).toEqual([]);
    expect(
      r.hours.every((h) => !h.focusMinutes && !h.appMinutes && !h.focus.length && !h.apps.length),
    ).toBe(true);
    expect(r.totals).toMatchObject({ focusMinutes: 0, appMinutes: 0, untrackedMinutes: 1440 });
  });

  it("says «not collected» with null, not with zero", () => {
    const r = build({ usage: { state: "none", sessions: [] } });
    expect(r.usage).toBe("none");
    expect(r.totals).toMatchObject({
      appMinutes: null,
      distractingMinutes: null,
      distractingInBlocksMinutes: null,
      switches: null,
      topApps: [],
    });
  });

  it("untracked = elapsed − sleep − (timer ∪ apps); overlaps are counted once", () => {
    const r = build({
      nowMs: at("12:00"),
      blocks: [
        block("sleep", at("23:30", "2026-12-20"), at("08:00")),
        block("sleep", at("23:30"), at("08:00", "2026-12-22")),
      ],
      entries: [entry("e", "09:00", "10:00")],
      usage: { state: "full", sessions: [app(YT, "09:30", "10:30"), app(DOCS, "07:00", "07:30")] },
    });
    // 08:00–12:00 = 240 хв; відстежено 09:00–10:30; до підйому не рахується.
    expect(r.totals).toMatchObject({ awakeMinutes: 240, untrackedMinutes: 150, appMinutes: 90 });
  });

  it("counts distracting minutes only inside work / focus blocks, overlapping blocks once", () => {
    const r = build({
      blocks: [
        block("work", at("09:00"), at("10:00")),
        block("focus", at("09:30"), at("10:30")),
        block("meal", at("13:00"), at("14:00")),
      ],
      usage: {
        state: "full",
        sessions: [
          app(YT, "08:50", "09:10"),
          app(YT, "09:40", "09:50"),
          app(DOCS, "09:50", "10:20"),
          app(YT, "13:00", "13:30"),
          app("org.game", "10:20", "10:40"),
        ],
        overrides: { "org.game": "distracting" },
      },
    });
    expect(r.totals.distractingInBlocksMinutes).toBe(10 + 10 + 10);
    expect(r.totals.distractingMinutes).toBe(20 + 10 + 30 + 20);
    expect(r.totals.topApps.map((a) => a.pkg)).toEqual([YT, DOCS, "org.game"]);
  });

  it("clips activity to the day and to now; a running timer lasts until now", () => {
    const r = build({
      nowMs: at("10:00"),
      entries: [
        entry("night", "00:00", "01:00", { startedAt: iso("23:00", "2026-12-20") }),
        entry("run", "09:30", null),
      ],
      usage: { state: "full", sessions: [app(YT, "09:50", "11:00")] },
    });
    expect(r.timeline.map((t) => [t.kind, t.startAt, t.endAt])).toEqual([
      ["timer", iso("00:00"), iso("01:00")],
      ["timer", iso("09:30"), iso("10:00")],
      ["app", iso("09:50"), iso("10:00")],
    ]);
    expect(r.timeline[1]).toMatchObject({ running: true, minutes: 30 });
    expect(r.totals).toMatchObject({ focusMinutes: 90, appMinutes: 10 });
  });

  it("pauses are not focus", () => {
    const r = build({ entries: [entry("e", "09:00", "11:00", { pausedMs: 60 * 60_000 })] });
    expect(r.totals.focusMinutes).toBe(60);
    expect(row(r, "09:00").focusMinutes + row(r, "10:00").focusMinutes).toBe(60);
  });

  it("plan: tasks of the day by fields, moved / skipped / cancelled ones left out", () => {
    const snap = (id: string) => ({ taskId: id, startAt: iso("15:00"), endAt: iso("15:30") });
    const r = build({
      nowMs: at("15:10"),
      tasks: [
        // Виконана з точним часом: у знімку її вже немає, але в плані дня вона була.
        task("pinned", {
          status: "done",
          completedAt: at("09:40"),
          planDate: DATE,
          planTime: "09:00",
          estimateMin: 45,
        }),
        task("due", { status: "done", completedAt: at("12:00"), dueLocalDate: DATE }),
        task("extra", { status: "done", completedAt: at("13:00") }),
        task("before", {
          status: "done",
          completedAt: at("12:00", "2026-12-20"),
          dueLocalDate: DATE,
        }),
        task("moved", { planDate: "2026-12-22", dueLocalDate: DATE }),
        task("skip", { dueLocalDate: DATE }),
        task("off", { status: "cancelled" }),
        task("open"),
      ],
      planItems: ["moved", "skip", "off", "deleted", "open"].map(snap),
      skip: ["skip"],
    });
    expect(
      r.timeline.flatMap((t) => (t.kind === "plan" ? [[t.taskId, t.startAt, t.status]] : [])),
    ).toEqual([
      ["pinned", iso("09:00"), "done"],
      ["open", iso("15:00"), "upcoming"],
    ]);
    expect(r.totals).toMatchObject({ planned: 3, plannedDone: 2, done: 3 });
  });

  it("a task done on a later day was missed on this one; parts count as one task", () => {
    const late = task("late", { status: "done", completedAt: at("09:00", "2026-12-22") });
    const r = build({
      tasks: [late],
      planItems: [
        { taskId: "late", startAt: iso("10:00"), endAt: iso("10:30"), part: { n: 1, of: 2 } },
        { taskId: "late", startAt: iso("12:00"), endAt: iso("12:30"), part: { n: 2, of: 2 } },
      ],
    });
    expect(r.timeline).toMatchObject([
      { status: "missed", part: { n: 1, of: 2 } },
      { status: "missed", part: { n: 2, of: 2 } },
    ]);
    expect(r.totals).toMatchObject({ planned: 1, plannedDone: 0, done: 0 });
  });

  it("DST: 23 rows without 03:00 in spring, 25 rows with 03:00 twice in autumn", () => {
    const spring = hourSpans("2026-03-29", TZ).map((h) => h.hour);
    expect(spring).toHaveLength(23);
    expect(spring).not.toContain("03:00");
    const autumn = hourSpans("2026-10-25", TZ);
    expect(autumn).toHaveLength(25);
    expect(autumn.filter((h) => h.hour === "03:00")).toHaveLength(2);

    // Два різні сеанси о «03:15» за місцевим годинником — у різних рядках.
    const [first, second] = autumn.filter((h) => h.hour === "03:00");
    const r = build({
      date: "2026-10-25",
      usage: {
        state: "full",
        sessions: [first, second].map((h, i) => ({
          pkg: `a${i}`,
          label: `a${i}`,
          startMs: (h?.startMs ?? 0) + 15 * 60_000,
          endMs: (h?.startMs ?? 0) + 25 * 60_000,
        })),
      },
    });
    const rows = r.hours.filter((h) => h.hour === "03:00");
    expect(rows.map((h) => h.apps.map((a) => a.pkg))).toEqual([["a0"], ["a1"]]);
    expect(r.totals.untrackedMinutes).toBe(25 * 60 - 20);
  });
});

async function harness(now = iso("22:00")) {
  let nowMs = Date.parse(now);
  const store = await openStore(createNodeExecutor(), { deviceKind: "android", now: () => nowMs });
  const ctx: WorkspaceCtx = { store, now: () => new Date(nowMs), timeZone: TZ };
  const registry = new Registry(workspaceCommands);
  const call = async <T>(id: string, input: unknown, caller: "user" | "agent"): Promise<T> => {
    const r = await registry.invoke(id, input, ctx, { caller });
    if (r.status !== "done") throw new Error("not done");
    return r.output as T;
  };
  return {
    store,
    ctx,
    registry,
    run: <T>(id: string, input: unknown = {}) => call<T>(id, input, "user"),
    agent: <T>(id: string, input: unknown = {}) => call<T>(id, input, "agent"),
    setNow: (time: string, date = DATE) => {
      nowMs = at(time, date);
    },
  };
}
type H = Awaited<ReturnType<typeof harness>>;
const DAY = { fromMs: at("00:00"), toMs: at("22:00") };
const importDay = (h: H) =>
  h.run<UsageImportResult>("ws.usage.import", {
    ...DAY,
    sessions: [app(YT, "10:00", "10:30", "YouTube"), app("org.bank", "11:00", "11:10", "Банк")],
  });
const forbidden = async (p: Promise<unknown>) => {
  const e = await p.catch((x: unknown) => x);
  expect(e).toBeInstanceOf(WorkspaceError);
  expect((e as WorkspaceError).code).toBe("forbidden");
};

describe("ws.usage.*", () => {
  it("imports idempotently, reports a day, never touches sync_outbox", async () => {
    const h = await harness();
    expect(await importDay(h)).toEqual({ saved: 2, skipped: 0, pruned: 0 });
    expect(await importDay(h)).toEqual({ saved: 0, skipped: 0, pruned: 0 });
    const d = await h.run<UsageDay>("ws.usage.day");
    expect(d).toMatchObject({
      date: DATE,
      state: "full",
      minutes: 40,
      byCategory: { work: 0, neutral: 10, distracting: 30 },
      switches: 0,
    });
    expect(d.apps.map((a) => [a.label, a.minutes])).toEqual([
      ["YouTube", 30],
      ["Банк", 10],
    ]);
    await h.run("ws.usage.category.set", { pkg: YT, category: "work" });
    await h.run("ws.usage.settings.set", { showToAgent: true });
    expect(await pendingCount(h.store)).toBe(0);
    // Жодних слідів у синхронізованих налаштуваннях.
    expect(await h.store.db.select().from(schema.wsSetting).all()).toEqual([]);
  });

  it("skips broken, future and expired sessions; prunes old ones", async () => {
    const h = await harness();
    const r = await h.run<UsageImportResult>("ws.usage.import", {
      sessions: [
        app(YT, "10:30", "10:00"),
        app(YT, "23:00", "23:30"),
        { pkg: "old", startMs: 0, endMs: 5000 },
        app("open", "21:50", "23:00"),
      ],
    });
    expect(r).toEqual({ saved: 1, skipped: 3, pruned: 0 });
    // Без назви — пакет; майбутнє обрізано (хвилина запасу на годинник).
    const d = await h.run<UsageDay>("ws.usage.day");
    expect(d.state).toBe("partial");
    expect(d.sessions).toMatchObject([{ label: "open", endMs: at("22:01") }]);

    h.setNow("22:00", "2027-01-05");
    await h.run("ws.usage.settings.set", { retentionDays: 7 });
    expect(await h.run("ws.usage.import", { sessions: [] })).toMatchObject({ pruned: 1 });
  });

  it("category override and back to the default", async () => {
    const h = await harness();
    expect(await h.run("ws.usage.category.set", { pkg: YT, category: "work" })).toEqual({
      pkg: YT,
      category: "work",
      custom: true,
    });
    await importDay(h);
    expect((await h.run<UsageDay>("ws.usage.day")).byCategory.work).toBe(30);
    expect(await h.run("ws.usage.category.set", { pkg: YT, category: null })).toEqual({
      pkg: YT,
      category: "distracting",
      custom: false,
    });
    expect((await h.run<UsageSettingsView>("ws.usage.settings.get")).categories).toEqual({});
  });

  it("settings: agent access is off by default and when the stored value is broken", async () => {
    const h = await harness();
    expect(await h.run("ws.usage.settings.get")).toEqual({
      showToAgent: false,
      retentionDays: 90,
      categories: {},
      importedToMs: null,
    });
    await h.run("ws.usage.settings.set", { showToAgent: true });
    await importDay(h);
    expect(await h.run("ws.usage.settings.set", { retentionDays: 30 })).toMatchObject({
      showToAgent: true,
      retentionDays: 30,
      importedToMs: DAY.toMs,
    });
    for (const broken of ["{", '{"showToAgent":"yes"}', "null"]) {
      await setMeta(h.store.db, "ws.usage.settings", broken);
      expect(await h.run("ws.usage.settings.get")).toMatchObject({ showToAgent: false });
    }
  });
});

describe("ws.day.report", () => {
  const seed = async (h: H) => {
    h.setNow("09:00");
    const t = await h.run<TaskView>("ws.task.add", { title: "Чанки", dueDate: DATE });
    await h.run("ws.day.plan");
    await h.run("ws.timer.start", { taskId: t.id, kind: "stopwatch" });
    h.setNow("09:40");
    await h.run("ws.timer.stop");
    await h.run("ws.task.complete", { id: t.id });
    h.setNow("22:00");
    await importDay(h);
    return t;
  };

  it("merges real rows; focus equals ws.review.summary; reading writes nothing", async () => {
    const h = await harness();
    await seed(h);
    const before = await pendingCount(h.store);
    const r = await h.run<DayReport>("ws.day.report", { date: DATE });
    expect(await pendingCount(h.store)).toBe(before);
    expect(r.usage).toBe("full");
    expect(r.totals).toMatchObject({
      focusMinutes: 40,
      appMinutes: 40,
      // Типовий блок «Робота» 09:00–13:00.
      distractingInBlocksMinutes: 30,
      planned: 1,
      plannedDone: 1,
      done: 1,
      // 08:00–22:00 без 40 хв таймера й 40 хв застосунків; сон — із типових «Будні».
      awakeMinutes: 14 * 60,
      untrackedMinutes: 14 * 60 - 80,
    });
    // План зі знімка `ws.day.plan` о 09:00, хоча задачу вже виконано.
    expect(r.timeline.map((t) => t.kind)).toEqual(["plan", "timer", "done", "app", "app"]);
    expect(r.timeline[0]).toMatchObject({ title: "Чанки", status: "done" });
    const review = await h.run<ReviewSummary>("ws.review.summary", { period: "day", date: DATE });
    expect(r.totals.focusMinutes).toBe(review.focusMinutes);
  });

  it("works without templates, plan or usage and creates nothing", async () => {
    const h = await harness();
    const r = await h.run<DayReport>("ws.day.report");
    expect(r).toMatchObject({ date: DATE, usage: "none", timeline: [] });
    expect(await h.store.db.select().from(schema.wsDayTemplate).all()).toEqual([]);
    expect(await pendingCount(h.store)).toBe(0);
  });

  it("survives a broken plan snapshot", async () => {
    const h = await harness();
    await seed(h);
    for (const itemsJson of ["{", "null", '{"items":[null,{"startAt":"x"}],"blocks":5}']) {
      await h.store.db.update(schema.wsDayPlan).set({ itemsJson });
      expect((await h.run<DayReport>("ws.day.report")).totals.done).toBe(1);
    }
  });
});

describe("privacy: the agent", () => {
  it("cannot run any ws.usage.* command, even confirmed", async () => {
    const h = await harness();
    await importDay(h);
    const calls: [string, unknown][] = [
      ["ws.usage.import", { sessions: [] }],
      ["ws.usage.day", {}],
      ["ws.usage.category.set", { pkg: YT, category: "work" }],
      ["ws.usage.settings.get", {}],
      ["ws.usage.settings.set", { showToAgent: true }],
    ];
    const ids = workspaceCommands.map((c) => c.id).filter((id) => id.startsWith("ws.usage."));
    expect(calls.map(([id]) => id).sort()).toEqual([...ids].sort());
    for (const [id, input] of calls) {
      // Підтверджена дія агента через реєстр і контекст із `caller: "agent"` без реєстру.
      await forbidden(h.registry.invoke(id, input, h.ctx, { caller: "agent", confirmed: true }));
      await forbidden(
        h.registry.invoke(id, input, { ...h.ctx, caller: "agent" }, { caller: "user" }),
      );
    }
    expect(await getMeta(h.store.db, "ws.usage.settings")).toBeNull();
  });

  it("cannot turn the access on through a proposal the owner applies", async () => {
    const h = await harness();
    const r = await h.registry.invoke("ws.usage.settings.set", { showToAgent: true }, h.ctx, {
      caller: "agent",
    });
    if (r.status !== "proposed") throw new Error("expected a proposal");
    await forbidden(h.registry.apply(r.proposal.id, h.ctx));
    expect(await h.run("ws.usage.settings.get")).toMatchObject({ showToAgent: false });
  });

  const seed = async (h: H) => {
    const t = await h.run<TaskView>("ws.task.add", { title: "Чанки", dueDate: DATE });
    await h.run("ws.task.complete", { id: t.id });
    await importDay(h);
  };

  it("gets a report without any trace of apps by default", async () => {
    const h = await harness();
    await seed(h);
    const r = await h.agent<AgentDayReport>("ws.day.report", { date: DATE });
    expect(r).toEqual({
      date: DATE,
      timeZone: TZ,
      totals: { focusMinutes: 0, planned: 1, plannedDone: 1, done: 1 },
      hours: [{ hour: "22:00", focus: [], done: ["Чанки"], planned: [] }],
    });
    // Те саме без даних про застосунки: з відповіді не видно навіть, що вони є.
    const clean = await harness();
    const t = await clean.run<TaskView>("ws.task.add", { title: "Чанки", dueDate: DATE });
    await clean.run("ws.task.complete", { id: t.id });
    expect(await clean.agent("ws.day.report", { date: DATE })).toEqual(r);
  });

  it("with the setting on gets only app names and minutes of the day", async () => {
    const h = await harness();
    await seed(h);
    const off = await h.agent<AgentDayReport>("ws.day.report");
    await h.run("ws.usage.settings.set", { showToAgent: true });
    const on = await h.agent<AgentDayReport>("ws.day.report");
    expect(on).toEqual({
      ...off,
      appUsage: [
        { name: "YouTube", minutes: 30 },
        { name: "Банк", minutes: 10 },
      ],
    });
    expect(JSON.stringify(on)).not.toMatch(/com\.google|org\.bank|distract|10:00/);
    // Дня без зібраних даних немає взагалі, а не «0 хв».
    expect(await h.agent("ws.day.report", { date: "2026-12-10" })).not.toHaveProperty("appUsage");
    await h.run("ws.usage.settings.set", { showToAgent: false });
    expect(await h.agent("ws.day.report")).toEqual(off);
  });

  it("the review and the plan never mention apps", async () => {
    const h = await harness();
    await seed(h);
    await h.run("ws.usage.settings.set", { showToAgent: true });
    for (const id of ["ws.review.summary", "ws.day.plan", "ws.today"]) {
      expect(JSON.stringify(await h.agent(id))).not.toMatch(/YouTube|youtube|Банк/);
    }
  });
});
