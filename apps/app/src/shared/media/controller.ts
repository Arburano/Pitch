/**
 * Спільний інтерфейс керування відео для плеєра: `<video>` (файл, пряме посилання, HLS)
 * і вбудований YouTube. Субтитри, автопауза й хоткеї працюють однаково з обома.
 */
/** `unlinked` — вбудований програвач не відповідає на команди (відео грає, але без синхронізації). */
export type MediaEvent = "play" | "pause" | "seeked" | "meta" | "error" | "unlinked";

export interface MediaController {
  /** Поточна позиція, с. */
  readonly currentTime: number;
  /** Тривалість, с (0 — ще невідома). */
  readonly duration: number;
  readonly paused: boolean;
  play(): void;
  pause(): void;
  seek(seconds: number): void;
  /** Швидкість 0,5…2. */
  setRate(rate: number): void;
  /** Поточний кадр для картки; null — не можна (YouTube, чужий сервер, звук). */
  frame(): Promise<Blob | null>;
  on(event: MediaEvent, cb: () => void): () => void;
  destroy(): void;
}

class Emitter {
  private handlers = new Map<MediaEvent, Set<() => void>>();
  on(event: MediaEvent, cb: () => void) {
    const set = this.handlers.get(event) ?? new Set();
    set.add(cb);
    this.handlers.set(event, set);
    return () => set.delete(cb);
  }
  emit(event: MediaEvent) {
    for (const cb of this.handlers.get(event) ?? []) cb();
  }
  clear() {
    this.handlers.clear();
  }
}

/** `<video>`: файл, прямий URL; HLS — нативно (Safari/Android) або через hls.js (MSE). */
export function htmlVideoController(
  el: HTMLMediaElement,
  src: string,
  hls: boolean,
): MediaController {
  const emitter = new Emitter();
  let destroyed = false;
  let hlsInstance: { destroy(): void } | null = null;

  const forward: [keyof HTMLMediaElementEventMap, MediaEvent][] = [
    ["play", "play"],
    ["pause", "pause"],
    ["ended", "pause"],
    ["seeked", "seeked"],
    ["loadedmetadata", "meta"],
    ["error", "error"],
  ];
  const listeners = forward.map(([from, to]) => {
    const fn = () => emitter.emit(to);
    el.addEventListener(from, fn);
    return () => el.removeEventListener(from, fn);
  });

  if (hls && !el.canPlayType("application/vnd.apple.mpegurl")) {
    // hls.js підвантажується лише для потоків — не збільшує стартовий бандл.
    void import("hls.js").then(({ default: Hls }) => {
      if (destroyed) return;
      if (!Hls.isSupported()) {
        emitter.emit("error");
        return;
      }
      const instance = new Hls({ enableWorker: true });
      instance.on(Hls.Events.ERROR, (_e, data) => {
        if (data.fatal) emitter.emit("error");
      });
      instance.loadSource(src);
      instance.attachMedia(el);
      hlsInstance = instance;
    });
  } else {
    el.src = src;
  }

  return {
    get currentTime() {
      return el.currentTime;
    },
    get duration() {
      return Number.isFinite(el.duration) ? el.duration : 0;
    },
    get paused() {
      return el.paused;
    },
    play: () => void el.play().catch(() => emitter.emit("pause")),
    pause: () => el.pause(),
    seek: (s) => {
      el.currentTime = Math.max(0, s);
    },
    setRate: (rate) => {
      el.preservesPitch = true;
      el.playbackRate = rate;
      // нове джерело скидає швидкість до типової
      el.defaultPlaybackRate = rate;
    },
    frame: () => captureFrame(el),
    on: (event, cb) => emitter.on(event, cb),
    destroy: () => {
      destroyed = true;
      for (const off of listeners) off();
      hlsInstance?.destroy();
      emitter.clear();
    },
  };
}

/** Кадр шириною до 480 px. Відео з чужого сервера «забруднює» canvas — тоді null. */
async function captureFrame(el: HTMLMediaElement): Promise<Blob | null> {
  if (!(el instanceof HTMLVideoElement) || el.videoWidth === 0) return null;
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 480 / el.videoWidth);
    canvas.width = Math.round(el.videoWidth * scale);
    canvas.height = Math.round(el.videoHeight * scale);
    canvas.getContext("2d")?.drawImage(el, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", 0.8));
  } catch {
    return null;
  }
}

/** Адреса вбудованого програвача: youtube-nocookie, керування через postMessage. */
export function youTubeEmbedUrl(id: string, start: number, origin: string): string {
  const params = new URLSearchParams({
    enablejsapi: "1",
    origin,
    widget_referrer: origin,
    playsinline: "1",
    rel: "0",
    modestbranding: "1",
    // власні субтитри й клавіші — свої, вбудовані YouTube вимикаємо
    cc_load_policy: "0",
    disablekb: "1",
    iv_load_policy: "3",
  });
  if (start > 0) params.set("start", String(Math.floor(start)));
  return `https://www.youtube-nocookie.com/embed/${id}?${params}`;
}

const YT_ORIGINS = new Set(["https://www.youtube-nocookie.com", "https://www.youtube.com"]);
enum YtState {
  Ended = 0,
  Playing = 1,
  Paused = 2,
  Buffering = 3,
}

/**
 * YouTube без завантаження скрипта iframe_api у наш документ: той самий протокол
 * postMessage, яким користується iframe_api (`listening` → `infoDelivery` / `onStateChange`,
 * команди `playVideo`, `pauseVideo`, `seekTo`). Повідомлення приймаються лише від
 * цього iframe й доменів YouTube. Позиція між оновленнями (~4 рази/с) інтерполюється.
 */
export function youTubeController(iframe: HTMLIFrameElement): MediaController {
  const emitter = new Emitter();
  let time = 0;
  let timeAt = performance.now();
  let duration = 0;
  let state: number = -1;
  let ready = false;
  // після pause() позиція заморожена до відповіді програвача
  let frozen = false;
  let handshake: ReturnType<typeof setInterval> | undefined;
  let noLink: ReturnType<typeof setTimeout> | undefined;

  const send = (func: string, args: unknown[] = []) =>
    iframe.contentWindow?.postMessage(
      JSON.stringify({ event: "command", func, args, id: 1, channel: "widget" }),
      "*",
    );

  const setState = (next: number) => {
    if (next === state) return;
    const wasPlaying = state === YtState.Playing;
    state = next;
    if (next === YtState.Playing) emitter.emit("play");
    else if (wasPlaying && next !== YtState.Buffering) emitter.emit("pause");
  };

  const onMessage = (e: MessageEvent) => {
    // Лише домени YouTube; джерело — наш iframe (деякі WebView не віддають `source`).
    if (!YT_ORIGINS.has(e.origin)) return;
    if (e.source && e.source !== iframe.contentWindow) return;
    let data: { event?: string; info?: unknown };
    try {
      data = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
    } catch {
      return;
    }
    if (data.event === "onReady" || data.event === "initialDelivery") {
      if (!ready) {
        ready = true;
        clearInterval(handshake);
        clearTimeout(noLink);
        // Свої клікабельні субтитри замість вбудованих YouTube.
        send("unloadModule", ["captions"]);
        send("unloadModule", ["cc"]);
      }
    }
    if (data.event === "onError") emitter.emit("error");
    if (data.event === "onStateChange" && typeof data.info === "number") setState(data.info);
    if (
      (data.event === "infoDelivery" || data.event === "initialDelivery") &&
      data.info &&
      typeof data.info === "object"
    ) {
      const info = data.info as { currentTime?: number; duration?: number; playerState?: number };
      if (typeof info.currentTime === "number" && !frozen) {
        time = info.currentTime;
        timeAt = performance.now();
      }
      if (typeof info.duration === "number" && info.duration > 0 && info.duration !== duration) {
        duration = info.duration;
        emitter.emit("meta");
      }
      if (typeof info.playerState === "number") setState(info.playerState);
    }
  };

  const listen = () =>
    iframe.contentWindow?.postMessage(
      JSON.stringify({ event: "listening", id: 1, channel: "widget" }),
      "*",
    );
  window.addEventListener("message", onMessage);
  // Рукостискання: повторюємо, доки програвач не відповість (і до, і після події load).
  const startHandshake = () => {
    listen();
    clearInterval(handshake);
    handshake = setInterval(() => (ready ? clearInterval(handshake) : listen()), 250);
  };
  const onLoad = () => {
    startHandshake();
    clearTimeout(noLink);
    noLink = setTimeout(() => {
      if (!ready) emitter.emit("unlinked");
    }, 10_000);
  };
  startHandshake();
  iframe.addEventListener("load", onLoad);

  return {
    get currentTime() {
      return state === YtState.Playing && !frozen
        ? time + (performance.now() - timeAt) / 1000
        : time;
    },
    get duration() {
      return duration;
    },
    get paused() {
      return state !== YtState.Playing && state !== YtState.Buffering;
    },
    play: () => {
      frozen = false;
      send("playVideo");
    },
    pause: () => {
      // позицію фіксуємо одразу, не чекаючи відповіді — для точної паузи на слові
      if (state === YtState.Playing && !frozen) time += (performance.now() - timeAt) / 1000;
      timeAt = performance.now();
      frozen = true;
      send("pauseVideo");
    },
    seek: (s) => {
      time = Math.max(0, s);
      timeAt = performance.now();
      send("seekTo", [time, true]);
      emitter.emit("seeked");
    },
    setRate: (rate) => send("setPlaybackRate", [rate]),
    frame: async () => null,
    on: (event, cb) => emitter.on(event, cb),
    destroy: () => {
      clearInterval(handshake);
      clearTimeout(noLink);
      window.removeEventListener("message", onMessage);
      iframe.removeEventListener("load", onLoad);
      emitter.clear();
    },
  };
}
