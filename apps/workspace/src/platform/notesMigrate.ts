import type { VaultFs } from "@study/vault";

/** Сховище для перенесення: ФС і абсолютний корінь. */
export interface VaultAt {
  fs: Pick<VaultFs, "readText" | "writeText" | "mkdir" | "exists" | "list" | "remove">;
  root: string;
}

/** Що сталося з перенесенням нотаток у спільну теку (зберігається на пристрої до підтвердження). */
export interface MigrationReport {
  from: string;
  to: string;
  at: string;
  /** Скопійовано й перевірено читанням. */
  copied: number;
  /** У новій теці вже був той самий вміст. */
  same: number;
  /** У новій теці інший файл з тим самим шляхом: копія лягла поруч (`… (з телефона).md`). */
  conflicts: string[];
  /** Не скопійовано або перевірка не збіглася — стару копію видаляти не можна. */
  failed: string[];
  /** Не нотатки (`.md`) — лишаються у старій теці. */
  skipped: string[];
}

const join = (root: string, rel: string) => (rel ? `${root.replace(/\/+$/, "")}/${rel}` : root);
const isTmp = (name: string) => /\.tmp$/i.test(name);
const isNote = (name: string) => /\.md$/i.test(name);

/** Усі файли сховища відносно кореня (з прихованими `.trash`, без тимчасових `*.tmp`). */
export async function walkFiles(v: VaultAt): Promise<{ notes: string[]; other: string[] }> {
  const notes: string[] = [];
  const other: string[] = [];
  const walk = async (dir: string): Promise<void> => {
    for (const e of await v.fs.list(join(v.root, dir))) {
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDir) await walk(rel);
      else if (isTmp(e.name)) continue;
      else if (isNote(e.name)) notes.push(rel);
      else other.push(rel);
    }
  };
  await walk("");
  return { notes: notes.sort(), other: other.sort() };
}

/** `a/Нотатка.md` → `a/Нотатка (з телефона).md`, далі ` 2`, ` 3`. */
async function conflictName(to: VaultAt, rel: string, suffix: string): Promise<string> {
  const base = rel.replace(/\.md$/i, "");
  for (let n = 1; n < 100; n++) {
    const candidate = `${base} (${suffix}${n > 1 ? ` ${n}` : ""}).md`;
    if (!(await to.fs.exists(join(to.root, candidate)))) return candidate;
  }
  throw new Error(`No free name for ${rel}`);
}

/**
 * Скопіювати нотатки з `from` у `to` один раз: нічого не перезаписується (інший файл з тим самим
 * шляхом → копія поруч), кожен записаний файл перечитується й порівнюється. Стара тека не
 * змінюється — її прибирає `cleanupMigrated` після підтвердження.
 */
export async function migrateNotes(
  from: VaultAt,
  to: VaultAt,
  opts: { now: Date; conflictSuffix: string },
): Promise<MigrationReport> {
  const report: MigrationReport = {
    from: from.root,
    to: to.root,
    at: opts.now.toISOString(),
    copied: 0,
    same: 0,
    conflicts: [],
    failed: [],
    skipped: [],
  };
  const { notes, other } = await walkFiles(from);
  report.skipped = other;
  await to.fs.mkdir(to.root);
  for (const rel of notes) {
    try {
      const text = await from.fs.readText(join(from.root, rel));
      let target = rel;
      const dest = join(to.root, rel);
      if (await to.fs.exists(dest)) {
        if ((await to.fs.readText(dest)) === text) {
          report.same++;
          continue;
        }
        target = await conflictName(to, rel, opts.conflictSuffix);
        report.conflicts.push(target);
      }
      const dir = target.includes("/") ? target.slice(0, target.lastIndexOf("/")) : "";
      await to.fs.mkdir(join(to.root, dir));
      await to.fs.writeText(join(to.root, target), text);
      if ((await to.fs.readText(join(to.root, target))) !== text) {
        report.failed.push(rel);
        continue;
      }
      report.copied++;
    } catch (e) {
      console.warn("workspace: a note was not copied to the LifeOS folder", rel, e);
      report.failed.push(rel);
    }
  }
  return report;
}

/**
 * Прибрати стару копію: видаляється лише нотатка, точна копія якої зараз є в новій теці (за тим
 * самим шляхом або як конфліктна копія поруч). Решта (не `.md`, розбіжності) лишається.
 */
export async function cleanupMigrated(
  from: VaultAt,
  to: VaultAt,
  conflicts: string[],
): Promise<{ removed: number; kept: string[] }> {
  const { notes } = await walkFiles(from);
  const kept: string[] = [];
  let removed = 0;
  for (const rel of notes) {
    const text = await from.fs.readText(join(from.root, rel));
    const base = rel.replace(/\.md$/i, "");
    const candidates = [rel, ...conflicts.filter((c) => c.startsWith(`${base} (`))];
    let found = false;
    for (const c of candidates) {
      const dest = join(to.root, c);
      if ((await to.fs.exists(dest)) && (await to.fs.readText(dest)) === text) {
        found = true;
        break;
      }
    }
    if (!found) {
      kept.push(rel);
      continue;
    }
    await from.fs.remove(join(from.root, rel));
    removed++;
  }
  return { removed, kept };
}
