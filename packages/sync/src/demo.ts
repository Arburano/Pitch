import type { SyncTransport } from "./client";
import type { SyncRequest, WireChangeDto } from "./protocol";

/** Ключ демо-конектора (браузер): інший ключ — помилка «unauthorized», щоб показати стан помилки. */
export const DEMO_SYNC_KEY = "demo-key";

/**
 * Конектор GAS у пам'яті для браузерного демо: той самий протокол (`@study/sync`), LWW за rev,
 * курсор = порядковий номер; мережі немає, справжній аркуш не чіпається. Живе до перезавантаження.
 */
export function createDemoConnector({
  delayMs = 300,
}: {
  delayMs?: number;
} = {}): (url: string) => SyncTransport {
  let seq = 0;
  const rows = new Map<string, { seq: number; device: string; change: WireChangeDto }>();
  return () => ({
    async send(raw: SyncRequest) {
      // Затримка мережі — видно стан «Синхронізую…».
      await new Promise((r) => setTimeout(r, delayMs));
      if (raw.apiKey !== DEMO_SYNC_KEY) {
        return { ok: false, error: "unauthorized", message: "Wrong API key" };
      }
      let accepted = 0;
      for (const change of raw.changes) {
        const key = `${change.table}:${String(change.row.id)}`;
        const prev = rows.get(key);
        if (prev && String(prev.change.row.rev) >= String(change.row.rev)) continue;
        rows.set(key, { seq: ++seq, device: raw.deviceId, change });
        accepted++;
      }
      const out = [...rows.values()]
        .filter((r) => r.seq > raw.cursor && r.device !== raw.deviceId)
        .sort((a, b) => a.seq - b.seq);
      return {
        ok: true,
        v: 1,
        cursor: Math.max(raw.cursor, seq),
        changes: out.map((r) => r.change),
        hasMore: false,
        accepted,
      };
    },
  });
}
