import { cn } from "@study/ui";
import { type Locale, useI18n } from "../../i18n";
import { ScreenTitle } from "../../shared/ui";

const LOCALES: { id: Locale; label: string }[] = [
  { id: "uk", label: "Українська" },
  { id: "en", label: "English" },
];

export function SettingsScreen() {
  const { t, locale, setLocale } = useI18n();
  return (
    <>
      <ScreenTitle
        title={t("settings.title")}
        onBack={() => history.back()}
        backLabel={t("common.back")}
      />
      <section className="flex flex-col gap-3 px-page pt-6">
        <h2 className="t-title text-on-surface">{t("settings.language")}</h2>
        <fieldset aria-label={t("settings.language")} className="flex gap-2">
          {LOCALES.map((l) => (
            <button
              key={l.id}
              type="button"
              aria-pressed={locale === l.id}
              onClick={() => setLocale(l.id)}
              className={cn(
                "t-label min-h-11 rounded-full px-5 transition-state",
                locale === l.id
                  ? "bg-surface-high text-on-surface"
                  : "border border-outline-variant text-on-surface-variant hover:text-on-surface",
              )}
            >
              {l.label}
            </button>
          ))}
        </fieldset>
        <p className="t-preview pt-6 text-on-surface-variant">{t("settings.more")}</p>
      </section>
    </>
  );
}
