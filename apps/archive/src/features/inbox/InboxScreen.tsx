import { Button, EmptyState, Icon, Input, MetaLabel, ScreenShell, Skeleton } from "@study/ui";
import type { ItemEntry, Vault } from "@study/vault";
import { type FormEvent, type ReactNode, useState } from "react";
import { useI18n } from "../../i18n";
import { groupByDay, hostOf, kindIcon, timeLabel } from "./feed";
import { useInbox } from "./useInbox";

export function InboxScreen() {
  const { t, locale } = useI18n();
  const { state, reload } = useInbox();

  const meta =
    state.status === "ready" ? t("inbox.meta", { count: state.entries.length }) : undefined;

  let body: ReactNode;
  if (state.status === "loading") {
    body = (
      <div className="flex flex-col gap-3">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-16" />
        ))}
      </div>
    );
  } else if (state.status === "error") {
    body = <EmptyState icon="folder_off" title={t("inbox.error", { message: state.message })} />;
  } else {
    const sections = groupByDay(state.entries, new Date(), locale, {
      today: t("day.today"),
      yesterday: t("day.yesterday"),
    });
    body = (
      <div className="flex flex-col gap-6">
        {state.mock && <p className="t-body-md text-on-surface-variant">{t("mock.banner")}</p>}
        <Capture vault={state.vault} onSaved={reload} />
        {sections.length === 0 ? (
          <EmptyState
            icon="inbox"
            title={t("inbox.empty.title")}
            description={t("inbox.empty.description")}
          />
        ) : (
          sections.map((s) => (
            <section key={s.key} className="flex flex-col gap-2">
              <header className="flex items-baseline gap-3">
                <h2 className="t-title-lg">{s.label}</h2>
                <MetaLabel>{s.date}</MetaLabel>
              </header>
              <ul className="flex flex-col divide-y divide-outline-variant rounded-lg bg-surface">
                {s.entries.map((e) => (
                  <ItemRow key={e.item.id} entry={e} />
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
    );
  }

  return (
    <ScreenShell
      header={{ title: t("inbox.title"), meta, large: true }}
      primary={body}
      primaryMaxWidth="reading"
    />
  );
}

function Capture({ vault, onSaved }: { vault: Vault; onSaved: () => Promise<void> }) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (text.trim() === "") return;
    setBusy(true);
    try {
      const r = await vault.createItem({ text });
      setNotice(r.type === "duplicate" ? t("inbox.capture.duplicate") : null);
      setText("");
      await onSaved();
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <div className="flex gap-2">
        <Input
          icon="add_link"
          className="flex-1"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t("inbox.capture.placeholder")}
          aria-label={t("inbox.capture.placeholder")}
        />
        <Button type="submit" variant="accent" disabled={busy || text.trim() === ""}>
          {t("inbox.capture.save")}
        </Button>
      </div>
      {notice && <p className="t-body-md text-on-surface-variant">{notice}</p>}
    </form>
  );
}

function ItemRow({ entry }: { entry: ItemEntry }) {
  const { t } = useI18n();
  const item = entry.item;
  const host = hostOf(item.url);
  const pending = Object.entries(item.status)
    .filter(([, s]) => s === "pending" || s === "running")
    .map(([step]) => step);
  const title = entry.title ?? entry.preview.split("\n")[0] ?? "";

  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md bg-accent-container text-accent">
        <Icon name={kindIcon(item.kind)} size={20} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="truncate t-title-md">{title}</p>
        {item.userNote && (
          <p className="line-clamp-2 t-body-md text-on-surface-variant">{item.userNote}</p>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <MetaLabel>{timeLabel(item.createdAt)}</MetaLabel>
          {host && <MetaLabel>{host}</MetaLabel>}
          {item.pinned && <span className="t-label-sm text-accent">{t("inbox.pinned")}</span>}
          {pending.length > 0 && (
            <MetaLabel title={pending.join(", ")}>{t("inbox.pending")}</MetaLabel>
          )}
        </div>
      </div>
    </li>
  );
}
