import { useEffect, useState } from "react";
import { useI18n } from "../../i18n";
import type { UpdaterHost } from "../../platform";
import { errorMessage } from "../../shared/data";
import { ActionButton } from "../../shared/ui";

type State =
  | { kind: "idle" | "checking" | "latest" }
  | { kind: "available"; version: string }
  | { kind: "installing"; version: string; progress: number | null }
  | { kind: "error"; message: string };

/** Оновлення Pitch на ПК: перевірити → «Оновити» (встановлення й перезапуск). */
export function UpdateSection({ updater }: { updater: UpdaterHost }) {
  const { t } = useI18n();
  const [version, setVersion] = useState("");
  const [state, setState] = useState<State>({ kind: "idle" });
  useEffect(() => {
    void updater.currentVersion().then(setVersion);
  }, [updater]);
  const fail = (e: unknown) => setState({ kind: "error", message: errorMessage(e) });
  const check = async () => {
    setState({ kind: "checking" });
    try {
      const update = await updater.check();
      setState(update ? { kind: "available", version: update.version } : { kind: "latest" });
    } catch (e) {
      fail(e);
    }
  };
  const install = async (next: string) => {
    setState({ kind: "installing", version: next, progress: null });
    try {
      await updater.install((progress) =>
        setState({ kind: "installing", version: next, progress }),
      );
    } catch (e) {
      fail(e);
    }
  };
  const status =
    state.kind === "checking"
      ? t("update.checking")
      : state.kind === "latest"
        ? t("update.latest")
        : state.kind === "available"
          ? t("update.available", { version: state.version })
          : state.kind === "installing"
            ? t("update.installing", {
                percent: state.progress === null ? "…" : `${Math.round(state.progress * 100)}%`,
              })
            : state.kind === "error"
              ? t("update.error", { message: state.message })
              : "";
  return (
    <section className="flex flex-col gap-3">
      <h3 className="t-section text-on-surface">{t("update.title")}</h3>
      <div className="flex flex-col gap-3 rounded-2xl bg-surface p-4">
        <p className="t-body">{t("update.version", { version })}</p>
        {status && (
          <p role="status" className="t-meta text-on-surface-variant">
            {status}
          </p>
        )}
        {state.kind === "available" ? (
          <ActionButton tone="accent" onClick={() => void install(state.version)}>
            {t("update.install")}
          </ActionButton>
        ) : (
          <ActionButton
            tone="secondary"
            icon="refresh"
            disabled={state.kind === "checking" || state.kind === "installing"}
            onClick={() => void check()}
          >
            {t("update.check")}
          </ActionButton>
        )}
      </div>
    </section>
  );
}
