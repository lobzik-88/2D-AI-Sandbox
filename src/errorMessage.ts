import { ConvexError } from 'convex/values';

/**
 * Достаёт человекочитаемый текст ошибки/уведомления.
 *
 * ConvexError.data — это то, что бросил сервер (например, «Рыба ушла из этого
 * места — здесь недавно много ловили. Вернитесь через 10 мин.»). В .message
 * клиент Convex заворачивает служебную обёртку вида
 * "[CONVEX M(world:humanFish)] [Request ID: …] Server Error Uncaught ConvexError: … at handler (…)" —
 * её пользователю показывать нельзя.
 */
export function cleanErrorMessage(error: unknown): string {
  if (error instanceof ConvexError) {
    const data = (error as { data?: unknown }).data;
    if (typeof data === 'string' && data.trim()) return data.trim();
    if (data && typeof data === 'object' && typeof (data as { message?: unknown }).message === 'string') {
      return (data as { message: string }).message;
    }
  }
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const wrapped = raw.match(/Uncaught ConvexError:\s*([\s\S]*?)(?:\s+at handler\b|$)/);
  if (wrapped && wrapped[1].trim()) return wrapped[1].trim();
  const convex = raw.match(/ConvexError:\s*([\s\S]*?)(?:\s+at handler\b|$)/);
  if (convex && convex[1].trim()) return convex[1].trim();
  return raw;
}

/** Ошибка — игровое предусловие/уведомление (ConvexError с сервера), а не сбой клиента. */
export function isGameNotice(error: unknown): boolean {
  if (error instanceof ConvexError) return true;
  const raw = error instanceof Error ? error.message : String(error ?? '');
  return /ConvexError:/.test(raw);
}
