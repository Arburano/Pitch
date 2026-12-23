import type { ChatRequest, ChatTurn } from "@study/providers";
import { NetworkError, QuotaExceeded } from "@study/providers";
import { describe, expect, it } from "vitest";
import { demoReply, lastExchange, parseToolData } from "./demoAgent";

const req = (...turns: ChatTurn[]): ChatRequest => ({ system: "", turns, tools: [] });
const user = (text: string): ChatTurn => ({ role: "user", text });
const result = (name: string, data: unknown, status = "ok"): ChatTurn => ({
  role: "tool",
  results: [
    {
      callId: "c",
      name,
      output: {
        status,
        data: `<tool_data source="${name}">\n${JSON.stringify(data)}\n</tool_data>`,
      },
    },
  ],
});

describe("demo agent", () => {
  it("parses wrapped tool data and tolerates truncation", () => {
    expect(parseToolData('<tool_data source="x">\n{"a":1}\n</tool_data>')).toEqual({ a: 1 });
    expect(
      parseToolData('<tool_data source="x">\n{"a":1…[truncated 9 chars]\n</tool_data>'),
    ).toBeNull();
  });

  it("ignores events merged into the user turn", () => {
    const x = lastExchange([user("<event>Користувач відхилив</event>\n\nсплануй день")]);
    expect(x.text).toBe("сплануй день");
  });

  it("create tasks: lists projects, then proposes tasks in the named project", () => {
    const ask = user("Створи 3 задачі для чанків у Minecraft Rust");
    const first = demoReply(req(ask));
    expect(first.toolCalls.map((c) => c.name)).toEqual(["ws__project__list"]);
    const second = demoReply(
      req(
        ask,
        { role: "assistant", text: "", toolCalls: first.toolCalls },
        result("ws__project__list", [
          { id: "p1", name: "Minecraft Rust" },
          { id: "p2", name: "Ремонт" },
        ]),
      ),
    );
    expect(second.toolCalls).toHaveLength(3);
    expect(
      second.toolCalls.every((c) => c.name === "ws__task__add" && c.args.projectId === "p1"),
    ).toBe(true);
    const third = demoReply(
      req(
        ask,
        result("ws__task__add", null, "proposed"),
        result("ws__task__add", null, "proposed"),
      ),
    );
    expect(third.toolCalls).toHaveLength(0);
    expect(third.text).toContain("2 задачі");
  });

  it("plan, notes and review scenarios call one read tool and then answer", () => {
    expect(demoReply(req(user("Plan my day"))).toolCalls[0]?.name).toBe("ws__today");
    expect(demoReply(req(user("Що я записав про чанки?"))).toolCalls[0]).toMatchObject({
      name: "notes__search",
      args: { query: "чанк" },
    });
    expect(demoReply(req(user("Огляд за місяць"))).toolCalls[0]?.args).toEqual({ period: "month" });
    expect(demoReply(req(user("Огляд за тиждень"))).toolCalls[0]?.args).toEqual({ period: "week" });
    expect(demoReply(req(user("Огляд за день"))).toolCalls[0]?.args).toEqual({ period: "day" });
    const review = demoReply(
      req(
        user("review of the week"),
        result("ws__review__summary", {
          planned: 10,
          plannedDone: 7,
          focusMinutes: 90,
          streak: 3,
          focus: [{ name: "Minecraft Rust" }],
        }),
      ),
    );
    expect(review.text).toContain("Done 7 of 10");
    expect(review.text).toContain("1.5 h");
  });

  it("simulates quota and network errors", () => {
    const now = () => new Date("2026-12-14T10:00:00Z");
    expect(() => demoReply(req(user("покажи ліміт")), now)).toThrow(QuotaExceeded);
    expect(() => demoReply(req(user("offline please")), now)).toThrow(NetworkError);
  });

  it("explains itself otherwise", () => {
    expect(demoReply(req(user("привіт"))).text).toContain("демо-агент");
  });
});

describe("demo agent prompts", () => {
  it("the English plan prompt is a plan, not a task request", () => {
    const r = demoReply(
      req(
        user(
          "Plan my day: today's tasks, overdue ones and free slots. If something should move or be added, propose it.",
        ),
      ),
    );
    expect(r.toolCalls[0]?.name).toBe("ws__today");
  });

  it("move: reads the day plan, then asks with three options that move the next task", () => {
    const now = () => new Date("2026-12-21T15:42:00Z");
    const ask = user("я не встигну — посунь англійську");
    expect(demoReply(req(ask), now).toolCalls.map((c) => c.name)).toEqual(["ws__day__plan"]);
    const plan = {
      items: [
        { taskId: "past", title: "Минула", endAt: "2026-12-21T10:00:00Z" },
        { taskId: "t1", title: "Урок: Present Perfect", endAt: "2026-12-21T16:55:00Z" },
      ],
    };
    const second = demoReply(req(ask, result("ws__day__plan", plan)), now);
    expect(second.toolCalls.map((c) => c.name)).toEqual(["agent__ask"]);
    const args = second.toolCalls[0]?.args as {
      options: { id: string; action: { command: string; input: { taskId: string } } }[];
    };
    expect(args.options.map((o) => o.id)).toEqual(["later", "tomorrow", "skip"]);
    expect(args.options.every((o) => o.action.input.taskId === "t1")).toBe(true);
    expect(demoReply(req(user("Обрано: На завтра")), now).text).toMatch(/план оновлено/);
  });
});
