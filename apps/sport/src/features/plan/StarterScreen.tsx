import type { PlanDetail, PlanPreview, StarterId } from "@study/sport-module";
import { Button, EmptyState, Skeleton, useLayoutClass } from "@study/ui";
import { useState } from "react";
import { go } from "../../app/route";
import { type MessageKey, useI18n } from "../../i18n";
import { errorMessage, useCommand, useSport } from "../../shared/data";
import { localName } from "../../shared/hooks";
import { RoundButton, SheetScreen } from "../../shared/studio";
import { ErrorCard } from "../../shared/ui";
import { PreviewDays, previewFacts, WeekChips } from "./PlanHero";

type Starter = PlanPreview & { id: StarterId; notes: string | null };

/** Стартовий план: перегляд (екран 14 без зіставлення) → чернетка або «Зробити активним». */
export function StarterScreen({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const layout = useLayoutClass();
  const { mutate, readOnly } = useSport();
  const q = useCommand<Starter[]>("sport.plan.starter.list", {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const starter = q.data?.find((s) => s.id === id) ?? null;

  const create = (activate: boolean) => {
    if (!starter) return;
    setBusy(true);
    setError(null);
    mutate<PlanDetail>("sport.plan.starter.create", { id: starter.id, activate })
      .then((plan) =>
        go(activate ? { tab: "plan", dayId: null } : { tab: "plan", dayId: null, planId: plan.id }),
      )
      .catch((e: unknown) => {
        setError(errorMessage(e));
        setBusy(false);
      });
  };

  const actions = starter && (
    <div className="flex flex-col gap-2">
      {error && <ErrorCard title={t("state.error")} message={error} />}
      <div className="grid grid-cols-2 gap-3">
        <Button
          variant="secondary"
          className="h-(--sp-btn)! rounded-2xl!"
          disabled={busy || readOnly}
          onClick={() => create(false)}
        >
          {t("preview.saveDraft")}
        </Button>
        <Button
          variant="primary"
          className="h-(--sp-btn)! rounded-2xl!"
          disabled={busy || readOnly}
          onClick={() => create(true)}
        >
          {t("preview.activate")}
        </Button>
      </div>
    </div>
  );

  return (
    <SheetScreen
      header={{
        title: starter ? localName(starter, locale) : t("preview.title"),
        meta: t("starter.meta"),
        back: (
          <RoundButton
            icon="arrow_back"
            label={t("common.back")}
            onClick={() => go({ tab: "plan-new" })}
          />
        ),
      }}
      primary={
        q.status === "error" ? (
          <ErrorCard title={t("state.error")} message={q.message} onRetry={q.retry} />
        ) : q.status === "loading" ? (
          <div className="flex flex-col gap-4" aria-busy>
            <Skeleton className="h-48 rounded-xl" />
            <Skeleton className="h-40" />
          </div>
        ) : !starter ? (
          <EmptyState icon="event_busy" title={t("starter.missing")} />
        ) : (
          <div className="flex max-w-4xl flex-col gap-6">
            <p className="t-body-lg">
              {[...previewFacts(starter, t), t(`starter.${starter.id}.meta` as MessageKey)].join(
                ", ",
              )}
            </p>
            <WeekChips lengthWeeks={starter.lengthWeeks} weeks={starter.weeks} current={null} />
            {starter.notes && <p className="t-body-md text-on-surface-variant">{starter.notes}</p>}
            <PreviewDays preview={starter} grid={layout === "expanded"} />
            {actions}
          </div>
        )
      }
    />
  );
}
