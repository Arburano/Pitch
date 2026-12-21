import { Check } from "@phosphor-icons/react";
import { Sheet } from "@study/ui";
import { useI18n } from "../../i18n";

/** Малий аркуш з варіантами: рядки з галочкою біля вибраного. */
export function OptionSheet<T extends string>({
  title,
  options,
  selected,
  onSelect,
  onClose,
}: {
  title: string;
  options: { id: T; label: string }[];
  selected: T;
  onSelect(id: T): void;
  onClose(): void;
}) {
  const { t } = useI18n();
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} title={title} closeLabel={t("common.close")}>
      <div className="-mx-page flex flex-col">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            aria-pressed={o.id === selected}
            onClick={() => {
              onSelect(o.id);
              onClose();
            }}
            className="flex min-h-11 items-center gap-4 px-page py-3 text-left transition-state hover:bg-surface"
          >
            <span className="t-title flex-1 text-on-surface">{o.label}</span>
            {o.id === selected && <Check size={24} weight="light" aria-hidden />}
          </button>
        ))}
      </div>
    </Sheet>
  );
}
