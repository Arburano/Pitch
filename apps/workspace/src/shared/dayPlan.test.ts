import type { DayBlock, PlanBlock, PlanItem, PlanOverflow } from "@study/workspace-module";
import { describe, expect, it } from "vitest";
import {
  blockTimeProblem,
  buildTimeline,
  dayBlocksOf,
  earlierSlots,
  editBlocks,
  focusMinutes,
  overflowQuestion,
  overlappingBlocks,
  pastRange,
  restorePlanInput,
} from "./dayPlan";

const TZ = "Europe/Kyiv";
// Пн 21 груд 2026, Київ UTC+2.
const at = (hhmm: string) => `2026-12-21T${hhmm}:00+02:00`;
const iso = (hhmm: string) => new Date(at(hhmm)).toISOString();

const block = (id: string, kind: PlanBlock["kind"], start: string, end: string): PlanBlock => ({
  id,
  kind,
  label: null,
  start,
  end,
  startAt: iso(start),
  endAt: iso(end),
  projectIds: [],
  nudge: kind === "focus",
  source: "template",
});

const item = (taskId: string, blockId: string | null, start: string, end: string): PlanItem => ({
  taskId,
  title: taskId,
  projectId: null,
  blockId,
  start,
  end,
  startAt: iso(start),
  endAt: iso(end),
  minutes: 30,
  pinned: blockId === null,
  status: "planned",
  score: 0,
  reasons: [],
  conflicts: [],
});

describe("buildTimeline", () => {
  const plan = {
    blocks: [
      block("work", "work", "09:00", "13:00"),
      block("commute", "commute", "17:30", "18:00"),
      block("focus", "focus", "18:00", "19:00"),
      block("gym", "gym", "19:00", "20:15"),
    ],
    items: [
      item("b", "focus", "18:30", "18:55"),
      item("a", "focus", "18:00", "18:25"),
      item("pinned", null, "21:00", "21:30"),
    ],
  };

  it("splits past, current and upcoming at now and groups items by block", () => {
    const tl = buildTimeline(plan, Date.parse(at("17:42")));
    expect(tl.past.map((r) => (r.kind === "block" ? r.block.id : r.item.taskId))).toEqual(["work"]);
    expect(tl.current?.kind === "block" && tl.current.block.id).toBe("commute");
    const up = tl.upcoming.map((r) => (r.kind === "block" ? r.block.id : r.item.taskId));
    expect(up).toEqual(["focus", "gym", "pinned"]);
    const focus = tl.upcoming[0];
    expect(focus?.kind === "block" && focus.items.map((i) => i.taskId)).toEqual(["a", "b"]);
    expect(pastRange(tl.past, TZ)).toBe("09:00–13:00");
  });

  it("has no current block between blocks", () => {
    const tl = buildTimeline(plan, Date.parse(at("15:00")));
    expect(tl.current).toBeNull();
    expect(tl.upcoming[0]?.kind === "block" && tl.upcoming[0].block.id).toBe("commute");
  });
});

describe("blocks", () => {
  const b = (id: string, start: string, end: string, extra: Partial<DayBlock> = {}): DayBlock => ({
    id,
    kind: "work",
    start,
    end,
    ...extra,
  });

  it("finds both blocks of an overlap, respecting days and sleep over midnight", () => {
    const blocks = [
      b("sleep", "23:30", "08:00", { kind: "sleep" }),
      b("morning", "07:30", "08:30"),
      b("gym", "18:45", "20:00", { days: [1, 3, 5] }),
      b("study", "18:45", "20:00", { days: [2, 4] }),
    ];
    expect([...overlappingBlocks(blocks, [1, 2, 3, 4, 5])].sort()).toEqual(["morning", "sleep"]);
    expect(overlappingBlocks(blocks.slice(2), [1, 2, 3, 4, 5]).size).toBe(0);
    // Правка одного дня: `days` не діє.
    expect(overlappingBlocks([b("a", "10:00", "11:00"), b("c", "10:30", "12:00")], []).size).toBe(
      2,
    );
  });

  it("rejects empty blocks and non-sleep blocks over midnight", () => {
    expect(blockTimeProblem({ kind: "work", start: "10:00", end: "10:00" })).toBe(true);
    expect(blockTimeProblem({ kind: "work", start: "23:00", end: "01:00" })).toBe(true);
    expect(blockTimeProblem({ kind: "sleep", start: "23:00", end: "07:00" })).toBe(false);
  });

  it("sums focus minutes of a weekday", () => {
    const blocks = [
      b("f1", "17:30", "18:30", { kind: "focus" }),
      b("f2", "20:45", "22:15", { kind: "focus", days: [1] }),
    ];
    expect(focusMinutes(blocks, 1)).toBe(150);
    expect(focusMinutes(blocks, 2)).toBe(60);
  });

  it("edits, adds and removes a block by id", () => {
    const blocks = [b("a", "09:00", "10:00"), b("c", "11:00", "12:00")];
    expect(editBlocks(blocks, b("a", "09:00", "09:30"), "save")[0]?.end).toBe("09:30");
    expect(editBlocks(blocks, b("n", "13:00", "14:00"), "save").map((x) => x.id)).toEqual([
      "a",
      "c",
      "n",
    ]);
    expect(editBlocks(blocks, b("a", "09:00", "10:00"), "delete").map((x) => x.id)).toEqual(["c"]);
  });

  it("turns plan blocks into day blocks without the Sport block", () => {
    const out = dayBlocksOf({
      blocks: [
        block("focus", "focus", "18:00", "19:00"),
        { ...block("s", "gym", "19:00", "20:00"), source: "sport" },
      ],
    });
    expect(out).toEqual([
      { id: "focus", kind: "focus", start: "18:00", end: "19:00", nudge: true },
    ]);
  });
});

describe("plan of a task", () => {
  it("restores the previous plan date and time", () => {
    expect(restorePlanInput({ id: "t", planDate: "2026-12-21", planTime: "18:00" })).toEqual({
      id: "t",
      planDate: "2026-12-21",
      planTime: "18:00",
    });
    expect(restorePlanInput({ id: "t", planDate: null, planTime: null })).toEqual({
      id: "t",
      planDate: null,
    });
  });

  it("offers round times between now and the task", () => {
    expect(earlierSlots(Date.parse(at("17:42")), TZ, "20:45")).toEqual(["18:00", "18:30", "19:00"]);
    expect(earlierSlots(Date.parse(at("20:10")), TZ, "20:45")).toEqual(["20:30"]);
  });
});

describe("overflowQuestion", () => {
  const o = (taskId: string, title: string, score: number): PlanOverflow => ({
    taskId,
    title,
    projectId: null,
    minutes: 60,
    reason: "no_capacity",
    score,
    reasons: [],
  });
  const text = {
    question: "Що перенести на завтра?",
    text: "Дві задачі не вміщаються.",
    threadTitle: "План дня",
    detail: (x: PlanOverflow) => `~${x.minutes} хв → завтра`,
    keep: "Нічого не переносити",
    keepDetail: "Лишити в плані",
  };

  it("makes one option with ws.day.move per task, a keep option and a stable id", async () => {
    const long = "Дуже довга назва задачі, яка не влазить у кнопку варіанта";
    const q = await overflowQuestion(
      "2026-12-21",
      [o("a", "Атлас", 50), o("b", long, 20)],
      "th",
      text,
    );
    const again = await overflowQuestion(
      "2026-12-21",
      [o("b", long, 20), o("a", "Атлас", 50)],
      "th",
      text,
    );
    expect(q.id).toBe(again.id);
    expect(q.multi).toBe(true);
    expect(q.defaultId).toBe("t2");
    const options = q.options as { id: string; label: string; action?: { input: unknown } }[];
    expect(options.map((x) => x.id)).toEqual(["t1", "t2", "keep"]);
    expect(options[1]?.label.length).toBeLessThanOrEqual(40);
    expect(options[0]?.action?.input).toEqual({ taskId: "a", to: "tomorrow" });
    expect(options[2]?.action).toBeUndefined();
  });

  it("keeps at most 6 options", async () => {
    const many = Array.from({ length: 9 }, (_, i) => o(`t${i}`, `Задача ${i}`, i));
    const q = await overflowQuestion("2026-12-21", many, "th", text);
    expect((q.options as unknown[]).length).toBe(6);
  });
});
