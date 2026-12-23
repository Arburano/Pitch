import { expect, it } from "vitest";
import { createReviewStore, splitNext } from "./reviewText";

it("takes the list under the last heading as steps", () => {
  expect(
    splitNext(
      "**Огляд.** Виконано 7 із 10.\n\n**Що далі:**\n- Перенести **ламінат**\n2. Дочитати [[Формат чанків]]\n",
    ),
  ).toEqual({
    body: "**Огляд.** Виконано 7 із 10.",
    steps: ["Перенести ламінат", "Дочитати Формат чанків"],
  });
  expect(splitNext("Ok.\n## Next steps\n\n* One\n* One\n\nGood luck!")).toEqual({
    body: "Ok.\n\nGood luck!",
    steps: ["One"],
  });
});

it("keeps the text whole when there is no list", () => {
  for (const s of ["Усе добре.", "Що далі: тримати темп.", "Огляд.\nЩо далі:\nвідпочити"]) {
    expect(splitNext(s)).toEqual({ body: s, steps: [] });
  }
});

it("keeps the last twelve reviews and survives broken storage", () => {
  const data = new Map<string, string>();
  const store = createReviewStore({
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
  });
  for (let i = 0; i < 14; i++) store.set(`week:${i}`, { text: `t${i}`, added: [] });
  store.set("week:13", { text: "new", added: ["a"] });
  expect(store.get("week:1")).toBeNull();
  expect(store.get("week:2")?.text).toBe("t2");
  expect(store.get("week:13")).toEqual({ text: "new", added: ["a"] });
  data.set("workspace.reviewTexts", "{");
  expect(store.get("week:13")).toBeNull();
  expect(createReviewStore(null).get("x")).toBeNull();
});
