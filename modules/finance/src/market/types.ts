/**
 * Ринкові дані Finance: котирування, історія цін і курси валют. Код фіч бачить лише інтерфейс
 * `MarketData` (через `FinanceCtx.market`) — жодних HTTP-клієнтів. Провайдери (`providers.ts`)
 * отримують `HttpGet` від платформи: у Tauri — plugin-http зі scope на точні хости, у браузерному
 * демо — фікстури, у тестах — записані відповіді.
 */

export const HISTORY_RANGES = ["1m", "3m", "6m", "1y"] as const;
export type HistoryRange = (typeof HISTORY_RANGES)[number];

/** Клас активу для маршрутизації провайдерів: крипта йде до CoinGecko, решта — до Yahoo. */
export type MarketAsset = "security" | "crypto";

export interface Quote {
  symbol: string;
  /** Повна назва («Vanguard S&P 500 ETF»), якщо провайдер її дає. */
  name: string | null;
  /** Валюта ціни (ISO 4217). */
  currency: string;
  /** Десятковий рядок. */
  price: string;
  /** Закриття попереднього дня (десятковий рядок), якщо відоме. */
  prevClose: string | null;
  /** Зміна за день у базисних пунктах (1 bp = 0,01%). */
  changeBp: number | null;
  /** Момент ціни за даними провайдера (ISO 8601 UTC). */
  asOf: string;
  source: string;
}

export interface PricePoint {
  /** YYYY-MM-DD. */
  date: string;
  /** Ціна закриття, десятковий рядок. */
  close: string;
}

export interface PriceHistory {
  symbol: string;
  currency: string;
  range: HistoryRange;
  /** За зростанням дати, по одній точці на день. */
  points: PricePoint[];
  asOf: string;
  source: string;
}

export interface FxRate {
  from: string;
  to: string;
  /** Дата, на яку питали (YYYY-MM-DD). */
  date: string;
  /** Скільки одиниць `to` за 1 одиницю `from`, десятковий рядок. */
  rate: string;
  /** На яку дату/момент курс насправді (ISO 8601): НБУ — дата курсу, Yahoo — час котирування. */
  asOf: string;
  source: string;
}

/** GET-запит платформи. Виняток — мережа недоступна; інакше статус і тіло. */
export type HttpGet = (url: string) => Promise<{ status: number; body: string }>;

/** User-Agent для запитів ринку (Yahoo відповідає 429 на невідомий клієнт). */
export const MARKET_USER_AGENT = "Mozilla/5.0 (compatible; LifeOS-Finance/0.1)";

export type MarketErrorCode =
  | "not_found"
  | "network"
  | "bad_response"
  | "unsupported"
  | "throttled";

export class MarketError extends Error {
  constructor(
    readonly code: MarketErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "MarketError";
  }
}

/** Один провайдер; методи кидають `MarketError`. Чого провайдер не вміє — `unsupported`. */
export interface MarketProvider {
  readonly id: string;
  /** Підпис для людини: «Yahoo Finance», «НБУ». */
  readonly label: string;
  quote(symbol: string, asset: MarketAsset): Promise<Quote>;
  history(symbol: string, range: HistoryRange, asset: MarketAsset): Promise<PriceHistory>;
  fxRate(from: string, to: string, date: string): Promise<FxRate>;
}

/**
 * Результат для фіч: ніколи не виняток. `stale` — значення з кешу, бо свіжого отримати не вдалося
 * (офлайн, провайдер недоступний) або воно з попереднього дня.
 */
export type MarketResult<T> =
  | {
      ok: true;
      value: T;
      /** Мс UTC, коли значення отримано з мережі. */
      fetchedAt: number;
      stale: boolean;
      /** Свіже значення отримати не вдалося — чому (для підпису «дані застаріли»). */
      error?: MarketErrorCode;
    }
  | { ok: false; error: MarketErrorCode; message: string };

export interface MarketOptions {
  /** Ігнорувати кеш дня (кнопка «Оновити»). */
  force?: boolean;
  /** Лише кеш, без мережі (швидке читання для списків). */
  cacheOnly?: boolean;
}

/** Ринкові дані з кешем на календарний день. Методи ніколи не кидають. */
export interface MarketData {
  quote(symbol: string, asset?: MarketAsset, opts?: MarketOptions): Promise<MarketResult<Quote>>;
  history(
    symbol: string,
    range: HistoryRange,
    asset?: MarketAsset,
    opts?: MarketOptions,
  ): Promise<MarketResult<PriceHistory>>;
  fxRate(
    from: string,
    to: string,
    date: string,
    opts?: MarketOptions,
  ): Promise<MarketResult<FxRate>>;
}

/**
 * Джерело курсів валют (налаштування `fxSource`, F9): `nbu` — НБУ → Yahoo (типово), `yahoo` —
 * Yahoo → НБУ, `manual` — операції й підписки не беруть курс автоматично (вводиться вручну);
 * оцінка позицій «Заощаджень» і далі бере курс з ринку.
 */
export const FX_SOURCES = ["nbu", "yahoo", "manual"] as const;
export type FxSource = (typeof FX_SOURCES)[number];
