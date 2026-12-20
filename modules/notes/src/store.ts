import type { VaultFs } from "@study/vault";
import { NotesError } from "./errors";
import {
  type FmEntry,
  type FmValue,
  fmDelete,
  fmGet,
  fmSet,
  fmToRecord,
  parseNote,
  serializeNote,
} from "./frontmatter";
import {
  codeRanges,
  extractHeadings,
  extractInlineTags,
  extractLinks,
  formatLink,
  type Heading,
  normalizeTag,
  parseLinkInner,
  previewOf,
  type WikiLink,
} from "./markdown";
import {
  absPath,
  isHiddenSegment,
  isInside,
  isNoteFile,
  isValidSegment,
  joinRel,
  nameOf,
  normalizeRel,
  parentOf,
  sanitizeFolder,
  sanitizeName,
  titleOf,
} from "./paths";
import {
  makeSnippets,
  matchRanges,
  parseQuery,
  queryMatcher,
  SearchIndex,
  type Snippet,
  wordSpans,
} from "./search";

export const TRASH_DIR = ".trash";

export interface NoteLink {
  target: string;
  heading: string | null;
  alias: string | null;
  embed: boolean;
  /** Шлях нотатки, куди веде посилання; `null` — нотатки немає (або її видалено). */
  resolved: string | null;
  /** Кілька нотаток підходять, обрано найкоротший шлях (як в Obsidian) — варто уточнити. */
  ambiguous: boolean;
  /** Усі нотатки, що підходять під ціль. */
  candidates: string[];
}

export interface Resolution {
  path: string | null;
  ambiguous: boolean;
  candidates: string[];
}

interface IndexedLink extends WikiLink {
  /** Рядок тіла з посиланням (контекст для зворотних посилань). */
  context: string;
}

interface NoteRecord {
  path: string;
  title: string;
  folder: string;
  tags: string[];
  links: IndexedLink[];
  headings: Heading[];
  created: string | null;
  updated: string | null;
  pinned: boolean;
  size: number;
  preview: string;
  body: string;
  /** `proposal` з front matter: пропозиція агента, що створила нотатку (ідемпотентне застосування). */
  proposal: string | null;
  /**
   * Службовий файл LifeOS (`lifeos: tasks` — дзеркало задач `Задачі.md`): видно в списках, але не
   * в пошуку — задачі шукаються в задачах, а не дублюються в результатах нотаток.
   */
  system: boolean;
}

/** Значення `lifeos:` у front matter, які роблять файл службовим (не для пошуку). */
const SYSTEM_KINDS = new Set(["tasks"]);

export interface NoteSummary {
  path: string;
  title: string;
  folder: string;
  tags: string[];
  pinned: boolean;
  created: string | null;
  updated: string | null;
  preview: string;
  size: number;
}

export interface Backlink {
  path: string;
  title: string;
  folder: string;
  /** Рядок із посиланням. */
  context: string;
}

export interface NoteDetail extends NoteSummary {
  frontMatter: Record<string, FmValue>;
  body: string;
  links: NoteLink[];
  /** Вихідні посилання з `ambiguous: true`. */
  ambiguousLinks: NoteLink[];
  /** Front matter є, але не розбирається: теги й закріплення змінити не можна. */
  frontMatterInvalid: boolean;
  backlinks: Backlink[];
  headings: Heading[];
}

export interface FolderNode {
  path: string;
  name: string;
  /** Нотатки безпосередньо в теці. */
  notes: number;
  /** Нотатки разом з підтеками. */
  total: number;
  children: FolderNode[];
}

export type NoteSort = "updated" | "created" | "title";

export interface SearchHit {
  path: string;
  title: string;
  folder: string;
  updated: string | null;
  score: number;
  titleRanges: Array<[number, number]>;
  snippets: Snippet[];
  /** Збігів у назві й тілі. */
  matches: number;
}

export interface SearchResult {
  hits: SearchHit[];
  /** Нотаток зі збігами (до `limit`). */
  total: number;
  matches: number;
}

export interface SearchOptions {
  query: string;
  folder?: string | undefined;
  tag?: string | undefined;
  since?: string | undefined;
  limit?: number | undefined;
}

export interface TrashEntry {
  trashPath: string;
  originalPath: string;
  title: string;
}

const stringOrNull = (v: FmValue | undefined): string | null =>
  typeof v === "string" && v !== "" ? v : null;

function fmTags(v: FmValue | undefined): string[] {
  if (Array.isArray(v)) return v;
  if (typeof v === "string") return v.split(/[,\s]+/);
  return [];
}

const byteLength = (s: string) => new TextEncoder().encode(s).length;

/** Повертає `p` з `.md`. */
export function notePath(input: string): string {
  const p = normalizeRel(input);
  if (p === "") throw new NotesError("invalid", "Empty note path");
  if (p.split("/").some(isHiddenSegment)) {
    throw new NotesError("invalid", `Hidden paths are not notes: ${input}`);
  }
  return /\.md$/i.test(p) ? p : `${p}.md`;
}

function folderPath(input: string): string {
  const p = normalizeRel(input);
  if (p.split("/").some((s) => s !== "" && isHiddenSegment(s))) {
    throw new NotesError("invalid", `Hidden folders are not part of the vault: ${input}`);
  }
  return p;
}

const timeOf = (iso: string | null) => (iso === null ? Number.NaN : Date.parse(iso));

function compareNotes(sort: NoteSort): (a: NoteRecord, b: NoteRecord) => number {
  if (sort === "title")
    return (a, b) => a.title.localeCompare(b.title) || a.path.localeCompare(b.path);
  return (a, b) => {
    const ta = timeOf(a[sort]);
    const tb = timeOf(b[sort]);
    if (Number.isNaN(ta) !== Number.isNaN(tb)) return Number.isNaN(ta) ? 1 : -1;
    return (Number.isNaN(ta) ? 0 : tb - ta) || a.title.localeCompare(b.title);
  };
}

/**
 * Сховище нотаток: файли — джерело правди; індекс у пам'яті (назва → шляхи, граф посилань,
 * інвертований індекс пошуку) будується з файлів і оновлюється після кожного запису.
 * Мутації виконуються по черзі.
 */
export class NotesStore {
  private notes = new Map<string, NoteRecord>();
  private byTitle = new Map<string, Set<string>>();
  private folders = new Set<string>();
  private readonly search = new SearchIndex();
  private built: Promise<void> | null = null;
  /** Файли, пропущені під час останньої збірки (не читаються або недопустиме ім'я). */
  private skipped: string[] = [];
  private chain: Promise<unknown> = Promise.resolve();

  constructor(
    readonly fs: VaultFs,
    readonly root: string,
  ) {}

  private abs(rel: string): string {
    return absPath(this.root, rel);
  }

  // ---------- індекс ----------

  /** Індекс зібрано; невдала збірка не запам'ятовується — наступний виклик пробує знову. */
  ready(): Promise<void> {
    if (!this.built) {
      const p = this.build();
      this.built = p;
      p.catch(() => {
        if (this.built === p) this.built = null;
      });
    }
    return this.built;
  }

  /** Перечитати все сховище з файлів (зміни ззовні: Syncthing, Obsidian). Не залежить від `ready()`. */
  rebuild(): Promise<{ notes: number; folders: number; skipped: string[] }> {
    return this.serial(async () => {
      this.built = null;
      await this.ready();
      return { notes: this.notes.size, folders: this.folders.size, skipped: [...this.skipped] };
    });
  }

  /**
   * Перечитати окремі файли (відносні шляхи) після запису в обхід команд — напр. дзеркало задач
   * `Задачі.md`: дешевше за `rebuild()`. Зниклий файл прибирається з індексу; нечитний — теж
   * (і потрапляє в `skipped`).
   */
  refresh(paths: string[]): Promise<{ refreshed: string[]; removed: string[] }> {
    return this.serial(async () => {
      await this.ready();
      const refreshed: string[] = [];
      const removed: string[] = [];
      for (const raw of paths) {
        const rel = notePath(raw);
        if (await this.fs.exists(this.abs(rel))) {
          try {
            await this.reindexFile(rel);
            refreshed.push(rel);
            continue;
          } catch {
            this.skipped.push(rel);
          }
        }
        if (this.notes.has(rel)) {
          this.unindex(rel);
          removed.push(rel);
        }
      }
      return { refreshed, removed };
    });
  }

  private async build(): Promise<void> {
    this.notes = new Map();
    this.byTitle = new Map();
    this.folders = new Set();
    this.skipped = [];
    this.search.clear();
    await this.fs.mkdir(this.abs(""));
    const walk = async (dir: string): Promise<void> => {
      for (const e of await this.fs.list(this.abs(dir))) {
        if (isHiddenSegment(e.name)) continue;
        const rel = joinRel(dir, e.name);
        if (!isValidSegment(e.name)) {
          // `a:b.md` тощо — недоступне на Windows/Android; команди такого шляху не приймають.
          if (e.isDir || isNoteFile(e.name)) this.skipped.push(rel);
          continue;
        }
        if (e.isDir) {
          this.folders.add(rel);
          await walk(rel);
        } else if (isNoteFile(e.name)) {
          let text: string;
          try {
            text = await this.fs.readText(this.abs(rel));
          } catch {
            // Одна нечитна нотатка не валить збірку; видно в `notes.rebuild` → `skipped`.
            this.skipped.push(rel);
            continue;
          }
          this.indexText(rel, text);
        }
      }
    };
    await walk("");
  }

  private indexText(path: string, text: string): NoteRecord {
    this.unindex(path);
    const parsed = parseNote(text);
    const fm = parsed.frontMatter;
    const code = codeRanges(parsed.body);
    const lines = parsed.body.split("\n");
    const headings = extractHeadings(parsed.body, code);
    const links: IndexedLink[] = extractLinks(parsed.body, code).map((l) => {
      const lineNo = parsed.body.slice(0, l.start).split("\n").length - 1;
      const line = (lines[lineNo] ?? "").trim();
      return { ...l, context: line.length > 200 ? `${line.slice(0, 199)}…` : line };
    });
    const tags = new Set<string>();
    for (const t of fmTags(fmGet(fm, "tags"))) {
      const n = normalizeTag(t);
      if (n) tags.add(n);
    }
    for (const t of extractInlineTags(parsed.body, code)) tags.add(t);
    const rec: NoteRecord = {
      path,
      title: titleOf(path),
      folder: parentOf(path),
      tags: [...tags].sort(),
      links,
      headings,
      created: stringOrNull(fmGet(fm, "created")),
      updated: stringOrNull(fmGet(fm, "updated")),
      pinned: fmGet(fm, "pinned") === true,
      size: byteLength(text),
      preview: previewOf(parsed.body),
      body: parsed.body,
      proposal: stringOrNull(fmGet(fm, "proposal")),
      system: SYSTEM_KINDS.has(String(fmGet(fm, "lifeos") ?? "")),
    };
    this.notes.set(path, rec);
    const key = rec.title.toLowerCase();
    let set = this.byTitle.get(key);
    if (!set) {
      set = new Set();
      this.byTitle.set(key, set);
    }
    set.add(path);
    if (!rec.system) {
      this.search.add(path, {
        title: rec.title,
        headings: headings.map((h) => h.text),
        body: rec.body,
      });
    }
    for (let f = rec.folder; f !== ""; f = parentOf(f)) this.folders.add(f);
    return rec;
  }

  private unindex(path: string): void {
    const rec = this.notes.get(path);
    if (!rec) return;
    this.notes.delete(path);
    const set = this.byTitle.get(rec.title.toLowerCase());
    set?.delete(path);
    if (set && set.size === 0) this.byTitle.delete(rec.title.toLowerCase());
    this.search.remove(path);
  }

  private async reindexFile(path: string): Promise<NoteRecord> {
    return this.indexText(path, await this.fs.readText(this.abs(path)));
  }

  // ---------- посилання ----------

  /**
   * Розв'язання як в Obsidian: `/шлях` — лише від кореня; інакше відносно теки джерела →
   * точний шлях від кореня → єдина нотатка з таким закінченням шляху → найкоротший шлях
   * (далі за абеткою; тоді `ambiguous: true`).
   */
  resolveDetailed(target: string, from: string | null = null): Resolution {
    const raw = target.replace(/\\/g, "/").trim();
    const absolute = raw.startsWith("/");
    const t = raw.replace(/^\/+/, "").replace(/\.md$/i, "").toLowerCase();
    const none: Resolution = { path: null, ambiguous: false, candidates: [] };
    if (t === "") return absolute ? none : { path: from, ambiguous: false, candidates: [] };
    const base = t.slice(t.lastIndexOf("/") + 1);
    const stemOf = (p: string) => p.slice(0, -3).toLowerCase();
    const near =
      from === null
        ? undefined
        : [...(this.byTitle.get(base) ?? [])].find(
            (p) =>
              stemOf(p) === (parentOf(from) === "" ? t : `${parentOf(from).toLowerCase()}/${t}`),
          );
    const cands = [...(this.byTitle.get(base) ?? [])]
      .filter((p) => stemOf(p) === t || stemOf(p).endsWith(`/${t}`) || p === near)
      .sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b));
    const exact = cands.find((p) => stemOf(p) === t);
    if (absolute) return exact ? { path: exact, ambiguous: false, candidates: [exact] } : none;
    const pick = near ?? exact;
    if (pick) return { path: pick, ambiguous: false, candidates: cands };
    const suffix = cands.filter((p) => stemOf(p).endsWith(`/${t}`));
    return { path: suffix[0] ?? null, ambiguous: suffix.length > 1, candidates: cands };
  }

  resolve(target: string, from: string | null = null): string | null {
    return this.resolveDetailed(target, from).path;
  }

  /** Найкоротший текст посилання з `from`, що веде саме на `path`: назва → шлях → `/шлях`. */
  linkTextFor(path: string, from: string | null): string {
    const stem = path.slice(0, -3);
    for (const text of [titleOf(path), stem]) {
      if (this.resolve(text, from) === path) return text;
    }
    return `/${stem}`;
  }

  private snapshotLinks(): Map<string, Array<string | null>> {
    const out = new Map<string, Array<string | null>>();
    for (const rec of this.notes.values()) {
      if (rec.links.length > 0)
        out.set(
          rec.path,
          rec.links.map((l) => this.resolve(l.target, rec.path)),
        );
    }
    return out;
  }

  /**
   * Виконати зміну шляхів і переписати `[[посилання]]`, які після неї вказували б не туди
   * (або нікуди), — щоб жодне наявне посилання не змінило ціль мовчки.
   * `mutation` повертає мапу старий шлях → новий для переміщених нотаток.
   */
  private async preservingLinks(
    mutation: () => Promise<Map<string, string>>,
  ): Promise<{ moved: Map<string, string>; updatedNotes: string[] }> {
    const before = this.snapshotLinks();
    const moved = await mutation();
    const back = new Map([...moved].map(([a, b]) => [b, a]));
    const updatedNotes: string[] = [];
    for (const rec of [...this.notes.values()]) {
      const prior = before.get(back.get(rec.path) ?? rec.path);
      if (!prior || prior.length !== rec.links.length) continue;
      const fixes = new Map<number, string>();
      rec.links.forEach((l, i) => {
        const was = prior[i];
        if (was === null || was === undefined) return;
        const want = moved.get(was) ?? was;
        const now = this.resolve(l.target, rec.path);
        if (!this.notes.has(want)) {
          // Ціль видалено: посилання має стати «висячим», а не мовчки перейти на іншу нотатку
          // з тією ж назвою. `[[/шлях]]` нікуди не веде, доки нотатку не відновлять.
          if (now !== null) fixes.set(i, `/${want.slice(0, -3)}`);
          return;
        }
        if (now !== want) fixes.set(i, this.linkTextFor(want, rec.path));
      });
      if (fixes.size === 0) continue;
      const text = await this.fs.readText(this.abs(rec.path));
      const parsed = parseNote(text);
      const links = extractLinks(parsed.body);
      if (links.length !== rec.links.length) continue; // файл змінився ззовні — не чіпаємо
      let body = parsed.body;
      for (let i = links.length - 1; i >= 0; i--) {
        const fix = fixes.get(i);
        const l = links[i];
        if (fix === undefined || !l) continue;
        body = body.slice(0, l.start) + formatLink({ ...l, target: fix }) + body.slice(l.end);
      }
      // Front matter лишається байт у байт; `updated` не змінюється — це механічна правка.
      await this.writeAtomic(rec.path, text.slice(0, parsed.bodyOffset) + body);
      await this.reindexFile(rec.path);
      updatedNotes.push(rec.path);
    }
    return { moved, updatedNotes: updatedNotes.sort() };
  }

  // ---------- ФС ----------

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn);
    this.chain = run.catch(() => undefined);
    return run;
  }

  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    return this.serial(async () => {
      await this.ready();
      return fn();
    });
  }

  /**
   * Тимчасовий файл (прихований) у тій самій теці + перейменування поверх цілі. Якщо ФС не
   * вміє перейменовувати поверх наявного файлу (деякі адаптери Android), запасний шлях:
   * видалити ціль → перейменувати tmp. Між цими кроками є коротке вікно, коли цілі немає; при
   * збої в ньому вміст лишається в tmp (не видаляється) і пишеться в ціль напряму.
   */
  private async writeAtomic(rel: string, content: string): Promise<void> {
    const dir = parentOf(rel);
    const tmp = joinRel(dir, `.${nameOf(rel)}.${Math.random().toString(36).slice(2, 10)}.tmp`);
    const [tmpAbs, target] = [this.abs(tmp), this.abs(rel)];
    await this.fs.writeText(tmpAbs, content);
    try {
      await this.fs.rename(tmpAbs, target);
      return;
    } catch (e) {
      if (!(await this.fs.exists(target).catch(() => false))) {
        await this.fs.remove(tmpAbs).catch(() => undefined);
        throw e;
      }
    }
    await this.fs.remove(target);
    try {
      await this.fs.rename(tmpAbs, target);
    } catch {
      await this.fs.writeText(target, content);
      await this.fs.remove(tmpAbs).catch(() => undefined);
    }
  }

  /**
   * Тека з регістром, як на диску: кожен наявний сегмент шукається без урахування регістру
   * (на Windows/Android `Foo` і `foo` — одна тека; Syncthing їх конфліктує).
   */
  private async canonicalFolder(folder: string): Promise<string> {
    let out = "";
    let missing = false;
    for (const seg of folder.split("/").filter((x) => x !== "")) {
      let name = seg;
      if (!missing) {
        const hit = (await this.fs.list(this.abs(out))).find(
          (e) => e.isDir && e.name.toLowerCase() === seg.toLowerCase(),
        );
        if (hit) name = hit.name;
        else missing = true;
      }
      out = joinRel(out, name);
    }
    return out;
  }

  /** Тека з індексу без урахування регістру (для читання); інакше — як передано. */
  private knownFolder(folder: string): string {
    if (folder === "" || this.folders.has(folder)) return folder;
    const lower = folder.toLowerCase();
    for (const f of this.folders) if (f.toLowerCase() === lower) return f;
    return folder;
  }

  /** Вільне ім'я в теці: `base`, `base 2`, `base 3`… (без урахування регістру). */
  private async uniqueName(
    folder: string,
    base: string,
    ext: string,
    except: string | null = null,
  ): Promise<string> {
    const taken = new Set(
      (await this.fs.list(this.abs(folder)))
        .map((e) => e.name)
        .filter((n) => except === null || n !== except)
        .map((n) => n.toLowerCase()),
    );
    let name = `${base}${ext}`;
    for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${base} ${i}${ext}`;
    return name;
  }

  private requireNote(path: string): NoteRecord {
    const rec = this.notes.get(path);
    if (rec) return rec;
    // Регістр може відрізнятися (посилання з UI/агента).
    const lower = path.toLowerCase();
    for (const r of this.notes.values()) if (r.path.toLowerCase() === lower) return r;
    throw new NotesError("not_found", `Note ${path} not found`);
  }

  private async ensureFolderFs(folder: string): Promise<void> {
    await this.fs.mkdir(this.abs(folder));
    for (let f = folder; f !== ""; f = parentOf(f)) this.folders.add(f);
  }

  // ---------- читання ----------

  private summary(r: NoteRecord): NoteSummary {
    return {
      path: r.path,
      title: r.title,
      folder: r.folder,
      tags: r.tags,
      pinned: r.pinned,
      created: r.created,
      updated: r.updated,
      preview: r.preview,
      size: r.size,
    };
  }

  async list(opts: {
    folder?: string | undefined;
    recursive?: boolean | undefined;
    sort?: NoteSort | undefined;
    pinned?: boolean | undefined;
  }): Promise<NoteSummary[]> {
    await this.ready();
    const folder = this.knownFolder(folderPath(opts.folder ?? ""));
    return [...this.notes.values()]
      .filter((r) => (opts.recursive ? isInside(r.folder, folder) : r.folder === folder))
      .filter((r) => opts.pinned === undefined || r.pinned === opts.pinned)
      .sort(compareNotes(opts.sort ?? "updated"))
      .map((r) => this.summary(r));
  }

  async recent(limit: number): Promise<NoteSummary[]> {
    await this.ready();
    return [...this.notes.values()]
      .sort(compareNotes("updated"))
      .slice(0, limit)
      .map((r) => this.summary(r));
  }

  async backlinks(path: string): Promise<Backlink[]> {
    await this.ready();
    const target = this.requireNote(notePath(path)).path;
    const out: Backlink[] = [];
    for (const rec of this.notes.values()) {
      if (rec.path === target) continue;
      const hit = rec.links.find((l) => this.resolve(l.target, rec.path) === target);
      if (hit)
        out.push({ path: rec.path, title: rec.title, folder: rec.folder, context: hit.context });
    }
    return out.sort((a, b) => a.title.localeCompare(b.title) || a.path.localeCompare(b.path));
  }

  async get(path: string): Promise<NoteDetail> {
    await this.ready();
    const rec = this.requireNote(notePath(path));
    // Файли — джерело правди: читаємо актуальний вміст і оновлюємо індекс, якщо він застарів.
    let text: string;
    try {
      text = await this.fs.readText(this.abs(rec.path));
    } catch {
      this.unindex(rec.path);
      throw new NotesError("not_found", `Note ${path} not found`);
    }
    const fresh = this.indexText(rec.path, text);
    const parsed = parseNote(text);
    const links = fresh.links.map((l): NoteLink => {
      const r = this.resolveDetailed(l.target, fresh.path);
      return {
        target: l.target,
        heading: l.heading,
        alias: l.alias,
        embed: l.embed,
        resolved: r.path,
        ambiguous: r.ambiguous,
        candidates: r.candidates,
      };
    });
    return {
      ...this.summary(fresh),
      frontMatter: fmToRecord(parsed.frontMatter),
      frontMatterInvalid: parsed.frontMatterInvalid,
      body: fresh.body,
      links,
      ambiguousLinks: links.filter((l) => l.ambiguous),
      backlinks: await this.backlinks(fresh.path),
      headings: fresh.headings,
    };
  }

  async resolveLink(link: string, from?: string): Promise<Resolution> {
    await this.ready();
    const inner = link.replace(/^!?\[\[|\]\]$/g, "");
    return this.resolveDetailed(parseLinkInner(inner).target, from ? notePath(from) : null);
  }

  async tags(): Promise<Array<{ tag: string; count: number }>> {
    await this.ready();
    const counts = new Map<string, number>();
    for (const r of this.notes.values())
      for (const t of r.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
    return [...counts]
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  }

  async folderTree(): Promise<FolderNode> {
    await this.ready();
    const direct = new Map<string, number>();
    for (const r of this.notes.values()) direct.set(r.folder, (direct.get(r.folder) ?? 0) + 1);
    const node = (path: string): FolderNode => {
      const children = [...this.folders]
        .filter((f) => parentOf(f) === path && f !== "")
        .sort((a, b) => nameOf(a).localeCompare(nameOf(b)))
        .map(node);
      const notes = direct.get(path) ?? 0;
      return {
        path,
        name: nameOf(path),
        notes,
        total: notes + children.reduce((s, c) => s + c.total, 0),
        children,
      };
    };
    return node("");
  }

  async searchNotes(opts: SearchOptions): Promise<SearchResult> {
    await this.ready();
    const folder =
      opts.folder === undefined ? undefined : this.knownFolder(folderPath(opts.folder));
    const tag = opts.tag === undefined ? undefined : normalizeTag(opts.tag);
    const since = opts.since === undefined ? undefined : Date.parse(opts.since);
    if (since !== undefined && Number.isNaN(since)) {
      throw new NotesError("invalid", `Bad date: ${opts.since}`);
    }
    const limit = opts.limit ?? 50;
    const accept = (path: string) => {
      const r = this.notes.get(path);
      if (!r || r.system) return false;
      if (folder !== undefined && !isInside(r.folder, folder)) return false;
      if (tag !== undefined && !r.tags.some((t) => t === tag || t.startsWith(`${tag}/`)))
        return false;
      if (since !== undefined && !(timeOf(r.updated) >= since)) return false;
      return true;
    };
    const q = parseQuery(opts.query);
    if (q.tokens.length === 0) {
      const all = [...this.notes.values()]
        .filter((r) => accept(r.path))
        .sort(compareNotes("updated"))
        .slice(0, limit);
      return {
        hits: all.map((r) => ({
          path: r.path,
          title: r.title,
          folder: r.folder,
          updated: r.updated,
          score: 0,
          titleRanges: [],
          snippets: [],
          matches: 0,
        })),
        total: all.length,
        matches: 0,
      };
    }
    const match = queryMatcher(q);
    const scored = this.search.search(q, accept).slice(0, limit);
    let matches = 0;
    const hits: SearchHit[] = [];
    for (const s of scored) {
      const r = this.notes.get(s.id);
      if (!r) continue;
      const titleRanges = matchRanges(r.title, match);
      const n = titleRanges.length + wordSpans(r.body).filter((w) => match(w.token)).length;
      matches += n;
      hits.push({
        path: r.path,
        title: r.title,
        folder: r.folder,
        updated: r.updated,
        score: Math.round(s.score * 100) / 100,
        titleRanges,
        snippets: makeSnippets(r.body, match),
        matches: n,
      });
    }
    hits.sort(
      (a, b) =>
        b.score - a.score || timeOf(b.updated) - timeOf(a.updated) || a.path.localeCompare(b.path),
    );
    return { hits, total: hits.length, matches };
  }

  async trashList(): Promise<TrashEntry[]> {
    const out: TrashEntry[] = [];
    const walk = async (dir: string): Promise<void> => {
      for (const e of await this.fs.list(this.abs(dir))) {
        const rel = joinRel(dir, e.name);
        if (e.isDir) await walk(rel);
        else if (isNoteFile(e.name)) {
          out.push({
            trashPath: rel,
            originalPath: rel.slice(TRASH_DIR.length + 1),
            title: titleOf(rel),
          });
        }
      }
    };
    await walk(TRASH_DIR);
    return out.sort((a, b) => a.trashPath.localeCompare(b.trashPath));
  }

  // ---------- зміни ----------

  create(opts: {
    folder?: string | undefined;
    title: string;
    body?: string | undefined;
    tags?: string[] | undefined;
    now: Date;
    /** Id пропозиції агента: якщо нотатка з тим самим `proposal` уже є — повертається вона. */
    proposal?: string | undefined;
  }): Promise<NoteSummary> {
    return this.exclusive(async () => {
      if (opts.proposal) {
        for (const rec of this.notes.values()) {
          if (rec.proposal === opts.proposal) return this.summary(rec);
        }
      }
      const folder = await this.canonicalFolder(sanitizeFolder(opts.folder ?? ""));
      await this.ensureFolderFs(folder);
      const name = await this.uniqueName(folder, sanitizeName(opts.title), ".md");
      const path = joinRel(folder, name);
      const ts = opts.now.toISOString();
      const fm: FmEntry[] = [
        { key: "created", value: ts },
        { key: "updated", value: ts },
        { key: "tags", value: cleanTags(opts.tags ?? []) },
        ...(opts.proposal ? [{ key: "proposal", value: opts.proposal }] : []),
      ];
      let rec: NoteRecord | undefined;
      await this.preservingLinks(async () => {
        await this.writeAtomic(path, serializeNote(fm, opts.body ?? ""));
        rec = await this.reindexFile(path);
        return new Map();
      });
      if (!rec) throw new NotesError("conflict", "Note was not created");
      return this.summary(rec);
    });
  }

  update(opts: {
    path: string;
    body?: string | undefined;
    tags?: string[] | undefined;
    baseUpdated?: string | null | undefined;
    now: Date;
  }): Promise<NoteSummary> {
    return this.exclusive(async () => {
      const rec = this.requireNote(notePath(opts.path));
      const text = await this.fs.readText(this.abs(rec.path));
      const parsed = parseNote(text);
      const current = stringOrNull(fmGet(parsed.frontMatter, "updated"));
      if (opts.baseUpdated !== undefined && opts.baseUpdated !== current) {
        throw new NotesError(
          "conflict",
          `Note ${rec.path} changed since ${opts.baseUpdated ?? "creation"} (now ${current ?? "unknown"})`,
        );
      }
      if (parsed.frontMatterInvalid) {
        // Блок не розбирається: лишаємо його байт у байт (без `updated`), міняємо лише тіло.
        if (opts.tags !== undefined) throw invalidFrontMatter(rec.path);
        await this.writeAtomic(
          rec.path,
          text.slice(0, parsed.bodyOffset) + (opts.body ?? parsed.body),
        );
        return this.summary(await this.reindexFile(rec.path));
      }
      let fm = parsed.frontMatter ?? [];
      if (opts.tags !== undefined) fm = fmSet(fm, "tags", cleanTags(opts.tags));
      fm = fmSet(fm, "updated", opts.now.toISOString());
      await this.writeAtomic(rec.path, serializeNote(fm, opts.body ?? parsed.body, parsed));
      return this.summary(await this.reindexFile(rec.path));
    });
  }

  setPinned(path: string, pinned: boolean): Promise<NoteSummary> {
    return this.exclusive(async () => {
      const rec = this.requireNote(notePath(path));
      const text = await this.fs.readText(this.abs(rec.path));
      const parsed = parseNote(text);
      if (parsed.frontMatterInvalid) throw invalidFrontMatter(rec.path);
      const fm = parsed.frontMatter ?? [];
      const next = pinned ? fmSet(fm, "pinned", true) : fmDelete(fm, "pinned");
      // Закріплення — не зміна змісту: `updated` не чіпаємо.
      if (fmGet(fm, "pinned") !== (pinned ? true : undefined)) {
        await this.writeAtomic(
          rec.path,
          serializeNote(
            next.length === 0 && parsed.frontMatter === null ? null : next,
            parsed.body,
            parsed,
          ),
        );
      }
      return this.summary(await this.reindexFile(rec.path));
    });
  }

  private async relocateNote(from: string, folder: string, title: string) {
    const name = await this.uniqueName(
      folder,
      title,
      ".md",
      parentOf(from) === folder ? nameOf(from) : null,
    );
    const to = joinRel(folder, name);
    const { updatedNotes } = await this.preservingLinks(async () => {
      if (to === from) return new Map();
      await this.ensureFolderFs(folder);
      await this.fs.rename(this.abs(from), this.abs(to));
      this.unindex(from);
      await this.reindexFile(to);
      return new Map([[from, to]]);
    });
    return { path: to, updatedNotes };
  }

  rename(path: string, title: string): Promise<{ path: string; updatedNotes: string[] }> {
    return this.exclusive(async () => {
      const rec = this.requireNote(notePath(path));
      return this.relocateNote(rec.path, rec.folder, sanitizeName(title));
    });
  }

  move(path: string, folder: string): Promise<{ path: string; updatedNotes: string[] }> {
    return this.exclusive(async () => {
      const rec = this.requireNote(notePath(path));
      const target = await this.canonicalFolder(sanitizeFolder(folder));
      return this.relocateNote(rec.path, target, rec.title);
    });
  }

  /**
   * У кошик. Посилання на нотатку стають «висячими» (`brokenLinks` — нотатки з такими
   * посиланнями); якщо посилання інакше мовчки перейшло б на іншу нотатку з тією ж назвою,
   * воно переписується на `[[/шлях]]`, що оживає після відновлення.
   */
  delete(
    path: string,
  ): Promise<{ trashPath: string; brokenLinks: string[]; updatedNotes: string[] }> {
    return this.exclusive(async () => {
      const rec = this.requireNote(notePath(path));
      const brokenLinks = (await this.backlinks(rec.path)).map((b) => b.path);
      const dir = rec.folder === "" ? TRASH_DIR : joinRel(TRASH_DIR, rec.folder);
      let trashPath = "";
      const { updatedNotes } = await this.preservingLinks(async () => {
        await this.fs.mkdir(this.abs(dir));
        trashPath = joinRel(dir, await this.uniqueName(dir, rec.title, ".md"));
        await this.fs.rename(this.abs(rec.path), this.abs(trashPath));
        this.unindex(rec.path);
        return new Map();
      });
      return { trashPath, brokenLinks, updatedNotes };
    });
  }

  restore(trashPath: string): Promise<NoteSummary> {
    return this.exclusive(async () => {
      const rel = normalizeRel(trashPath);
      if (!rel.startsWith(`${TRASH_DIR}/`) || !isNoteFile(nameOf(rel))) {
        throw new NotesError("invalid", `Not a trashed note: ${trashPath}`);
      }
      if (!(await this.fs.exists(this.abs(rel)))) {
        throw new NotesError("not_found", `${trashPath} is not in the trash`);
      }
      const original = rel.slice(TRASH_DIR.length + 1);
      const folder = await this.canonicalFolder(folderPath(parentOf(original)));
      let rec: NoteRecord | undefined;
      await this.preservingLinks(async () => {
        await this.ensureFolderFs(folder);
        const to = joinRel(folder, await this.uniqueName(folder, titleOf(original), ".md"));
        await this.fs.rename(this.abs(rel), this.abs(to));
        rec = await this.reindexFile(to);
        return new Map();
      });
      if (!rec) throw new NotesError("conflict", "Note was not restored");
      return this.summary(rec);
    });
  }

  ensureFolder(path: string): Promise<{ path: string; created: boolean }> {
    return this.exclusive(async () => {
      // Наявна тека в іншому регістрі використовується як є.
      const folder = await this.canonicalFolder(sanitizeFolder(path));
      const created = folder !== "" && !(await this.fs.exists(this.abs(folder)));
      await this.ensureFolderFs(folder);
      return { path: folder, created };
    });
  }

  createFolder(path: string): Promise<{ path: string }> {
    return this.exclusive(async () => {
      const folder = sanitizeFolder(path);
      if (folder === "") throw new NotesError("invalid", "Folder name is empty");
      const existing = await this.canonicalFolder(folder);
      if (await this.fs.exists(this.abs(existing))) {
        throw new NotesError("conflict", `Folder ${existing} already exists`);
      }
      await this.ensureFolderFs(folder);
      return { path: folder };
    });
  }

  private requireFolder(path: string): string {
    const folder = folderPath(path);
    if (folder === "") throw new NotesError("invalid", "The vault root cannot be changed");
    const known = this.knownFolder(folder);
    if (!this.folders.has(known)) throw new NotesError("not_found", `Folder ${path} not found`);
    return known;
  }

  /** Перенести вміст `from` (теку) у `to`; повертає мапу нотаток старий → новий шлях. */
  private async moveTree(from: string, to: string): Promise<Map<string, string>> {
    await this.fs.rename(this.abs(from), this.abs(to));
    const moved = new Map<string, string>();
    for (const path of [...this.notes.keys()]) {
      if (isInside(path, from)) moved.set(path, to + path.slice(from.length));
    }
    for (const [a] of moved) this.unindex(a);
    for (const [, b] of moved) await this.reindexFile(b);
    for (const f of [...this.folders]) {
      if (isInside(f, from)) {
        this.folders.delete(f);
        this.folders.add(to + f.slice(from.length));
      }
    }
    return moved;
  }

  renameFolder(
    path: string,
    name: string,
  ): Promise<{ path: string; moved: number; updatedNotes: string[] }> {
    return this.exclusive(async () => {
      const from = this.requireFolder(path);
      const newName = sanitizeName(name, "");
      if (newName === "") throw new NotesError("invalid", "Folder name is empty");
      const to = joinRel(parentOf(from), newName);
      if (to === from) return { path: to, moved: 0, updatedNotes: [] };
      const sameIgnoringCase = to.toLowerCase() === from.toLowerCase();
      const existing = await this.canonicalFolder(to);
      if (!sameIgnoringCase && (await this.fs.exists(this.abs(existing)))) {
        throw new NotesError("conflict", `Folder ${existing} already exists`);
      }
      const { moved, updatedNotes } = await this.preservingLinks(() => this.moveTree(from, to));
      return { path: to, moved: moved.size, updatedNotes };
    });
  }

  deleteFolder(
    path: string,
    mode: "empty" | "moveToParent",
  ): Promise<{ path: string; moved: number; updatedNotes: string[] }> {
    return this.exclusive(async () => {
      const folder = this.requireFolder(path);
      const entries = await this.fs.list(this.abs(folder));
      const visible = entries.filter((e) => !isHiddenSegment(e.name));
      if (mode === "empty") {
        if (visible.length > 0) {
          throw new NotesError("conflict", `Folder ${folder} is not empty`);
        }
        if (entries.length > 0) {
          // Приховане (`.obsidian`, залишки `.tmp`) мовчки не знищуємо.
          throw new NotesError(
            "hidden_entries",
            `Folder ${folder} contains hidden entries: ${entries.map((e) => e.name).join(", ")}`,
          );
        }
        await this.fs.remove(this.abs(folder));
        for (const f of [...this.folders]) if (isInside(f, folder)) this.folders.delete(f);
        return { path: folder, moved: 0, updatedNotes: [] };
      }
      const parent = parentOf(folder);
      const { moved, updatedNotes } = await this.preservingLinks(async () => {
        const all = new Map<string, string>();
        // Усе, зокрема приховане, переїжджає в батьківську теку — нічого не губиться.
        for (const e of entries) {
          const from = joinRel(folder, e.name);
          const dot = e.isDir ? -1 : e.name.lastIndexOf(".");
          const base = dot > 0 ? e.name.slice(0, dot) : e.name;
          const ext = dot > 0 ? e.name.slice(dot) : "";
          const to = joinRel(parent, await this.uniqueName(parent, base, ext));
          if (e.isDir) {
            for (const [a, b] of await this.moveTree(from, to)) all.set(a, b);
          } else {
            await this.fs.rename(this.abs(from), this.abs(to));
            if (this.notes.has(from)) {
              this.unindex(from);
              await this.reindexFile(to);
              all.set(from, to);
            }
          }
        }
        await this.fs.remove(this.abs(folder));
        this.folders.delete(folder);
        return all;
      });
      return { path: folder, moved: moved.size, updatedNotes };
    });
  }
}

const invalidFrontMatter = (path: string) =>
  new NotesError(
    "frontmatter_invalid",
    `Front matter of ${path} is not valid YAML for this app; fix it in a text editor first`,
  );

function cleanTags(tags: string[]): string[] {
  return [...new Set(tags.map(normalizeTag).filter((t) => t !== ""))];
}

const stores = new WeakMap<VaultFs, Map<string, NotesStore>>();

/** Один індекс на пару (ФС, корінь сховища) — живе між викликами команд. */
export function notesStore(fs: VaultFs, root: string): NotesStore {
  let byRoot = stores.get(fs);
  if (!byRoot) {
    byRoot = new Map();
    stores.set(fs, byRoot);
  }
  let store = byRoot.get(root);
  if (!store) {
    store = new NotesStore(fs, root);
    byRoot.set(root, store);
  }
  return store;
}
