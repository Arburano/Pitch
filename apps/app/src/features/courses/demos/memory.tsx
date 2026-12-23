import { recallCurve } from "@study/courses";
import { cn } from "@study/ui";
import { useEffect, useState } from "react";
import { useI18n } from "../../../shared/i18n";
import { BigButton } from "../../../shared/ui/Big";
import { DemoFrame, Readout } from "./kit";

const DAYS = 30;
const REVIEWS = [1, 3, 7, 14, 21];

export function ForgettingDemo() {
  const { t, locale } = useI18n();
  const [on, setOn] = useState<number[]>([1, 7]);
  const curve = recallCurve(DAYS, on);
  const x = (d: number) => (d / DAYS) * 300;
  const y = (v: number) => 110 - v * 100;
  // У день повторення лінія стрибає вгору прямовисно.
  const path = curve
    .map((v, d) => {
      if (d === 0) return `M0 ${y(v)}`;
      if (!on.includes(d)) return `L${x(d)} ${y(v)}`;
      const before = recallCurve(
        d,
        on.filter((r) => r < d),
      )[d] as number;
      return `L${x(d)} ${y(before)}V${y(1)}`;
    })
    .join("");
  return (
    <DemoFrame title={t("courses.demo.forgetting.title")}>
      <svg viewBox="0 0 300 130" role="img" aria-label={t("courses.demo.forgetting.title")}>
        <path d="M0 110H300" className="stroke-(--c-outline-variant)" strokeWidth="1.5" />
        <path d={path} className="stroke-(--c-accent)" strokeWidth="3" fill="none" />
        <text x="0" y="127" className="fill-(--c-on-surface-variant) text-[11px]">
          {t("courses.demo.forgetting.day", { day: 0 })}
        </text>
        <text
          x="300"
          y="127"
          textAnchor="end"
          className="fill-(--c-on-surface-variant) text-[11px]"
        >
          {t("courses.demo.forgetting.day", { day: DAYS })}
        </text>
      </svg>
      <div className="flex flex-col gap-2">
        <span className="t-body-md text-on-surface-variant">
          {t("courses.demo.forgetting.reviews")}
        </span>
        <div className="flex flex-wrap gap-2">
          {REVIEWS.map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={on.includes(d)}
              onClick={() => setOn(on.includes(d) ? on.filter((r) => r !== d) : [...on, d])}
              className={cn(
                "min-h-9 touch:min-h-11 rounded-full px-4 t-label-lg transition-state",
                on.includes(d) ? "bg-accent text-on-accent" : "bg-surface-high",
              )}
            >
              {t("courses.demo.forgetting.day", { day: d })}
            </button>
          ))}
        </div>
      </div>
      <Readout
        value={(curve[DAYS] as number).toLocaleString(locale, {
          style: "percent",
          maximumFractionDigits: 0,
        })}
        label={t("courses.demo.forgetting.result")}
      />
    </DemoFrame>
  );
}

const PLAIN = "7 2 9 4 1 8 5 3";
const GROUPED = "1991 2026";
const SHOW_MS = 2500;
/** Вісім цифр на дві з половиною секунди: спершу врозсип, потім двома роками. */
export function ChunksDemo() {
  const { t } = useI18n();
  const [phase, setPhase] = useState<"idle" | "show" | "type" | "done">("idle");
  const [round, setRound] = useState(0);
  const [typed, setTyped] = useState("");
  const [scores, setScores] = useState<number[]>([]);
  const target = round === 0 ? PLAIN : GROUPED;
  useEffect(() => {
    if (phase !== "show") return;
    const timer = setTimeout(() => setPhase("type"), SHOW_MS);
    return () => clearTimeout(timer);
  }, [phase]);
  function check() {
    const want = target.replaceAll(" ", "");
    const got = typed.replace(/\D/g, "");
    const next = [...scores, [...want].filter((c, i) => got[i] === c).length];
    setScores(next);
    setTyped("");
    if (round === 0) {
      setRound(1);
      setPhase("idle");
    } else setPhase("done");
  }
  return (
    <DemoFrame title={t("courses.demo.chunks.title")}>
      {phase === "done" ? (
        <>
          <div className="grid grid-cols-2 gap-4">
            <Readout value={`${scores[0]} / 8`} label={t("courses.demo.chunks.plain")} />
            <Readout value={`${scores[1]} / 8`} label={t("courses.demo.chunks.grouped")} />
          </div>
          <p className="t-body-md text-on-surface-variant">{t("courses.demo.chunks.why")}</p>
          <BigButton
            tone="quiet"
            onClick={() => {
              setRound(0);
              setScores([]);
              setPhase("idle");
            }}
          >
            {t("courses.demo.chunks.again")}
          </BigButton>
        </>
      ) : phase === "type" ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            check();
          }}
        >
          <input
            // biome-ignore lint/a11y/noAutofocus: цифри вже зникли, писати треба одразу
            autoFocus
            inputMode="numeric"
            autoComplete="off"
            value={typed}
            aria-label={t("courses.demo.chunks.type")}
            placeholder={t("courses.demo.chunks.type")}
            onChange={(e) => setTyped(e.target.value)}
            className="min-h-14 rounded-md bg-surface-high px-4 text-center t-title-lg outline-none focus-visible:ring-2 focus-visible:ring-accent"
          />
          <BigButton type="submit">{t("courses.demo.chunks.check")}</BigButton>
        </form>
      ) : (
        <>
          <p className="flex min-h-14 items-center justify-center text-center t-title-lg tabular-nums">
            {phase === "show"
              ? target
              : t(round === 0 ? "courses.demo.chunks.first" : "courses.demo.chunks.second")}
          </p>
          <BigButton tone="quiet" disabled={phase === "show"} onClick={() => setPhase("show")}>
            {t("courses.demo.chunks.show")}
          </BigButton>
        </>
      )}
    </DemoFrame>
  );
}
