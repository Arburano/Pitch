import { cn, Icon } from "@study/ui";
import { type ChangeEvent, type ReactNode, useId } from "react";

/**
 * Вибір файла цілим рядком: підпис, а коли файл уже є — його назва. Справжній input лишається
 * в дереві, тому працюють клавіатура і скрінрідер.
 */
export function FilePick({
  accept,
  icon,
  onFile,
  picked,
  multiple = false,
  children,
}: {
  accept: string;
  icon: string;
  onFile: (file: File) => void;
  /** Назва вибраного файла (і деталь під нею). */
  picked?: { name: string; detail?: ReactNode } | null;
  multiple?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div>
      <input
        id={id}
        type="file"
        accept={accept}
        multiple={multiple}
        className="peer sr-only"
        onChange={(e: ChangeEvent<HTMLInputElement>) => {
          const chosen = Array.from(e.target.files ?? []);
          e.target.value = "";
          for (const f of chosen) onFile(f);
        }}
      />
      <label
        htmlFor={id}
        className={cn(
          "flex min-h-16 cursor-pointer items-center gap-4 rounded-btn px-4.5 py-3 transition-state peer-focus-visible:outline-2 peer-focus-visible:outline-on-surface",
          picked
            ? "bg-surface-high mouse:hover:bg-surface-highest"
            : "bg-surface mouse:hover:bg-surface-high",
        )}
      >
        <Icon name={picked ? "check_circle" : icon} size={24} className="text-accent" />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate t-title-md">{picked ? picked.name : children}</span>
          {picked?.detail && (
            <span className="truncate t-body-md text-on-surface-variant">{picked.detail}</span>
          )}
        </span>
      </label>
    </div>
  );
}
