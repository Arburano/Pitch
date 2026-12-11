import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Proposal, ProposalStore } from "@study/commands";

/**
 * Пропозиції агента — файли `<dir>/<id>.json`. Лежать у `Inbox/proposals/`, тож Syncthing
 * доставляє їх на телефон, де користувач підтверджує зміну в UI.
 */
export class FileProposalStore implements ProposalStore {
  constructor(private readonly dir: string) {}

  async save(p: Proposal): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const path = join(this.dir, `${p.id}.json`);
    await writeFile(`${path}.tmp`, `${JSON.stringify(p, null, 2)}\n`);
    await rename(`${path}.tmp`, path);
  }

  async list(): Promise<Proposal[]> {
    let names: string[];
    try {
      names = await readdir(this.dir);
    } catch {
      return [];
    }
    const out: Proposal[] = [];
    for (const n of names.filter((n) => n.endsWith(".json")).sort()) {
      const p = await this.get(n.slice(0, -5));
      if (p) out.push(p);
    }
    return out;
  }

  async get(id: string): Promise<Proposal | null> {
    if (!/^[0-9a-f-]+$/.test(id)) return null;
    try {
      return JSON.parse(await readFile(join(this.dir, `${id}.json`), "utf8")) as Proposal;
    } catch {
      return null;
    }
  }

  async remove(id: string): Promise<void> {
    if (/^[0-9a-f-]+$/.test(id)) await rm(join(this.dir, `${id}.json`), { force: true });
  }
}
