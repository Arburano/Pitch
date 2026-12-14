/** Вхід `ws.task.relink` після зміни шляхів у сховищі нотаток. */
export interface RelinkInput {
  from: string;
  to: string;
  prefix?: boolean;
}

const clean = (p: string) => p.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
const withMd = (p: string) => (/\.md$/i.test(p) ? p : `${p}.md`);
const parentOf = (p: string) => {
  const i = p.lastIndexOf("/");
  return i < 0 ? "" : p.slice(0, i);
};

/**
 * Які посилання задач (`links_json`, `kind: note`) переписати після успішної команди нотаток:
 * перейменування / переміщення нотатки — точний шлях; перейменування теки й видалення теки з
 * перенесенням у батьківську — усе всередині теки. `null` — нічого.
 */
export function relinkPlan(id: string, input: unknown, output: unknown): RelinkInput | null {
  const i = (input ?? {}) as { path?: unknown; mode?: unknown };
  const o = (output ?? {}) as { path?: unknown };
  if (typeof i.path !== "string" || typeof o.path !== "string") return null;
  let plan: RelinkInput | null = null;
  switch (id) {
    case "notes.rename":
    case "notes.move":
      plan = { from: withMd(clean(i.path)), to: o.path };
      break;
    case "notes.folder.rename":
      plan = { from: clean(i.path), to: o.path, prefix: true };
      break;
    case "notes.folder.delete":
      if (i.mode === "moveToParent") plan = { from: o.path, to: parentOf(o.path), prefix: true };
      break;
  }
  return plan && plan.from !== plan.to ? plan : null;
}
