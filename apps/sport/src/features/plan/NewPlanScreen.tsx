import type { PlanDetail, PlanPreview, StarterId } from "@study/sport-module";
import { Button, Icon, IconButton, ScreenShell, Skeleton, useLayoutClass } from "@study/ui";
import { useState } from "react";
import { go, href } from "../../app/route";
import { type MessageKey, useI18n } from "../../i18n";
import { errorMessage, useCommand, useSport } from "../../shared/data";
import { openTextFile } from "../../shared/files";
import { localName } from "../../shared/hooks";
import { ErrorCard, NoticeBar, Section, useNotice } from "../../shared/ui";
import { IMPORT_TEXT } from "./ImportScreen";

type Starter = PlanPreview & { id: StarterId; notes: string | null };

/** Екран 10: Шаблон для ШІ, вставити відповідь / файл, стартові плани, порожній план. */
export function NewPlanScreen() {
  const { t, locale } = useI18n();
  const layout = useLayoutClass();
  const wide = layout !== "compact";
  const [notice, notify] = useNotice();
  const { mutate, readOnly } = useSport();
  const [creating, setCreating] = useState(false);
  /** Порожня чернетка з одним днем → одразу день, щоб додати вправи. */
  const createEmpty = () => {
    const name = t("new.empty.name");
    const day = t("day.newName", { n: 1 });
    setCreating(true);
    mutate<PlanDetail>("sport.plan.create", {
      name,
      nameUk: locale === "uk" ? name : null,
      days: [{ name: day, nameUk: locale === "uk" ? day : null }],
    })
      .then((plan) => go({ tab: "plan", planId: plan.id, dayId: plan.days[0]?.id ?? null }))
      .catch((e: unknown) => {
        notify(errorMessage(e));
        setCreating(false);
      });
  };
  const starters = useCommand<Starter[]>("sport.plan.starter.list", {});

  const ai = (
    <section className="bg-hero-sp flex flex-col gap-4 rounded-xl p-5" aria-labelledby="ai-title">
      <span className="flex size-10 items-center justify-center rounded-full bg-hero-chip">
        <Icon name="auto_awesome" />
      </span>
      <h2 id="ai-title" className="t-headline-md">
        {t("new.ai")}
      </h2>
      <p className="t-body-md opacity-90">{t("new.ai.text")}</p>
      <ol className="t-body-md flex list-decimal flex-col gap-1 pl-5 opacity-90">
        <li>{t("new.ai.step1")}</li>
        <li>{t("new.ai.step2")}</li>
        <li>{t("new.ai.step3")}</li>
      </ol>
      <Button
        variant="primary"
        className="h-12! rounded-full!"
        block
        onClick={() => go({ tab: "plan-template", step: 1 })}
      >
        {t("new.ai.create")}
      </Button>
    </section>
  );

  const paste = (
    <div className="grid grid-cols-2 gap-3">
      <Button
        variant="secondary"
        icon="content_paste"
        className="h-12! rounded-full!"
        onClick={() => go({ tab: "plan-import" })}
      >
        {t("new.paste")}
      </Button>
      <Button
        variant="secondary"
        icon="description"
        className="h-12! rounded-full!"
        onClick={() =>
          void openTextFile().then((f) => {
            if (f === "too_big") notify(t("imp.fileTooBig"));
            else if (f) {
              globalThis.localStorage?.setItem(IMPORT_TEXT, f.text.slice(0, 200_000));
              go({ tab: "plan-import" });
            }
          })
        }
      >
        {t("new.file")}
      </Button>
    </div>
  );

  const list =
    starters.status === "error" ? (
      <ErrorCard title={t("state.error")} message={starters.message} onRetry={starters.retry} />
    ) : starters.status === "loading" ? (
      <div className="grid grid-cols-2 gap-3" aria-busy>
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-32 rounded-xl" />
        ))}
      </div>
    ) : (
      <StarterGrid starters={starters.data} />
    );

  const empty = (
    <div className="flex flex-col gap-2 rounded-xl border border-dashed border-outline-variant p-4">
      <span className="t-title-md">{t("new.empty")}</span>
      <span className="t-body-md text-on-surface-variant">{t("new.empty.text")}</span>
      <Button
        variant="secondary"
        icon="add"
        className="mt-1 h-12! self-start rounded-full!"
        disabled={creating || readOnly}
        onClick={createEmpty}
      >
        {t("new.empty.create")}
      </Button>
    </div>
  );

  return (
    <>
      <ScreenShell
        header={{
          title: t("new.title"),
          back: (
            <IconButton
              icon="arrow_back"
              label={t("common.back")}
              onClick={() => go({ tab: "plan", dayId: null })}
            />
          ),
        }}
        primary={
          wide ? (
            <div className="grid grid-cols-[minmax(0,5fr)_minmax(0,7fr)] items-start gap-6">
              <div className="flex flex-col gap-4">
                {ai}
                {paste}
              </div>
              <div className="flex flex-col gap-4">
                <Section title={t("new.starters")}>{list}</Section>
                {empty}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              {ai}
              {paste}
              <Section title={t("new.starters")}>{list}</Section>
              {empty}
            </div>
          )
        }
      />
      <NoticeBar text={notice} />
    </>
  );
}

function StarterGrid({ starters }: { starters: Starter[] }) {
  const { t, locale } = useI18n();
  return (
    <ul className="grid grid-cols-2 gap-3">
      {starters.map((s) => (
        <li key={s.id}>
          <a
            href={href({ tab: "plan-starter", id: s.id })}
            className="flex h-full flex-col gap-1 rounded-xl bg-surface p-4 transition-state hover:bg-surface-high"
          >
            <span className="t-title-lg">{localName(s, locale)}</span>
            <span className="t-body-md text-on-surface-variant">
              {t(`starter.${s.id}.text` as MessageKey, { n: s.daysPerWeek })}
            </span>
            <span className="t-body-md mt-auto pt-2 text-on-surface-muted">
              {t(`starter.${s.id}.meta` as MessageKey)}
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}
