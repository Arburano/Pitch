import { PLAN_GOALS } from "@study/sport-module";
import { Button, cn, Icon, Skeleton, useLayoutClass } from "@study/ui";
import { useEffect, useState } from "react";
import { go } from "../../app/route";
import { type MessageKey, useI18n } from "../../i18n";
import { useCommand } from "../../shared/data";
import { copyText, saveText } from "../../shared/files";
import { weekdayName } from "../../shared/format";
import { RoundButton, SheetScreen } from "../../shared/studio";
import {
  ChoiceChip,
  ErrorCard,
  NoticeBar,
  Section,
  Stepper,
  Toggle,
  useNotice,
} from "../../shared/ui";
import {
  markdownLines,
  parseContext,
  TEMPLATE_EQUIPMENT,
  type TemplateContext,
  templateInput,
} from "./logic";

const STORE = "sport.template.context";

/** Контекст шаблону, що памʼятається між відкриттями (localStorage). */
export function useTemplateContext(): [TemplateContext, (c: TemplateContext) => void] {
  const [ctx, setCtx] = useState(() => parseContext(globalThis.localStorage?.getItem(STORE)));
  const set = (c: TemplateContext) => {
    globalThis.localStorage?.setItem(STORE, JSON.stringify(c));
    setCtx(c);
  };
  return [ctx, set];
}

/** Згенерований шаблон для поточного контексту. */
export function useTemplate(ctx: TemplateContext) {
  const { locale } = useI18n();
  return useCommand<{ markdown: string; fileName: string }>(
    "sport.plan.template",
    templateInput(ctx, locale),
  );
}

/** Екрани 11–12: крок 1 — контекст, крок 2 — перегляд, копіювати, завантажити. */
export function TemplateScreen({ step }: { step: 1 | 2 }) {
  const { t } = useI18n();
  const layout = useLayoutClass();
  const [ctx, setCtx] = useTemplateContext();
  const [notice, notify] = useNotice();
  const back = (
    <RoundButton
      icon="arrow_back"
      label={t("common.back")}
      onClick={() => go(step === 2 ? { tab: "plan-template", step: 1 } : { tab: "plan-new" })}
    />
  );

  if (step === 1) {
    const next = (
      <Button
        variant="primary"
        className="h-(--sp-btn)! rounded-2xl!"
        block
        onClick={() => go({ tab: "plan-template", step: 2 })}
      >
        {t("tpl.next")}
      </Button>
    );
    return (
      <>
        <SheetScreen
          header={{ title: t("tpl.title"), meta: t("tpl.step1"), back }}
          primary={
            <div className="flex flex-col gap-6">
              <ContextForm
                ctx={ctx}
                onChange={setCtx}
                twoColumns={layout === "compact-landscape"}
              />
              {next}
            </div>
          }
          tertiary={
            layout === "expanded" ? <TemplatePreview ctx={ctx} notify={notify} /> : undefined
          }
        />
        <NoticeBar text={notice} />
      </>
    );
  }

  return (
    <>
      <SheetScreen
        header={{ title: t("tpl.title"), meta: t("tpl.step2"), back }}
        primary={<TemplatePreview ctx={ctx} notify={notify} full />}
      />
      <NoticeBar text={notice} />
    </>
  );
}

function ContextForm({
  ctx,
  onChange,
  twoColumns,
}: {
  ctx: TemplateContext;
  onChange: (c: TemplateContext) => void;
  twoColumns: boolean;
}) {
  const { t, locale } = useI18n();
  const set = (patch: Partial<TemplateContext>) => onChange({ ...ctx, ...patch });
  const toggle = <T,>(list: readonly T[], v: T) =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
  const [limits, setLimits] = useState(ctx.limitations);
  // Текст обмежень — у сховище з невеликою затримкою, щоб не перегенеровувати шаблон на кожну літеру.
  // biome-ignore lint/correctness/useExhaustiveDependencies: зберігаємо лише зміну тексту
  useEffect(() => {
    if (limits === ctx.limitations) return;
    const timer = setTimeout(() => set({ limitations: limits.slice(0, 500) }), 400);
    return () => clearTimeout(timer);
  }, [limits]);

  const left = (
    <>
      <Section title={t("tpl.goal")}>
        <div className="flex flex-wrap gap-2">
          {PLAN_GOALS.map((g) => (
            <ChoiceChip
              key={g}
              label={t(`goal.${g}` as MessageKey)}
              selected={ctx.goal === g}
              onClick={() => set({ goal: g })}
            />
          ))}
        </div>
      </Section>
      <Section title={t("tpl.daysAndTime")}>
        <div className="flex flex-col gap-2">
          <Stepper
            compact
            value={String(ctx.daysPerWeek)}
            caption={t("tpl.days")}
            decLabel={t("tpl.days.dec")}
            incLabel={t("tpl.days.inc")}
            onDec={() => set({ daysPerWeek: Math.max(1, ctx.daysPerWeek - 1) })}
            onInc={() => set({ daysPerWeek: Math.min(7, ctx.daysPerWeek + 1) })}
          />
          <Stepper
            compact
            value={String(ctx.sessionMinutes)}
            caption={t("tpl.minutes")}
            decLabel={t("tpl.minutes.dec")}
            incLabel={t("tpl.minutes.inc")}
            onDec={() => set({ sessionMinutes: Math.max(15, ctx.sessionMinutes - 15) })}
            onInc={() => set({ sessionMinutes: Math.min(240, ctx.sessionMinutes + 15) })}
          />
        </div>
      </Section>
      <Section
        title={t("tpl.weekdays")}
        aside={
          <span className="t-body-md text-on-surface-variant">
            {ctx.weekdays.length === 0
              ? t("tpl.weekdays.any")
              : ctx.weekdays.length === ctx.daysPerWeek
                ? t("tpl.weekdays.ok")
                : t("tpl.weekdays.need", { n: ctx.daysPerWeek })}
          </span>
        }
      >
        <div className="flex flex-wrap gap-2">
          {[1, 2, 3, 4, 5, 6, 7].map((d) => (
            <ChoiceChip
              key={d}
              label={weekdayName(d, locale)}
              selected={ctx.weekdays.includes(d)}
              onClick={() => set({ weekdays: toggle(ctx.weekdays, d).sort() })}
            />
          ))}
        </div>
      </Section>
    </>
  );
  const right = (
    <>
      <Section title={t("tpl.equipment")}>
        <div className="flex flex-wrap gap-2">
          {TEMPLATE_EQUIPMENT.map((e) => (
            <ChoiceChip
              key={e}
              label={t(`eq.${e}` as MessageKey)}
              selected={ctx.equipment.includes(e)}
              onClick={() => set({ equipment: toggle(ctx.equipment, e) })}
            />
          ))}
        </div>
      </Section>
      <Section title={t("tpl.limits")}>
        <textarea
          value={limits}
          maxLength={500}
          rows={2}
          aria-label={t("tpl.limits")}
          placeholder={t("tpl.limits.placeholder")}
          onChange={(e) => setLimits(e.target.value)}
          className="t-body-lg w-full resize-none rounded-lg bg-surface-high p-4 text-on-surface outline-none placeholder:text-on-surface-muted focus:ring-1 focus:ring-outline"
        />
      </Section>
      <Section title={t("tpl.include")}>
        <div className="flex flex-col gap-2">
          <Toggle
            label={t("tpl.bests")}
            hint={t("tpl.bests.hint")}
            checked={ctx.includeBests}
            onChange={(v) => set({ includeBests: v })}
          />
          <Toggle
            label={t("tpl.lagging")}
            hint={t("tpl.lagging.hint")}
            checked={ctx.includeLagging}
            onChange={(v) => set({ includeLagging: v })}
          />
        </div>
      </Section>
    </>
  );
  return twoColumns ? (
    <div className="grid grid-cols-2 items-start gap-6">
      <div className="flex flex-col gap-6">{left}</div>
      <div className="flex flex-col gap-6">{right}</div>
    </div>
  ) : (
    <div className="flex flex-col gap-6">
      {left}
      {right}
    </div>
  );
}

/** Перегляд markdown (значення контексту — акцентом) і дії: копіювати, .md, агент. */
function TemplatePreview({
  ctx,
  notify,
  full,
}: {
  ctx: TemplateContext;
  notify: (text: string) => void;
  full?: boolean;
}) {
  const { t } = useI18n();
  const q = useTemplate(ctx);
  const [failed, setFailed] = useState(false);
  if (q.status === "error")
    return <ErrorCard title={t("state.error")} message={q.message} onRetry={q.retry} />;
  if (q.status === "loading")
    return (
      <div className="flex flex-col gap-3" aria-busy>
        <Skeleton className="h-96 rounded-xl" />
        <Skeleton className="h-12 rounded-full" />
      </div>
    );
  const { markdown, fileName } = q.data;
  const copy = () =>
    void copyText(markdown).then((ok) => notify(ok ? t("tpl.copied") : t("tpl.copyFailed")));
  const download = () =>
    void saveText(fileName, markdown).then((r) => {
      if (r === "cancelled") return;
      setFailed(r === "failed");
      notify(r === "saved" ? t("tpl.downloaded", { name: fileName }) : t("tpl.downloadFailed"));
    });
  return (
    <div className="flex flex-col gap-3">
      <pre
        role="document"
        aria-label={t("tpl.preview")}
        className={cn(
          "t-mono-md overflow-auto whitespace-pre-wrap break-words rounded-xl border border-outline-variant bg-surface-lowest p-4",
          full ? "max-h-[60dvh]" : "max-h-[calc(100dvh-16rem)]",
        )}
      >
        {markdownLines(markdown).map((l, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: рядки тексту без id
          <span key={i}>
            {l.text}
            {l.value !== null && <span className="text-accent">{l.value}</span>}
            {"\n"}
          </span>
        ))}
      </pre>
      <p className="t-body-md flex items-center gap-2 text-on-surface-muted">
        <Icon name="lock" size={16} />
        {t("tpl.privacy")}
      </p>
      {failed && <p className="t-body-md text-danger">{t("tpl.downloadFailed")}</p>}
      <div className="grid grid-cols-2 gap-3">
        <Button
          variant="secondary"
          icon="download"
          className="h-(--sp-btn)! rounded-2xl!"
          onClick={download}
        >
          {t("tpl.download")}
        </Button>
        <Button
          variant="primary"
          icon="content_copy"
          className="h-(--sp-btn)! rounded-2xl!"
          onClick={copy}
        >
          {t("tpl.copy")}
        </Button>
      </div>
      <Button
        variant="outline"
        icon="auto_awesome"
        className="h-(--sp-btn)! rounded-2xl!"
        onClick={() =>
          void copyText(markdown).then((ok) =>
            notify(ok ? t("tpl.agentSoon") : t("tpl.copyFailed")),
          )
        }
      >
        {t("tpl.agent")}
      </Button>
      <p className="t-body-md text-on-surface-variant">{t("tpl.nextHint")}</p>
      {full && (
        <Button
          variant="secondary"
          icon="content_paste"
          className="h-(--sp-btn)! rounded-2xl!"
          onClick={() => go({ tab: "plan-import" })}
        >
          {t("tpl.toImport")}
        </Button>
      )}
    </div>
  );
}
