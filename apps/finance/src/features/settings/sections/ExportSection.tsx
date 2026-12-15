import {
  type BackupImportResult,
  backupFilename,
  type CsvExport,
  type FinanceBackup,
} from "@study/finance-module";
import { useState } from "react";
import { useI18n } from "../../../i18n";
import { errorMessage, ReadOnlyError, useFinance } from "../../../shared/data";
import { Row, SettingsSection } from "../list";

type Busy = "csv" | "json" | "import" | null;

/**
 * Експорт CSV операцій, повна резервна копія JSON (усі `fin_*`, без кешу ринку й без секретів)
 * і відновлення з неї: злиття за id + rev, новіші рядки не перезаписуються.
 */
export function ExportSection({ onNotice }: { onNotice(text: string): void }) {
  const { t } = useI18n();
  const { invoke, mutate, files, readOnly } = useFinance();
  const [busy, setBusy] = useState<Busy>(null);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const act = async (what: Exclude<Busy, null>, fn: () => Promise<string | null>) => {
    if (busy) return;
    setBusy(what);
    setError(null);
    try {
      const text = await fn();
      if (text) onNotice(text);
    } catch (e) {
      console.error(`finance: ${what} failed`, e);
      setError(
        e instanceof ReadOnlyError
          ? t("readonly.error")
          : e instanceof SyntaxError
            ? t("export.import.notJson")
            : t("tx.error", { message: errorMessage(e) }),
      );
    } finally {
      setBusy(null);
    }
  };

  const csv = () =>
    act("csv", async () => {
      const out = await invoke<CsvExport>("finance.export.csv", {});
      const saved = await files.save(out.filename, "csv", out.content);
      return saved ? t("export.saved", { name: saved }) : null;
    });
  const json = () =>
    act("json", async () => {
      const backup = await invoke<FinanceBackup>("finance.backup.export", {});
      const saved = await files.save(
        backupFilename(backup),
        "json",
        `${JSON.stringify(backup, null, 1)}\n`,
      );
      return saved ? t("export.saved", { name: saved }) : null;
    });
  const restore = () =>
    act("import", async () => {
      const text = await files.open();
      if (text === null) return null;
      const r = await mutate<BackupImportResult>("finance.backup.import", {
        backup: JSON.parse(text),
      });
      const summary = t("export.import.result", {
        inserted: r.inserted,
        updated: r.updated,
        kept: r.kept,
      });
      setResult(
        r.invalid ? `${summary} ${t("export.import.invalid", { count: r.invalid })}` : summary,
      );
      return t("export.import.done");
    });

  return (
    <div className="flex flex-col gap-4">
      <SettingsSection title={t("export.title")} description={t("export.description")}>
        <Row
          icon="table_view"
          title={t("export.csv")}
          subtitle={busy === "csv" ? t("export.working") : t("export.csv.subtitle")}
          onClick={() => void csv()}
          disabled={busy !== null}
        />
        <Row
          icon="data_object"
          title={t("export.json")}
          subtitle={busy === "json" ? t("export.working") : t("export.json.subtitle")}
          onClick={() => void json()}
          disabled={busy !== null}
        />
      </SettingsSection>
      <SettingsSection title={t("export.restore")} description={t("export.restore.description")}>
        <Row
          icon="settings_backup_restore"
          title={t("export.import")}
          subtitle={busy === "import" ? t("export.working") : t("export.import.subtitle")}
          onClick={() => void restore()}
          disabled={busy !== null || readOnly}
        />
        {result && (
          <p role="status" className="t-body-md px-4 py-2 text-on-surface">
            {result}
          </p>
        )}
      </SettingsSection>
      {error && (
        <p role="alert" className="t-body-md px-4 text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
