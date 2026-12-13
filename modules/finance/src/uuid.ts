/**
 * UUIDv5 (RFC 9562, SHA-1 від namespace + імені) — детерміновані id типових записів
 * `finance.setup`, щоб однакові рядки з двох пристроїв зливались LWW, а не дублювались.
 * WebCrypto (`crypto.subtle`) є і в Node, і в WebView, тож залежність не потрібна.
 */
export const FINANCE_NAMESPACE = "4f0d6a2e-8c1b-4e57-9a3d-2b6f1c7e9d40";

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

function parseUuid(uuid: string): Uint8Array {
  const h = uuid.replace(/-/g, "");
  if (!/^[0-9a-f]{32}$/i.test(h)) throw new Error(`Bad UUID ${uuid}`);
  return Uint8Array.from(h.match(/../g) as string[], (b) => Number.parseInt(b, 16));
}

export async function uuidv5(name: string, namespace = FINANCE_NAMESPACE): Promise<string> {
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

/** Стабільні ключі типових записів. */
export const setupKeys = {
  category: (kind: string, name: string) => `fin:cat:${kind}:${name}`,
  account: () => "fin:acc:default",
  setting: (key: string) => `fin:set:${key}`,
};
