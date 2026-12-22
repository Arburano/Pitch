import { Registry } from "@study/commands";
import { createRepository, openStore, schema } from "@study/db";
import { createNodeExecutor } from "@study/db/node";
import { expect, it } from "vitest";
import { type ReviewApps, workspaceCommands } from "./index";

const at = (iso: string) => Date.parse(`${iso}:00+02:00`);
const NOW = at("2026-12-22T20:00");

async function setup() {
  const store = await openStore(createNodeExecutor(), { deviceKind: "pc", now: () => NOW });
  const registry = new Registry(workspaceCommands);
  const ctx = { store, now: () => new Date(NOW), timeZone: "Europe/Kyiv" };
  return {
    store,
    apps: async (input: object, caller: "user" | "agent" = "user") => {
      const r = await registry.invoke("ws.review.apps", input, ctx, { caller });
      if (r.status !== "done") throw new Error("not done");
      return r.output as ReviewApps;
    },
  };
}

async function seed(store: Awaited<ReturnType<typeof setup>>["store"]) {
  await createRepository(store, schema.finSetting).insert({
    key: "baseCurrency",
    value: JSON.stringify("UAH"),
  });
  const tx = createRepository(store, schema.finTx);
  const spend = (localDate: string, minor: number, kind: "expense" | "income" = "expense") =>
    tx.insert({
      kind,
      title: "x",
      amountMinor: minor,
      baseAmountMinor: minor,
      currency: "UAH",
      accountId: "a",
      occurredAt: at(`${localDate}T12:00`),
      localDate,
    });
  await spend("2026-12-21", 10_000);
  await spend("2026-12-20", 500);
  await spend("2026-12-22", 99_999, "income");
  // Тиждень на межі місяців: обидві частини.
  await spend("2026-11-30", 7);
  await spend("2026-12-01", 70);
  const workouts = createRepository(store, schema.spWorkout);
  await workouts.insert({ title: "A", localDate: "2026-12-21", status: "done" });
  await workouts.insert({ title: "B", localDate: "2026-12-22", status: "active" });
  await workouts.insert({ title: "C", localDate: "2026-12-18", status: "done" });
  const log = createRepository(store, schema.activityLog);
  // 00:10 за Києвом 21-го — це ще 20-те за UTC.
  await log.insert({ kind: "watch", minutes: 12.4, at: at("2026-12-21T00:10") });
  await log.insert({ kind: "watch", minutes: 30, at: at("2026-12-20T23:50") });
}

it("is null for apps without data", async () => {
  const h = await setup();
  expect(await h.apps({})).toEqual({
    from: "2026-12-21",
    to: "2026-12-27",
    finance: null,
    sport: null,
    study: null,
  });
});

it("sums only the period, by local dates", async () => {
  const h = await setup();
  await seed(h.store);
  expect(await h.apps({ period: "week" })).toMatchObject({
    finance: { spentMinor: 10_000, currency: "UAH" },
    sport: { workouts: 1 },
    study: { minutes: 12 },
  });
  expect(await h.apps({ period: "week", date: "2026-12-20" })).toMatchObject({
    finance: { spentMinor: 500 },
    sport: { workouts: 1 },
    study: { minutes: 30 },
  });
  expect(await h.apps({ period: "week", date: "2026-12-01" })).toMatchObject({
    from: "2026-11-30",
    finance: { spentMinor: 77 },
    sport: { workouts: 0 },
    study: { minutes: 0 },
  });
});

it("never gives money to the agent", async () => {
  const h = await setup();
  await seed(h.store);
  expect(await h.apps({}, "agent")).toMatchObject({ finance: null, sport: { workouts: 1 } });
});
