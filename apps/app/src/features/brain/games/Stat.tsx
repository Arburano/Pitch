import { MetaLabel } from "@study/ui";
import type { ReactNode } from "react";

/** Підпис + значення в рядку стану вправи (час, помилки, «далі»). */
export function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <MetaLabel>{label}</MetaLabel>
      <span className="t-title-lg tabular-nums">{value}</span>
    </div>
  );
}
