import { cn } from "../cn";

export interface IconProps {
  /** Назва іконки Material Symbols, напр. `play_circle`. */
  name: string;
  filled?: boolean;
  size?: 16 | 18 | 20 | 24 | 28 | 32 | 40;
  className?: string;
}

/** Декоративна іконка (aria-hidden). Підпис для доступності дає батьківський елемент. */
export function Icon({ name, filled = false, size = 20, className }: IconProps) {
  return (
    <span
      aria-hidden="true"
      className={cn("material-symbols-outlined shrink-0 select-none", className)}
      style={{ fontSize: size, fontVariationSettings: `'FILL' ${filled ? 1 : 0}, 'wght' 400` }}
    >
      {name}
    </span>
  );
}
