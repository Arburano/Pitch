import { useCallback, useEffect, useRef, useState } from "react";
import { useArchive } from "../../shared/data";
import { type Draft, draftFromShare } from "./captureModel";

export interface IncomingShare {
  /** Новий ключ на кожен Share: форма перемонтовується, а не підміняє введене. */
  key: number;
  draft: Draft;
}

/**
 * Приймає Share: `take()` на старті (холодний старт несе launch intent), сигнал `share-received`
 * і повторне `take()`, коли вікно знову видиме (сигнал міг прийти до підписки або в тротлінгу).
 * Новий Share замінює той, що на екрані.
 */
export function useIncomingShare(): { incoming: IncomingShare | null; clear(): void } {
  const { state } = useArchive();
  const share = state.status === "ready" ? state.platform.share : null;
  const [incoming, setIncoming] = useState<IncomingShare | null>(null);
  const seq = useRef(0);
  const draining = useRef(false);

  const drain = useCallback(async () => {
    if (!share || draining.current) return;
    draining.current = true;
    try {
      const payload = await share.take();
      if (payload) {
        seq.current += 1;
        setIncoming({ key: seq.current, draft: draftFromShare(payload) });
      }
    } catch (e) {
      console.error(e);
    } finally {
      draining.current = false;
    }
  }, [share]);

  useEffect(() => {
    if (!share?.supported) return;
    let off: (() => void) | null = null;
    let disposed = false;
    const onVisible = () => {
      if (document.visibilityState === "visible") void drain();
    };
    document.addEventListener("visibilitychange", onVisible);
    share
      .listen(() => void drain())
      .then((unlisten) => {
        if (disposed) unlisten();
        else off = unlisten;
      })
      .catch((e) => console.error(e));
    void drain();
    return () => {
      disposed = true;
      off?.();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [share, drain]);

  return { incoming, clear: useCallback(() => setIncoming(null), []) };
}
