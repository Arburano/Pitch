import { cn, IconButton, useLayoutClass } from "@study/ui";
import { type ReactNode, useCallback, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../i18n";
import { useAgentUi } from "./agent";
import { useSpark } from "./Spark";
import { useTimerActions } from "./timerActions";
import { ActionButton } from "./ui";

export type SayKind = "today" | "project" | "review";
const storageKey = (kind: SayKind) => `workspace.say.${kind}`;

function closedKey(kind: SayKind): string | null {
  try {
    return globalThis.localStorage?.getItem(storageKey(kind)) ?? null;
  } catch {
    return null;
  }
}

export interface SayState {
  visible: boolean;
  /** Закрити: та сама порада більше не з'явиться (новий день, інший проєкт — нова). */
  close(): void;
  place: "fixed" | "inline" | "corner" | "slot";
}

/**
 * Чи говорить зараз Іскра. `key` — про що саме (день, проєкт, період); `null` — нічого сказати.
 * Поки йде таймер, вона мовчить; на ПК із відкритою розмовою — теж (місце зайняте розмовою).
 */
export function useSay(kind: SayKind, key: string | null): SayState {
  const layout = useLayoutClass();
  const timer = useTimerActions();
  const agent = useAgentUi();
  const { saySlot } = useSpark();
  const [closed, setClosed] = useState(() => closedKey(kind));
  const close = useCallback(() => {
    if (key === null) return;
    setClosed(key);
    try {
      globalThis.localStorage?.setItem(storageKey(kind), key);
    } catch (e) {
      console.warn("workspace: could not remember the closed tip", e);
    }
  }, [kind, key]);
  const place =
    layout === "compact"
      ? "fixed"
      : layout !== "expanded"
        ? "inline"
        : agent.dockOpen
          ? "slot"
          : "corner";
  const visible =
    key !== null && key !== closed && !timer.current && (place !== "slot" || saySlot !== null);
  return { visible, close, place };
}

/**
 * Слова Іскри: бульбашка над меню (телефон), поруч із рейкою (боком і планшет), біля згорнутої
 * смуги агента або просто під Іскрою в правій панелі (ПК).
 */
export function Say({
  state,
  text,
  action,
  later,
}: {
  state: SayState;
  text: string;
  action: { label: string; icon?: string; busy?: boolean; disabled?: boolean; run(): void };
  /** Підпис «не зараз». */
  later: string;
}) {
  const { t } = useI18n();
  const layout = useLayoutClass();
  const { saySlot } = useSpark();
  if (!state.visible) return null;
  const slot = state.place === "slot";
  const buttons: ReactNode = (
    <div className={cn("mt-3.5 flex flex-wrap gap-2", slot && "justify-center")}>
      <ActionButton
        tone="accent"
        disabled={action.busy || action.disabled}
        aria-busy={action.busy}
        onClick={action.run}
      >
        {action.label}
      </ActionButton>
      <ActionButton tone="quiet" onClick={state.close}>
        {later}
      </ActionButton>
    </div>
  );
  if (slot) {
    return saySlot
      ? createPortal(
          <section aria-label={t("say.label")}>
            <p className="t-title font-medium">{text}</p>
            {buttons}
          </section>,
          saySlot,
        )
      : null;
  }
  const bubble = (
    <section
      aria-label={t("say.label")}
      className="say"
      data-tail={
        state.place === "fixed"
          ? "down"
          : state.place === "corner"
            ? "right"
            : layout === "compact-landscape"
              ? "left"
              : undefined
      }
    >
      <p className="t-say pr-9">{text}</p>
      <IconButton
        icon="close"
        label={t("say.close")}
        onClick={state.close}
        className="absolute top-1.5 right-1.5 rounded-full"
      />
      {buttons}
    </section>
  );
  if (state.place === "inline") return bubble;
  if (state.place === "corner") {
    return (
      <div className="say-fixed fixed right-[calc(var(--ws-agent-strip)+var(--s-4)+var(--safe-right))] bottom-[calc(var(--s-6)+var(--safe-bottom))] z-20 w-(--ws-say-w)">
        {bubble}
      </div>
    );
  }
  return (
    <>
      <div className="nav-fade z-10" data-tall aria-hidden="true" />
      <div className="say-fixed fixed inset-x-3.5 bottom-[calc(var(--shell-bottomnav-h)+var(--ws-float)+var(--safe-bottom))] z-20">
        {bubble}
      </div>
    </>
  );
}
