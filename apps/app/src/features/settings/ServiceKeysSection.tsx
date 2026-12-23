import { Button, Input, useLayoutClass } from "@study/ui";
import { type FormEvent, useEffect, useState } from "react";
import { useT } from "../../shared/i18n";
import {
  getServiceKey,
  SERVICE_KEYS,
  type ServiceKey,
  setServiceKey,
} from "../../shared/services/keys";

const KEYS = Object.keys(SERVICE_KEYS) as ServiceKey[];
const each = <T,>(value: T) =>
  Object.fromEntries(KEYS.map((k) => [k, value])) as Record<ServiceKey, T>;

/** Безкоштовні ключі власника (субтитри, Gemini, Groq): лише в системному сховищі секретів. */
export function ServiceKeysSection() {
  const t = useT();
  const stacked = useLayoutClass() === "compact";
  const [saved, setSaved] = useState(() => each(false));
  const [draft, setDraft] = useState(() => each(""));

  useEffect(() => {
    void Promise.all(KEYS.map((k) => getServiceKey(k))).then((values) =>
      setSaved(
        Object.fromEntries(KEYS.map((k, i) => [k, Boolean(values[i])])) as Record<
          ServiceKey,
          boolean
        >,
      ),
    );
  }, []);

  async function save(e: FormEvent) {
    e.preventDefault();
    for (const k of KEYS) {
      if (draft[k].trim()) await setServiceKey(k, draft[k]);
    }
    setSaved((s) => {
      const next = { ...s };
      for (const k of KEYS) next[k] ||= Boolean(draft[k].trim());
      return next;
    });
    setDraft(each(""));
  }

  async function clear(k: ServiceKey) {
    await setServiceKey(k, null);
    setSaved((s) => ({ ...s, [k]: false }));
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-3 py-3">
      <span className="t-body-md text-on-surface-variant">{t("settings.keys.hint")}</span>
      {KEYS.map((k) => (
        <div key={k} className="flex flex-col gap-1.5">
          <span className="t-label-lg text-on-surface">{t(`settings.keys.${k}.label`)}</span>
          <div className="flex gap-2">
            <Input
              icon="key"
              type="password"
              autoComplete="off"
              className="flex-1"
              aria-label={t(`settings.keys.${k}.label`)}
              value={draft[k]}
              placeholder={
                saved[k] ? t("settings.keys.saved") : t(`settings.keys.${k}.placeholder`)
              }
              onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.value }))}
            />
            {saved[k] && (
              <Button type="button" variant="ghost" onClick={() => void clear(k)}>
                {t("settings.keys.remove")}
              </Button>
            )}
          </div>
          <span className="t-body-md text-on-surface-variant">{t(`settings.keys.${k}.where`)}</span>
        </div>
      ))}
      <div className={stacked ? "flex flex-col" : "flex justify-end"}>
        <Button
          type="submit"
          variant="secondary"
          block={stacked}
          disabled={KEYS.every((k) => !draft[k].trim())}
        >
          {t("settings.keys.save")}
        </Button>
      </div>
    </form>
  );
}
