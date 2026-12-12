import { uuidv7 } from "@study/core";
import {
  type BackupOptions,
  createBackup,
  restoreBackup,
  restoreBackupWith,
  writeBackup,
} from "./backup";
import type { BackupIo } from "./backupIo";
import { type BackupPlan, type BackupPolicy, planBackup } from "./backupPolicy";
import { type Board, boardFromJson, boardToJson, emptyBoard } from "./board";
import { mergeByFields, mergeItem } from "./conflicts";
import { canonicalizeUrl, type DetectedSource, detectSource, firstUrl, isBareUrl } from "./detect";
import { basename, extension, join, stem, type VaultFs } from "./fs";
import { Item, ItemEntry, type Json, PIPELINE_STEPS, type StepState } from "./item";
import { Project } from "./project";
import { SYNC_CONFLICT } from "./queue";
import { slugify } from "./slugify";
import { Source } from "./source";
import { writeStignore } from "./stignore";
import { hasSpeech, vttToText } from "./vtt";

/**
 * `schemaVersion`, що пишеться в `item.json`. v2 додає лише необов'язкові поля, v3 — `ai.outline`,
 * v4 — `skipVideo`. Старі файли читаються як є й оновлюються при наступному записі.
 */
export const ITEM_SCHEMA_VERSION = 4;

/** Файл, який крок `fetch` завантажив у тимчасову теку. */
export interface FetchedFile {
  path: string;
  /** Ім'я в `media/`, напр. `video.mp4`. */
  name: string;
  role: "video" | "audio" | "thumbnail" | "subtitles" | "image";
  mime?: string;
  durationSec?: number;
}

/** Локальний файл, який треба скопіювати в запис. */
export interface CaptureFile {
  path: string;
  name: string;
  mime?: string;
}

/** Те, що прийшло з Share, буфера, поля посилання чи вибору файлів. */
export interface CaptureInput {
  /** Текст або URL, зберігається дослівно в `raw.txt`. */
  text?: string;
  files?: CaptureFile[];
  /** Коментар користувача (`userNote`). */
  note?: string;
  /** Тема, обрана вручну; немає — «Авто» (вирішує класифікатор). */
  projectId?: string;
  /** «Не завантажувати»: лише прев'ю й опис відео. */
  skipVideo?: boolean;
}

export type CreateResult = { type: "created"; item: Item } | { type: "duplicate"; item: Item };

export type DeviceKind = "phone" | "pc";

export interface VaultOptions {
  deviceKind: DeviceKind;
  clock?: () => Date;
}

const LAYERS = new Set(["factcheck.json", "translation.json"]);

const MIME: Record<string, string> = {
  ".pdf": "application/pdf",
  ".md": "text/markdown",
  ".markdown": "text/markdown",
  ".txt": "text/plain",
  ".csv": "text/csv",
  ".json": "application/json",
  ".html": "text/html",
  ".htm": "text/html",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".heic": "image/heic",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".ogg": "audio/ogg",
  ".opus": "audio/opus",
  ".mkv": "video/x-matroska",
  ".vtt": "text/vtt",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".epub": "application/epub+zip",
};

export function mimeFor(name: string): string | undefined {
  return MIME[extension(name)];
}

/**
 * Читає й пише теку `Inbox/` (Share-Archive docs/data-model.md).
 * Кожен запис іде спершу в `*.tmp` і перейменовується на місце, тож напівзаписаний
 * `item.json` ніколи не бачать ні читачі, ні Syncthing.
 */
export class Vault {
  readonly deviceKind: DeviceKind;
  private readonly clock: () => Date;

  constructor(
    private readonly fs: VaultFs,
    /** Тека `Inbox/`. */
    readonly root: string,
    options: VaultOptions,
  ) {
    this.deviceKind = options.deviceKind;
    this.clock = options.clock ?? (() => new Date());
  }

  private get itemsDir() {
    return join(this.root, "items");
  }
  private get projectsDir() {
    return join(this.root, "projects");
  }
  private get trashDir() {
    return join(this.root, "trash");
  }
  private get sourcesDir() {
    return join(this.root, "sources");
  }
  private get boardsDir() {
    return join(this.root, "boards");
  }

  private now(): string {
    return this.clock().toISOString();
  }

  // ─────────────────────────────────────────────── items

  /** Зберігає вхід як новий запис з усіма кроками `pending`; дубль голого посилання не пише. */
  async createItem(input: CaptureInput): Promise<CreateResult> {
    const files = input.files ?? [];
    const text = input.text?.trim() ?? "";
    if (text === "" && files.length === 0)
      throw new Error("Nothing to save: no text and no files.");
    const url = text === "" ? null : firstUrl(text);
    const canonical = url === null ? null : canonicalizeUrl(url);

    if (canonical && files.length === 0 && isBareUrl(text)) {
      const existing = await this.findByUrl(canonical.toString());
      if (existing) return { type: "duplicate", item: existing };
    }

    const now = this.now();
    const created = this.clock();
    const id = uuidv7(created.getTime());
    const dir = this.itemDirFor(created, id);
    await this.fs.mkdir(dir);

    const media: Json[] = [];
    if (files.length > 0) {
      const mediaDir = join(dir, "media");
      await this.fs.mkdir(mediaDir);
      const used = new Set<string>();
      for (const f of files) {
        const name = uniqueName(safeName(f.name), used);
        const target = join(mediaDir, name);
        await this.fs.copy(f.path, target);
        const entry: Json = { file: `media/${name}`, sha256: await this.fs.sha256(target) };
        const mime = f.mime ?? mimeFor(name);
        if (mime !== undefined) entry.mime = mime;
        entry.bytes = await this.fs.size(target);
        media.push(entry);
      }
    }

    if (text !== "") await this.writeAtomic(join(dir, "raw.txt"), text);

    const detected = url === null ? null : detectSource(url);
    const kind = kindFor(text, media, detected);
    const hasAv = media.some((m) => /^(video|audio)\//.test((m.mime as string | undefined) ?? ""));
    const note = input.note?.trim();

    const status: Record<string, StepState> = {};
    for (const s of PIPELINE_STEPS) status[s] = "pending";
    // Нічого завантажувати чи слухати.
    if (url === null) status.fetch = "skipped";
    if (url === null && !hasAv) status.transcribe = "skipped";

    const json: Json = {
      schemaVersion: ITEM_SCHEMA_VERSION,
      id,
      createdAt: now,
      createdOn: this.deviceKind,
      kind,
    };
    if (url !== null && detected && canonical) {
      json.source = {
        platform: detected.platform,
        url: url.toString(),
        ...(canonical.toString() !== url.toString() ? { canonicalUrl: canonical.toString() } : {}),
      };
    } else if (kind === "answer") {
      json.source = { platform: "ai_chat" };
    }
    if (note) json.userNote = note;
    json.status = status;
    if (media.length > 0) json.media = media;
    if (input.projectId !== undefined)
      json.projects = [{ id: input.projectId, primary: true, by: "user" }];
    if (input.skipVideo && url !== null) json.skipVideo = true;
    json.pinned = false;
    json.fields = {
      ...(note ? { userNote: now } : {}),
      ...(input.projectId !== undefined ? { projects: now } : {}),
    };
    json.deletedAt = null;
    await this.writeJson(join(dir, "item.json"), json);
    return { type: "created", item: new Item(json, dir) };
  }

  /** Усі не видалені записи, найновіші першими, з текстами. */
  async listItems(): Promise<ItemEntry[]> {
    const entries: ItemEntry[] = [];
    for (const dir of await this.itemDirs()) {
      const item = await this.readItemFile(join(dir, "item.json"));
      if (!item || item.deleted) continue;
      entries.push(await this.entry(item));
    }
    entries.sort((a, b) => {
      const byTime = b.item.createdAt.getTime() - a.item.createdAt.getTime();
      return byTime !== 0 ? byTime : b.item.id.localeCompare(a.item.id);
    });
    return entries;
  }

  async readItem(id: string): Promise<Item | null> {
    const dir = await this.findItemDir(id);
    return dir === null ? null : this.readItemFile(join(dir, "item.json"));
  }

  async readEntry(id: string): Promise<ItemEntry | null> {
    const item = await this.readItem(id);
    return item === null ? null : this.entry(item);
  }

  /** Перший не видалений запис з таким канонічним URL. */
  async findByUrl(canonicalUrl: string): Promise<Item | null> {
    for (const e of await this.listItems()) {
      const u = e.item.canonicalUrl;
      if (
        u !== undefined &&
        URL.canParse(u) &&
        canonicalizeUrl(new URL(u)).toString() === canonicalUrl
      ) {
        return e.item;
      }
    }
    return null;
  }

  /** Ставить поля верхнього рівня і штампує `fields.<name>` поточним часом. */
  async updateItem(id: string, changes: Json): Promise<Item> {
    const dir = await this.findItemDir(id);
    if (dir === null) throw new Error(`Item ${id} not found`);
    const path = join(dir, "item.json");
    const item = await this.readItemFile(path);
    if (!item) throw new Error(`Item ${id} is unreadable`);
    const json: Json = { ...item.json };
    const now = this.now();
    const fields: Json = { ...((json.fields as Json | undefined) ?? {}) };
    for (const [k, v] of Object.entries(changes)) {
      json[k] = v;
      fields[k] = now;
    }
    json.fields = fields;
    // Старі версії лише додавали необов'язкові поля: оновлення — це просто номер.
    json.schemaVersion = ITEM_SCHEMA_VERSION;
    await this.writeJson(path, json);
    return new Item(json, dir);
  }

  /** Ставить стан кроку (з останньою помилкою) і додаткові зміни одним записом. */
  async setStep(
    id: string,
    step: string,
    state: StepState,
    opts: { error?: string; changes?: Json; otherSteps?: Record<string, StepState> } = {},
  ): Promise<Item> {
    const item = await this.readItem(id);
    if (!item) throw new Error(`Item ${id} not found`);
    const errors: Json = { ...item.errors };
    if (opts.error === undefined) delete errors[step];
    else errors[step] = opts.error;
    return this.updateItem(id, {
      ...opts.changes,
      status: { ...item.status, ...opts.otherSteps, [step]: state },
      errors,
    });
  }

  /**
   * Зберігає результат `fetch`: файли з тимчасової теки переносяться в `media/` (файли користувача
   * не перезаписуються), текст — у `content.md`, метадані — у `source.info.json`, поля `source` зливаються.
   */
  async saveFetched(
    id: string,
    opts: {
      files?: FetchedFile[];
      content?: string;
      info?: Json;
      source?: Json;
      kind?: string;
    } = {},
  ): Promise<Item> {
    const item = await this.readItem(id);
    if (!item) throw new Error(`Item ${id} not found`);
    const media = ((item.json.media as Json[] | undefined) ?? []).map((m) => ({ ...m }));
    const files = opts.files ?? [];
    if (files.length > 0) {
      const mediaDir = join(item.dirPath, "media");
      await this.fs.mkdir(mediaDir);
      const used = new Set(media.map((m) => basename(m.file as string).toLowerCase()));
      const roles = new Set(media.map((m) => m.role));
      const hashes = new Set(media.map((m) => m.sha256));
      for (const f of files) {
        const digest = await this.fs.sha256(f.path);
        // Повторне завантаження додає лише відсутнє; картинки поста розрізняються вмістом.
        const seen = f.role === "image" ? hashes.has(digest) : roles.has(f.role);
        if (seen) {
          await this.fs.remove(f.path);
          continue;
        }
        roles.add(f.role);
        hashes.add(digest);
        const name = uniqueName(safeName(f.name), used);
        const target = join(mediaDir, name);
        await this.fs.rename(f.path, target);
        const entry: Json = { file: `media/${name}`, sha256: digest };
        const mime = f.mime ?? mimeFor(name);
        if (mime !== undefined) entry.mime = mime;
        entry.bytes = await this.fs.size(target);
        entry.role = f.role;
        if (f.durationSec !== undefined) entry.durationSec = f.durationSec;
        media.push(entry);
      }
    }
    if (opts.content !== undefined && opts.content.trim() !== "") {
      await this.writeAtomic(join(item.dirPath, "content.md"), `${opts.content.trim()}\n`);
    }
    const infoPath = join(item.dirPath, "source.info.json");
    if (opts.info !== undefined && !(await this.fs.exists(infoPath)))
      await this.writeJson(infoPath, opts.info);
    const mergedSource: Json = { ...((item.json.source as Json | undefined) ?? {}) };
    for (const [k, v] of Object.entries(opts.source ?? {})) if (v != null) mergedSource[k] = v;
    return this.setStep(id, "fetch", "done", {
      changes: {
        ...(media.length > 0 ? { media } : {}),
        source: mergedSource,
        ...(opts.kind !== undefined ? { kind: opts.kind } : {}),
      },
      otherSteps: reopen(item, "enrich"),
    });
  }

  /** Пише `transcript.vtt` (похідний шар) і позначає `transcribe` виконаним; готовий `enrich` перезапускається. */
  async saveTranscript(id: string, vtt: string, language?: string): Promise<Item> {
    const item = await this.readItem(id);
    if (!item) throw new Error(`Item ${id} not found`);
    await this.writeAtomic(join(item.dirPath, "transcript.vtt"), vtt);
    return this.setStep(id, "transcribe", "done", {
      changes:
        language === undefined
          ? {}
          : { source: { ...((item.json.source as Json | undefined) ?? {}), language } },
      otherSteps: reopen(item, "enrich"),
    });
  }

  setPinned(id: string, pinned: boolean): Promise<Item> {
    return this.updateItem(id, { pinned });
  }

  /** Замінює теми запису на обрані користувачем. */
  setProjects(id: string, projectIds: string[]): Promise<Item> {
    return this.updateItem(id, {
      projects: projectIds.map((p, i) => ({ id: p, primary: i === 0, by: "user" })),
    });
  }

  /** М'яке видалення: `deletedAt` + перенесення теки в `trash/`. */
  async deleteItem(id: string): Promise<void> {
    const item = await this.updateItem(id, { deletedAt: this.now() });
    await this.fs.mkdir(this.trashDir);
    await this.fs.rename(item.dirPath, join(this.trashDir, item.id));
  }

  // ─────────────────────────────────────────────── trash

  async listTrash(): Promise<ItemEntry[]> {
    const out: ItemEntry[] = [];
    for (const d of await this.fs.list(this.trashDir)) {
      if (!d.isDir) continue;
      const item = await this.readItemFile(join(this.trashDir, d.name, "item.json"));
      if (item) out.push(await this.entry(item));
    }
    return out.sort((a, b) => deletedAt(b.item).getTime() - deletedAt(a.item).getTime());
  }

  async restoreItem(id: string): Promise<void> {
    const from = join(this.trashDir, id);
    const item = await this.readItemFile(join(from, "item.json"));
    if (!item) throw new Error(`Item ${id} is not in the trash`);
    const target = this.itemDirFor(item.createdAt, id);
    await this.fs.mkdir(join(target, ".."));
    await this.fs.rename(from, target);
    await this.updateItem(id, { deletedAt: null });
  }

  async purgeItem(id: string): Promise<void> {
    await this.fs.remove(join(this.trashDir, id), { recursive: true });
  }

  /** Очищує кошик (або лише записи, видалені до `olderThan`). Повертає кількість. */
  async emptyTrash(olderThan?: Date): Promise<number> {
    let removed = 0;
    for (const e of await this.listTrash()) {
      if (olderThan && deletedAt(e.item).getTime() >= olderThan.getTime()) continue;
      await this.purgeItem(e.item.id);
      removed++;
    }
    return removed;
  }

  purgeExpiredTrash(days = 30): Promise<number> {
    return this.emptyTrash(new Date(this.clock().getTime() - days * 86_400_000));
  }

  // ─────────────────────────────────────────────── backup, sync

  /** Zip усього `Inbox/` (без `*.tmp`, `*.partial`, `.cache/`). */
  createBackup(options?: BackupOptions): Promise<Uint8Array> {
    return createBackup(this.fs, this.root, options);
  }

  /** Додає з zip відсутні записи й теми, нічого не перезаписує; повертає кількість доданих записів. */
  restoreBackup(zip: Uint8Array, options?: BackupOptions): Promise<number> {
    return restoreBackup(this.fs, this.root, zip, options);
  }

  /** Які файли піде в копію за політикою пристрою (див. `planBackup`). */
  async planBackup(policy: BackupPolicy, now: Date = this.clock()): Promise<BackupPlan> {
    return planBackup(
      this.fs,
      this.root,
      await this.listItems(),
      await this.listProjects(),
      policy,
      now,
    );
  }

  /**
   * Копія за політикою через `io` (потоково в CLI / Rust). Кидає `BackupTooLargeError`, якщо
   * план більший за `policy.maxBytes` — тоді нічого не пишеться.
   */
  async writeBackup(
    io: BackupIo,
    dest: string,
    policy: BackupPolicy,
    options: { now?: Date; onProgress?: (done: number, total: number) => void } = {},
  ): Promise<{ bytes: number; plan: BackupPlan }> {
    const plan = await this.planBackup(policy, options.now ?? this.clock());
    const { bytes } = await writeBackup(io, this.root, dest, plan, options.onProgress);
    return { bytes, plan };
  }

  /** Відновлення з файлу `zipPath` через `io`: лише відсутнє, нічого не перезаписує. */
  restoreBackupFrom(io: BackupIo, zipPath: string): Promise<number> {
    return restoreBackupWith(this.fs, this.root, io, zipPath);
  }

  /** Перезаписує `Inbox/.stignore` для Syncthing. */
  writeStignore(): Promise<void> {
    return writeStignore(this.fs, this.root);
  }

  // ─────────────────────────────────────────────── boards

  async readBoard(topicId: string): Promise<Board> {
    const path = join(this.boardsDir, `${safeName(topicId)}.json`);
    const j = await this.readJson(path);
    return j ? boardFromJson(topicId, j) : emptyBoard(topicId);
  }

  async writeBoard(board: Board): Promise<void> {
    await this.fs.mkdir(this.boardsDir);
    await this.writeJson(
      join(this.boardsDir, `${safeName(board.topicId)}.json`),
      boardToJson(board, this.now()),
    );
  }

  // ─────────────────────────────────────────────── projects

  async listProjects(): Promise<Project[]> {
    const out: Project[] = [];
    for (const f of await this.fs.list(this.projectsDir)) {
      if (f.isDir || !f.name.endsWith(".json")) continue;
      const j = await this.readJson(join(this.projectsDir, f.name));
      if (j) out.push(new Project(j));
    }
    return out.sort((a, b) => compareLower(a.name, b.name));
  }

  /** Створює `projects/<slug>.json`; slug виводиться з назви. */
  async createProject(
    name: string,
    opts: { description?: string; localOnly?: boolean } = {},
  ): Promise<Project> {
    await this.fs.mkdir(this.projectsDir);
    const id = await this.freeSlug(this.projectsDir, slugify(name) || "topic");
    const now = this.now();
    const json: Json = {
      schemaVersion: 1,
      id,
      name: name.trim(),
      description: (opts.description ?? "").trim(),
      localOnly: opts.localOnly ?? false,
      archived: false,
      fields: { name: now, description: now, localOnly: now },
    };
    await this.writeJson(join(this.projectsDir, `${id}.json`), json);
    return new Project(json);
  }

  async updateProject(id: string, changes: Json): Promise<Project> {
    return new Project(
      await this.stampFile(join(this.projectsDir, `${id}.json`), changes, `Topic ${id} not found`),
    );
  }

  /** Приватна тема: її записи ніколи не йдуть в AI API. */
  setProjectLocalOnly(id: string, localOnly: boolean): Promise<Project> {
    return this.updateProject(id, { localOnly });
  }

  // ─────────────────────────────────────────────── sources

  async listSources(): Promise<Source[]> {
    const out: Source[] = [];
    for (const f of await this.fs.list(this.sourcesDir)) {
      if (f.isDir || !f.name.endsWith(".json")) continue;
      const j = await this.readJson(join(this.sourcesDir, f.name));
      if (j && typeof j.id === "string" && typeof j.type === "string") out.push(new Source(j));
    }
    return out.sort((a, b) => compareLower(a.name, b.name));
  }

  async addSource(opts: {
    type: string;
    handle: string;
    name?: string;
    about?: string;
  }): Promise<Source> {
    await this.fs.mkdir(this.sourcesDir);
    const id = await this.freeSlug(
      this.sourcesDir,
      slugify(`${opts.type}-${opts.handle}`) || "source",
    );
    const now = this.now();
    const json: Json = { schemaVersion: 1, id, type: opts.type, handle: opts.handle.trim() };
    if (opts.name?.trim()) json.name = opts.name.trim();
    Object.assign(json, {
      about: (opts.about ?? "").trim(),
      access: "free",
      watch: "daily",
      trust: 2,
      fields: { watch: now, about: now },
    });
    await this.writeJson(join(this.sourcesDir, `${id}.json`), json);
    return new Source(json);
  }

  async updateSource(id: string, changes: Json): Promise<Source> {
    return new Source(
      await this.stampFile(join(this.sourcesDir, `${id}.json`), changes, `Source ${id} not found`),
    );
  }

  async deleteSource(id: string): Promise<void> {
    await this.fs.remove(join(this.sourcesDir, `${id}.json`));
  }

  // ─────────────────────────────────────────────── AI layers

  /** Пише AI-шар поруч з `item.json` (напр. `factcheck.json`). Оригінал не чіпається. */
  async writeItemLayer(id: string, name: string, json: Json): Promise<void> {
    if (!LAYERS.has(name)) throw new Error(`Unknown layer ${name}`);
    const dir = await this.findItemDir(id);
    if (dir === null) throw new Error(`Item ${id} not found`);
    await this.writeJson(join(dir, name), json);
  }

  async readItemLayer(id: string, name: string): Promise<Json | null> {
    const dir = await this.findItemDir(id);
    return dir === null ? null : this.readJson(join(dir, name));
  }

  // ─────────────────────────────────────────────── sync conflicts

  /**
   * Зливає конфліктні копії Syncthing (`*.sync-conflict-…`) записів, тем, джерел і мудбордів
   * з основними файлами й видаляє копії. Повертає кількість злитих файлів.
   */
  async resolveConflicts(): Promise<number> {
    let merged = 0;
    const dirs = [...(await this.itemDirs()), this.projectsDir, this.sourcesDir, this.boardsDir];
    for (const t of await this.fs.list(this.trashDir))
      if (t.isDir) dirs.push(join(this.trashDir, t.name));
    for (const dir of dirs) {
      for (const f of await this.fs.list(dir)) {
        if (f.isDir || !SYNC_CONFLICT.test(f.name) || !f.name.endsWith(".json")) continue;
        const conflictPath = join(dir, f.name);
        const mainPath = join(dir, f.name.replace(SYNC_CONFLICT, ""));
        const other = await this.readJson(conflictPath);
        const main = await this.readJson(mainPath);
        if (other) {
          let result: Json;
          if (!main) result = other;
          else if (dir.startsWith(this.boardsDir)) {
            result = String(other.updatedAt ?? "") > String(main.updatedAt ?? "") ? other : main;
          } else if (mainPath.endsWith("/item.json")) result = mergeItem(main, other);
          else result = mergeByFields(main, other);
          await this.writeJson(mainPath, result);
        }
        await this.fs.remove(conflictPath);
        merged++;
      }
    }
    return merged;
  }

  // ─────────────────────────────────────────────── helpers

  private itemDirFor(created: Date, id: string): string {
    const y = String(created.getUTCFullYear()).padStart(4, "0");
    const m = String(created.getUTCMonth() + 1).padStart(2, "0");
    return join(this.itemsDir, y, m, id);
  }

  /** Теки записів `items/YYYY/MM/<id>`. */
  private async itemDirs(): Promise<string[]> {
    const out: string[] = [];
    for (const y of await this.fs.list(this.itemsDir)) {
      if (!y.isDir) continue;
      for (const m of await this.fs.list(join(this.itemsDir, y.name))) {
        if (!m.isDir) continue;
        for (const d of await this.fs.list(join(this.itemsDir, y.name, m.name))) {
          if (d.isDir) out.push(join(this.itemsDir, y.name, m.name, d.name));
        }
      }
    }
    return out;
  }

  private async findItemDir(id: string): Promise<string | null> {
    const trashed = join(this.trashDir, id);
    if (await this.fs.exists(trashed)) return trashed;
    return (await this.itemDirs()).find((d) => basename(d) === id) ?? null;
  }

  private async readItemFile(path: string): Promise<Item | null> {
    const j = await this.readJson(path);
    return j ? new Item(j, path.slice(0, path.lastIndexOf("/"))) : null;
  }

  /** JSON-об'єкт з файлу; `null`, якщо файлу немає або він зламаний (напр. конфлікт синхронізації). */
  private async readJson(path: string): Promise<Json | null> {
    try {
      const j: unknown = JSON.parse(await this.fs.readText(path));
      return j && typeof j === "object" && !Array.isArray(j) ? (j as Json) : null;
    } catch {
      return null;
    }
  }

  private async entry(item: Item): Promise<ItemEntry> {
    const read = async (name: string, max: number) => {
      const path = join(item.dirPath, name);
      return (await this.fs.exists(path)) ? this.fs.readTextPrefix(path, max) : "";
    };
    const vtt = await read("transcript.vtt", 2 * 1024 * 1024);
    const spoken = vtt === "" ? "" : vttToText(vtt);
    return new ItemEntry(
      item,
      await this.readText(item),
      await read("content.md", 256 * 1024),
      // Старі транскрипти музики («Ah», «you») не показуються й не використовуються.
      hasSpeech(spoken) ? spoken : "",
    );
  }

  /** `raw.txt`, інакше перший текстовий файл медіа (до 64 КБ). */
  private async readText(item: Item): Promise<string> {
    const raw = join(item.dirPath, "raw.txt");
    if (await this.fs.exists(raw)) return this.fs.readText(raw);
    for (const m of item.media) {
      if (m.isText && (await this.fs.exists(m.absolutePath)))
        return this.fs.readTextPrefix(m.absolutePath, 64 * 1024);
    }
    return "";
  }

  private async stampFile(path: string, changes: Json, missing: string): Promise<Json> {
    const current = await this.readJson(path);
    if (!current) throw new Error(missing);
    const json: Json = { ...current };
    const now = this.now();
    const fields: Json = { ...((json.fields as Json | undefined) ?? {}) };
    for (const [k, v] of Object.entries(changes)) {
      json[k] = v;
      fields[k] = now;
    }
    json.fields = fields;
    await this.writeJson(path, json);
    return json;
  }

  private async freeSlug(dir: string, slug: string): Promise<string> {
    let candidate = slug;
    for (let i = 2; await this.fs.exists(join(dir, `${candidate}.json`)); i++)
      candidate = `${slug}-${i}`;
    return candidate;
  }

  private writeJson(path: string, json: Json): Promise<void> {
    return this.writeAtomic(path, `${JSON.stringify(json, null, 2)}\n`);
  }

  private async writeAtomic(path: string, content: string): Promise<void> {
    const tmp = `${path}.tmp`;
    await this.fs.writeText(tmp, content);
    await this.fs.rename(tmp, path);
  }
}

/** Крок назад у `pending`, якщо він уже працював на старішому вмісті. */
function reopen(item: Item, step: "enrich"): Record<string, StepState> {
  return item.status[step] === "done" ? { [step]: "pending" } : {};
}

function deletedAt(item: Item): Date {
  const raw = item.json.deletedAt;
  const d = typeof raw === "string" ? new Date(raw) : null;
  return d && !Number.isNaN(d.getTime()) ? d : item.createdAt;
}

function compareLower(a: string, b: string): number {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x < y ? -1 : x > y ? 1 : 0;
}

function kindFor(text: string, media: Json[], detected: DetectedSource | null): string {
  if (media.length > 0) {
    const mimes = media.map((m) => (m.mime as string | undefined) ?? "");
    if (mimes.every((m) => m.startsWith("image/"))) return "image";
    if (mimes.every((m) => m.startsWith("video/"))) return "video";
    if (mimes.every((m) => m.startsWith("audio/"))) return "audio";
    return "file";
  }
  if (detected && isBareUrl(text)) return detected.platform === "web" ? "link" : detected.kind;
  if (detected?.platform === "ai_chat") return "answer";
  return "text";
}

function safeName(name: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are not allowed in file names
  const base = basename(name).replace(/[\\/:*?"<>|\x00-\x1F]/g, "_");
  return base === "" ? "file" : base;
}

function uniqueName(name: string, used: Set<string>): string {
  let candidate = name;
  const s = stem(name);
  const ext = name.slice(s.length);
  for (let i = 2; used.has(candidate.toLowerCase()); i++) candidate = `${s}-${i}${ext}`;
  used.add(candidate.toLowerCase());
  return candidate;
}
