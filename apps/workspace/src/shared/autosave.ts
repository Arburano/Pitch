export type SaveStatus = "saved" | "dirty" | "saving" | "error" | "conflict";

export interface AutosaverOptions {
  /** Записати тіло; повертає новий `updated` файлу (база наступного запису). */
  save(body: string, baseUpdated: string | null | undefined): Promise<string | null>;
  /** Помилка — конфлікт (файл змінено деінде)? */
  isConflict(e: unknown): boolean;
  onStatus(status: SaveStatus, error: unknown): void;
  /** Початковий `updated` файлу; `undefined` — без перевірки конфлікту. */
  base: string | null | undefined;
  delayMs?: number;
}

/**
 * Автозбереження одного документа. Записи йдуть строго по черзі (`queue`): кожен виклик
 * `flush()` додає в кінець черги «злити все, що чекає», тож таймер, Ctrl+S, вихід із редактора
 * й розмонтування не запускають паралельних записів, і кожен запис бере `updated`, який повернув
 * попередній (без хибних конфліктів). Однаковий зміст двічі не пишеться.
 */
export class Autosaver {
  private pending: string | null = null;
  private lastSaved: string | null = null;
  private base: string | null | undefined;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private queue: Promise<boolean> = Promise.resolve(true);
  private status: SaveStatus = "saved";
  private readonly delay: number;

  constructor(private readonly opts: AutosaverOptions) {
    this.base = opts.base;
    this.delay = opts.delayMs ?? 800;
  }

  private set(status: SaveStatus, error: unknown = null) {
    this.status = status;
    this.opts.onStatus(status, error);
  }

  get current(): SaveStatus {
    return this.status;
  }

  /** Є незбережений текст. */
  get dirty(): boolean {
    return this.pending !== null && this.pending !== this.lastSaved;
  }

  change(text: string): void {
    this.pending = text;
    // Конфлікт лишається видимим, доки користувач не вирішить його.
    if (this.status !== "conflict") this.set("dirty");
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.delay);
  }

  /** Записати все, що чекає. `true` — збережено (або нічого не було), `false` — помилка/конфлікт. */
  flush(): Promise<boolean> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.queue = this.queue.then(() => this.drain());
    return this.queue;
  }

  /** Конфлікт: зберегти свою версію поверх файлу. */
  overwrite(): Promise<boolean> {
    this.base = undefined;
    return this.flush();
  }

  private async drain(): Promise<boolean> {
    while (this.pending !== null) {
      const body = this.pending;
      if (body === this.lastSaved) {
        this.pending = null;
        break;
      }
      this.set("saving");
      try {
        this.base = await this.opts.save(body, this.base);
        this.lastSaved = body;
        if (this.pending === body) this.pending = null;
      } catch (e) {
        this.set(this.opts.isConflict(e) ? "conflict" : "error", e);
        return false;
      }
    }
    this.set("saved");
    return true;
  }
}
