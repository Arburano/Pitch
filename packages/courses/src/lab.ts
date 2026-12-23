// Розрахунки для інтерактивів уроків. Чисті функції: числа з уроків перевіряють тести.

const GIB = 1024 ** 3;

// ── LLM ──────────────────────────────────────────────────────────────────

export interface ModelSpec {
  id: string;
  name: string;
  layers: number;
  /** Розмір вектора токена. */
  dim: number;
  /** Ширина прихованого шару MLP. */
  ff: number;
  /** Голів ключів і значень × розмір голови. */
  kvDim: number;
  vocab: number;
  /** Вхідна таблиця векторів — вона ж вихідний шар. */
  tied: boolean;
}
/** Розміри — з config.json цих моделей. */
export const MODELS: readonly ModelSpec[] = [
  {
    id: "3b",
    name: "Llama 3.2 3B",
    layers: 28,
    dim: 3072,
    ff: 8192,
    kvDim: 1024,
    vocab: 128256,
    tied: true,
  },
  {
    id: "8b",
    name: "Llama 3.1 8B",
    layers: 32,
    dim: 4096,
    ff: 14336,
    kvDim: 1024,
    vocab: 128256,
    tied: false,
  },
  {
    id: "14b",
    name: "Qwen2.5 14B",
    layers: 48,
    dim: 5120,
    ff: 13824,
    kvDim: 1024,
    vocab: 152064,
    tied: false,
  },
  {
    id: "70b",
    name: "Llama 3.1 70B",
    layers: 80,
    dim: 8192,
    ff: 28672,
    kvDim: 1024,
    vocab: 128256,
    tied: false,
  },
];
/** Біт на вагу разом зі службовими числами блоків (таблиця llama.cpp для Llama 3.1 8B). */
export const QUANTS = [
  { id: "f16", name: "FP16", bits: 16 },
  { id: "q8", name: "Q8_0", bits: 8.5 },
  { id: "q5", name: "Q5_K_M", bits: 5.7 },
  { id: "q4", name: "Q4_K_M", bits: 4.89 },
] as const;
/** Пропускна здатність пам'яті, ГБ/с: за специфікаціями карт. */
export const GPUS = [
  { id: "none", name: "", vram: 0, bandwidth: 0 },
  { id: "3060", name: "RTX 3060 12 ГБ", vram: 12, bandwidth: 360 },
  { id: "4060ti", name: "RTX 4060 Ti 16 ГБ", vram: 16, bandwidth: 288 },
  { id: "4090", name: "RTX 4090 24 ГБ", vram: 24, bandwidth: 1008 },
  { id: "5090", name: "RTX 5090 32 ГБ", vram: 32, bandwidth: 1792 },
] as const;
/** Двоканальна DDR5-5600. */
export const RAM_BANDWIDTH = 90;
/** Робочі буфери обчислень і CUDA-контекст: приблизно. */
export const OVERHEAD_GIB = 0.8;
/** Реально досягається десь стільки від паспортної швидкості пам'яті. */
const REAL_SHARE = 0.6;

export function layerParams(m: ModelSpec): number {
  const attention = 2 * m.dim * m.dim + 2 * m.dim * m.kvDim;
  const mlp = 3 * m.dim * m.ff;
  return attention + mlp + 2 * m.dim;
}
export function modelParams(m: ModelSpec): number {
  return m.layers * layerParams(m) + (m.tied ? 1 : 2) * m.vocab * m.dim + m.dim;
}
/** KV-кеш усієї моделі: ключ і значення по 2 байти (FP16). */
export function kvBytes(m: ModelSpec, context: number): number {
  return 2 * m.layers * m.kvDim * context * 2;
}

export interface Placement {
  weightsGiB: number;
  kvGiB: number;
  /** Скільки шарів стало у відеопам'ять. */
  gpuLayers: number;
  usedGiB: number;
  ramGiB: number;
  /** Усе разом із вихідним шаром — на відеокарті. */
  full: boolean;
  /** Груба оцінка: токенів відповіді за секунду. */
  tokensPerSecond: number;
}
/** Розкласти модель: шар іде в VRAM разом зі своїм кешем, вихідний шар — останнім. */
export function place(
  m: ModelSpec,
  bits: number,
  context: number,
  gpu: { vram: number; bandwidth: number },
): Placement {
  const bytes = (n: number) => (n * bits) / 8 / GIB;
  const kv = kvBytes(m, context) / GIB;
  const layer = bytes(layerParams(m));
  const output = bytes(m.vocab * m.dim);
  const input = m.tied ? 0 : output;
  const each = layer + kv / m.layers;
  const room = gpu.vram - OVERHEAD_GIB;
  const gpuLayers = Math.max(0, Math.min(m.layers, Math.floor(room / each)));
  const full = gpuLayers === m.layers && room - gpuLayers * each >= output;
  const onGpu = gpuLayers * each + (full ? output : 0);
  const onCpu = (m.layers - gpuLayers) * each + (full ? 0 : output);
  const GB = GIB / 1e9;
  const seconds =
    (gpu.bandwidth ? (onGpu * GB) / (gpu.bandwidth * REAL_SHARE) : 0) +
    (onCpu * GB) / (RAM_BANDWIDTH * REAL_SHARE);
  return {
    weightsGiB: m.layers * layer + output + input,
    kvGiB: kv,
    gpuLayers,
    usedGiB: gpuLayers ? onGpu + OVERHEAD_GIB : 0,
    ramGiB: onCpu + input,
    full,
    tokensPerSecond: 1 / seconds,
  };
}

export function softmax(scores: readonly number[], temperature = 1): number[] {
  const t = Math.max(temperature, 0.01);
  const top = Math.max(...scores);
  const e = scores.map((s) => Math.exp((s - top) / t));
  const sum = e.reduce((a, b) => a + b, 0);
  return e.map((v) => v / sum);
}
/** top-p: найменший набір найімовірніших, що разом набирає p; решта — нуль. */
export function topP(probs: readonly number[], p: number): number[] {
  const order = probs.map((v, i) => [v, i] as const).sort((a, b) => b[0] - a[0]);
  const keep = new Set<number>();
  let sum = 0;
  for (const [v, i] of order) {
    keep.add(i);
    sum += v;
    if (sum >= p) break;
  }
  return probs.map((v, i) => (keep.has(i) ? v / sum : 0));
}

/** Іграшковий BPE: щоразу зливає найчастішу пару сусідніх шматків. */
export function trainBpe(corpus: string, merges: number): [string, string][] {
  let words = corpus
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => [...w]);
  const out: [string, string][] = [];
  while (out.length < merges) {
    const count = new Map<string, number>();
    for (const w of words)
      for (let i = 0; i + 1 < w.length; i++) {
        const key = `${w[i]}\u0000${w[i + 1]}`;
        count.set(key, (count.get(key) ?? 0) + 1);
      }
    const best = [...count].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
    if (!best || best[1] < 2) break;
    const pair = best[0].split("\u0000") as [string, string];
    out.push(pair);
    words = words.map((w) => merge(w, pair));
  }
  return out;
}
function merge(word: string[], [a, b]: readonly [string, string]): string[] {
  const out: string[] = [];
  for (let i = 0; i < word.length; i++) {
    if (word[i] === a && word[i + 1] === b) {
      out.push(a + b);
      i++;
    } else out.push(word[i] as string);
  }
  return out;
}
export function encodeBpe(text: string, merges: readonly [string, string][]): string[] {
  return text
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((w) => merges.reduce((parts, pair) => merge(parts, pair), [...w]));
}

/** Округлити ваги до 2^bits рівнів; масштаб — найбільша вага блоку. */
export function quantize(weights: readonly number[], bits: number): number[] {
  const max = Math.max(...weights.map(Math.abs)) || 1;
  const levels = 2 ** (bits - 1) - 1;
  return weights.map((w) => (Math.round((w / max) * levels) / levels) * max);
}

export function cosine(a: readonly [number, number], b: readonly [number, number]): number {
  return (a[0] * b[0] + a[1] * b[1]) / (Math.hypot(...a) * Math.hypot(...b));
}

// ── Електроніка: вольти, оми, ампери, фаради, секунди ────────────────────

export const current = (volts: number, ohms: number) => volts / ohms;
export const divider = (volts: number, r1: number, r2: number) => (volts * r2) / (r1 + r2);
export const ledResistor = (supply: number, forward: number, amps: number) =>
  Math.max(0, (supply - forward) / amps);
/** Найближчий більший номінал ряду E12. */
export function nextE12(ohms: number): number {
  const row = [1, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2, 10];
  if (ohms <= 1) return 1;
  const ten = 10 ** Math.floor(Math.log10(ohms));
  const hit = row.find((v) => v * ten >= ohms * 0.9999) ?? 10;
  return Number((hit * ten).toPrecision(3));
}
export const rcCharge = (volts: number, ohms: number, farads: number, seconds: number) =>
  volts * (1 - Math.exp(-seconds / (ohms * farads)));

export const GATES = {
  AND: (a: boolean, b: boolean) => a && b,
  OR: (a: boolean, b: boolean) => a || b,
  XOR: (a: boolean, b: boolean) => a !== b,
  NAND: (a: boolean, b: boolean) => !(a && b),
} as const;

// ── Пам'ять ──────────────────────────────────────────────────────────────

/** Крива забування FSRS: імовірність згадати через t днів, якщо стабільність — s днів. */
export const recall = (t: number, s: number) => (1 + ((19 / 81) * t) / s) ** -0.5;
/** Імовірність згадати щодня, якщо повторювати у вказані дні. */
export function recallCurve(days: number, reviews: readonly number[], start = 1.5): number[] {
  let stability = start;
  let last = 0;
  return Array.from({ length: days + 1 }, (_, day) => {
    const now = recall(day - last, stability);
    if (!reviews.includes(day)) return now;
    // Що важче було згадати, то більше зміцнює повторення.
    stability *= 1 + 6 * (1 - now) + 0.6;
    last = day;
    return 1;
  });
}
