import { readFileSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { CounterStore } from "@study/core";

/** Лічильники цього ПК (ліміти провайдерів, спроби) у `~/.config/lifeos/counters.json`; ніколи не в `Inbox/`. */
export class FileCounterStore implements CounterStore {
  private readonly values: Record<string, number>;
  private dirty = false;

  constructor(private readonly path: string) {
    try {
      this.values = JSON.parse(readFileSync(path, "utf8")) as Record<string, number>;
    } catch {
      this.values = {};
    }
  }

  read(key: string): number {
    return this.values[key] ?? 0;
  }

  write(key: string, value: number): void {
    if (value === 0) delete this.values[key];
    else this.values[key] = value;
    this.dirty = true;
  }

  async save(): Promise<void> {
    if (!this.dirty) return;
    await mkdir(dirname(this.path), { recursive: true });
    await writeFile(`${this.path}.tmp`, JSON.stringify(this.values));
    await rename(`${this.path}.tmp`, this.path);
  }
}
