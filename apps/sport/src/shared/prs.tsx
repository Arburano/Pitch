import type { PrHit, SetView } from "@study/sport-module";
import type { ReactNode } from "react";
import { useI18n } from "../i18n";
import { num } from "./format";
import { useWeight } from "./ui";

/**
 * Рекорди, що варто показувати бейджем «рекорд» і рахувати в плитках: нові e1RM чи вага —
 * по одному на вправу (повтори й обсяг ростуть майже щотижня і лише шумлять).
 */
export function majorPrs(prs: readonly { kind: PrHit["kind"]; exerciseKey: string }[]): number {
  return new Set(
    prs.filter((p) => p.kind === "e1rm" || p.kind === "load").map((p) => p.exerciseKey),
  ).size;
}

/** Пріоритет показу рекордів одного підходу: e1RM → вага → повтори → обсяг. */
const ORDER = ["e1rm", "load", "reps", "volume"] as const;

export function topPr<T extends PrHit>(prs: readonly T[]): T | null {
  return [...prs].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))[0] ?? null;
}

/** Текст рекорду: «e1RM 104 кг (+2,7)», «Повтори з 60 кг: 13 (+1)». */
export function usePrText() {
  const { t, locale } = useI18n();
  const { w, e1, unitLabel, ton, tonLabel } = useWeight();
  const diff = (pr: PrHit) => {
    const d = pr.value - pr.previous;
    if (pr.kind === "reps") return `+${d}`;
    if (pr.kind === "volume") return `+${w(d)} ${unitLabel}`;
    if (pr.kind === "e1rm") return `+${e1(d)}`;
    return `+${w(d)}`;
  };
  return {
    /** Значення рекорду з одиницею. */
    value(pr: PrHit): string {
      if (pr.kind === "reps") return String(pr.value);
      if (pr.kind === "volume") return `${ton(pr.value)} ${tonLabel}`;
      if (pr.kind === "e1rm") return `${e1(pr.value)} ${unitLabel}`;
      return `${w(pr.value)} ${unitLabel}`;
    },
    diff,
    /** Вид рекорду й підхід: «e1RM · 80 × 8 @ RIR 1». */
    detail(pr: PrHit, set: Pick<SetView, "loadG" | "reps" | "rir"> | null | undefined): string {
      const s = set
        ? `${w(set.loadG)} × ${set.reps ?? "–"}${set.rir !== null ? ` @ RIR ${set.rir}` : ""}`
        : "";
      switch (pr.kind) {
        case "e1rm":
          return [t("pr.e1rm"), s].filter(Boolean).join(" · ");
        case "load":
          return [t("pr.load"), s].filter(Boolean).join(" · ");
        case "reps":
          return t("pr.repsWith", { load: `${w(pr.loadG ?? set?.loadG ?? 0)} ${unitLabel}` });
        default:
          return t("pr.volume");
      }
    },
    /** Банер: «Новий рекорд у жимі: 80 × 8 @ RIR 1 — e1RM 104 кг (+2,7)». */
    banner(
      pr: PrHit,
      exercise: string,
      set: Pick<SetView, "loadG" | "reps" | "rir"> | null,
    ): ReactNode {
      const s = set
        ? `${w(set.loadG)} × ${set.reps ?? "–"}${set.rir !== null ? ` @ RIR ${set.rir}` : ""}`
        : "";
      const what =
        pr.kind === "e1rm"
          ? `e1RM ${e1(pr.value)} ${unitLabel}`
          : pr.kind === "load"
            ? `${w(pr.value)} ${unitLabel}`
            : pr.kind === "reps"
              ? t("pr.repsCount", { n: pr.value })
              : `${ton(pr.value)} ${tonLabel}`;
      return (
        <>
          <strong className="text-accent">{t("pr.new")}</strong> {t("pr.in", { name: exercise })}
          {s ? `: ${s}` : ""} — <strong className="text-accent">{what}</strong>{" "}
          <span className="tabular-nums">({diff(pr)})</span>
        </>
      );
    },
    num: (v: number) => num(v, locale),
  };
}
