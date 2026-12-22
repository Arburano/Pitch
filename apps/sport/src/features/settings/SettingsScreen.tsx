import { EmptyState, ScreenShell, SegmentedControl } from "@study/ui";
import { useI18n } from "../../i18n";
import { Section } from "../../shared/ui";
import { SyncSection } from "../sync/SyncSection";

/** Налаштування (екран 23): мова інтерфейсу й синхронізація; параметри залу — далі (S11). */
export function SettingsScreen() {
  const { t, locale, setLocale } = useI18n();
  return (
    <ScreenShell
      header={{ title: t("nav.settings"), large: true }}
      primary={
        <div className="mx-auto flex max-w-lg flex-col gap-6">
          <Section title={t("lang.label")}>
            <SegmentedControl
              block
              label={t("lang.label")}
              value={locale}
              onChange={setLocale}
              options={[
                { value: "uk", label: "Українська" },
                { value: "en", label: "English" },
              ]}
            />
          </Section>
          <SyncSection />
          <EmptyState icon="tune" title={t("soon.title")} description={t("soon.settings")} />
        </div>
      }
    />
  );
}
