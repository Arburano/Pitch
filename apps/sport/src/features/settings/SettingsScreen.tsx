import { useI18n } from "../../i18n";
import { Segments, SheetScreen } from "../../shared/studio";
import { Section } from "../../shared/ui";
import { SyncSection } from "../sync/SyncSection";

/** Налаштування: мова інтерфейсу, синхронізація, джерела моделі тіла й бібліотеки вправ. */
export function SettingsScreen() {
  const { t, locale, setLocale } = useI18n();
  return (
    <SheetScreen
      header={{ title: t("nav.settings"), large: true }}
      primary={
        <div className="flex max-w-lg flex-col gap-8">
          <Section title={t("lang.label")}>
            <Segments
              onPlaster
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
          <Section title={t("about.title")}>
            <p className="t-body-md text-on-surface-variant">{t("about.body")}</p>
            {/* Рядок ліцензії CC BY 4.0 — дослівно, не перекладаємо. */}
            <p className="t-body-md text-on-surface-variant" lang="en">
              BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0
              International
            </p>
            <p className="t-body-md text-on-surface-variant">{t("library.source")}</p>
          </Section>
        </div>
      }
    />
  );
}
