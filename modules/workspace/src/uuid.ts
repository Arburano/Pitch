import { uuidv5 as baseUuidv5 } from "@study/commands";

/**
 * UUIDv5 (RFC 9562, SHA-1 від namespace + імені) — детерміновані id, щоб той самий рядок,
 * створений двічі (подвійний тап, два пристрої), після синку злився LWW, а не продублювався.
 */
export const WORKSPACE_NAMESPACE = "8b3e2f61-5c7a-4d09-b1e4-6a9f0c2d7e53";

export const uuidv5 = (name: string, namespace = WORKSPACE_NAMESPACE): Promise<string> =>
  baseUuidv5(name, namespace);

/** Ключ наступного екземпляра повторюваної задачі: один екземпляр породжує не більше одного. */
export const nextOccurrenceKey = (taskId: string) => `ws:next:${taskId}`;
