import { describe, expect, it } from "vitest";
import {
  APPLIED_KEY,
  type ApplyDeps,
  appliedStore,
  applyAction,
  lineId,
  type NotifyAction,
  parseQueueLine,
  planQueue,
  remember,
  SHADE_TIMER,
  TIMER_IDS_KEY,
  timerIdStore,
} from "./notifyQueue";

const line = (id: string, kind: string, payload: unknown, at = 1_000) =>
  JSON.stringify({ id, kind, payload, at });

describe("parseQueueLine", () => {
  it("reads every kind Kotlin writes", () => {
    expect(parseQueueLine(line("a", "timer.pause", { entryId: "e1" }))).toEqual({
      id: "a",
      at: 1000,
      kind: "timer.pause",
      entryId: "e1",
    });
    expect(parseQueueLine(line("b", "task.complete", { taskId: "t1" }))).toMatchObject({
      kind: "task.complete",
      taskId: "t1",
    });
    expect(
      parseQueueLine(line("c", "agent.reply", { threadId: "th", text: "  so?  " })),
    ).toMatchObject({ kind: "agent.reply", threadId: "th", text: "so?" });
    expect(parseQueueLine(line("d", "quick.task", { text: "buy milk tomorrow" }))).toMatchObject({
      kind: "quick.task",
      text: "buy milk tomorrow",
    });
    expect(parseQueueLine(line("e", "open", { target: "task", id: "t1" }))).toMatchObject({
      kind: "open",
      open: { target: "task", id: "t1" },
    });
    expect(parseQueueLine(line("f", "open", { target: "today" }))).toMatchObject({
      open: { target: "today" },
    });
    expect(
      parseQueueLine(line("h", "open", { target: "evening", id: "2026-12-21" })),
    ).toMatchObject({ open: { target: "evening", id: "2026-12-21" } });
    expect(parseQueueLine(line("g", "open", { target: "plan" }))).toMatchObject({
      open: { target: "plan" },
    });
    expect(parseQueueLine(line("h", "task.start", { taskId: "t1", minutes: 25 }))).toEqual({
      id: "h",
      at: 1000,
      kind: "task.start",
      taskId: "t1",
      minutes: 25,
    });
    expect(parseQueueLine(line("i", "plan.accept", { date: "2026-12-21" }))).toMatchObject({
      kind: "plan.accept",
      date: "2026-12-21",
    });
  });

  it("rejects broken, unknown and incomplete lines", () => {
    expect(parseQueueLine("not json")).toBeNull();
    expect(parseQueueLine("[]")).toBeNull();
    expect(parseQueueLine(line("a", "rm -rf", {}))).toBeNull();
    expect(parseQueueLine(line("a", "timer.stop", {}))).toBeNull();
    expect(parseQueueLine(line("a", "task.start", { taskId: "t" }))).toBeNull();
    expect(parseQueueLine(line("a", "plan.accept", { date: "tomorrow" }))).toBeNull();
    expect(parseQueueLine(line("a", "quick.note", { text: "   " }))).toBeNull();
    expect(parseQueueLine(line("a", "open", { target: "task" }))).toBeNull();
    expect(parseQueueLine(line("a", "open", { target: "evening", id: "завтра" }))).toBeNull();
    expect(
      parseQueueLine(JSON.stringify({ id: "a", kind: "timer.stop", payload: { entryId: "e" } })),
    ).toBeNull();
    expect(parseQueueLine(line("", "timer.stop", { entryId: "e" }))).toBeNull();
  });

  it("finds the id of an unparseable line so it can be acknowledged", () => {
    expect(lineId(line("x", "weird", {}))).toBe("x");
    expect(lineId("{")).toBeNull();
  });
});

describe("planQueue", () => {
  it("skips applied ids and drops broken lines, keeping order", () => {
    const lines = [
      line("1", "task.complete", { taskId: "t" }),
      line("2", "bogus", {}),
      line("3", "quick.note", { text: "hi" }),
      "garbage",
    ];
    const plan = planQueue(lines, new Set(["1"]));
    expect(plan.todo.map((a) => a.id)).toEqual(["3"]);
    expect(plan.drop).toEqual(["1", "2"]);
  });
});

describe("applied ids", () => {
  it("keeps the newest ids up to the cap", () => {
    let ids: string[] = [];
    for (let i = 0; i < 5; i++) ids = remember(ids, `id${i}`, 3);
    expect(ids).toEqual(["id2", "id3", "id4"]);
    expect(remember(ids, "id3", 3)).toEqual(["id2", "id4", "id3"]);
  });

  it("persists in storage and survives a broken value", () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
    };
    const a = appliedStore(storage);
    a.add("x");
    expect(appliedStore(storage).has("x")).toBe(true);
    map.set(APPLIED_KEY, "{oops");
    expect(appliedStore(storage).all().size).toBe(0);
  });
});

describe("timer ids", () => {
  it("survive a restart and a broken value", () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
    };
    timerIdStore(storage).set("shade:a", "e1");
    expect(timerIdStore(storage).get("shade:a")).toBe("e1");
    map.set(TIMER_IDS_KEY, "{oops");
    expect(timerIdStore(storage).get("shade:a")).toBeNull();
  });
});

function fakeDeps(timerId: string | null = "e1") {
  const calls: unknown[][] = [];
  const deps: ApplyDeps = {
    mutateAt: async (at, id, input) => void calls.push(["mutateAt", at, id, input]),
    mutate: async (id, input) => void calls.push(["mutate", id, input]),
    currentTimerId: async () => timerId,
    startTask: async (at, taskId, minutes) => {
      calls.push(["start", at, taskId, minutes]);
      return taskId === "closed" ? null : timerId;
    },
    timerIds: timerIdStore(null),
    sendAgent: async (threadId, text) => void calls.push(["send", threadId, text]),
    answer: async (at, input) => void calls.push(["answer", at, input]),
    noteInput: (text) => ({ folder: "Вхідні", title: "T", body: text }),
    open: (target) => void calls.push(["open", target]),
  };
  return { deps, calls };
}

const act = (a: Record<string, unknown>) => ({ id: "q", at: 5_000, ...a }) as NotifyAction;

describe("applyAction", () => {
  it("applies timer actions with the time of the tap, only to the same entry", async () => {
    const { deps, calls } = fakeDeps("e1");
    expect(await applyAction(act({ kind: "timer.pause", entryId: "e1" }), deps)).toBe("applied");
    expect(calls).toEqual([["mutateAt", 5000, "ws.timer.pause", {}]]);
    expect(await applyAction(act({ kind: "timer.stop", entryId: "other" }), deps)).toBe("skipped");
    expect(calls).toHaveLength(1);
  });

  it("starts the timer once and lets «Pause» from the same shade reach it", async () => {
    const { deps, calls } = fakeDeps("real");
    const start = act({ id: "s1", kind: "task.start", taskId: "t1", minutes: 25 });
    expect(await applyAction(start, deps)).toBe("applied");
    const pause = act({ kind: "timer.pause", entryId: `${SHADE_TIMER}s1` });
    expect(await applyAction(pause, deps)).toBe("applied");
    const stranger = act({ kind: "timer.stop", entryId: `${SHADE_TIMER}other` });
    expect(await applyAction(stranger, deps)).toBe("skipped");
    expect(calls).toEqual([
      ["start", 5000, "t1", 25],
      ["mutateAt", 5000, "ws.timer.pause", {}],
    ]);
  });

  it("skips «Start» on a task closed elsewhere", async () => {
    const { deps } = fakeDeps();
    const a = act({ kind: "task.start", taskId: "closed", minutes: 25 });
    expect(await applyAction(a, deps)).toBe("skipped");
    expect(deps.timerIds.get(`${SHADE_TIMER}q`)).toBeNull();
  });

  it("maps the rest onto user commands", async () => {
    const { deps, calls } = fakeDeps();
    await applyAction(act({ kind: "task.complete", taskId: "t1" }), deps);
    await applyAction(act({ kind: "plan.accept", date: "2026-12-21" }), deps);
    await applyAction(act({ kind: "quick.note", text: "idea" }), deps);
    await applyAction(act({ kind: "quick.task", text: "call mom tomorrow" }), deps);
    await applyAction(act({ kind: "quick.agent", text: "plan my day" }), deps);
    await applyAction(act({ kind: "agent.reply", threadId: "th", text: "yes" }), deps);
    await applyAction(act({ kind: "open", open: { target: "agent", id: "th" } }), deps);
    expect(calls).toEqual([
      ["mutateAt", 5000, "ws.task.complete", { id: "t1" }],
      ["mutateAt", 5000, "ws.day.accept", { date: "2026-12-21" }],
      ["mutate", "notes.create", { folder: "Вхідні", title: "T", body: "idea" }],
      ["mutate", "ws.task.quick", { text: "call mom tomorrow" }],
      ["send", null, "plan my day"],
      ["send", "th", "yes"],
      ["open", { target: "agent", id: "th" }],
    ]);
  });
});

describe("«What I'm doing» and answers from the shade", () => {
  const line = (kind: string, payload: unknown) =>
    parseQueueLine(JSON.stringify({ id: "q", at: 5, kind, payload }));
  const apply = async (kind: string, payload: unknown) => {
    const { deps, calls } = fakeDeps();
    const a = line(kind, payload);
    if (!a) throw new Error("not parsed");
    await applyAction(a, deps);
    return calls;
  };

  it("applies with the time of the tap", async () => {
    expect(
      await apply("checkin.add", { kind: "working", minutes: 60, text: "x".repeat(300) }),
    ).toEqual([
      [
        "mutateAt",
        5,
        "ws.checkin.add",
        { kind: "working", minutes: 60, text: "x".repeat(200), source: "notification" },
      ],
    ]);
    expect(await apply("checkin.clear", {})).toEqual([
      ["mutateAt", 5, "ws.checkin.clear", { source: "notification" }],
    ]);
    expect(await apply("ask.answer", { questionId: "a", optionId: "yes" })).toEqual([
      ["answer", 5, { questionId: "a", optionIds: ["yes"] }],
    ]);
    expect(await apply("ask.answer", { questionId: "a", text: " later " })).toEqual([
      ["answer", 5, { questionId: "a", optionIds: [], other: "later" }],
    ]);
  });

  it("drops what cannot be a command", () => {
    expect(line("checkin.add", { kind: "sleep", minutes: 30 })).toBeNull();
    expect(line("checkin.add", { kind: "rest", minutes: 0 })).toBeNull();
    expect(line("checkin.add", { kind: "rest", minutes: 100_000 })).toBeNull();
    expect(line("ask.answer", { questionId: "a" })).toBeNull();
    expect(line("ask.answer", { optionId: "a" })).toBeNull();
  });
});
