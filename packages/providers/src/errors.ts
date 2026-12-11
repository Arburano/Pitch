/** Помилки зовнішніх провайдерів (Share-Archive docs/providers.md). */
export type ProviderErrorKind =
  | "missing_key"
  | "invalid_key"
  | "quota"
  | "network"
  | "blocked"
  | "bad_response"
  | "download_failed";

export class ProviderError extends Error {
  constructor(
    readonly kind: ProviderErrorKind,
    message: string,
  ) {
    super(message);
    this.name = `ProviderError(${kind})`;
  }
}

/** Немає збереженого ключа провайдера. */
export class MissingKey extends ProviderError {
  constructor(message: string) {
    super("missing_key", message);
  }
}

/** Провайдер не прийняв ключ. */
export class InvalidKey extends ProviderError {
  constructor(message: string) {
    super("invalid_key", message);
  }
}

/** Безкоштовна квота вичерпана; повторити не раніше `retryAt`. */
export class QuotaExceeded extends ProviderError {
  constructor(
    message: string,
    readonly retryAt: Date,
  ) {
    super("quota", message);
  }
}

/** Немає зв'язку або провайдер тимчасово недоступний. */
export class NetworkError extends ProviderError {
  constructor(message: string) {
    super("network", message);
  }
}

/** Провайдер відмовився обробляти вміст (фільтри безпеки). */
export class ContentBlocked extends ProviderError {
  constructor(message: string) {
    super("blocked", message);
  }
}

/** Запит або відповідь — не те, що очікувалося. */
export class BadResponse extends ProviderError {
  constructor(message: string) {
    super("bad_response", message);
  }
}

/** Завантажувач нічого не отримав за цим URL (приватне, видалене, не відео). */
export class DownloadFailed extends ProviderError {
  constructor(
    message: string,
    /** Сторінка є, але відео на ній немає (фото-пост, текстовий твіт). */
    readonly noVideo = false,
  ) {
    super("download_failed", message);
  }
}
