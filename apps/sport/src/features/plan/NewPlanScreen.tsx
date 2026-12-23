import type { PlanDetail, PlanPreview, StarterId } from "@study/sport-module";
import { Button, Skeleton, useLayoutClass } from "@study/ui";
import { useState } from "react";
import { go, href } from "../../app/route";
import { type MessageKey, useI18n } from "../../i18n";
import { errorMessage, useCommand, useSport } from "../../shared/data";
import { openTextFile } from "../../shared/files";
import { capitalize } from "../../shared/format";
import { localName } from "../../shared/hooks";
import { Line, RoundButton, SheetScreen } from "../../shared/studio";
import { BigButton, ErrorCard, NoticeBar, Section, useNotice } from "../../shared/ui";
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
    <Section title={t("new.ai")}>
      <p className="t-body-lg">{t("new.ai.text")}</p>
      <ol className="t-body-lg flex list-decimal flex-col gap-1 pl-5">
        <li>{t("new.ai.step1")}</li>
        <li>{t("new.ai.step2")}</li>
        <li>{t("new.ai.step3")}</li>
      </ol>
      <BigButton block onClick={() => go({ tab: "plan-template", step: 1 })}>
        {t("new.ai.create")}
      </BigButton>
    </Section>
  );

  const paste = (
    <div className="grid grid-cols-2 gap-3">
      <Button
        variant="outline"
        icon="content_paste"
        className="h-(--sp-btn)! rounded-2xl!"
        onClick={() => go({ tab: "plan-import" })}
      >
        {t("new.paste")}
      </Button>
      <Button
        variant="outline"
        icon="description"
        className="h-(--sp-btn)! rounded-2xl!"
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
      <StarterList starters={starters.data} />
    );

  const empty = (
    <div className="flex flex-col gap-2 border-t border-outline-variant pt-6">
      <span className="t-headline-md">{t("new.empty")}</span>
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
      <SheetScreen
        header={{
          title: t("new.title"),
          back: (
            <RoundButton
              icon="arrow_back"
              label={t("common.back")}
              onClick={() => go({ tab: "plan", dayId: null })}
            />
          ),
        }}
        primary={
          wide ? (
            <div className="grid grid-cols-[minmax(0,5fr)_minmax(0,7fr)] items-start gap-10">
              <div className="flex flex-col gap-6">
                {ai}
                {paste}
              </div>
              <div className="flex flex-col gap-4">
                <Section title={t("new.starters")}>{list}</Section>
                {empty}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-6">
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

function StarterList({ starters }: { starters: Starter[] }) {
  const { t, locale } = useI18n();
  return (
    <ul className="flex flex-col">
      {starters.map((s) => (
        <Line
          key={s.id}
          href={href({ tab: "plan-starter", id: s.id })}
          title={localName(s, locale)}
          sub={`${t(`starter.${s.id}.text` as MessageKey, { n: s.daysPerWeek })}. ${capitalize(
            t(`starter.${s.id}.meta` as MessageKey),
          )}`}
          value={t("new.perWeek", { n: s.daysPerWeek })}
        />
      ))}
    </ul>
  );
}
