/**
 * Забирає пости, які Telegram-бот (Apps Script, `services/tg-inbox`) зберіг на Google Drive,
 * і кладе їх в архів: текст, файли, тема форуму → тема архіву. Після збереження — `ack`,
 * і скрипт прибирає їх з Drive.
 */
import { BadResponse, type HttpClient, InvalidKey, jsonOf, NetworkError } from "@study/providers";
import { join, type Vault, type VaultFs } from "@study/vault";
import { z } from "zod";

const mediaSchema = z.object({
  name: z.string(),
  mime: z.string().optional(),
  size: z.number().optional(),
  tooBig: z.boolean().optional(),
  driveId: z.string().optional(),
});

const captureSchema = z.object({
  id: z.string(),
  date: z.string(),
  text: z.string(),
  topic: z.string().optional(),
  origin: z.string().optional(),
  media: z.array(mediaSchema),
});

export type TelegramCapture = z.infer<typeof captureSchema>;

/** Клієнт веб-застосунку скрипта: адреса `…/exec` і ключ `API_KEY`. */
export class TelegramInbox {
  constructor(private readonly opts: { http: HttpClient; url: string; key: string }) {}

  private async post(body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const res = await this.opts.http.request({
      method: "POST",
      url: this.opts.url,
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ key: this.opts.key, ...body }),
      timeoutMs: 120_000,
    });
    if (res.status >= 500) throw new NetworkError(`Telegram inbox script: HTTP ${res.status}`);
    const j = jsonOf(res);
    if (typeof j !== "object" || j === null)
      throw new BadResponse("Telegram inbox script: not JSON");
    const o = j as Record<string, unknown>;
    if (o.error === "unauthorized") throw new InvalidKey("Telegram inbox: wrong API_KEY");
    if (o.ok !== true) throw new BadResponse(`Telegram inbox: ${String(o.error ?? "failed")}`);
    return o;
  }

  async list(): Promise<TelegramCapture[]> {
    const o = await this.post({ action: "list" });
    return z.array(captureSchema).parse(o.captures ?? []);
  }

  async file(id: string): Promise<{ name: string; mime?: string; bytes: Uint8Array }> {
    const o = await this.post({ action: "file", id });
    const base64 = typeof o.base64 === "string" ? o.base64 : "";
    return {
      name: String(o.name ?? id),
      ...(typeof o.mime === "string" ? { mime: o.mime } : {}),
      bytes: Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)),
    };
  }

  async ack(ids: string[]): Promise<void> {
    if (ids.length > 0) await this.post({ action: "ack", ids });
  }
}

/** Примітка до запису: звідки переслано і що файл не влазить у бот. */
export function captureNote(c: TelegramCapture): string | undefined {
  const parts = [
    c.origin ? `Telegram: ${c.origin}` : "",
    ...c.media
      .filter((m) => m.tooBig)
      .map((m) => `${m.name}: over 20 MB, not downloaded by the bot`),
  ].filter(Boolean);
  return parts.length > 0 ? parts.join("\n") : undefined;
}

export interface PullResult {
  saved: number;
  duplicates: number;
  failed: { id: string; error: string }[];
}

/**
 * Кожен запис: файли → тимчасова тека → `createItem`; тема за назвою (немає — створюється).
 * Підтверджуються лише збережені записи; невдалі лишаються на Drive до наступного разу.
 */
export async function pullTelegram(
  inbox: TelegramInbox,
  vault: Vault,
  fs: VaultFs,
): Promise<PullResult> {
  const result: PullResult = { saved: 0, duplicates: 0, failed: [] };
  const done: string[] = [];
  const projects = await vault.listProjects();
  for (const c of await inbox.list()) {
    const staging = join(vault.root, ".cache", "telegram", c.id);
    try {
      await fs.mkdir(staging);
      const files = [];
      for (const m of c.media) {
        if (!m.driveId || m.tooBig) continue;
        const f = await inbox.file(m.driveId);
        const path = join(staging, m.name);
        await fs.writeBytes(path, f.bytes);
        files.push({ path, name: m.name, ...(m.mime ? { mime: m.mime } : {}) });
      }
      let projectId: string | undefined;
      if (c.topic) {
        const name = c.topic.trim().toLocaleLowerCase();
        let project = projects.find((p) => p.name.trim().toLocaleLowerCase() === name);
        if (!project) {
          project = await vault.createProject(c.topic.trim(), {
            description: "Topic from the Telegram group",
          });
          projects.push(project);
        }
        projectId = project.id;
      }
      const note = captureNote(c);
      const text = c.text.trim() === "" && files.length === 0 ? (note ?? "") : c.text;
      if (text === "" && files.length === 0) {
        done.push(c.id);
        continue;
      }
      const r = await vault.createItem({
        text,
        files,
        ...(note && text !== note ? { note } : {}),
        ...(projectId ? { projectId } : {}),
      });
      if (r.type === "duplicate") result.duplicates++;
      else result.saved++;
      done.push(c.id);
    } catch (e) {
      result.failed.push({ id: c.id, error: e instanceof Error ? e.message : String(e) });
    } finally {
      await fs.remove(staging, { recursive: true });
    }
  }
  await inbox.ack(done);
  return result;
}
