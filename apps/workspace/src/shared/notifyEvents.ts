/**
 * Агент відповів у розмові `threadId` (W7): міст сповіщень вирішує, чи показати її в шторці
 * (лише коли застосунок у фоні). Окремий емітер, щоб фіча агента не знала про шторку.
 */
type Listener = (threadId: string) => void;

const listeners = new Set<Listener>();

export function onAgentReply(l: Listener): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function emitAgentReply(threadId: string): void {
  for (const l of listeners) {
    try {
      l(threadId);
    } catch (e) {
      console.warn("workspace: agent reply listener failed", e);
    }
  }
}
