import { v } from 'convex/values';
import { internalMutation } from '../_generated/server';
import { stopEngine } from './main';
import { worldLang } from '../i18n';
import { stFor } from '../i18n/server';

// Мягкая пауза при отказе LLM: 3 ошибки подряд в окне 3 минуты → мир встаёт на паузу.
// Успешный ответ модели сбрасывает счётчик; пауза использует статус stoppedByDeveloper,
// поэтому heartbeat не перезапускает мир, а кнопка «Продолжить» поднимает его снова
// (и сдвигает таймстампы, чтобы голод не тикал за время паузы).
export const LLM_FAILURE_THRESHOLD = 3;
export const LLM_FAILURE_WINDOW_MS = 180_000;

export type LlmFailureState = {
  failures?: number;
  windowStart?: number;
};

export type LlmFailureNext = {
  failures: number;
  windowStart: number;
  shouldPause: boolean;
};

export function nextLlmFailureState(state: LlmFailureState, now: number): LlmFailureNext {
  const w = state.windowStart;
  const freshWindow = w === undefined || now < w || now - w > LLM_FAILURE_WINDOW_MS;
  const failures = freshWindow ? 1 : (state.failures ?? 0) + 1;
  const windowStart = freshWindow ? now : w!;
  return { failures, windowStart, shouldPause: failures >= LLM_FAILURE_THRESHOLD };
}

export const recordLlmFailure = internalMutation({
  args: {
    worldId: v.id('worlds'),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const ws = await ctx.db
      .query('worldStatus')
      .withIndex('worldId', (q) => q.eq('worldId', args.worldId))
      .first();
    if (!ws || ws.status !== 'running') return { paused: false };
    const now = Date.now();
    const next = nextLlmFailureState(
      { failures: ws.llmFailures, windowStart: ws.llmFailuresWindowStart },
      now,
    );
    if (next.shouldPause) {
      const worldDoc = await ctx.db.get(ws.worldId);
      await ctx.db.patch(ws._id, {
        status: 'stoppedByDeveloper',
        pauseReason: stFor(worldLang(worldDoc), 'LLM недоступен — игра поставлена на паузу автоматически'),
        llmFailures: next.failures,
        llmFailuresWindowStart: next.windowStart,
      });
      const engine = await ctx.db.get(ws.engineId);
      if (engine?.running) {
        await stopEngine(ctx, ws.worldId);
      }
      console.log(
        `Auto-paused world ${ws.worldId} after ${next.failures} LLM failures: ${(args.error ?? '').slice(0, 200)}`,
      );
      return { paused: true };
    }
    await ctx.db.patch(ws._id, {
      llmFailures: next.failures,
      llmFailuresWindowStart: next.windowStart,
    });
    return { paused: false };
  },
});

export const recordLlmSuccess = internalMutation({
  args: { worldId: v.id('worlds') },
  handler: async (ctx, args) => {
    const ws = await ctx.db
      .query('worldStatus')
      .withIndex('worldId', (q) => q.eq('worldId', args.worldId))
      .first();
    if (!ws) return;
    if (ws.llmFailures !== undefined || ws.llmFailuresWindowStart !== undefined) {
      await ctx.db.patch(ws._id, {
        llmFailures: undefined,
        llmFailuresWindowStart: undefined,
      });
    }
  },
});
