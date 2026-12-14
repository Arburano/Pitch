import { ScreenShell } from "@study/ui";
import { useI18n } from "../../i18n";
import { Empty } from "../../shared/ui";

/** Вкладки «Нотатки» (W4) і «Агент» (W5) — порожній стан «скоро». */
export function SoonScreen({ kind }: { kind: "notes" | "agent" }) {
  const { t } = useI18n();
  return (
    <ScreenShell
      header={{ title: t(kind === "notes" ? "nav.notes" : "nav.agent"), large: true }}
      primary={
        <Empty
          icon={kind === "notes" ? "description" : "diamond"}
          title={t(kind === "notes" ? "soon.notes" : "soon.agent")}
          text={t(kind === "notes" ? "soon.notesText" : "soon.agentText")}
        />
      }
    />
  );
}
