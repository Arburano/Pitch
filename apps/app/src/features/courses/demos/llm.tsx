import {
  cosine,
  encodeBpe,
  GPUS,
  kvBytes,
  MODELS,
  type ModelSpec,
  OVERHEAD_GIB,
  place,
  QUANTS,
  quantize,
  softmax,
  topP,
  trainBpe,
} from "@study/courses";
import { cn } from "@study/ui";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../../shared/i18n";
import { BigButton } from "../../../shared/ui/Big";
import { DemoFrame, Pick, Range, Readout } from "./kit";

/** Крихітний корпус: слова зі спільними частинами, щоб злиття було видно. */
const CORPUS =
  "мова мовний мовна мовлення модель моделі моделей моделлю слово слова словник словом словами " +
  "мала мала мова велика велика модель велика мова великий словник вчить вчити вчитель навчання навчити " +
  "мовна модель вчить слова мовна модель вчить мову словник мови слова мови";
const SAMPLE = "велика мовна модель вчить слова";
const MAX_MERGES = 60;

export function TokensDemo() {
  const { t } = useI18n();
  const merges = useMemo(() => trainBpe(CORPUS, MAX_MERGES), []);
  const [n, setN] = useState(4);
  const [text, setText] = useState(SAMPLE);
  const pieces = encodeBpe(text, merges.slice(0, n));
  const last = merges[n - 1];
  return (
    <DemoFrame title={t("courses.demo.tokens.title")} note={t("courses.demo.tokens.note")}>
      <input
        value={text}
        maxLength={80}
        aria-label={t("courses.demo.tokens.text")}
        onChange={(e) => setText(e.target.value)}
        className="min-h-12 rounded-md bg-surface-high px-4 t-body-lg outline-none focus-visible:ring-2 focus-visible:ring-accent"
      />
      <div className="flex min-h-20 flex-wrap content-start gap-1.5" data-pieces={pieces.length}>
        {pieces.map((p, i) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: шматки повторюються, порядок і є ключ
            key={i}
            className={cn(
              "rounded-sm px-2 py-1 t-title-md",
              i % 2 ? "bg-surface-high" : "bg-accent/20 text-accent",
            )}
          >
            {p}
          </span>
        ))}
      </div>
      <Range
        label={t("courses.demo.tokens.merges")}
        value={n}
        text={String(n)}
        min={0}
        max={merges.length}
        onChange={setN}
      />
      <p className="t-body-md tabular-nums">
        {t("courses.demo.tokens.count", { count: pieces.length })}
        {last && `. ${t("courses.demo.tokens.last", { a: last[0], b: last[1] })}`}
      </p>
    </DemoFrame>
  );
}

const WORDS = [
  { id: "cat", at: [0.9, 0.34] },
  { id: "dog", at: [0.8, 0.45] },
  { id: "wolf", at: [0.62, 0.6] },
  { id: "car", at: [-0.72, 0.52] },
  { id: "truck", at: [-0.88, 0.36] },
  { id: "bread", at: [0.12, -0.86] },
  { id: "cheese", at: [0.32, -0.78] },
] as const;
type WordId = (typeof WORDS)[number]["id"];

export function VectorsDemo() {
  const { t, locale } = useI18n();
  const [pair, setPair] = useState<[WordId, WordId]>(["cat", "dog"]);
  const at = (id: WordId) => (WORDS.find((w) => w.id === id) ?? WORDS[0]).at;
  const value = cosine(at(pair[0]), at(pair[1]));
  const name = (id: WordId) => t(`courses.demo.vectors.words.${id}`);
  const c = 150;
  const k = 118;
  return (
    <DemoFrame title={t("courses.demo.vectors.title")}>
      <svg
        viewBox="0 0 300 290"
        role="img"
        aria-label={t("courses.demo.vectors.title")}
        className="mx-auto w-full max-w-80"
      >
        <path
          d={`M${c} 14V276M14 ${c - 5}H286`}
          className="stroke-(--c-outline-variant)"
          strokeWidth="1.5"
        />
        {WORDS.map((w) => {
          const on = pair.includes(w.id);
          const x = c + w.at[0] * k;
          const y = c - 5 - w.at[1] * k;
          return (
            <g key={w.id} className={on ? "text-accent" : "text-on-surface-variant"}>
              <line
                x1={c}
                y1={c - 5}
                x2={x}
                y2={y}
                stroke="currentColor"
                strokeWidth={on ? 3 : 1}
                opacity={on ? 1 : 0.5}
              />
              <circle cx={x} cy={y} r={on ? 6 : 4} fill="currentColor" />
            </g>
          );
        })}
      </svg>
      <div className="flex flex-wrap gap-2">
        {WORDS.map((w) => (
          <button
            key={w.id}
            type="button"
            aria-pressed={pair.includes(w.id)}
            onClick={() => !pair.includes(w.id) && setPair([pair[1], w.id])}
            className={cn(
              "min-h-9 touch:min-h-11 rounded-full px-4 t-label-lg transition-state",
              pair.includes(w.id) ? "bg-accent text-on-accent" : "bg-surface-high",
            )}
          >
            {name(w.id)}
          </button>
        ))}
      </div>
      <Readout
        value={value.toLocaleString(locale, { maximumFractionDigits: 2 })}
        label={t("courses.demo.vectors.cosine", { a: name(pair[0]), b: name(pair[1]) })}
      />
    </DemoFrame>
  );
}

/** Приклад українською: у ньому рід займенника й прикметника веде до «кіт». */
const SENTENCE = ["Кіт", "не", "вліз", "у", "коробку,", "бо", "він", "був", "завеликий"];
/** Оцінки збігу запиту з ключами попередніх слів; решта — 0. */
const SCORES: Record<number, Record<number, number>> = {
  2: { 0: 2.4, 1: 2 },
  4: { 2: 1.8, 3: 1.6 },
  6: { 0: 3.6, 4: 1.4, 2: 0.8 },
  7: { 6: 2.6, 0: 1.4 },
  8: { 0: 3, 6: 2.4, 4: 1.9, 7: 1 },
};

export function AttentionDemo() {
  const { t, locale } = useI18n();
  const [at, setAt] = useState(6);
  const weights = softmax(SENTENCE.slice(0, at + 1).map((_, i) => SCORES[at]?.[i] ?? 0));
  const top = Math.max(...weights);
  const best = weights
    .map((w, i) => ({ w, i }))
    .filter((x) => x.i !== at)
    .sort((a, b) => b.w - a.w)[0];
  const pct = (v: number) =>
    v.toLocaleString(locale, { style: "percent", maximumFractionDigits: 0 });
  return (
    <DemoFrame title={t("courses.demo.attention.title")}>
      <div className="flex flex-wrap gap-x-1.5 gap-y-3">
        {SENTENCE.map((word, i) => {
          const w = weights[i];
          return (
            <button
              key={word}
              type="button"
              aria-pressed={i === at}
              onClick={() => setAt(i)}
              className={cn(
                "flex min-h-14 flex-col items-center justify-center rounded-md px-2.5 transition-state",
                i === at && "ring-2 ring-on-surface",
                i > at && "opacity-35",
              )}
              style={{
                background:
                  w === undefined
                    ? undefined
                    : `color-mix(in srgb, var(--c-accent) ${Math.round((w / top) * 62)}%, transparent)`,
              }}
            >
              <span className="t-title-md">{word}</span>
              <span className="t-label-sm tabular-nums">{w === undefined ? "–" : pct(w)}</span>
            </button>
          );
        })}
      </div>
      <p className="t-body-md">
        {best
          ? t("courses.demo.attention.best", {
              word: SENTENCE[at]?.replace(",", "") ?? "",
              from: SENTENCE[best.i]?.replace(",", "") ?? "",
              value: pct(best.w),
            })
          : t("courses.demo.attention.first")}
      </p>
    </DemoFrame>
  );
}

const NEXT = [
  { word: "каву", score: 4.2 },
  { word: "чай", score: 3.7 },
  { word: "воду", score: 2.6 },
  { word: "сік", score: 1.9 },
  { word: "таблетку", score: 1.1 },
  { word: "дощ", score: -0.6 },
];

export function SamplingDemo() {
  const { t, locale } = useI18n();
  const [temperature, setTemperature] = useState(0.8);
  const [p, setP] = useState(0.95);
  const [picked, setPicked] = useState<string[]>([]);
  const probs = topP(
    softmax(
      NEXT.map((n) => n.score),
      temperature,
    ),
    p,
  );
  const num = (v: number) => v.toLocaleString(locale, { maximumFractionDigits: 2 });
  function choose() {
    let r = Math.random();
    const i = probs.findIndex((v) => {
      r -= v;
      return r < 0;
    });
    setPicked((old) => [NEXT[Math.max(i, 0)]?.word ?? "", ...old].slice(0, 12));
  }
  return (
    <DemoFrame title="«Зранку я люблю пити…»">
      <ul className="flex flex-col gap-2">
        {NEXT.map((n, i) => {
          const v = probs[i] ?? 0;
          return (
            <li
              key={n.word}
              className={cn(
                "grid grid-cols-[5.5rem_1fr_3rem] items-center gap-3 t-body-md",
                v === 0 && "opacity-40",
              )}
            >
              <span>{n.word}</span>
              <span className="h-3 overflow-hidden rounded-full bg-surface-high">
                <span
                  className="block h-full rounded-full bg-accent transition-[width] duration-200"
                  style={{ width: `${v * 100}%` }}
                />
              </span>
              <span className="text-right tabular-nums">
                {v.toLocaleString(locale, { style: "percent", maximumFractionDigits: 0 })}
              </span>
            </li>
          );
        })}
      </ul>
      <Range
        label={t("courses.demo.sampling.temperature")}
        value={temperature}
        text={num(temperature)}
        min={0}
        max={2}
        step={0.1}
        onChange={setTemperature}
      />
      <Range label="top-p" value={p} text={num(p)} min={0.1} max={1} step={0.05} onChange={setP} />
      <BigButton tone="quiet" onClick={choose}>
        {t("courses.demo.sampling.pick")}
      </BigButton>
      <p aria-live="polite" className="min-h-6 t-body-md text-on-surface-variant">
        {picked.join(", ")}
      </p>
    </DemoFrame>
  );
}

/** Скільки токенів треба обробити, щоб написати n-й: із кешем — один, без нього — всі. */
export function KvDemo() {
  const { t, locale } = useI18n();
  const [k, setK] = useState(13);
  const context = 2 ** k;
  const model = MODELS[1] as ModelSpec;
  const gib = kvBytes(model, context) / 1024 ** 3;
  const num = (v: number, d = 0) => v.toLocaleString(locale, { maximumFractionDigits: d });
  return (
    <DemoFrame title={t("courses.demo.kv.title")}>
      <Range
        label={t("courses.demo.kv.context")}
        value={k}
        text={num(context)}
        min={10}
        max={17}
        onChange={setK}
      />
      <div className="grid grid-cols-2 gap-4">
        <Readout value={num(1)} label={t("courses.demo.kv.withCache")} />
        <Readout value={num(context)} label={t("courses.demo.kv.without")} />
      </div>
      <div className="flex flex-col gap-2">
        <span className="h-3 overflow-hidden rounded-full bg-surface-high">
          <span
            className="block h-full rounded-full bg-accent transition-[width] duration-200"
            style={{ width: `${(gib / 16) * 100}%` }}
          />
        </span>
        <p className="t-body-md tabular-nums">
          {t("courses.demo.kv.memory", { value: num(gib, 2), model: model.name })}
        </p>
      </div>
    </DemoFrame>
  );
}

const CELLS = 256;
/** Та сама робота: ядра процесора беруть по 8 клітинок, відеокарта — всі одразу. */
export function GpuDemo() {
  const { t } = useI18n();
  const [step, setStep] = useState<number | null>(null);
  const total = CELLS / 8;
  useEffect(() => {
    if (step === null || step >= total) return;
    const timer = setTimeout(() => setStep(step + 1), 90);
    return () => clearTimeout(timer);
  }, [step, total]);
  const cpu = (step ?? 0) * 8;
  const gpu = step ? CELLS : 0;
  const grid = (done: number) => (
    <div className="grid grid-cols-16 gap-px" aria-hidden="true">
      {Array.from({ length: CELLS }, (_, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: клітинки однакові
          key={i}
          className={cn("aspect-square rounded-[2px]", i < done ? "bg-accent" : "bg-surface-high")}
        />
      ))}
    </div>
  );
  return (
    <DemoFrame title={t("courses.demo.gpu.title")} note={t("courses.demo.gpu.note")}>
      <div className="grid grid-cols-2 gap-5">
        <div className="flex flex-col gap-2.5">
          {grid(cpu)}
          <span className="t-title-md">{t("courses.demo.gpu.cpu")}</span>
          <span className="t-body-md text-on-surface-variant tabular-nums">
            {t("courses.demo.gpu.steps", { count: step ?? 0 })}
          </span>
        </div>
        <div className="flex flex-col gap-2.5">
          {grid(gpu)}
          <span className="t-title-md">{t("courses.demo.gpu.gpu")}</span>
          <span className="t-body-md text-on-surface-variant tabular-nums">
            {t("courses.demo.gpu.steps", { count: step ? 1 : 0 })}
          </span>
        </div>
      </div>
      <BigButton tone="quiet" disabled={step !== null && step < total} onClick={() => setStep(1)}>
        {t("courses.demo.gpu.run")}
      </BigButton>
    </DemoFrame>
  );
}

/** Головний інтерактив курсу: куди ляже кожен шар. */
export function VramDemo() {
  const { t, locale } = useI18n();
  const [modelId, setModel] = useState("8b");
  const [quantId, setQuant] = useState<string>("q4");
  const [gpuId, setGpu] = useState<string>("3060");
  const [k, setK] = useState(13);
  const model = MODELS.find((m) => m.id === modelId) as ModelSpec;
  const quant = QUANTS.find((q) => q.id === quantId) ?? QUANTS[3];
  const gpu = GPUS.find((g) => g.id === gpuId) ?? GPUS[0];
  const context = 2 ** k;
  const p = place(model, quant.bits, context, gpu);
  const num = (v: number, d = 1) => v.toLocaleString(locale, { maximumFractionDigits: d });
  const kvOnGpu = (p.kvGiB * p.gpuLayers) / model.layers;
  const parts = p.gpuLayers
    ? [
        { id: "weights", size: p.usedGiB - kvOnGpu - OVERHEAD_GIB, className: "bg-accent" },
        { id: "kv", size: kvOnGpu, className: "bg-mark-thought" },
        { id: "buffers", size: OVERHEAD_GIB, className: "bg-on-surface-variant" },
      ]
    : [];
  return (
    <DemoFrame title={t("courses.demo.vram.title")} note={t("courses.demo.vram.note")}>
      <Pick
        label={t("courses.demo.vram.model")}
        options={MODELS}
        value={modelId}
        onChange={setModel}
      />
      <Pick
        label={t("courses.demo.vram.quant")}
        options={QUANTS}
        value={quantId as "q4"}
        onChange={setQuant}
      />
      <Pick
        label={t("courses.demo.vram.gpu")}
        options={GPUS.map((g) => ({
          id: g.id,
          name: g.vram
            ? g.name.replace("ГБ", t("courses.demo.vram.gb"))
            : t("courses.demo.vram.none"),
        }))}
        value={gpuId as "none"}
        onChange={setGpu}
      />
      <Range
        label={t("courses.demo.vram.context")}
        value={k}
        text={num(context, 0)}
        min={11}
        max={17}
        onChange={setK}
      />
      <div
        className="grid grid-cols-16 gap-1"
        role="img"
        aria-label={t("courses.demo.vram.layers", { gpu: p.gpuLayers, total: model.layers })}
      >
        {Array.from({ length: model.layers }, (_, i) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: шари однакові, важить номер
            key={i}
            className={cn(
              "h-6 rounded-[4px] transition-state",
              i < p.gpuLayers ? "bg-accent" : "bg-surface-highest",
            )}
          />
        ))}
      </div>
      <p className="t-title-md tabular-nums" data-gpu-layers={p.gpuLayers}>
        {p.full
          ? t("courses.demo.vram.full", { total: model.layers })
          : p.gpuLayers
            ? t("courses.demo.vram.split", {
                gpu: p.gpuLayers,
                cpu: model.layers - p.gpuLayers,
              })
            : t("courses.demo.vram.cpu", { total: model.layers })}
      </p>
      {gpu.vram > 0 && (
        <div className="flex flex-col gap-2.5">
          <div className="flex h-4 overflow-hidden rounded-full bg-surface-high">
            {parts.map((part) => (
              <span
                key={part.id}
                className={part.className}
                style={{ width: `${(part.size / gpu.vram) * 100}%` }}
              />
            ))}
          </div>
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {parts.map((part) => (
              <li key={part.id} className="flex items-center gap-2 t-body-md tabular-nums">
                <span className={cn("size-2.5 rounded-full", part.className)} />
                {t(`courses.demo.vram.${part.id as "weights" | "kv" | "buffers"}`, {
                  value: num(part.size),
                })}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="grid grid-cols-3 gap-4">
        <Readout value={num(p.usedGiB)} label={t("courses.demo.vram.used", { total: gpu.vram })} />
        <Readout value={num(p.ramGiB)} label={t("courses.demo.vram.ram")} />
        <Readout
          value={`≈ ${num(p.tokensPerSecond, p.tokensPerSecond < 10 ? 1 : 0)}`}
          label={t("courses.demo.vram.speed")}
        />
      </div>
    </DemoFrame>
  );
}

const WEIGHTS = [0.82, -0.31, 0.07, -0.94, 0.45, -0.12, 0.63, -0.58, 0.02, 0.29, -0.76, 0.51];

export function QuantDemo() {
  const { t, locale } = useI18n();
  const [bits, setBits] = useState(4);
  const rounded = quantize(WEIGHTS, bits);
  const error =
    rounded.reduce((s, v, i) => s + Math.abs(v - (WEIGHTS[i] as number)), 0) / WEIGHTS.length;
  const y = (v: number) => 60 - v * 52;
  return (
    <DemoFrame title={t("courses.demo.quant.title")}>
      <svg viewBox="0 0 312 120" role="img" aria-label={t("courses.demo.quant.title")}>
        <path d="M0 60H312" className="stroke-(--c-outline-variant)" strokeWidth="1.5" />
        {WEIGHTS.map((w, i) => {
          const r = rounded[i] as number;
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: стовпчики сталі
            <g key={i}>
              <rect
                x={i * 26 + 5}
                y={Math.min(60, y(r))}
                width="16"
                height={Math.max(1, Math.abs(y(r) - 60))}
                rx="3"
                className="fill-(--c-accent)"
              />
              <path
                d={`M${i * 26 + 1} ${y(w)}h24`}
                className="stroke-(--c-on-surface)"
                strokeWidth="2.5"
              />
            </g>
          );
        })}
      </svg>
      <p className="t-body-md text-on-surface-variant">{t("courses.demo.quant.legend")}</p>
      <Range
        label={t("courses.demo.quant.bits")}
        value={bits}
        text={String(bits)}
        min={2}
        max={8}
        onChange={setBits}
      />
      <div className="grid grid-cols-2 gap-4">
        <Readout value={2 ** bits} label={t("courses.demo.quant.levels")} />
        <Readout
          value={(error / 0.5).toLocaleString(locale, {
            style: "percent",
            maximumFractionDigits: 1,
          })}
          label={t("courses.demo.quant.error")}
        />
      </div>
    </DemoFrame>
  );
}
