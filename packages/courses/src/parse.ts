import { type Block, DEMOS, type DemoId, type Lesson, type Question } from "./types";

/**
 * Урок — звичайний текст, щоб його було зручно писати й перевіряти:
 *   # назва · ## підзаголовок · абзац · - пункт · 1. пункт · > важливе · $ формула · | таблиця |
 *   ::demo ohm · ?? питання, + правильна, - хибна, ! чому · == картка :: відповідь
 * У тексті **жирний** лишається як є — його розкладає екран.
 */
export function parseLesson(id: string, source: string): Lesson {
  const lesson: Lesson = { id, title: "", blocks: [], quiz: [], cards: [] };
  let question: Question | null = null;
  const fail = (line: string, why: string): never => {
    throw new Error(`Lesson "${id}": ${why}: ${line}`);
  };
  const last = (): Block | undefined => lesson.blocks.at(-1);
  let open = false; // чи триває попередній список або таблиця

  for (const raw of source.split("\n")) {
    const line = raw.trim();
    if (!line) {
      open = false;
      continue;
    }
    const cut = (n: number) => line.slice(n).trim();
    if (question) {
      if (line.startsWith("+ ")) {
        question.answer = question.options.push(cut(2)) - 1;
        continue;
      }
      if (line.startsWith("- ")) {
        question.options.push(cut(2));
        continue;
      }
      if (line.startsWith("! ")) {
        question.why = cut(2);
        question = null;
        continue;
      }
      fail(line, "unfinished question");
    }
    if (line.startsWith("?? ")) {
      question = { q: cut(3), options: [], answer: -1, why: "" };
      lesson.quiz.push(question);
    } else if (line.startsWith("== ")) {
      const [front, back] = cut(3).split(" :: ");
      if (!front || !back) fail(line, "card without a side");
      lesson.cards.push({ front: front as string, back: back as string });
    } else if (line.startsWith("## ")) lesson.blocks.push({ type: "h", text: cut(3) });
    else if (line.startsWith("# ")) lesson.title = cut(2);
    else if (line.startsWith("> ")) lesson.blocks.push({ type: "note", text: cut(2) });
    else if (line.startsWith("$ ")) lesson.blocks.push({ type: "formula", text: cut(2) });
    else if (line.startsWith("::demo ")) {
      const demo = cut(7);
      if (!(DEMOS as readonly string[]).includes(demo)) fail(line, "unknown demo");
      lesson.blocks.push({ type: "demo", id: demo as DemoId });
    } else if (line.startsWith("|")) {
      const cells = line
        .slice(1, -1)
        .split("|")
        .map((c) => c.trim());
      const table = last();
      if (open && table?.type === "table") {
        if (cells.length !== table.head.length) fail(line, "wrong number of cells");
        table.rows.push(cells);
      } else lesson.blocks.push({ type: "table", head: cells, rows: [] });
      open = true;
    } else {
      const item = /^(-|\d+\.) (.+)$/.exec(line);
      if (item) {
        const ordered = item[1] !== "-";
        const list = last();
        if (open && list?.type === "list" && list.ordered === ordered)
          list.items.push(item[2] ?? "");
        else lesson.blocks.push({ type: "list", ordered, items: [item[2] ?? ""] });
        open = true;
      } else lesson.blocks.push({ type: "p", text: line });
    }
  }
  if (question) fail((question as Question).q, "unfinished question");
  return lesson;
}

/** Текст із **жирним** → шматки для показу. */
export function inline(text: string): { text: string; strong: boolean }[] {
  return text
    .split("**")
    .map((part, i) => ({ text: part, strong: i % 2 === 1 }))
    .filter((p) => p.text);
}

/** Скільки хвилин читати й пробувати: 150 слів за хвилину плюс хвилина на інтерактив і тест. */
export function lessonMinutes(lesson: Lesson): number {
  let words = 0;
  let extra = 1;
  const add = (s: string) => {
    words += s.split(/\s+/).length;
  };
  for (const b of lesson.blocks) {
    if (b.type === "demo") extra += 1;
    else if (b.type === "list") b.items.forEach(add);
    else if (b.type === "table") b.rows.flat().forEach(add);
    else add(b.text);
  }
  return Math.max(2, Math.round(words / 150 + extra));
}
