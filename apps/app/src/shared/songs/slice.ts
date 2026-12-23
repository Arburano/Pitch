import { files } from "../data/files";
import { loadSong } from "./store";

/** Трохи тиші з боків, щоб слово не обрізалось. */
const PAD_SEC = 0.25;
let current: HTMLAudioElement | null = null;

/** Програти шматок пісні з картки. false — аудіо немає на цьому пристрої (або це YouTube). */
export async function playSongSlice(id: string, startMs: number, endMs: number): Promise<boolean> {
  const song = await loadSong(id).catch(() => null);
  if (!song?.audioRef?.startsWith("song:")) return false;
  const blob = await files.get(song.audioRef).catch(() => null);
  if (!blob) return false;
  current?.pause();
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  current = audio;
  const end = endMs / 1000 + PAD_SEC;
  audio.ontimeupdate = () => {
    if (audio.currentTime >= end) audio.pause();
  };
  audio.onpause = () => URL.revokeObjectURL(url);
  audio.currentTime = Math.max(0, startMs / 1000 - PAD_SEC);
  try {
    await audio.play();
    return true;
  } catch {
    URL.revokeObjectURL(url);
    return false;
  }
}
