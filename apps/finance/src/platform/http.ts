import { type HttpGet, MARKET_USER_AGENT } from "@study/finance-module";

/** Сигнатура `fetch` з `@tauri-apps/plugin-http` (лише те, що потрібно). */
export type PluginFetch = (
  url: string,
  init: {
    method: "GET";
    headers: Record<string, string>;
    connectTimeout: number;
    signal: AbortSignal;
  },
) => Promise<{ status: number; text(): Promise<string> }>;

/** Таймаут усього запиту: провайдер, що «завис», не тримає екран. */
const TIMEOUT_MS = 15_000;

/**
 * `HttpGet` для ринку поверх plugin-http (Rust-клієнт, без CORS). Хости обмежує scope у
 * `src-tauri/capabilities/default.json`; URL поза ним plugin відхиляє — це як «мережа недоступна».
 * User-Agent — свій: Yahoo відповідає 429 на типовий `tauri-plugin-http/…`.
 */
export function pluginHttp(load: () => Promise<PluginFetch>): HttpGet {
  return async (url) => {
    const fetch = await load();
    const res = await fetch(url, {
      method: "GET",
      headers: { "User-Agent": MARKET_USER_AGENT, Accept: "application/json" },
      connectTimeout: 10_000,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return { status: res.status, body: await res.text() };
  };
}
