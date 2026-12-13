import { Sheet, type SheetProps } from "@study/ui";
import { useEffect, useLayoutEffect, useRef } from "react";

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

/**
 * Sheet з керованим фокусом: при відкритті фокус іде всередину, Tab не виходить із діалогу,
 * при закритті фокус повертається на елемент, що відкрив шторку (або на корінь мудборду,
 * якщо його вже немає — напр. видалили групу).
 */
export function MoodSheet({ open, children, ...rest }: SheetProps) {
  const body = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  // Запам'ятати opener до того, як шторка перехопить фокус.
  useLayoutEffect(() => {
    if (open) opener.current = document.activeElement as HTMLElement | null;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trap = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const dialog = body.current?.closest<HTMLElement>('[role="dialog"]');
      const items = dialog ? [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)] : [];
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      const active = document.activeElement;
      const inside = dialog?.contains(active) ?? false;
      if (e.shiftKey && (active === first || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", trap);
    const frame = requestAnimationFrame(() => {
      body.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    });
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", trap);
      const back = opener.current;
      requestAnimationFrame(() => {
        const target = back?.isConnected
          ? back
          : document.querySelector<HTMLElement>("[data-mood-root]");
        target?.focus();
      });
    };
  }, [open]);

  return (
    <Sheet open={open} {...rest}>
      <div ref={body} className="flex flex-col gap-4 p-1">
        {children}
      </div>
    </Sheet>
  );
}
