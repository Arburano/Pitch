import { type ChatLlm, type ChatReply, type ChatRequest, NetworkError } from "@study/providers";
import { catalogOf, readModelSettings, resolveModel, switchCandidate } from "./models";
import type { AgentCtx } from "./types";

/** Паузи між спробами тієї ж моделі, коли вона не відповідає (мережа, 5xx, 404). */
export const RETRY_DELAYS_MS = [1000, 3000] as const;
/** Скільки інших моделей пробувати після першої. */
export const MAX_SWITCHES = 2;

export type Sleep = (ms: number) => Promise<void>;
const realSleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Та сама модель ще кілька разів, перш ніж здатися. Квоту не повторюємо — це марно. */
export function withRetry(llm: ChatLlm, sleep: Sleep = realSleep): ChatLlm {
  return {
    model: llm.model,
    async chat(req: ChatRequest): Promise<ChatReply> {
      for (let attempt = 0; ; attempt++) {
        try {
          return await llm.chat(req);
        } catch (e) {
          const delay = RETRY_DELAYS_MS[attempt];
          if (!(e instanceof NetworkError) || delay === undefined) throw e;
          await sleep(delay);
        }
      }
    },
  };
}

/**
 * Один запит фонової роботи (пам'ять, ранковий фокус): повтори, а далі інша безкоштовна модель.
 */
export async function chatWithFallback<C>(
  ctx: AgentCtx<C>,
  req: ChatRequest,
): Promise<{ reply: ChatReply; model: string }> {
  if (!ctx.models) {
    const llm = withRetry(ctx.llm, ctx.sleep);
    return { reply: await llm.chat(req), model: llm.model };
  }
  const settings = await readModelSettings(ctx.store);
  let info = resolveModel(settings, null, "background");
  const tried = new Set<string>();
  for (;;) {
    const llm = withRetry(ctx.models.llm(info), ctx.sleep);
    try {
      return { reply: await llm.chat(req), model: llm.model };
    } catch (e) {
      tried.add(info.ref);
      const next =
        tried.size > MAX_SWITCHES
          ? null
          : switchCandidate(
              catalogOf(settings.cache, settings.experimental),
              info,
              ctx.models,
              ctx.now(),
              tried,
            );
      if (!next) throw e;
      info = next;
    }
  }
}
