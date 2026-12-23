import type { QuickRun } from "@study/core";
import { ScreenShell, Skeleton } from "@study/ui";
import { useCallback, useEffect, useState } from "react";
import { useT } from "../../../shared/i18n";
import { loadQuickRuns } from "../../../shared/training/data";
import { IconLink } from "../../../shared/ui/ButtonLink";
import { QuickResults } from "./QuickResults";
import { QuickTest } from "./QuickTest";

/** Швидкий тест: уперше — одразу перший етап, далі спершу останній профіль. */
export function QuickScreen() {
  const t = useT();
  const [runs, setRuns] = useState<QuickRun[] | null>(null);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const load = useCallback(
    () =>
      loadQuickRuns()
        .then((r) => {
          setRuns(r);
          setPlaying(r.length === 0);
        })
        .catch(() => setFailed(true)),
    [],
  );
  useEffect(() => void load(), [load]);

  if (playing && !failed) return <QuickTest onDone={() => void load()} />;
  return (
    <ScreenShell
      primaryMaxWidth="reading"
      header={{
        title: t("quick.title"),
        plain: true,
        large: true,
        back: <IconLink to="/brain" icon="arrow_back" label={t("training.backToBrain")} />,
      }}
      primary={
        failed ? (
          <p className="t-body-lg text-error" role="alert">
            {t("training.loadFailed")}
          </p>
        ) : runs ? (
          <QuickResults runs={runs} onAgain={() => setPlaying(true)} />
        ) : (
          <Skeleton className="h-80 w-full" />
        )
      }
    />
  );
}
