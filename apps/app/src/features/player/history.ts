import { isFinished, resumePosition } from "@study/core";
import { createRepository, schema } from "@study/db";
import { getLocalStore } from "../../shared/data/localStore";
import { activityLogged } from "../../shared/sync/useAutoSync";
import { mediaRef, type VideoSource } from "./sourceStore";

/**
 * Історія перегляду в синхронізованих таблицях `media` → `media_episode` → `media_progress`
 * (docs/ARCHITECTURE.md §4). Поки одне відео = одна «серія»; серіали з каталогу — пізніше.
 */
async function repos() {
  const store = await getLocalStore();
  return {
    media: createRepository(store, schema.media),
    episodes: createRepository(store, schema.mediaEpisode),
    progress: createRepository(store, schema.mediaProgress),
    activity: createRepository(store, schema.activityLog),
  };
}

export interface OpenedMedia {
  episodeId: string;
  /** Звідки продовжити, мс; null — з початку. */
  resumeMs: number | null;
}

/** Знайти або створити запис для джерела; повернути, з якого місця продовжити. */
export async function openMedia(video: VideoSource): Promise<OpenedMedia> {
  const r = await repos();
  const { kind, ref } = mediaRef(video);
  const all = await r.media.list();
  let item = all.find((m) =>
    kind === "youtube"
      ? m.kind === "youtube" && m.youtubeId === ref
      : m.kind === kind && m.sourceRef === ref,
  );
  item ??= await r.media.insert({
    kind,
    title: video.name,
    youtubeId: kind === "youtube" ? ref : null,
    sourceRef: kind === "youtube" ? null : ref,
  });
  const episodes = await r.episodes.list();
  const episode =
    episodes.find((e) => e.mediaId === item.id) ??
    (await r.episodes.insert({ mediaId: item.id, title: video.name }));
  const progress = (await r.progress.list()).find((p) => p.episodeId === episode.id);
  return {
    episodeId: episode.id,
    resumeMs: progress
      ? resumePosition(progress.positionMs, episode.durationMs ?? null, progress.finished)
      : null,
  };
}

/** Зберегти позицію (і тривалість серії, коли стала відома). */
export async function saveProgress(episodeId: string, positionMs: number, durationMs: number) {
  const r = await repos();
  const position = Math.round(positionMs);
  const duration = Math.round(durationMs);
  const finished = isFinished(position, duration);
  const now = Date.now();
  const existing = (await r.progress.list()).find((p) => p.episodeId === episodeId);
  if (existing) {
    // Переглянуте лишається переглянутим, навіть якщо потім перемотали на початок.
    await r.progress.update(existing.id, {
      positionMs: position,
      finished: existing.finished || finished,
      lastWatchedAt: now,
    });
  } else {
    await r.progress.insert({ episodeId, positionMs: position, finished, lastWatchedAt: now });
  }
  const episode = await r.episodes.get(episodeId);
  if (episode && duration > 0 && episode.durationMs !== duration) {
    await r.episodes.update(episodeId, { durationMs: duration });
  }
}

/** Хвилини перегляду в журнал активності (ціль дня, «Прогрес»). */
export async function logWatchTime(episodeId: string, ms: number) {
  if (ms < 1000) return;
  const r = await repos();
  await r.activity.insert({
    kind: "watch",
    minutes: Math.round((ms / 60_000) * 100) / 100,
    refId: episodeId,
    at: Date.now(),
  });
  activityLogged();
}

export interface RecentItem {
  episodeId: string;
  kind: "youtube" | "local" | "url";
  title: string;
  /** youtube id, URL або «ім'я|розмір». */
  ref: string;
  positionMs: number;
  durationMs: number | null;
  finished: boolean;
  lastWatchedAt: number;
}

/** Нещодавно переглянуте, від останнього. */
export async function recentMedia(limit = 8): Promise<RecentItem[]> {
  const r = await repos();
  const [media, episodes, progress] = await Promise.all([
    r.media.list(),
    r.episodes.list(),
    r.progress.list(),
  ]);
  const items: RecentItem[] = [];
  for (const p of progress) {
    const episode = episodes.find((e) => e.id === p.episodeId);
    const item = episode && media.find((m) => m.id === episode.mediaId);
    if (
      !episode ||
      !item ||
      (item.kind !== "youtube" && item.kind !== "local" && item.kind !== "url")
    )
      continue;
    const ref = item.kind === "youtube" ? item.youtubeId : item.sourceRef;
    if (!ref) continue;
    items.push({
      episodeId: episode.id,
      kind: item.kind,
      title: item.title,
      ref,
      positionMs: p.positionMs,
      durationMs: episode.durationMs ?? null,
      finished: p.finished,
      lastWatchedAt: p.lastWatchedAt ?? p.updatedAt,
    });
  }
  return items.sort((a, b) => b.lastWatchedAt - a.lastWatchedAt).slice(0, limit);
}
