/** Те, що плагін `share-target` віддає з Android Share (поля як у `SharePayload` специфікації). */
export interface SharedFile {
  path: string;
  name: string;
  mime?: string | null;
  size?: number | null;
}

export interface SharePayload {
  text?: string | null;
  subject?: string | null;
  files: SharedFile[];
}

/** Файл, вибраний у діалозі «Додати файли». */
export interface PickedFile {
  path: string;
  name: string;
  mime?: string;
  size: number;
}

/** Результат діалогу: прочитані файли і скільки не вдалося прочитати. */
export interface PickedFiles {
  files: PickedFile[];
  skipped: number;
}

/** Android Share: забрати чергу, повернутися в додаток-джерело, дізнатися про новий Share. */
export interface ShareHost {
  /** `true` лише в Tauri на Android; інакше `listen` не підписується, `take` дає `null`. */
  readonly supported: boolean;
  /** Забирає чергу плагіна (очищає її). */
  take(): Promise<SharePayload | null>;
  /** Повертає користувача в додаток, з якого шарили. Після цього activity може бути знищена. */
  finish(): Promise<void>;
  /** Підписка на сигнал `share-received` (без даних); повертає функцію відписки. */
  listen(onShare: () => void): Promise<() => void>;
}

/** Хост без Share (десктоп). */
export const noShareHost: ShareHost = {
  supported: false,
  take: async () => null,
  finish: async () => {},
  listen: async () => () => {},
};

export const isAndroid = (): boolean => /Android/.test(globalThis.navigator?.userAgent ?? "");

type Core = typeof import("@tauri-apps/api/core");

/** Адаптер плагіна `share-target` (Tauri). Викликається лише всередині Tauri. */
export function tauriShareHost(core: Core): ShareHost {
  const supported = isAndroid();
  if (!supported) return noShareHost;
  const event = "share-received";
  return {
    supported,
    take: () => core.invoke<SharePayload | null>("plugin:share-target|take"),
    finish: () => core.invoke<void>("plugin:share-target|finish"),
    async listen(onShare) {
      const channel = new core.Channel<unknown>();
      channel.onmessage = () => onShare();
      await core.invoke("plugin:share-target|register_listener", { event, handler: channel });
      return () => {
        void core
          .invoke("plugin:share-target|remove_listener", { event, channelId: channel.id })
          .catch(() => {});
      };
    },
  };
}
