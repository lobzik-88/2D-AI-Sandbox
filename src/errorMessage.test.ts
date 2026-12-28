import { describe, expect, it } from '@jest/globals';
import { ConvexError } from 'convex/values';
import { cleanErrorMessage, isGameNotice } from './errorMessage';

describe('cleanErrorMessage', () => {
  it('достаёт текст из ConvexError.data', () => {
    const err = new ConvexError(
      'Рыба ушла из этого места — здесь недавно много ловили. Вернитесь через 10 мин.',
    );
    expect(cleanErrorMessage(err)).toBe(
      'Рыба ушла из этого места — здесь недавно много ловили. Вернитесь через 10 мин.',
    );
    expect(isGameNotice(err)).toBe(true);
  });

  it('достаёт message из объекта в ConvexError.data', () => {
    const err = new ConvexError({ message: 'Голыми руками камень не взять' });
    expect(cleanErrorMessage(err)).toBe('Голыми руками камень не взять');
  });

  it('вычищает обёртку Convex из строки ошибки', () => {
    const err = new Error(
      '[CONVEX M(world:humanFish)] [Request ID: 4ed6ee9af0e9135a] Server Error ' +
        'Uncaught ConvexError: Рыба ушла из этого места — здесь недавно много ловили. Вернитесь через 10 мин. ' +
        'at handler (../convex/world.ts:601:4) Called by client',
    );
    expect(cleanErrorMessage(err)).toBe(
      'Рыба ушла из этого места — здесь недавно много ловили. Вернитесь через 10 мин.',
    );
    expect(isGameNotice(err)).toBe(true);
  });

  it('обычную ошибку не трогает', () => {
    const err = new Error('Failed to fetch');
    expect(cleanErrorMessage(err)).toBe('Failed to fetch');
    expect(isGameNotice(err)).toBe(false);
  });
});
