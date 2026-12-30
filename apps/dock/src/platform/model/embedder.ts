import { BookError, parseBook } from "@study/books";
import type { BookSection } from "@study/core";
import {
  type Content,
  chunkText,
  documentText,
  extensionOf,
  type FileRef,
  type Kind,
  packVector,
  queryText,
  Unavailable,
} from "@study/search";
import type { DockEmbedder } from "../types";
import { fetchBytes, type Pixels, readAudio, readImage, readVideo } from "./media";
import type { ModelInput, Reply } from "./protocol";

export const MODEL = "embeddinggemma-2/256/q4";

const PLAIN = new Set(["txt", "md", "markdown", "csv", "tsv", "json", "log", "srt", "vtt"]);
const PARSED = new Set(["pdf", "docx", "epub", "fb2"]);
const MAX_TEXT_BYTES = 30 * 1024 * 1024;
const MAX_CHUNKS = 32;
const SNIPPET = 200;

export function modelEmbedder(urlOf: (path: string) => string): DockEmbedder {
  const listeners = new Set<(fraction: number | null) => void>();
  const pending = new Map<
    number,
    { resolve: (v: Float32Array) => void; reject: (e: Error) => void }
  >();
  let worker: Worker | null = null;
  let next = 0;
  let answered = false;

  const start = () => {
    const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    w.onmessage = ({ data }: MessageEvent<Reply>) => {
      if (data.type === "download") {
        for (const l of listeners) l(data.fraction);
        return;
      }
      const waiting = pending.get(data.id);
      pending.delete(data.id);
      if (data.type === "vector") {
        answered = true;
        waiting?.resolve(data.vector);
      } else waiting?.reject(answered ? new Error(data.message) : new Unavailable(data.message));
    };
    w.onerror = (event) => {
      for (const p of pending.values()) p.reject(new Unavailable(event.message));
      pending.clear();
      w.terminate();
      worker = null;
    };
    return w;
  };

  const run = (input: ModelInput, urgent = false): Promise<Int8Array> => {
    worker ??= start();
    const id = ++next;
    return new Promise<Float32Array>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker?.postMessage({ ...input, id, urgent });
    }).then((v) => packVector(v));
  };
  const text = (value: string) => run({ kind: "text", text: value });
  const image = (p: Pixels) => run({ kind: "image", ...p });

  /** Файл без прочитаного вмісту все одно знаходиться за назвою. */
  const byName = async (file: FileRef): Promise<Content> => ({
    vectors: [await text(documentText(file.path.split(/[\\/]/).slice(-2).join(" / ")))],
  });

  async function document(file: FileRef): Promise<Content> {
    const ext = extensionOf(file.path);
    if ((!PLAIN.has(ext) && !PARSED.has(ext)) || file.size > MAX_TEXT_BYTES) return byName(file);
    const bytes = await fetchBytes(urlOf(file.path));
    const name = file.path.split(/[\\/]/).pop() ?? file.path;
    const body = PLAIN.has(ext)
      ? new TextDecoder().decode(bytes)
      : sectionsText((await parseBook(name, bytes, { pageLabel: () => "" })).sections);
    const chunks = chunkText(body).slice(0, MAX_CHUNKS);
    if (chunks.length === 0) return byName(file);
    const vectors: Int8Array[] = [];
    for (const chunk of chunks) vectors.push(await text(documentText(chunk, name)));
    return { vectors, snippets: chunks.map((c) => c.slice(0, SNIPPET)) };
  }

  async function content(file: FileRef, kind: Kind): Promise<Content> {
    if (kind === "photo") {
      const { pixels, ...rest } = await readImage(urlOf(file.path));
      return { ...rest, vectors: [await image(pixels)], taken: file.modified };
    }
    if (kind === "video") {
      const { frames, thumb, width, height } = await readVideo(urlOf(file.path));
      const vectors: Int8Array[] = [];
      for (const frame of frames) vectors.push(await image(frame));
      return { vectors, width, height, ...(thumb ? { thumb } : {}) };
    }
    if (kind === "audio") {
      const vectors: Int8Array[] = [];
      for (const samples of await readAudio(urlOf(file.path)))
        vectors.push(await run({ kind: "audio", samples }));
      return { vectors };
    }
    return kind === "document" ? document(file) : byName(file);
  }

  return {
    model: MODEL,
    async read(file, kind) {
      try {
        return await content(file, kind);
      } catch (error) {
        if (error instanceof Unavailable) throw error;
        const reason = error instanceof BookError ? error.message : String(error);
        return { ...(await byName(file)), error: reason };
      }
    },
    query: (value) => run({ kind: "text", text: queryText(value) }, true),
    onDownload(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const sectionsText = (sections: readonly BookSection[]) =>
  sections.flatMap((s) => [s.title, ...s.blocks.map((b) => b.x)]).join("\n\n");
