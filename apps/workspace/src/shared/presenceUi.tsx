import { cn, Icon, Sheet } from "@study/ui";
import {
  activeCheckin,
  CHECKIN_KINDS,
  CHECKIN_MIN,
  type Checkin,
  type CheckinKind,
  deviceTimeZone,
  type PresenceResult,
  wallOf,
} from "@study/workspace-module";
import { type FormEvent, useEffect, useId, useState } from "react";
import { type TFunction, useI18n } from "../i18n";
import { useAgentUi } from "./agent";
import { errorMessage, ReadOnlyError, useCommand, useWorkspace } from "./data";
import { blockTitle } from "./dayPlan";
import { formatMinutes } from "./timer";
import { useTimerActions } from "./timerActions";
import { ActionButton } from "./ui";

const ICON: Record<CheckinKind, string> = {
  working: "edit",
  rest: "coffee",
  dnd: "notifications_off",
};
const MINUTES = [15, 30, 60, 120, 240];
const REFRESH_MS = 30_000;

const clock = (iso: string) => wallOf(Date.parse(iso), deviceTimeZone()).time;

function checkinText(c: Checkin, t: TFunction): string {
  const time = clock(c.until);
  return c.kind === "working" && c.text
    ? `${c.text} · ${t("checkin.until", { time })}`
    : t(`checkin.on.${c.kind}`, { time });
}

/** «Зараз» на «Плані дня»: стан, причина і «Чим я зайнятий» — змінити чи завершити. */
export function PresenceCard() {
  const { t } = useI18n();
  const { mutate, readOnly } = useWorkspace();
  const agent = useAgentUi();
  const timer = useTimerActions();
  const q = useCommand<PresenceResult>("ws.day.presence", {});
  const [open, setOpen] = useState(false);
  const { retry } = q;
  useEffect(() => {
    const id = setInterval(retry, REFRESH_MS);
    return () => clearInterval(id);
  }, [retry]);

  const run = async (command: string, input: unknown) => {
    try {
      await mutate(command, input);
      setOpen(false);
    } catch (e) {
      console.error(`workspace: ${command} failed`, e);
      agent.notice(e instanceof ReadOnlyError ? t("readonly.error") : errorMessage(e));
    }
  };
  // Додаткова картка: без неї план лишається повним.
  if (q.status === "error" || !q.data) return null;
  const p = q.data;
  const active = activeCheckin(p.checkin, Date.now());
  const text =
    p.reason === "timer"
      ? (timer.current?.taskTitle ?? t("presence.timer"))
      : active
        ? checkinText(active, t)
        : p.reason === "just_done" || p.reason === "rest_over"
          ? t(`presence.${p.reason}`)
          : p.block
            ? `${blockTitle(p.block, t)} · ${t("checkin.until", { time: clock(p.block.endAt) })}`
            : t("presence.none");
  return (
    <section
      aria-label={t("plan.nowTitle")}
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-surface px-4 py-3"
    >
      <Icon
        name={p.reason === "timer" ? "timer" : active ? ICON[active.kind] : "schedule"}
        size={20}
        className={cn("shrink-0", p.state === "busy" ? "text-accent" : "text-on-surface-muted")}
      />
      <div className="flex min-w-0 flex-1 basis-40 flex-col">
        <h2 className="t-caption text-on-surface-muted">
          {t("plan.nowTitle")}
          {p.reason === "timer" && ` · ${t("presence.timer")}`}
        </h2>
        <p className="t-label line-clamp-2 break-words tabular-nums">{text}</p>
        {p.reason === "timer" && active && (
          <p className="t-caption text-on-surface-variant tabular-nums">{checkinText(active, t)}</p>
        )}
      </div>
      {active ? (
        <ActionButton disabled={readOnly} onClick={() => void run("ws.checkin.clear", {})}>
          {t("checkin.end")}
        </ActionButton>
      ) : (
        <ActionButton disabled={readOnly} onClick={() => setOpen(true)}>
          {t("checkin.set")}
        </ActionButton>
      )}
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title={t("checkin.title")}
        closeLabel={t("common.close")}
      >
        <CheckinForm onSubmit={(input) => run("ws.checkin.add", input)} />
      </Sheet>
    </section>
  );
}

function CheckinForm({ onSubmit }: { onSubmit(input: unknown): Promise<void> }) {
  const { t } = useI18n();
  const ids = useId();
  const [kind, setKind] = useState<CheckinKind>("rest");
  const [minutes, setMinutes] = useState(CHECKIN_MIN.rest);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    await onSubmit({
      kind,
      minutes,
      ...(kind === "working" && text.trim() ? { text: text.trim() } : {}),
    });
    setBusy(false);
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-5 pb-2">
      <fieldset className="flex flex-col gap-1">
        <legend className="sr-only">{t("checkin.title")}</legend>
        {CHECKIN_KINDS.map((k) => (
          <label
            key={k}
            className="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl px-2 py-2 transition-state hover:bg-surface-high"
          >
            <input
              type="radio"
              name={`${ids}-kind`}
              checked={kind === k}
              onChange={() => {
                setKind(k);
                setMinutes(CHECKIN_MIN[k]);
              }}
              className="size-5 shrink-0 accent-accent"
            />
            <span className="flex min-w-0 flex-col">
              <span className="t-label">{t(`checkin.${k}`)}</span>
              <span className="t-caption text-on-surface-variant">{t(`checkin.note.${k}`)}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {kind === "working" && (
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label={t("checkin.workingHint")}
          placeholder={t("checkin.workingHint")}
          maxLength={200}
          className="t-body h-12 rounded-xl bg-surface-high px-4 placeholder:text-on-surface-muted"
        />
      )}
      <fieldset className="flex flex-col gap-2">
        <legend className="t-caption pb-2 text-on-surface-muted">{t("checkin.howLong")}</legend>
        <div className="flex flex-wrap gap-2">
          {MINUTES.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={minutes === m}
              onClick={() => setMinutes(m)}
              className={cn(
                "t-label h-10 rounded-full px-4 whitespace-nowrap tabular-nums transition-state touch:h-11",
                minutes === m
                  ? "bg-on-surface text-bg"
                  : "bg-surface-high text-on-surface-variant hover:text-on-surface",
              )}
            >
              {formatMinutes(m, t)}
            </button>
          ))}
        </div>
      </fieldset>
      <ActionButton type="submit" tone="accent" size="lg" disabled={busy}>
        {t("checkin.start")}
      </ActionButton>
    </form>
  );
}
