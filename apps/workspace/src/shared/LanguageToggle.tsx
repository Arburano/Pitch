import { Button } from "@study/ui";
import { useI18n } from "../i18n";

export function LanguageToggle({ compact }: { compact?: boolean }) {
  const { t, locale, setLocale } = useI18n();
  return (
    <Button
      variant="ghost"
      icon="translate"
      aria-label={`${t("lang.label")}: ${t("lang.switch")}`}
      title={t("lang.label")}
      onClick={() => setLocale(locale === "uk" ? "en" : "uk")}
      className={compact ? "px-2" : undefined}
    >
      {compact ? null : t("lang.switch")}
    </Button>
  );
}
