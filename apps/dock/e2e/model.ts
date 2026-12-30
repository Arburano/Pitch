/** Справжній ембедер застосунку на кількох файлах; результат — у `window.result` (model.mjs). */
import { extensionOf, kindOf, similarity } from "@study/search";
import { modelEmbedder } from "../src/platform/model/embedder";

async function video(color: string): Promise<Blob> {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [320, 240];
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const recorder = new MediaRecorder(canvas.captureStream(10), { mimeType: "video/webm" });
  const parts: Blob[] = [];
  recorder.ondataavailable = (e) => parts.push(e.data);
  const stopped = new Promise((resolve) => {
    recorder.onstop = resolve;
  });
  recorder.start();
  for (let i = 0; i < 15; i++) {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 320, 240);
    ctx.fillStyle = "#fff";
    ctx.fillRect(i * 10, 100, 4, 4);
    await new Promise((r) => setTimeout(r, 100));
  }
  recorder.stop();
  await stopped;
  return new Blob(parts, { type: "video/webm" });
}

function wav(seconds: number): Blob {
  const rate = 16_000;
  const data = new DataView(new ArrayBuffer(44 + seconds * rate * 2));
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) data.setUint8(at + i, s.charCodeAt(i));
  };
  text(0, "RIFF");
  data.setUint32(4, data.byteLength - 8, true);
  text(8, "WAVEfmt ");
  data.setUint32(16, 16, true);
  data.setUint16(20, 1, true);
  data.setUint16(22, 1, true);
  data.setUint32(24, rate, true);
  data.setUint32(28, rate * 2, true);
  data.setUint16(32, 2, true);
  data.setUint16(34, 16, true);
  text(36, "data");
  data.setUint32(40, seconds * rate * 2, true);
  for (let i = 0; i < seconds * rate; i++)
    data.setInt16(44 + i * 2, Math.sin((2 * Math.PI * 440 * i) / rate) * 12_000, true);
  return new Blob([data.buffer], { type: "audio/wav" });
}

async function main() {
  const solid = async (color: string) => {
    const canvas = new OffscreenCanvas(400, 300);
    const ctx = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 400, 300);
    return canvas.convertToBlob();
  };
  const files: Record<string, Blob> = {
    "/red.png": await solid("#dc1414"),
    "/blue.png": await solid("#1428dc"),
    "/green.webm": await video("#12b040"),
    "/tone.wav": wav(12),
    "/borshch.md": new Blob(["Borscht: boil beetroot, cabbage and potatoes in broth."]),
    "/broken.jpg": new Blob(["not an image"]),
  };
  const urls = new Map(Object.entries(files).map(([p, b]) => [p, URL.createObjectURL(b)]));
  const embedder = modelEmbedder((path) => urls.get(path) ?? path);
  embedder.onDownload((f) => (f === null ? console.info("model ready") : undefined));

  const read = [];
  for (const [path, blob] of Object.entries(files)) {
    const started = performance.now();
    const content = await embedder.read({ path, size: blob.size, modified: 1 }, kindOf(path));
    read.push({ path, content, ms: Math.round(performance.now() - started) });
    console.info(`read ${path} ${read.at(-1)?.ms} ms ${content.error ?? ""}`);
  }
  const queries = ["червоний квадрат", "синє зображення", "зелене відео", "рецепт борщу"];
  const scores: Record<string, string[]> = {};
  for (const q of queries) {
    const v = await embedder.query(q);
    scores[q] = read
      .filter((r) => !r.content.error)
      .map((r) => [r.path, Math.max(...r.content.vectors.map((x) => similarity(v, x)))] as const)
      .sort((a, b) => b[1] - a[1])
      .map(([p, s]) => `${p} ${s.toFixed(3)}`);
  }
  return {
    isolated: crossOriginIsolated,
    cores: navigator.hardwareConcurrency,
    scores,
    files: read.map((r) => ({
      path: r.path,
      ext: extensionOf(r.path),
      ms: r.ms,
      vectors: r.content.vectors.length,
      thumb: r.content.thumb?.size ?? 0,
      phash: r.content.phash ?? "",
      error: r.content.error ?? "",
    })),
  };
}

Object.assign(window, {
  result: main().catch((e) => ({ failed: String(e?.stack ?? e) })),
});
