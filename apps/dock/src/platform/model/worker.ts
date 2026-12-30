import { AutoModel, AutoProcessor, env, RawImage } from "@huggingface/transformers";
// WASM onnxruntime лежить у застосунку, а не тягнеться з CDN під час роботи.
import gpuModule from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url";
import gpuBinary from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";
import cpuModule from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";
import cpuBinary from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import type { Reply, Request } from "./protocol";

const ID = "onnx-community/embeddinggemma-2-ONNX";

// Воркер: `self` тут — DedicatedWorkerGlobalScope, але lib проєкту — DOM.
const scope = self as unknown as {
  postMessage(message: Reply, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<Request>) => void) | null;
  location: Location;
};

/**
 * Дві збірки onnxruntime: `asyncify` вміє WebGPU, але на процесорі не має ядра
 * `GatherBlockQuantized` (сесія не створюється), тому без WebGPU — звичайна.
 */
function selectRuntime(device: "webgpu" | "wasm") {
  const wasm = env.backends.onnx.wasm;
  if (!wasm) return;
  // Фонова робота: лишаємо ядро користувачеві, більше восьми потоків уже не пришвидшують.
  wasm.numThreads = Math.min(8, Math.max(1, navigator.hardwareConcurrency - 1));
  const [mjs, binary] = device === "webgpu" ? [gpuModule, gpuBinary] : [cpuModule, cpuBinary];
  wasm.wasmPaths = {
    mjs: new URL(mjs, scope.location.origin).href,
    wasm: new URL(binary, scope.location.origin).href,
  };
}

async function load() {
  const gpu = (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  const device = (await gpu?.requestAdapter().catch(() => null)) ? "webgpu" : "wasm";
  selectRuntime(device);
  const files = new Map<string, [number, number]>();
  const progress_callback = (p: {
    status: string;
    file?: string;
    loaded?: number;
    total?: number;
  }) => {
    if (p.status !== "progress" || !p.file || !p.total) return;
    files.set(p.file, [p.loaded ?? 0, p.total]);
    let loaded = 0;
    let total = 0;
    for (const [l, t] of files.values()) [loaded, total] = [loaded + l, total + t];
    scope.postMessage({ type: "download", fraction: loaded / total });
  };
  const processor = await AutoProcessor.from_pretrained(ID, { progress_callback });
  const model = await AutoModel.from_pretrained(ID, { device, dtype: "q4", progress_callback });
  // На процесорі — менша деталізація фото: вдвічі швидше (ADR 0009).
  const images = (processor as { image_processor?: { max_soft_tokens: number } }).image_processor;
  if (images && device === "wasm") images.max_soft_tokens = 140;
  scope.postMessage({ type: "download", fraction: null });
  return { processor, model };
}

let loaded: ReturnType<typeof load> | null = null;

async function embed(request: Request): Promise<Float32Array> {
  loaded ??= load().catch((error) => {
    loaded = null; // Нема мережі — наступний запит спробує знову.
    scope.postMessage({ type: "download", fraction: null });
    throw error;
  });
  const { processor, model } = await loaded;
  const run = processor as unknown as (...inputs: unknown[]) => Promise<unknown>;
  const inputs =
    request.kind === "text"
      ? await run(request.text)
      : request.kind === "image"
        ? await run(null, new RawImage(request.rgb, request.width, request.height, 3))
        : await run(null, null, request.samples);
  const output = await (model as unknown as (i: unknown) => Promise<unknown>)(inputs);
  const { data } = (output as { sentence_embedding: { data: Float32Array } }).sentence_embedding;
  return new Float32Array(data);
}

const jobs: Request[] = [];
let busy = false;

async function pump() {
  if (busy) return;
  busy = true;
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    try {
      const vector = await embed(job);
      scope.postMessage({ type: "vector", id: job.id, vector }, [vector.buffer]);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      scope.postMessage({ type: "error", id: job.id, message });
    }
  }
  busy = false;
}

scope.onmessage = ({ data }) => {
  // Пошук не чекає, поки дорахується черга файлів: лише той шматок, що вже в роботі.
  if (data.urgent) jobs.unshift(data);
  else jobs.push(data);
  void pump();
};
