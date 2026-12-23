import { describe, expect, it } from "vitest";
import {
  formatTaskLine,
  generateMirror,
  lineFields,
  type MirrorFields,
  type MirrorTaskInput,
  mergeFields,
  parseMirror,
  parseTaskLine,
  projectTask,
  repeatFromText,
  repeatToText,
} from "./mirrorFormat";

const ID = (n: number) => `0193a8f2-7c41-7d55-9e3a-${String(n).padStart(12, "0")}`;
const NOW = Date.parse("2026-12-19T12:00:00Z");

function task(n: number, over: Partial<MirrorTaskInput> = {}): MirrorTaskInput {
  return {
    id: ID(n),
    parentId: null,
    title: `Задача ${n}`,
    status: "todo",
    priority: 4,
    dueLocalDate: null,
    dueLocalTime: null,
    repeatRule: null,
    timeZone: "Europe/Kyiv",
    sortKey: "",
    createdAt: NOW - 1000 * (100 - n),
    updatedAt: NOW - 1000,
    completedAt: null,
    ...over,
  };
}

const fields = (over: Partial<MirrorFields> = {}): MirrorFields => ({
  status: "todo",
  title: "Назва",
  priority: 4,
  dueDate: null,
  dueTime: null,
  planDate: null,
  repeat: null,
  ...over,
});

describe("repeat text", () => {
  it("drops the notice of the former app name, so it is not doubled", () => {
    const old = "# P\n\n> Цей файл веде Workspace. Можна відмічати.\n\n## Відкриті\n";
    expect(parseMirror(old).preserved.preamble.join("\n")).not.toContain("Workspace");
  });

  it.each([
    ["FREQ=DAILY", "every day"],
    ["FREQ=DAILY;INTERVAL=2", "every 2 days"],
    ["FREQ=WEEKLY", "every week"],
    ["FREQ=WEEKLY;BYDAY=MO", "every week on Monday"],
    ["FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE", "every 2 weeks on Monday, Wednesday"],
    ["FREQ=WEEKLY;BYDAY=SU", "every week on Sunday"],
    ["FREQ=MONTHLY", "every month"],
    ["FREQ=MONTHLY;INTERVAL=3", "every 3 months"],
    ["FREQ=MONTHLY;BYMONTHDAY=15", "every month on the 15th"],
    ["FREQ=MONTHLY;BYMONTHDAY=1", "every month on the 1st"],
    ["FREQ=MONTHLY;BYMONTHDAY=22", "every month on the 22nd"],
    ["FREQ=MONTHLY;BYMONTHDAY=13", "every month on the 13th"],
    ["FREQ=MONTHLY;BYMONTHDAY=31", "every month on the 31st"],
  ])("%s ↔ %s", (rule, text) => {
    expect(repeatToText(rule)).toBe(text);
    expect(repeatFromText(text)).toBe(rule);
  });

  it("accepts case and spacing variants, rejects the rest", () => {
    expect(repeatFromText("Every  Week on monday")).toBe("FREQ=WEEKLY;BYDAY=MO");
    expect(repeatFromText("every weekday")).toBeNull();
    expect(repeatFromText("every day when done")).toBeNull();
    expect(repeatFromText("every day on Monday")).toBeNull();
    expect(repeatFromText("every month on the 32nd")).toBeNull();
    expect(repeatFromText("every 0 days")).toBeNull();
  });
});

describe("task line", () => {
  it("matches the PROACTIVE example field order", () => {
    const line = formatTaskLine(
      ID(1),
      fields({
        title: "Генерація чанків шумом Перліна",
        priority: 1,
        dueDate: "2026-12-21",
        dueTime: "20:00",
        planDate: "2026-12-21",
      }),
    );
    expect(line).toBe(
      `- [ ] Генерація чанків шумом Перліна ⏰ 20:00 🔺 ⏳ 2026-12-21 📅 2026-12-21 ^ws-${ID(1)}`,
    );
    expect(
      formatTaskLine(
        ID(2),
        fields({
          title: "Бенчмарк",
          priority: 3,
          repeat: "FREQ=WEEKLY;BYDAY=SU",
          dueDate: "2026-12-27",
        }),
      ),
    ).toBe(`- [ ] Бенчмарк 🔼 🔁 every week on Sunday 📅 2026-12-27 ^ws-${ID(2)}`);
    expect(
      formatTaskLine(ID(3), fields({ status: "done", priority: 2 }), { doneDate: "2026-12-19" }),
    ).toBe(`- [x] Назва ⏫ ✅ 2026-12-19 ^ws-${ID(3)}`);
    expect(
      formatTaskLine(ID(4), fields({ status: "cancelled" }), {
        cancelledDate: "2026-12-18",
        depth: 1,
      }),
    ).toBe(`  - [-] Назва ❌ 2026-12-18 ^ws-${ID(4)}`);
  });

  const cases: MirrorFields[] = [
    fields(),
    fields({ status: "doing", priority: 2 }),
    fields({ status: "done", priority: 1, dueDate: "2026-02-28" }),
    fields({ status: "cancelled", priority: 3 }),
    fields({ dueDate: "2026-12-21", dueTime: "07:05" }),
    fields({ planDate: "2026-12-20", dueDate: "2026-12-22" }),
    fields({ repeat: "FREQ=MONTHLY;BYMONTHDAY=31", dueDate: "2026-12-31" }),
    fields({ repeat: "FREQ=DAILY;INTERVAL=2", dueDate: "2026-12-19", dueTime: "23:59" }),
    fields({ title: "Ünïcödé 日本語 — «лапки» [[Нотатка]] #тег 🙂" }),
    fields({ title: "Купити 2 кг ⏰ ще не час" }),
  ];
  it.each(cases.map((c, i) => [i, c] as const))("round-trips case %i", (_i, f) => {
    const line = formatTaskLine(ID(9), f, { doneDate: "2026-12-19", cancelledDate: "2026-12-18" });
    const p = parseTaskLine(line);
    expect(p?.id).toBe(ID(9));
    expect(lineFields(line)).toEqual(f);
  });

  it("parses Obsidian-written variants", () => {
    const p = parseTaskLine(
      `\t- [X] Щось 🔽 📅 2026-12-01 ✅ 2026-12-02 ^ws-${ID(1).toUpperCase()}  `,
    );
    expect(p).toMatchObject({
      indent: 2,
      id: ID(1),
      status: "done",
      title: "Щось",
      priority: 4,
      dueDate: "2026-12-01",
      doneDate: "2026-12-02",
    });
    expect(parseTaskLine("- [>] Відкладено")?.status).toBeNull();
    expect(parseTaskLine("Звичайний текст")).toBeNull();
    expect(parseTaskLine("- [ ] Без дати ⏰ 10:00")).toMatchObject({
      title: "Без дати ⏰ 10:00",
      dueTime: null,
    });
    expect(parseTaskLine("- [ ] Погана дата 📅 2026-02-30")).toMatchObject({ dueDate: null });
    expect(parseTaskLine("- [ ] Повтор 🔁 every weekday")).toMatchObject({
      repeat: undefined,
      repeatText: "every weekday",
    });
    expect(parseTaskLine("- [ ] Інший id ^abc")?.title).toBe("Інший id ^abc");
  });

  it("projects a task: P4 and invalid priorities have no mark, time needs a date", () => {
    expect(projectTask(task(1, { priority: 9, dueLocalTime: "10:00", title: "a\nb  c" }))).toEqual(
      fields({ title: "a b c" }),
    );
  });
});

describe("document", () => {
  const tasks = [
    task(1, { title: "Генерація", priority: 1, dueLocalDate: "2026-12-21", dueLocalTime: "20:00" }),
    task(2, { parentId: ID(1), title: "Октави", sortKey: "b" }),
    task(3, { parentId: ID(1), title: "Шум", sortKey: "a" }),
    task(4, { status: "doing", title: "Протокол", priority: 2, sortKey: "m" }),
    task(5, { status: "done", completedAt: NOW - 86_400_000, title: "CI", priority: 2 }),
    task(6, { status: "cancelled", updatedAt: NOW - 2 * 86_400_000, title: "bevy" }),
    task(7, { status: "done", completedAt: NOW - 40 * 86_400_000, title: "Давнє" }),
    task(8, { status: "done", parentId: ID(4), completedAt: NOW - 3600_000, title: "Підзадача" }),
  ];
  const gen = () =>
    generateMirror({
      projectKey: "p1",
      name: "Minecraft Rust",
      tasks,
      nowMs: NOW,
      timeZone: "Europe/Kyiv",
    });

  it("generates the exact layout", () => {
    expect(gen().content).toBe(
      [
        "---",
        "lifeos: tasks",
        "schemaVersion: 1",
        "project: p1",
        "---",
        "# Minecraft Rust — задачі",
        "",
        "> Цей файл веде Pitch. Можна відмічати, змінювати назву, дати й пріоритет, додавати рядки. Не змінюй `^ws-…` у кінці рядка.",
        "",
        "## Відкриті",
        "",
        `- [ ] Генерація ⏰ 20:00 🔺 📅 2026-12-21 ^ws-${ID(1)}`,
        `  - [ ] Шум ^ws-${ID(3)}`,
        `  - [ ] Октави ^ws-${ID(2)}`,
        `- [/] Протокол ⏫ ^ws-${ID(4)}`,
        "",
        "## Готово (30 днів)",
        "",
        `- [x] Підзадача ✅ 2026-12-19 ^ws-${ID(8)}`,
        `- [x] CI ⏫ ✅ 2026-12-18 ^ws-${ID(5)}`,
        `- [-] bevy ❌ 2026-12-17 ^ws-${ID(6)}`,
        "",
      ].join("\n"),
    );
    expect(gen().lines.map((l) => l.id)).toEqual([1, 3, 2, 4, 8, 5, 6].map(ID));
  });

  it("is deterministic regardless of input order", () => {
    const shuffled = generateMirror({
      projectKey: "p1",
      name: "Minecraft Rust",
      tasks: [...tasks].reverse(),
      nowMs: NOW,
      timeZone: "Europe/Kyiv",
    });
    expect(shuffled.content).toBe(gen().content);
  });

  it("keeps user lines and headings; regenerate after parse is stable", () => {
    const base = gen().content;
    const edited = base
      .replace("> Цей файл", "Мій вступ\n\n> Цей файл")
      .replace(
        "## Відкриті\n\n",
        "## Відкриті\n\nКоментар до списку\n- [ ] Нова задача 📅 2026-12-30\n",
      )
      .concat("\n## Мої нотатки\n\n- [ ] не задача дзеркала\nтекст\n\n### Під\nще\n");
    const p = parseMirror(edited);
    expect(p).toMatchObject({ isMirror: true, schemaVersion: 1, projectKey: "p1" });
    expect(p.preserved.preamble).toEqual(["Мій вступ"]);
    expect(p.preserved.openExtra).toEqual([
      "Коментар до списку",
      "- [ ] Нова задача 📅 2026-12-30",
    ]);
    expect(p.preserved.sections).toEqual([
      ["## Мої нотатки", "", "- [ ] не задача дзеркала", "текст"],
      ["### Під", "ще"],
    ]);
    expect(p.tasks.filter((t) => !t.id).map((t) => t.title)).toEqual(["Нова задача"]);
    expect(p.tasks.filter((t) => t.id)).toHaveLength(7);

    const again = generateMirror({
      projectKey: "p1",
      name: "Minecraft Rust",
      tasks,
      nowMs: NOW,
      timeZone: "Europe/Kyiv",
      preserved: p.preserved,
    }).content;
    expect(again).toContain("Мій вступ\n\n## Відкриті");
    expect(again).toContain(`^ws-${ID(4)}\n\nКоментар до списку\n- [ ] Нова задача`);
    expect(
      again.endsWith("## Мої нотатки\n\n- [ ] не задача дзеркала\nтекст\n\n### Під\nще\n"),
    ).toBe(true);
    const third = generateMirror({
      projectKey: "p1",
      name: "Minecraft Rust",
      tasks,
      nowMs: NOW,
      timeZone: "Europe/Kyiv",
      preserved: parseMirror(again).preserved,
    }).content;
    expect(third).toBe(again);
  });

  it("parses CRLF and BOM, treats files without front matter as foreign", () => {
    const crlf = `\uFEFF${gen().content.replace(/\n/g, "\r\n")}`;
    expect(parseMirror(crlf).tasks).toHaveLength(7);
    expect(parseMirror("# Просто нотатка\n- [ ] x").isMirror).toBe(false);
  });

  it("an empty project still has both sections", () => {
    const c = generateMirror({
      projectKey: "inbox",
      name: "Вхідні",
      tasks: [],
      nowMs: NOW,
      timeZone: "UTC",
    }).content;
    expect(c).toContain("# Вхідні — задачі");
    expect(c.endsWith("## Відкриті\n\n## Готово (30 днів)\n")).toBe(true);
  });
});

describe("mergeFields", () => {
  const line = (f: MirrorFields) =>
    parseTaskLine(formatTaskLine(ID(1), f)) as NonNullable<ReturnType<typeof parseTaskLine>>;
  const base = fields({ priority: 3, dueDate: "2026-12-20" });

  it("file-only change applies", () => {
    const r = mergeFields({
      base,
      file: line({ ...base, title: "Нова назва", status: "done" }),
      app: base,
      appChanged: false,
      fileNewer: false,
    });
    expect(r.patch).toEqual({ title: "Нова назва", status: "done" });
    expect(r.conflicts).toEqual([]);
  });

  it("different fields changed on both sides merge", () => {
    const r = mergeFields({
      base,
      file: line({ ...base, title: "Файл" }),
      app: { ...base, priority: 1 },
      appChanged: true,
      fileNewer: false,
    });
    expect(r.patch).toEqual({ title: "Файл" });
    expect(r.conflicts).toEqual([]);
  });

  it("same field changed on both sides: newer wins, loser reported", () => {
    const args = {
      base,
      file: line({ ...base, dueDate: "2026-12-25" }),
      app: { ...base, dueDate: "2026-12-24" },
      appChanged: true,
    };
    const fileWins = mergeFields({ ...args, fileNewer: true });
    expect(fileWins.patch).toEqual({ dueDate: "2026-12-25" });
    expect(fileWins.conflicts).toEqual([
      { field: "dueDate", kept: "file", fileValue: "2026-12-25", appValue: "2026-12-24" },
    ]);
    const appWins = mergeFields({ ...args, fileNewer: false });
    expect(appWins.patch).toEqual({});
    expect(appWins.conflicts[0]?.kept).toBe("app");
  });

  it("both sides set the same value — nothing to do", () => {
    const r = mergeFields({
      base,
      file: line({ ...base, priority: 1 }),
      app: { ...base, priority: 1 },
      appChanged: true,
      fileNewer: true,
    });
    expect(r).toEqual({ patch: {}, conflicts: [], warnings: [] });
  });

  it("unsupported repeat and unknown status leave fields alone", () => {
    const file = parseTaskLine(
      `- [>] Назва 🔼 🔁 every weekday 📅 2026-12-20 ^ws-${ID(1)}`,
    ) as NonNullable<ReturnType<typeof parseTaskLine>>;
    const r = mergeFields({
      base: { ...base, repeat: "FREQ=DAILY" },
      file,
      app: { ...base, repeat: "FREQ=DAILY" },
      appChanged: false,
      fileNewer: true,
    });
    expect(r.patch).toEqual({});
    expect(r.warnings).toHaveLength(2);
  });

  it("removing the due date also clears the time", () => {
    const withTime = { ...base, dueTime: "10:00" };
    const r = mergeFields({
      base: withTime,
      file: line({ ...base, dueDate: null }),
      app: withTime,
      appChanged: false,
      fileNewer: false,
    });
    expect(r.patch).toEqual({ dueDate: null, dueTime: null });
  });

  it("without a base every difference is resolved by time", () => {
    const r = mergeFields({
      base: null,
      file: line({ ...base, title: "Файл" }),
      app: base,
      appChanged: true,
      fileNewer: false,
    });
    expect(r.patch).toEqual({});
    expect(r.conflicts).toHaveLength(1);
  });
});
