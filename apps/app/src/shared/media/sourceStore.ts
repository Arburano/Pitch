import { type Cue, classifyMediaUrl, parseSubtitles } from "@study/core";
import { create } from "zustand";

/**
 * Вибране джерело для плеєра на час сесії: локальний файл стає blob-URL (працює і в браузері,
 * і у WebView Tauri), пряме посилання — як є. Історія й позиція перегляду — у БД (history.ts).
 */
export type VideoSource =
  | {
      kind: "file" | "hls";
      url: string;
      name: string;
      /** Розмір локального файлу, байти (разом з ім'ям впізнає той самий файл наступного разу). */
      size?: number;
      /** blob-URL звільнити при заміні. */
      revoke: boolean;
    }
  | { kind: "youtube"; youtubeId: string; start: number; name: string; revoke: false };

export interface SubtitleTrack {
  name: string;
  cues: Cue[];
  /** Відео, з яким субтитри вже дивились (`sourceKey`); null — щойно вибрані, ще не прив'язані. */
  videoKey: string | null;
}

/** Як джерело записується в `media` (kind + `youtube_id` / `source_ref`). */
export function mediaRef(video: VideoSource): { kind: "youtube" | "local" | "url"; ref: string } {
  if (video.kind === "youtube") return { kind: "youtube", ref: video.youtubeId };
  if (video.revoke) return { kind: "local", ref: `${video.name}|${video.size ?? 0}` };
  return { kind: "url", ref: video.url };
}

/** Стабільний ключ джерела: для прив'язки субтитрів до відео. */
export function sourceKey(video: VideoSource): string {
  const { kind, ref } = mediaRef(video);
  return `${kind}:${ref}`;
}

interface PlayerSourceState {
  video: VideoSource | null;
  subtitles: SubtitleTrack | null;
  /** Ручне зміщення субтитрів, мс (+ — пізніше). */
  offsetMs: number;
  setVideoFile: (file: File) => void;
  /** false — посилання не розпізнано (не http(s)). */
  setVideoUrl: (url: string) => boolean;
  /** Повертає кількість реплік (0 — файл не розпізнано, трек не змінюється). */
  setSubtitleText: (name: string, text: string) => number;
  /** Уже розібрані репліки (наприклад, доріжка YouTube). */
  setSubtitleCues: (name: string, cues: Cue[]) => number;
  setOffset: (ms: number) => void;
  /** «Дивитися»: прив'язати щойно вибрані субтитри до поточного відео. */
  confirm: () => void;
}

/**
 * Нове відео: субтитри, з якими дивились попереднє відео, скидаються (інакше до нового
 * ролика підставлялись би старі). Щойно вибрані (ще не прив'язані) лишаються.
 */
function withVideo(state: PlayerSourceState, video: VideoSource): Partial<PlayerSourceState> {
  const subs = state.subtitles;
  if (!subs || subs.videoKey === null || subs.videoKey === sourceKey(video)) return { video };
  return { video, subtitles: null, offsetMs: 0 };
}

function release(video: VideoSource | null) {
  if (video?.revoke) URL.revokeObjectURL(video.url);
}

export const usePlayerSource = create<PlayerSourceState>((set, get) => ({
  video: null,
  subtitles: null,
  offsetMs: 0,
  setVideoFile: (file) => {
    release(get().video);
    const video: VideoSource = {
      kind: "file",
      url: URL.createObjectURL(file),
      name: file.name,
      size: file.size,
      revoke: true,
    };
    set(withVideo(get(), video));
  },
  setVideoUrl: (input) => {
    const media = classifyMediaUrl(input);
    if (!media) return false;
    release(get().video);
    let video: VideoSource;
    if (media.kind === "youtube") {
      video = {
        kind: "youtube",
        youtubeId: media.id,
        start: media.start,
        name: `YouTube · ${media.id}`,
        revoke: false,
      };
    } else {
      const path = new URL(media.url).pathname.split("/").filter(Boolean);
      const name = decodeURIComponent(path.at(-1) ?? media.url);
      video = { kind: media.kind, url: media.url, name, revoke: false };
    }
    set(withVideo(get(), video));
    return true;
  },
  setSubtitleText: (name, text) => {
    const cues = parseSubtitles(text, name);
    if (cues.length === 0) return 0;
    set({ subtitles: { name, cues, videoKey: null }, offsetMs: 0 });
    return cues.length;
  },
  setSubtitleCues: (name, cues) => {
    if (cues.length === 0) return 0;
    set({ subtitles: { name, cues, videoKey: null }, offsetMs: 0 });
    return cues.length;
  },
  setOffset: (offsetMs) => set({ offsetMs }),
  confirm: () => {
    const { video, subtitles } = get();
    if (video && subtitles && subtitles.videoKey === null) {
      set({ subtitles: { ...subtitles, videoKey: sourceKey(video) } });
    }
  },
}));

/** Посилання, яке плеєр уміє відкрити: файл, HLS (.m3u8) чи YouTube — лише http(s). */
export function isPlayableUrl(value: string): boolean {
  return classifyMediaUrl(value) !== null;
}
