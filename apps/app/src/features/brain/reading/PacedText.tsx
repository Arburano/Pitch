import { type PacedWord, pacedWords, wordGroups } from "@study/core";
import { cn } from "@study/ui";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useT } from "../../../shared/i18n";
import { IconLink } from "../../../shared/ui/ButtonLink";

const LEAD_MS = 1200;

/** Номер слова, на якому зараз показ; -1 — ще не почали. Після останнього викликає `onEnd`. */
function usePace(words: readonly PacedWord[], onEnd: (durationMs: number) => void): number {
  const [index, setIndex] = useState(-1);
  const end = useRef(onEnd);
  end.current = onEnd;
  useEffect(() => {
    // Час рахуємо від старту, а не додаванням пауз: інакше похибка таймерів сповільнює читання.
    const until: number[] = [];
    let total = 0;
    for (const w of words) {
      total += w.ms;
      until.push(total);
    }
    let frame = 0;
    let at = 0;
    const startedAt = performance.now() + LEAD_MS;
    const tick = () => {
      const passed = performance.now() - startedAt;
      if (passed >= total) {
        end.current(Math.round(total));
        return;
      }
      while (at < until.length - 1 && passed >= (until[at] as number)) at++;
      if (passed >= 0) setIndex(at);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [words]);
  return index;
}

const Word = memo(function Word({
  text,
  index,
  state,
}: {
  text: string;
  index: number;
  state: "far" | "near" | "now";
}) {
  return (
    <span
      data-w={index}
      className={cn(
        "border-b-2 pb-0.5",
        state === "now" ? "border-accent" : "border-transparent",
        state === "far" && "text-on-surface-muted",
      )}
    >
      {text}
    </span>
  );
});

/**
 * Увесь текст на екрані, а темп задає підсвітка: `guide` — яскравий поточний рядок із рискою під
 * словом, `groups` — яскрава лише група з 2–4 слів.
 */
export function PacedText({
  paragraphs,
  wpm,
  mode,
  onEnd,
}: {
  paragraphs: readonly string[];
  wpm: number;
  mode: "guide" | "groups";
  onEnd: (durationMs: number) => void;
}) {
  const t = useT();
  const words = useMemo(() => pacedWords(paragraphs, wpm), [paragraphs, wpm]);
  const groups = useMemo(() => wordGroups(words), [words]);
  const index = usePace(words, onEnd);
  const box = useRef<HTMLDivElement>(null);
  /** На якому рядку кожне слово (верхній край). */
  const [tops, setTops] = useState<number[]>([]);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () =>
      setTops([...el.querySelectorAll<HTMLElement>("[data-w]")].map((w) => w.offsetTop));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const now = Math.max(0, index);
  const line = tops[now];
  /** Перше слово поточного рядка: прокручуємо лише з новим рядком. */
  const lineStart = line === undefined ? -1 : tops.indexOf(line);
  useEffect(() => {
    if (lineStart < 0) return;
    box.current
      ?.querySelector(`[data-w="${lineStart}"]`)
      ?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [lineStart]);

  const group = groups.find((g) => now >= g.start && now < g.end);
  const state = (i: number) => {
    if (mode === "groups") return group && i >= group.start && i < group.end ? "near" : "far";
    return i === index ? "now" : tops[i] === line ? "near" : "far";
  };
  let i = 0;
  return (
    <div ref={box} className="relative flex flex-col gap-4 py-[30dvh] t-read" data-index={index}>
      {/* Заголовок від'їжджає разом із текстом, а вийти можна будь-коли. */}
      <span className="sticky top-2 z-10 -mb-12 self-end rounded-md bg-bg">
        <IconLink to="/brain/reading" icon="close" label={t("common.close")} />
      </span>
      {paragraphs.map((_, p) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: абзаци тексту сталі
        <p key={p}>
          {words
            .filter((w) => w.paragraph === p)
            .map((w) => {
              const n = i++;
              return [<Word key={n} text={w.text} index={n} state={state(n)} />, " "];
            })}
        </p>
      ))}
    </div>
  );
}

/** Слово за словом на одному місці (RSVP): очі не рухаються, але й повернутися не можна. */
export function WordByWord({
  paragraphs,
  wpm,
  onEnd,
}: {
  paragraphs: readonly string[];
  wpm: number;
  onEnd: (durationMs: number) => void;
}) {
  const words = useMemo(() => pacedWords(paragraphs, wpm), [paragraphs, wpm]);
  const index = usePace(words, onEnd);
  return (
    <div
      className="flex min-h-[60dvh] flex-col items-center justify-center gap-10"
      data-index={index}
    >
      <p className="text-center font-(family-name:--ff-read) t-display-lg-m break-all">
        {words[index]?.text ?? <span className="block size-2 rounded-full bg-on-surface-muted" />}
      </p>
      <div className="h-1 w-full max-w-md overflow-hidden rounded-full bg-surface-high">
        <div
          className="h-full rounded-full bg-on-surface"
          style={{ width: `${((index + 1) / words.length) * 100}%` }}
        />
      </div>
    </div>
  );
}
