import { NetworkError } from "./errors";

/**
 * HTTP для логіки провайдерів (docs/port/CONVENTIONS.md, «Мережа»): у додатку —
 * `fetch` з `tauri-plugin-http` (без CORS, хости обмежені capabilities), у CLI й тестах — глобальний `fetch`.
 */
export interface HttpRequest {
  method?: "GET" | "POST";
  url: string;
  headers?: Record<string, string>;
  body?: string | Uint8Array | FormData;
  timeoutMs?: number;
  /** `manual` — не йти за переадресацією (вихід із сесії Instagram видно як 302). */
  redirect?: "follow" | "manual";
  /** Обрізати відповідь до стількох байтів. */
  maxBytes?: number;
}

export interface HttpResponse {
  status: number;
  /** URL після переадресацій. */
  url: string;
  /** Заголовок за ім'ям у будь-якому регістрі. */
  header(name: string): string | null;
  bytes: Uint8Array;
}

export interface HttpClient {
  request(req: HttpRequest): Promise<HttpResponse>;
}

export function textOf(res: HttpResponse): string {
  return new TextDecoder("utf-8").decode(res.bytes);
}

export function jsonOf(res: HttpResponse): unknown {
  try {
    return JSON.parse(textOf(res));
  } catch {
    return null;
  }
}

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

/** `HttpClient` над будь-якою реалізацією `fetch`. Помилка з'єднання → `NetworkError`. */
export function fetchClient(
  fetchImpl: FetchFn = (i, init) => globalThis.fetch(i, init),
): HttpClient {
  return {
    async request(req) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), req.timeoutMs ?? 30_000);
      try {
        const res = await fetchImpl(req.url, {
          method: req.method ?? "GET",
          ...(req.headers ? { headers: req.headers } : {}),
          ...(req.body !== undefined ? { body: req.body as BodyInit } : {}),
          redirect: req.redirect ?? "follow",
          signal: controller.signal,
        });
        let bytes = new Uint8Array(await res.arrayBuffer());
        if (req.maxBytes !== undefined && bytes.length > req.maxBytes)
          bytes = bytes.subarray(0, req.maxBytes);
        return {
          status: res.status,
          url: res.url || req.url,
          header: (n) => res.headers.get(n),
          bytes,
        };
      } catch (e) {
        throw new NetworkError(
          controller.signal.aborted ? "Timed out" : e instanceof Error ? e.message : String(e),
        );
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/** Відповідь для тестів і mock-платформи. */
export function response(
  status: number,
  body: string | Uint8Array,
  headers: Record<string, string> = {},
  url = "https://example.com/",
): HttpResponse {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    status,
    url,
    header: (n) => lower[n.toLowerCase()] ?? null,
    bytes: typeof body === "string" ? new TextEncoder().encode(body) : body,
  };
}
