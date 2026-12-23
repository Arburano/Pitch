import { Sheet } from "@study/ui";
import { useNavigate } from "@tanstack/react-router";
import { create } from "zustand";
import { useT } from "../i18n";
import { getServiceKey } from "../services/keys";
import { useSettings } from "../settings/store";
import { BigButton } from "../ui/Big";

type Ask = { kind: "notice" | "key"; resolve: (ok: boolean) => void };

const useConsent = create<{ ask: Ask | null }>()(() => ({ ask: null }));

const open = (kind: Ask["kind"]) =>
  new Promise<boolean>((resolve) => {
    useConsent.getState().ask?.resolve(false);
    useConsent.setState({ ask: { kind, resolve } });
  });

/**
 * Перед кожним зверненням до Gemini: є ключ, і людина вже прочитала, що саме надсилається.
 * false — нічого не надсилати.
 */
export async function ensureAi(): Promise<boolean> {
  if (!(await getServiceKey("gemini"))) return open("key");
  if (useSettings.getState().aiNoticeSeen) return true;
  return open("notice");
}

/** Монтується один раз у AppLayout. */
export function AiConsentSheet() {
  const t = useT();
  const navigate = useNavigate();
  const ask = useConsent((s) => s.ask);
  const close = (ok: boolean) => {
    useConsent.setState({ ask: null });
    ask?.resolve(ok);
  };
  const kind = ask?.kind ?? "notice";
  return (
    <Sheet
      open={ask !== null}
      onOpenChange={(v) => !v && close(false)}
      title={t(`ai.${kind}.title`)}
      closeLabel={t("common.close")}
    >
      <div className="flex flex-col gap-5">
        <p className="t-body-lg">{t(`ai.${kind}.text`)}</p>
        {kind === "notice" ? (
          <BigButton
            onClick={() => {
              useSettings.getState().setAiNoticeSeen(true);
              close(true);
            }}
          >
            {t("ai.notice.ok")}
          </BigButton>
        ) : (
          <BigButton
            onClick={() => {
              close(false);
              void navigate({ to: "/settings" });
            }}
          >
            {t("ai.key.open")}
          </BigButton>
        )}
      </div>
    </Sheet>
  );
}
