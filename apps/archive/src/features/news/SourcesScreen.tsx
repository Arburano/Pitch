import { ClipboardText, Plus, Trash } from "@phosphor-icons/react";
import { availablePresets, NEWS_SOURCE_TYPES, type NewsPreset } from "@study/inbox";
import { cn, Sheet, Skeleton } from "@study/ui";
import type { Source } from "@study/vault";
import { type FormEvent, useState } from "react";
import { back } from "../../app/route";
import { useI18n } from "../../i18n";
import { errorText } from "../../shared/data";
import { Row, Section } from "../../shared/list";
import { IconAction, ScreenTitle } from "../../shared/ui";
import { sourceErrorKey } from "./sourceError";
import { sourceIcon } from "./sourceIcon";
import { useNews } from "./useNews";

/** Джерела новин: перемикач «читати», видалення з підтвердженням, додавання, популярні. */
export function SourcesScreen() {
  const { t } = useI18n();
  const news = useNews();
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState<Source | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const run = async (work: () => Promise<void>) => {
    setProblem(null);
    try {
      await work();
    } catch (e) {
      setProblem(errorText(t, e));
    }
  };

  const sources = news.sources;
  return (
    <>
      <ScreenTitle
        title={t("news.sources")}
        onBack={back}
        backLabel={t("common.back")}
        actions={
          <IconAction icon={Plus} label={t("news.sources.add")} onClick={() => setAdding(true)} />
        }
      />
      <div className="flex flex-col gap-6 pb-32">
        <p className="t-preview px-page text-on-surface-variant">{t("news.sources.help")}</p>
        {problem && (
          <p role="alert" className="t-preview px-page text-error">
            {problem}
          </p>
        )}
        {sources === null ? (
          <div className="flex flex-col gap-3 px-page" aria-busy="true">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : (
          <>
            <div className="flex flex-col">
              {sources.map((s) => (
                <Row
                  key={s.id}
                  icon={sourceIcon(s.type)}
                  title={s.name}
                  subtitle={
                    <span className="block truncate">
                      {news.cache.errors[s.id] !== undefined
                        ? t(sourceErrorKey(news.cache.errors[s.id] ?? ""))
                        : s.about || s.handle}
                    </span>
                  }
                  trailing={
                    <span className="flex shrink-0 items-center gap-1">
                      <Toggle
                        on={s.enabled}
                        label={t("news.sources.toggle", { name: s.name })}
                        onChange={(on) => run(() => news.setEnabled(s.id, on))}
                      />
                      <IconAction
                        icon={Trash}
                        label={t("news.sources.delete", { name: s.name })}
                        onClick={() => setConfirm(s)}
                      />
                    </span>
                  }
                />
              ))}
            </div>
            <PresetRows sources={sources} onAdd={(p) => run(() => news.addSource(p))} />
          </>
        )}
      </div>
      {adding && (
        <AddSourceSheet
          onClose={() => setAdding(false)}
          onAdd={async (input) => {
            await news.addSource(input);
            setAdding(false);
          }}
        />
      )}
      {confirm && (
        <Sheet
          open
          onOpenChange={(o) => !o && setConfirm(null)}
          title={t("news.sources.delete", { name: confirm.name })}
          closeLabel={t("common.close")}
        >
          <div className="flex flex-col gap-3">
            <p className="t-preview text-on-surface-variant">
              {t("news.sources.confirm", { name: confirm.name })}
            </p>
            <button
              type="button"
              onClick={() => {
                const id = confirm.id;
                setConfirm(null);
                void run(() => news.removeSource(id));
              }}
              className="t-label min-h-12 rounded-full bg-primary text-on-primary transition-state hover:opacity-90"
            >
              {t("news.sources.confirmYes")}
            </button>
            <button
              type="button"
              onClick={() => setConfirm(null)}
              className="t-label min-h-11 rounded-full text-on-surface-variant transition-state hover:bg-surface-high"
            >
              {t("news.sources.cancel")}
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}

/** Перемикач «читається / вимкнено» (мін. зона 44px). */
function Toggle({
  on,
  label,
  onChange,
}: {
  on: boolean;
  label: string;
  onChange(on: boolean): void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      title={label}
      onClick={() => onChange(!on)}
      className="flex size-11 items-center justify-center"
    >
      <span
        className={cn(
          "flex h-6 w-11 items-center rounded-full px-0.5 transition-state",
          on ? "bg-on-surface" : "bg-surface-highest",
        )}
      >
        <span
          className={cn(
            "size-5 rounded-full transition-state",
            on ? "translate-x-5 bg-bg" : "bg-on-surface-muted",
          )}
        />
      </span>
    </button>
  );
}

/** «Популярні джерела»: пресети, яких ще немає серед джерел. */
export function PresetRows({
  sources,
  onAdd,
}: {
  sources: Source[];
  onAdd(p: NewsPreset): Promise<void> | void;
}) {
  const { t } = useI18n();
  const presets = availablePresets(sources);
  if (presets.length === 0) return null;
  return (
    <Section title={t("news.sources.popular")}>
      {presets.map((p) => (
        <Row
          key={`${p.type}|${p.handle}`}
          icon={sourceIcon(p.type)}
          title={p.name}
          subtitle={t(`news.type.${p.type}` as "news.type.rss")}
          trailing={
            <IconAction
              icon={Plus}
              label={`${t("news.add")}: ${p.name}`}
              onClick={() => onAdd(p)}
            />
          }
        />
      ))}
    </Section>
  );
}

const field =
  "t-body w-full rounded-lg bg-surface-high px-4 py-3 text-on-surface outline-none placeholder:text-on-surface-muted focus-visible:ring-1 focus-visible:ring-outline";

function AddSourceSheet({
  onClose,
  onAdd,
}: {
  onClose(): void;
  onAdd(input: { type: string; handle: string; name?: string; about?: string }): Promise<void>;
}) {
  const { t } = useI18n();
  const [type, setType] = useState<(typeof NEWS_SOURCE_TYPES)[number]>("rss");
  const [handle, setHandle] = useState("");
  const [name, setName] = useState("");
  const [about, setAbout] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const needsHandle = type !== "hackernews";
  const value = type === "hackernews" ? "front_page" : handle.trim();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (value === "") return;
    try {
      await onAdd({
        type,
        handle: value,
        ...(name.trim() ? { name: name.trim() } : {}),
        ...(about.trim() ? { about: about.trim() } : {}),
      });
    } catch (err) {
      setProblem(errorText(t, err));
    }
  };

  return (
    <Sheet
      open
      onOpenChange={(o) => !o && onClose()}
      title={t("news.sources.add")}
      closeLabel={t("common.close")}
    >
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-2">
          {NEWS_SOURCE_TYPES.map((x) => (
            <button
              key={x}
              type="button"
              aria-pressed={x === type}
              onClick={() => setType(x)}
              className={cn(
                "t-label min-h-11 rounded-full px-4 transition-state",
                x === type
                  ? "bg-on-surface text-bg"
                  : "border border-outline-variant text-on-surface hover:bg-surface-high",
              )}
            >
              {t(`news.type.${x}`)}
            </button>
          ))}
        </div>
        {needsHandle ? (
          <div className="flex gap-2">
            <input
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              placeholder={t(`news.hint.${type}`)}
              aria-label={t(`news.hint.${type}`)}
              autoCapitalize="off"
              autoCorrect="off"
              className={field}
            />
            <button
              type="button"
              onClick={async () =>
                setHandle(((await navigator.clipboard?.readText().catch(() => "")) ?? "").trim())
              }
              className="t-label flex min-h-11 shrink-0 items-center gap-2 rounded-full border border-outline-variant px-4 text-on-surface transition-state hover:bg-surface-high"
            >
              <ClipboardText size={20} aria-hidden />
              {t("news.paste")}
            </button>
          </div>
        ) : (
          <p className="t-preview text-on-surface-variant">{t("news.hint.hackernews")}</p>
        )}
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t("news.field.name")}
          aria-label={t("news.field.name")}
          className={field}
        />
        <input
          value={about}
          onChange={(e) => setAbout(e.target.value)}
          placeholder={t("news.field.about")}
          aria-label={t("news.field.about")}
          className={field}
        />
        {problem && (
          <p role="alert" className="t-preview text-error">
            {problem}
          </p>
        )}
        <button
          type="submit"
          disabled={value === ""}
          className="t-label min-h-12 rounded-full bg-primary text-on-primary transition-state hover:opacity-90 disabled:opacity-40"
        >
          {t("news.add")}
        </button>
      </form>
    </Sheet>
  );
}
