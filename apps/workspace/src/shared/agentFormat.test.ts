import type { Message } from "@study/agent-module";
import { describe, expect, it } from "vitest";
import {
  clockOf,
  describeProposal,
  errorOf,
  groupKind,
  isEditable,
  nearBottom,
  noteTitleFrom,
  proposalsOf,
  threadTitleFrom,
  wikiIndex,
} from "./agentFormat";

const msg = (over: Partial<Message>): Message =>
  ({ role: "assistant", text: "", trace: [], proposalIds: [], ...over }) as Message;

describe("agent format", () => {
  it("titles a thread from the first line", () => {
    expect(threadTitleFrom("  Сплануй день\nдругий рядок", "Нова")).toBe("Сплануй день");
    expect(threadTitleFrom("   ", "Нова")).toBe("Нова");
    expect(threadTitleFrom("x".repeat(80), "Нова")).toHaveLength(60);
  });

  it("titles a note without markdown and file-name characters", () => {
    expect(noteTitleFrom("## План: [[Формат чанків|чанки]] / *шум*", "Вхідні")).toBe(
      "План чанки шум",
    );
    expect(noteTitleFrom("\n\n- купити ламінат?\nще", "Вхідні")).toBe("купити ламінат");
    expect(noteTitleFrom("###", "Вхідні")).toBe("Вхідні");
  });

  it("describes task, note and other proposals", () => {
    const names = new Map([["p1", "Minecraft Rust"]]);
    expect(
      describeProposal(
        {
          command: "ws.task.add",
          summary: "s",
          input: {
            title: "Чанки",
            projectId: "p1",
            dueDate: "2026-12-15",
            dueTime: "20:00",
            priority: 2,
          },
        },
        names,
        "Вхідні",
      ),
    ).toEqual({
      kind: "task",
      title: "Чанки",
      details: ["Minecraft Rust", "2026-12-15", "20:00", "P2"],
    });
    expect(
      describeProposal(
        { command: "ws.task.add", summary: "s", input: { title: "A" } },
        names,
        "Вхідні",
      ).details,
    ).toEqual(["Вхідні"]);
    expect(
      describeProposal(
        { command: "notes.create", summary: "s", input: { title: "Ідея", folder: "Вхідні" } },
        names,
        "Вхідні",
      ),
    ).toEqual({ kind: "note", title: "Ідея", details: ["Вхідні"] });
    expect(
      describeProposal({ command: "ws.timer.start", summary: "Start", input: {} }, names, ""),
    ).toEqual({ kind: "change", title: "Start", details: [] });
  });

  it("groups proposal kinds and finds editable ones", () => {
    expect(groupKind([{ command: "ws.task.add" }, { command: "ws.task.update" }])).toBe("task");
    expect(groupKind([{ command: "ws.task.add" }, { command: "notes.create" }])).toBe("change");
    expect(isEditable({ command: "notes.create" })).toBe(true);
    expect(isEditable({ command: "ws.task.delete" })).toBe(false);
  });

  it("orders a reply's proposals by proposalIds and skips unknown ids", () => {
    const all = [{ id: "a" }, { id: "b" }] as never[];
    expect(
      proposalsOf({ proposalIds: ["b", "x", "a"] }, all).map((p: { id: string }) => p.id),
    ).toEqual(["b", "a"]);
  });

  it("detects error replies", () => {
    const e = {
      kind: "error",
      code: "quota",
      label: "Ліміт",
      retryAt: "2026-12-14T15:00:00Z",
    } as const;
    expect(errorOf(msg({ trace: [e] }))).toEqual(e);
    expect(errorOf(msg({ role: "user", trace: [e] }))).toBeNull();
    expect(errorOf(msg({}))).toBeNull();
  });

  it("resolves [[links]] by title or path", () => {
    const find = wikiIndex([
      { path: "A/Формат чанків.md", title: "Формат чанків" },
      { path: "B/Ідеї.md", title: "Ідеї" },
      { path: "C/Ідеї.md", title: "Ідеї" },
    ]);
    expect(find("формат чанків")).toEqual(["A/Формат чанків.md"]);
    expect(find("A/Формат чанків")).toEqual(["A/Формат чанків.md"]);
    expect(find("Ідеї")).toHaveLength(2);
    expect(find("Немає")).toEqual([]);
  });

  it("keeps scroll at the bottom only near the bottom", () => {
    expect(nearBottom(920, 300, 1250)).toBe(true);
    expect(nearBottom(500, 300, 1250)).toBe(false);
  });

  it("formats the retry time", () => {
    expect(clockOf(undefined, "uk")).toBeNull();
    expect(clockOf("nope", "uk")).toBeNull();
    expect(clockOf("2026-12-14T15:05:00Z", "en")).toMatch(/^\d{2}:05$/);
  });
});
