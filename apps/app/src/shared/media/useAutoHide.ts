import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Автоприховування контролів поверх відео: через `ms` без руху миші / дотику.
 * Поки `enabled` = false (пауза, відкритий інспектор), контроли видно завжди.
 */
export function useAutoHide(enabled: boolean, ms = 3000) {
  const [visible, setVisible] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const reveal = useCallback(() => {
    setVisible(true);
    clearTimeout(timer.current);
    if (enabled) timer.current = setTimeout(() => setVisible(false), ms);
  }, [enabled, ms]);

  useEffect(() => {
    reveal();
    return () => clearTimeout(timer.current);
  }, [reveal]);

  return { visible: visible || !enabled, reveal };
}
