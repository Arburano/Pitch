import { cn, Icon } from "@study/ui";
import { catBg, materialIcon } from "./category";

/** Маркер категорії: кольорова крапка на графітовому колі з монохромною іконкою. */
export function CategoryMark({
  slot,
  icon,
  className,
}: {
  slot: number | null | undefined;
  icon: string | null | undefined;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "relative flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-high text-on-surface-variant",
        className,
      )}
    >
      <Icon name={materialIcon(icon)} size={20} />
      <span
        className={cn("absolute top-0 right-0 size-2.5 rounded-full ring-2 ring-bg", catBg(slot))}
      />
    </span>
  );
}
