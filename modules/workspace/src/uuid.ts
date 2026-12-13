/**
 * UUIDv5 (RFC 9562, SHA-1 від namespace + імені) — детерміновані id, щоб той самий рядок,
 * створений двічі (подвійний тап, два пристрої), після синку злився LWW, а не продублювався.
 * WebCrypto (`crypto.subtle`) є і в Node, і в WebView, тож залежність не потрібна.
 */
export const WORKSPACE_NAMESPACE = "8b3e2f61-5c7a-4d09-b1e4-6a9f0c2d7e53";

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

function parseUuid(uuid: string): Uint8Array {
  const h = uuid.replace(/-/g, "");
  if (!/^[0-9a-f]{32}$/i.test(h)) throw new Error(`Bad UUID ${uuid}`);
  return Uint8Array.from(h.match(/../g) as string[], (b) => Number.parseInt(b, 16));
}

export async function uuidv5(name: string, namespace = WORKSPACE_NAMESPACE): Promise<string> {
  const ns = parseUuid(namespace);
  const nameBytes = new TextEncoder().encode(name);
  const data = new Uint8Array(ns.length + nameBytes.length);
  data.set(ns);
  data.set(nameBytes, ns.length);
  const b = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-1", data)).slice(0, 16);
  b[6] = ((b[6] as number) & 0x0f) | 0x50;
  b[8] = ((b[8] as number) & 0x3f) | 0x80;
  const s = hex(b);
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}

/** Ключ наступного екземпляра повторюваної задачі: один екземпляр породжує не більше одного. */
export const nextOccurrenceKey = (taskId: string) => `ws:next:${taskId}`;
