import {
  EQUIPMENT,
  type Equipment,
  type ExerciseView,
  type ImportResult,
  type MappingEntry,
  MUSCLE_GROUPS,
  type MuscleGroup,
  type ValidateResult,
} from "@study/sport-module";
import { Button, cn, Icon, Input, Sheet, Skeleton, useLayoutClass } from "@study/ui";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { go } from "../../app/route";
import { type MessageKey, useI18n } from "../../i18n";
import { errorMessage, useCommand, useSport } from "../../shared/data";
import { copyText, openTextFile, pasteText, saveText } from "../../shared/files";
import { num } from "../../shared/format";
import { useExercises, useNames } from "../../shared/hooks";
import { RoundButton, SheetScreen } from "../../shared/studio";
import { ChoiceChip, ErrorCard, NoticeBar, Section, useNotice } from "../../shared/ui";
import { exerciseCaption, useExerciseSearch } from "./ExercisePicker";
import {
  type Choice,
  type Choices,
  errorColumn,
  errorLine,
  errorSnippet,
  mapKey,
  mergeChoices,
  toMapping,
  unresolved,
} from "./logic";
import { PreviewDays, previewFacts, WeekChips } from "./PlanHero";
import { useTemplate, useTemplateContext } from "./TemplateScreen";

/** Текст відповіді переживає перехід між екранами (до імпорту). */
export const IMPORT_TEXT = "sport.import.text";
const TEXT_MAX = 200_000;

function useStoredText(): [string, (v: string) => void] {
  const [text, setText] = useState(() => globalThis.localStorage?.getItem(IMPORT_TEXT) ?? "");
  const set = (v: string) => {
    const s = v.slice(0, TEXT_MAX);
    if (s) globalThis.localStorage?.setItem(IMPORT_TEXT, s);
    else globalThis.localStorage?.removeItem(IMPORT_TEXT);
    setText(s);
  };
  return [text, set];
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setV(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return v;
}

/** Екрани 13–15: вставити відповідь → перевірка → перегляд і зіставлення → імпорт. */
export function ImportScreen() {
  const { t, locale } = useI18n();
  const layout = useLayoutClass();
  const { mutate, readOnly } = useSport();
  const [text, setText] = useStoredText();
  const checked = useDebounced(text, 300);
  const q = useCommand<ValidateResult>(
    "sport.plan.import.validate",
    checked.trim() ? { text: checked, language: locale } : null,
  );
  const result = checked.trim() && q.status === "ready" ? q.data : null;
  const stale = text !== checked || (checked.trim() !== "" && q.status === "loading");
  const [stage, setStage] = useState<"paste" | "review">("paste");
  const [choices, setChoices] = useState<Choices>({});
  const [mapping, setMapping] = useState<MappingEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, notify] = useNotice();

  const entries = result?.mapping ?? [];
  const sig = entries.map((m) => `${m.name}:${m.status}`).join("|");
  // biome-ignore lint/correctness/useExhaustiveDependencies: перераховуємо, коли змінився список назв
  useEffect(() => {
    setChoices((prev) => mergeChoices(entries, prev));
  }, [sig]);
  const left = unresolved(entries, choices);
  const ready = result?.ok === true && result.preview !== null;
  useEffect(() => {
    if (!ready && stage === "review") setStage("paste");
  }, [ready, stage]);

  const save = (activate: boolean) => {
    setBusy(true);
    setError(null);
    mutate<ImportResult>("sport.plan.import", {
      text,
      mapping: toMapping(entries, choices),
      activate,
      language: locale,
    })
      .then((r) => {
        setText("");
        go(
          activate ? { tab: "plan", dayId: null } : { tab: "plan", dayId: null, planId: r.plan.id },
        );
      })
      .catch((e: unknown) => {
        setError(errorMessage(e));
        setBusy(false);
      });
  };

  const copy = (s: string | null, ok: MessageKey) =>
    s && void copyText(s).then((done) => notify(done ? t(ok) : t("tpl.copyFailed")));

  const paste = (
    <PastePane
      text={text}
      onText={(v) => {
        setText(v);
        setStage("paste");
      }}
      notify={notify}
      fill={layout !== "compact"}
    />
  );
  const check = (
    <CheckPane
      empty={!text.trim()}
      loading={stale && !result}
      error={q.status === "error" ? q.message : null}
      onRetry={q.retry}
      result={result}
      text={checked}
      left={left.length}
      onCopyErrors={() => copy(result?.messageForAi ?? null, "imp.errorsCopied")}
    />
  );
  const actions = ready && (
    <div className="flex flex-col gap-2">
      {error && <ErrorCard title={t("imp.failed")} message={error} />}
      {left.length > 0 && (
        <p className="t-body-md text-on-surface-variant">{t("imp.mapFirst", { n: left.length })}</p>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Button
          variant="secondary"
          className="h-(--sp-btn)! rounded-2xl!"
          disabled={busy || readOnly || left.length > 0 || stale}
          onClick={() => save(false)}
        >
          {t("preview.saveDraft")}
        </Button>
        <Button
          variant="primary"
          className="h-(--sp-btn)! rounded-2xl!"
          disabled={busy || readOnly || left.length > 0 || stale}
          onClick={() => save(true)}
        >
          {t("preview.activate")}
        </Button>
      </div>
    </div>
  );
  const review = result?.preview && ready && (
    <Review result={result} choices={choices} onMap={setMapping} grid={layout === "expanded"} />
  );

  const back = (
    <RoundButton
      icon="arrow_back"
      label={t("common.back")}
      onClick={() =>
        stage === "review" && layout === "compact" ? setStage("paste") : go({ tab: "plan-new" })
      }
    />
  );
  const sheet = (
    <MappingSheet
      entry={mapping}
      choice={mapping ? (choices[mapKey(mapping.name)] ?? null) : null}
      onClose={() => setMapping(null)}
      onChoose={(c) => {
        if (mapping) setChoices((prev) => ({ ...prev, [mapKey(mapping.name)]: c }));
        setMapping(null);
      }}
    />
  );

  if (layout === "compact") {
    const inReview = stage === "review" && ready;
    return (
      <>
        <SheetScreen
          header={{
            title: inReview ? t("preview.title") : t("imp.title"),
            meta: inReview
              ? left.length
                ? t("imp.reviewLeft", { n: left.length })
                : t("imp.reviewOk")
              : t("imp.step"),
            back,
          }}
          primary={
            inReview ? (
              <div className="flex flex-col gap-6 pb-40">
                {review}
                <div className="fixed inset-x-0 bottom-[calc(var(--shell-bottomnav-h)+var(--safe-bottom))] z-20 border-t border-outline-variant bg-bg px-5 py-3">
                  {actions}
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                {paste}
                {check}
                {ready && (
                  <Button
                    variant="primary"
                    className="h-(--sp-btn)! rounded-2xl!"
                    disabled={stale}
                    onClick={() => setStage("review")}
                  >
                    {t("imp.toReview")}
                  </Button>
                )}
              </div>
            )
          }
        />
        {sheet}
        <NoticeBar text={notice} />
      </>
    );
  }

  return (
    <>
      <SheetScreen
        header={{
          title: t("imp.title"),
          meta: t("imp.stepWide"),
          back,
          actions: layout === "expanded" ? <TemplateActions notify={notify} /> : undefined,
        }}
        primary={paste}
        tertiary={
          <div className="flex flex-col gap-4">
            {check}
            {review}
            {actions}
          </div>
        }
      />
      {sheet}
      <NoticeBar text={notice} />
    </>
  );
}

/** Кнопки шапки D4: «Шаблон .md» і «Скопіювати шаблон» (той самий контекст, що й крок 1). */
function TemplateActions({ notify }: { notify: (s: string) => void }) {
  const { t } = useI18n();
  const [ctx] = useTemplateContext();
  const q = useTemplate(ctx);
  const data = q.status === "ready" ? q.data : null;
  return (
    <div className="flex gap-2">
      <Button
        variant="secondary"
        icon="download"
        disabled={!data}
        onClick={() =>
          data &&
          void saveText(data.fileName, data.markdown).then(
            (r) =>
              r !== "cancelled" &&
              notify(
                r === "saved"
                  ? t("tpl.downloaded", { name: data.fileName })
                  : t("tpl.downloadFailed"),
              ),
          )
        }
      >
        {t("imp.templateMd")}
      </Button>
      <Button
        variant="secondary"
        icon="content_copy"
        disabled={!data}
        onClick={() =>
          data &&
          void copyText(data.markdown).then((ok) =>
            notify(ok ? t("tpl.copied") : t("tpl.copyFailed")),
          )
        }
      >
        {t("imp.templateCopy")}
      </Button>
    </div>
  );
}

function PastePane({
  text,
  onText,
  notify,
  fill,
}: {
  text: string;
  onText: (v: string) => void;
  notify: (s: string) => void;
  fill: boolean;
}) {
  const { t, locale } = useI18n();
  const kb = new Blob([text]).size / 1024;
  const fromClipboard = () =>
    void pasteText().then((s) => (s ? onText(s) : notify(t("imp.pasteFailed"))));
  const fromFile = () =>
    void openTextFile().then((f) => {
      if (f === "too_big") notify(t("imp.fileTooBig"));
      else if (f) onText(f.text);
    });
  return (
    <section
      className={cn(
        "flex flex-col gap-3 rounded-xl bg-surface p-4",
        fill && "min-h-[calc(100dvh-10rem)]",
      )}
      aria-label={t("imp.reply")}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="t-title-lg">{t("imp.reply")}</h2>
        {text && (
          <span className="t-body-md text-on-surface-variant">
            {t("imp.size", { kb: num(Math.max(0.1, kb), locale, 1) })}
          </span>
        )}
      </div>
      <textarea
        value={text}
        onChange={(e) => onText(e.target.value)}
        spellCheck={false}
        aria-label={t("imp.reply")}
        placeholder={t("imp.placeholder")}
        className={cn(
          "t-mono-md w-full flex-1 resize-none rounded-lg border border-outline-variant bg-surface-lowest p-3 text-on-surface outline-none placeholder:text-on-surface-muted focus:border-outline",
          fill ? "min-h-64" : "h-56",
        )}
      />
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" icon="content_paste" onClick={fromClipboard}>
          {t("imp.paste")}
        </Button>
        <Button variant="secondary" icon="description" onClick={fromFile}>
          {t("imp.open")}
        </Button>
        {text && (
          <Button variant="ghost" icon="close" onClick={() => onText("")}>
            {t("imp.clear")}
          </Button>
        )}
      </div>
    </section>
  );
}

function CheckLine({
  icon,
  warn,
  children,
}: {
  icon?: string;
  warn?: boolean;
  children: ReactNode;
}) {
  return (
    <li className="t-body-md flex items-start gap-2">
      <Icon
        name={icon ?? (warn ? "warning" : "check")}
        size={18}
        className={cn("mt-0.5 shrink-0", warn ? "text-accent" : "text-accent")}
      />
      <span className="min-w-0">{children}</span>
    </li>
  );
}

function Code({ children }: { children: ReactNode }) {
  return (
    <code className="t-mono-md rounded-sm bg-surface-highest px-1.5 py-0.5 break-all">
      {children}
    </code>
  );
}

/** Екран 13: результат перевірки — помилки (червона картка), виправлення, що вже гаразд. */
function CheckPane({
  empty,
  loading,
  error,
  onRetry,
  result,
  text,
  left,
  onCopyErrors,
}: {
  empty: boolean;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  result: ValidateResult | null;
  text: string;
  left: number;
  onCopyErrors: () => void;
}) {
  const { t } = useI18n();
  if (empty)
    return (
      <div className="flex flex-col gap-2 rounded-xl border border-dashed border-outline-variant p-4">
        <span className="t-title-md">{t("imp.empty")}</span>
        <span className="t-body-md text-on-surface-variant">{t("imp.empty.text")}</span>
      </div>
    );
  if (error) return <ErrorCard title={t("state.error")} message={error} onRetry={onRetry} />;
  if (loading || !result)
    return (
      <div className="flex flex-col gap-2" aria-busy>
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-6 w-48" />
      </div>
    );

  if (!result.found)
    return (
      <div role="alert" className="flex flex-col gap-3 rounded-xl bg-danger-soft p-4">
        <p className="t-title-md flex items-center gap-2 text-danger">
          <Icon name="error" />
          {t("imp.noJson")}
        </p>
        <p className="t-body-md text-on-surface-variant">{t("imp.noJson.text")}</p>
        <Button
          variant="secondary"
          icon="content_copy"
          className="self-start"
          onClick={onCopyErrors}
        >
          {t("imp.copyAsk")}
        </Button>
      </div>
    );

  const preview = result.preview;
  const sourceKey: MessageKey = result.source === "braces" ? "imp.found.text" : "imp.found.block";
  return (
    <div className="flex flex-col gap-4">
      {result.errors.length > 0 && (
        <div role="alert" className="flex flex-col gap-3 rounded-xl bg-danger-soft p-4">
          <p className="t-title-md flex items-center gap-2 text-danger">
            <Icon name="warning" />
            {t("imp.errors", { n: result.errors.length })}
          </p>
          <ul className="flex flex-col gap-3">
            {result.errors.slice(0, 20).map((e, i) => {
              const line = errorLine(e.message);
              const snippet =
                line !== null ? errorSnippet(text, line, 2, errorColumn(e.message)) : null;
              return (
                // biome-ignore lint/suspicious/noArrayIndexKey: помилки без id, порядок стабільний
                <li key={i} className="t-body-md flex flex-col gap-2">
                  <span>
                    {e.path && (
                      <>
                        <Code>{e.path}</Code>{" "}
                      </>
                    )}
                    — {e.message}
                  </span>
                  {snippet && (
                    <pre className="t-mono-md overflow-x-auto rounded-md bg-surface-lowest p-2">
                      {snippet.map((l) => (
                        <span key={l.n} className="block whitespace-pre">
                          <span className="mr-3 inline-block w-6 text-right text-on-surface-muted tabular-nums">
                            {l.n}
                          </span>
                          <span
                            className={cn(l.error && "underline decoration-danger decoration-wavy")}
                          >
                            {l.text || " "}
                          </span>
                        </span>
                      ))}
                    </pre>
                  )}
                </li>
              );
            })}
          </ul>
          {result.messageForAi && (
            <Button
              variant="secondary"
              icon="content_copy"
              className="self-start"
              onClick={onCopyErrors}
            >
              {t("imp.copyErrors")}
            </Button>
          )}
        </div>
      )}
      <ul className="flex flex-col gap-2" aria-label={t("imp.check")}>
        <CheckLine>{t(sourceKey)}</CheckLine>
        {preview && (
          <CheckLine>
            {t("imp.totals", {
              days: preview.totals.days,
              items: preview.totals.items,
              weeks: preview.totals.weeks,
            })}
          </CheckLine>
        )}
        {result.ok && <CheckLine>{t("imp.schemaOk", { n: result.warnings.length })}</CheckLine>}
        {result.fixes.map((f, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: виправлення без id
          <CheckLine key={`f${i}`} icon="auto_fix_high">
            {t("imp.fixed")}: {f.text}
            {f.path ? (
              <>
                {" "}
                <Code>{f.path}</Code>
              </>
            ) : null}
          </CheckLine>
        ))}
        {result.warnings.slice(0, 10).map((w, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: попередження без id
          <CheckLine key={`w${i}`} warn>
            {w.path && (
              <>
                <Code>{w.path}</Code>{" "}
              </>
            )}
            — {w.message}
          </CheckLine>
        ))}
        {result.ok && left > 0 && <CheckLine warn>{t("imp.toMap", { n: left })}</CheckLine>}
      </ul>
    </div>
  );
}

/** Екран 14: картка плану, зіставлення вправ, дні. */
function Review({
  result,
  choices,
  onMap,
  grid,
}: {
  result: ValidateResult;
  choices: Choices;
  onMap: (m: MappingEntry) => void;
  grid: boolean;
}) {
  const { t, locale } = useI18n();
  const preview = result.preview;
  if (!preview) return null;
  const name = locale === "uk" ? (preview.nameUk ?? preview.name) : preview.name;
  const found = result.mapping.filter((m) => choices[mapKey(m.name)]?.kind === "key").length;
  const dayOf = (m: MappingEntry) => {
    for (const d of preview.days) {
      const it = d.items.find((i) => mapKey(i.exercise) === mapKey(m.name));
      if (it) return { day: locale === "uk" ? (d.nameUk ?? d.name) : d.name, item: it };
    }
    return null;
  };
  // Спершу ті, що треба зіставити, потім схожі, потім точні.
  const order = (m: MappingEntry) => {
    const c = choices[mapKey(m.name)];
    return !c ? 0 : c.kind === "create" ? 1 : m.status === "exact" ? 3 : 2;
  };
  const sorted = [...result.mapping].sort((a, b) => order(a) - order(b));
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <h2 className="t-headline-lg">{name}</h2>
        <p className="t-body-lg">{previewFacts(preview, t).join(", ")}</p>
        <WeekChips lengthWeeks={preview.lengthWeeks} weeks={preview.weeks} current={null} />
      </div>
      <Section
        title={t("imp.exercises")}
        aside={
          <span className="t-body-md text-on-surface-variant">
            {t("imp.found", { n: result.mapping.length, found })}
          </span>
        }
      >
        <ul className="flex flex-col gap-2">
          {sorted.map((m) => {
            const c = choices[mapKey(m.name)] ?? null;
            const where = dayOf(m);
            return (
              <li key={m.name}>
                <MappingRow
                  entry={m}
                  choice={c}
                  where={
                    where
                      ? `${where.day}, ${where.item.sets} × ${
                          where.item.reps === null
                            ? "–"
                            : typeof where.item.reps === "number"
                              ? where.item.reps
                              : `${where.item.reps.min}–${where.item.reps.max}`
                        }`
                      : ""
                  }
                  onMap={() => onMap(m)}
                />
              </li>
            );
          })}
        </ul>
      </Section>
      <PreviewDays preview={preview} grid={grid} />
    </div>
  );
}

function MappingRow({
  entry,
  choice,
  where,
  onMap,
}: {
  entry: MappingEntry;
  choice: Choice | null;
  where: string;
  onMap: () => void;
}) {
  const { t, locale } = useI18n();
  const { ex } = useNames();
  const exact =
    choice?.kind === "key" && entry.status === "exact" && entry.best?.key === choice.key;
  const caption = !choice
    ? `${where}, ${t("imp.notFound")}`
    : choice.kind === "create"
      ? `→ ${t("imp.createOwn")}`
      : exact
        ? t("imp.exact")
        : `→ ${ex(choice, choice.key)}${
            choice.confidence !== null
              ? ` · ${num(Math.round(choice.confidence * 100), locale)} %`
              : ""
          }`;
  return (
    <div
      className={cn(
        "flex min-h-14 items-center gap-3 rounded-lg bg-surface px-4 py-2",
        !choice && "border border-accent",
      )}
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="t-title-md break-words">{entry.name}</span>
        <span className="t-body-md text-on-surface-variant">{caption}</span>
      </span>
      {exact ? (
        <RoundButton icon="check" label={t("imp.change", { name: entry.name })} onClick={onMap} />
      ) : (
        <Button variant={choice ? "ghost" : "outline"} className="rounded-full!" onClick={onMap}>
          {choice ? t("common.edit") : t("imp.map")}
        </Button>
      )}
    </div>
  );
}

type Pick = { kind: "key"; e: Pick_ } | { kind: "create" } | null;
type Pick_ = { key: string; name: string; nameUk: string | null; confidence: number | null };

/** Екран 15: кандидати зі схожістю, пошук, «Створити «…»» з мʼязами й обладнанням. */
function MappingSheet({
  entry,
  choice,
  onClose,
  onChoose,
}: {
  entry: MappingEntry | null;
  choice: Choice | null;
  onClose: () => void;
  onChoose: (c: Choice) => void;
}) {
  const { t, locale } = useI18n();
  const { ex } = useNames();
  const [q, setQ] = useState("");
  const [pick, setPick] = useState<Pick>(null);
  const [primary, setPrimary] = useState<MuscleGroup[]>([]);
  const [equipment, setEquipment] = useState<Equipment | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: скидаємо стан при відкритті іншої назви
  useEffect(() => {
    if (!entry) return;
    setQ(entry.name);
    setPick(
      choice?.kind === "key"
        ? { kind: "key", e: choice }
        : choice?.kind === "create"
          ? { kind: "create" }
          : entry.candidates[0]
            ? { kind: "key", e: entry.candidates[0] }
            : { kind: "create" },
    );
    setPrimary(choice?.kind === "create" ? choice.primary : []);
    setEquipment(choice?.kind === "create" ? choice.equipment : null);
  }, [entry]);
  const searching = entry !== null && q.trim() !== "" && q.trim() !== entry.name;
  const search = useExerciseSearch(searching ? q : "", 8);
  const options: Pick_[] = useMemo(() => {
    if (!entry) return [];
    if (searching && search.status === "ready")
      return search.data.items.map((e) => {
        const c = entry.candidates.find((x) => x.key === e.key);
        return { key: e.key, name: e.name, nameUk: e.nameUk, confidence: c?.confidence ?? null };
      });
    return entry.candidates;
  }, [entry, searching, search]);
  const details = useExercises(options.map((o) => o.key));
  const radio = (on: boolean) => (
    <span
      className={cn(
        "flex size-6 shrink-0 items-center justify-center rounded-full border-2",
        on ? "border-accent" : "border-outline",
      )}
    >
      {on && <span className="size-3 rounded-full bg-accent" />}
    </span>
  );
  const row =
    "flex min-h-14 w-full items-center gap-3 border-b border-outline-variant py-2 text-left last:border-b-0";
  const canChoose = pick !== null;

  return (
    <Sheet
      open={entry !== null}
      onOpenChange={(o) => !o && onClose()}
      title={entry ? `«${entry.name}»` : ""}
      description={t("map.sub")}
      closeLabel={t("common.close")}
    >
      {entry && (
        <div className="flex flex-col gap-4">
          <p className="t-body-md text-on-surface-variant">{t("map.hint")}</p>
          <Input
            icon="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label={t("lib.search")}
            placeholder={t("lib.search")}
          />
          <div role="radiogroup" aria-label={t("map.options")} className="flex flex-col">
            {searching && search.status === "loading" ? (
              <Skeleton className="h-14" />
            ) : options.length === 0 ? (
              <p className="t-body-md py-2 text-on-surface-variant">{t("lib.empty")}</p>
            ) : (
              options.map((o) => {
                const on = pick?.kind === "key" && pick.e.key === o.key;
                const d: ExerciseView | undefined = details.get(o.key);
                return (
                  // biome-ignore lint/a11y/useSemanticElements: стилізований радіо-рядок
                  <button
                    key={o.key}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    className={row}
                    onClick={() => setPick({ kind: "key", e: o })}
                  >
                    {radio(on)}
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="t-body-lg">{ex(o, o.key)}</span>
                      <span className="t-body-md text-on-surface-variant">
                        {d ? exerciseCaption(d, t, locale) : o.name}
                      </span>
                    </span>
                    {o.confidence !== null && (
                      <span className="t-body-md shrink-0 text-on-surface-variant tabular-nums">
                        {num(Math.round(o.confidence * 100), locale)} %
                      </span>
                    )}
                  </button>
                );
              })
            )}
            {/* biome-ignore lint/a11y/useSemanticElements: стилізований радіо-рядок */}
            <button
              type="button"
              role="radio"
              aria-checked={pick?.kind === "create"}
              className={row}
              onClick={() => setPick({ kind: "create" })}
            >
              {radio(pick?.kind === "create")}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="t-body-lg">{t("lib.create", { name: entry.name })}</span>
                <span className="t-body-md text-on-surface-variant">{t("map.createHint")}</span>
              </span>
              <Icon name="add" className="text-on-surface-variant" />
            </button>
          </div>
          {pick?.kind === "create" && (
            <div className="flex flex-col gap-4">
              <Section title={t("form.primary")}>
                <div className="flex flex-wrap gap-2">
                  {MUSCLE_GROUPS.map((m) => (
                    <ChoiceChip
                      key={m}
                      label={t(`muscle.${m}` as MessageKey)}
                      selected={primary.includes(m)}
                      onClick={() =>
                        setPrimary((p) => (p.includes(m) ? p.filter((x) => x !== m) : [...p, m]))
                      }
                    />
                  ))}
                </div>
              </Section>
              <Section title={t("form.equipment")}>
                <div className="flex flex-wrap gap-2">
                  {EQUIPMENT.map((e) => (
                    <ChoiceChip
                      key={e}
                      label={t(`eq.${e}` as MessageKey)}
                      selected={equipment === e}
                      onClick={() => setEquipment(equipment === e ? null : e)}
                    />
                  ))}
                </div>
              </Section>
            </div>
          )}
          <p className="t-body-md flex items-center gap-2 text-on-surface-variant">
            <Icon name="sell" size={16} />
            {t("map.alias")}
          </p>
          <Button
            variant="primary"
            className="h-(--sp-btn)! rounded-2xl!"
            disabled={!canChoose}
            onClick={() => {
              if (pick?.kind === "key") onChoose({ kind: "key", ...pick.e });
              else if (pick?.kind === "create") onChoose({ kind: "create", primary, equipment });
            }}
          >
            {t("map.choose")}
          </Button>
        </div>
      )}
    </Sheet>
  );
}
