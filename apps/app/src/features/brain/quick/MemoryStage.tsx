import { createRng, ORDER_DRIFT, orderPoints } from "@study/core";
import { cn, useLayoutClass } from "@study/ui";
import { useEffect, useRef, useState } from "react";
import { useT } from "../../../shared/i18n";
import { StageLayout } from "./StageLayout";

const ON_MS = 700;
const GAP_MS = 250;
const PAUSE_MS = 700;
const DRIFTERS = 2;

/** Кола спалахують по одному, потім треба натиснути їх у тому самому порядку. */
export function MemoryStage({
  length,
  onRound,
}: {
  length: number;
  /** Один показ і одна відповідь; наступний раунд — новий компонент. */
  onRound: (right: boolean) => void;
}) {
  const t = useT();
  const [cols, rows] = useLayoutClass() === "compact" ? [3, 4] : [5, 3];
  const [points] = useState(() => orderPoints(createRng(), length + DRIFTERS, cols, rows));
  /** Який спалах зараз; довжина — усі показано, час відповідати. */
  const [step, setStep] = useState(-1);
  const [on, setOn] = useState(false);
  const [tapped, setTapped] = useState<number[]>([]);
  const [verdict, setVerdict] = useState<boolean | null>(null);
  const answering = step >= length;
  const drift = length >= ORDER_DRIFT && !answering;

  useEffect(() => {
    if (answering) return;
    const timer = setTimeout(
      () => {
        if (on) setOn(false);
        else {
          setStep(step + 1);
          setOn(step + 1 < length);
        }
      },
      step < 0 ? PAUSE_MS : on ? ON_MS : GAP_MS,
    );
    return () => clearTimeout(timer);
  }, [step, on, answering, length]);

  function tap(i: number) {
    if (!answering || verdict !== null || tapped.includes(i)) return;
    const right = i === tapped.length;
    if (right && tapped.length + 1 < length) return setTapped([...tapped, i]);
    setTapped(right ? [...tapped, i] : tapped);
    setVerdict(right);
  }
  const end = useRef(onRound);
  end.current = onRound;
  useEffect(() => {
    if (verdict === null) return;
    const timer = setTimeout(() => end.current(verdict), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [verdict]);

  return (
    <StageLayout
      field={
        <div className="absolute inset-3">
          {points.map((p, i) => {
            const extra = i >= length;
            if (extra ? !drift : !answering && !(on && i === step)) return null;
            const done = tapped.includes(i);
            const style = { left: `${p.x * 100}%`, top: `${p.y * 100}%` };
            if (extra)
              return (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: порядок точок і є їхній зміст
                  key={i}
                  aria-hidden="true"
                  className="absolute size-14 -translate-1/2 rounded-full border-4 border-on-surface-variant/60 motion-safe:animate-[quick-drift_5s_ease-in-out_infinite_alternate]"
                  style={{ ...style, animationDelay: `${-i * 1.7}s` }}
                />
              );
            return (
              <button
                // biome-ignore lint/suspicious/noArrayIndexKey: порядок точок і є їхній зміст
                key={i}
                type="button"
                data-order={i}
                disabled={!answering}
                aria-label={t("quick.circle", { n: i + 1 })}
                onPointerDown={() => tap(i)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" && e.key !== " ") return;
                  e.preventDefault();
                  tap(i);
                }}
                className={cn(
                  "absolute flex size-16 -translate-1/2 touch-manipulation items-center justify-center rounded-full t-title-lg select-none",
                  done
                    ? "bg-surface-highest text-on-surface"
                    : verdict === false && i === tapped.length
                      ? "bg-on-surface text-bg"
                      : "bg-accent text-on-accent",
                )}
                style={style}
              >
                {done ? i + 1 : verdict === false && i === tapped.length ? i + 1 : ""}
              </button>
            );
          })}
        </div>
      }
      controls={
        <p aria-live="polite" className="min-h-6 t-title-md">
          {verdict !== null
            ? t(verdict ? "quick.right" : "quick.wrongOrder")
            : answering
              ? t("quick.tapped", { done: tapped.length, total: length })
              : t("quick.watch")}
        </p>
      }
    />
  );
}
