/** Декодування файлів засобами WebView: без ffmpeg і Python. */
import { dhash } from "@study/search";

export interface Pixels {
  rgb: Uint8ClampedArray;
  width: number;
  height: number;
}

const MAX_SIDE = 896;
const THUMB_SIDE = 320;
const AUDIO_WINDOW = 10;
const MAX_AUDIO_WINDOWS = 30;
const MAX_AUDIO_BYTES = 100 * 1024 * 1024;

function canvas(width: number, height: number) {
  const c = new OffscreenCanvas(width, height);
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("no 2d canvas");
  return { c, ctx };
}

const fit = (w: number, h: number, side: number) => {
  const k = Math.min(1, side / Math.max(w, h));
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))] as const;
};

function pixels(source: CanvasImageSource, w: number, h: number): Pixels {
  const [width, height] = fit(w, h, MAX_SIDE);
  const { ctx } = canvas(width, height);
  ctx.drawImage(source, 0, 0, width, height);
  const rgba = ctx.getImageData(0, 0, width, height).data;
  const rgb = new Uint8ClampedArray(width * height * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) rgb.set(rgba.subarray(i, i + 3), j);
  return { rgb, width, height };
}

function thumbnail(source: CanvasImageSource, w: number, h: number): Promise<Blob> {
  const [width, height] = fit(w, h, THUMB_SIDE);
  const { c, ctx } = canvas(width, height);
  ctx.drawImage(source, 0, 0, width, height);
  return c.convertToBlob({ type: "image/webp", quality: 0.7 });
}

function fingerprint(source: CanvasImageSource): string {
  const { ctx } = canvas(9, 8);
  ctx.drawImage(source, 0, 0, 9, 8);
  const d = ctx.getImageData(0, 0, 9, 8).data;
  return dhash(
    Array.from({ length: 72 }, (_, i) => {
      const at = i * 4;
      return 0.299 * (d[at] ?? 0) + 0.587 * (d[at + 1] ?? 0) + 0.114 * (d[at + 2] ?? 0);
    }),
  );
}

export async function fetchBytes(url: string, limit = Number.POSITIVE_INFINITY) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`read ${response.status}`);
  const blob = await response.blob();
  if (blob.size > limit) throw new Error("too large");
  return new Uint8Array(await blob.arrayBuffer());
}

export async function readImage(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`read ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob());
  try {
    const { width, height } = bitmap;
    return {
      pixels: pixels(bitmap, width, height),
      thumb: await thumbnail(bitmap, width, height),
      phash: fingerprint(bitmap),
      width,
      height,
    };
  } finally {
    bitmap.close();
  }
}

/** Кілька кадрів, рівномірно по відео. */
export async function readVideo(url: string, count = 4) {
  const video = document.createElement("video");
  video.crossOrigin = "anonymous";
  video.muted = true;
  video.preload = "auto";
  const wait = (event: string) =>
    new Promise<void>((resolve, reject) => {
      const end = (error?: Error) => {
        clearTimeout(timer);
        video.removeEventListener(event, ok);
        video.removeEventListener("error", fail);
        if (error) reject(error);
        else resolve();
      };
      const ok = () => end();
      const fail = () => end(new Error("codec"));
      const timer = setTimeout(() => end(new Error("video timeout")), 30_000);
      video.addEventListener(event, ok);
      video.addEventListener("error", fail);
    });
  try {
    const ready = wait("loadeddata");
    video.src = url;
    await ready;
    const { videoWidth: width, videoHeight: height, duration } = video;
    if (!width || !Number.isFinite(duration)) throw new Error("codec");
    const frames: Pixels[] = [];
    let thumb: Blob | undefined;
    for (let i = 0; i < count; i++) {
      const seeked = wait("seeked");
      video.currentTime = (duration * (i + 0.5)) / count;
      await seeked;
      frames.push(pixels(video, width, height));
      thumb ??= await thumbnail(video, width, height);
    }
    return { frames, thumb, width, height };
  } finally {
    video.removeAttribute("src");
    video.load();
  }
}

/** Звук відрізками по 10 с (16 кГц, моно): пошук показує, на якій хвилині збіг. */
export async function readAudio(url: string): Promise<Float32Array[]> {
  const bytes = await fetchBytes(url, MAX_AUDIO_BYTES);
  const context = new OfflineAudioContext(1, 16_000, 16_000);
  const audio = await context.decodeAudioData(bytes.buffer as ArrayBuffer);
  const samples = audio.getChannelData(0);
  const size = AUDIO_WINDOW * audio.sampleRate;
  const windows: Float32Array[] = [];
  for (let at = 0; at < samples.length && windows.length < MAX_AUDIO_WINDOWS; at += size)
    windows.push(samples.slice(at, at + size));
  return windows;
}
