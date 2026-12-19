import { ConvexError } from 'convex/values';

import {
  CLIENT_INPUT_NAMES,
  assertClientInputName,
  normalizeHumanName,
} from './world';

describe('CLIENT_INPUT_NAMES', () => {
  it('contains all six frontend input names', () => {
    expect(CLIENT_INPUT_NAMES).toContain('moveTo');
    expect(CLIENT_INPUT_NAMES).toContain('startTyping');
    expect(CLIENT_INPUT_NAMES).toContain('startConversation');
    expect(CLIENT_INPUT_NAMES).toContain('acceptInvite');
    expect(CLIENT_INPUT_NAMES).toContain('rejectInvite');
    expect(CLIENT_INPUT_NAMES).toContain('leaveConversation');
  });

  it('does not contain server-only input names', () => {
    const forbidden = [
      'spawnItem',
      'pickUpItem',
      'dropItem',
      'dropGold',
      'earnGold',
      'finishDoSomething',
      'createAgent',
      'rememberConversation',
      'agentSendMessage',
      'enqueueTasks',
      'trade',
      'exchange',
      'craft',
      'openTrade',
      'setTradeOffer',
      'confirmTrade',
      'cancelTrade',
    ];
    for (const name of forbidden) {
      expect(CLIENT_INPUT_NAMES).not.toContain(name);
    }
  });
});

describe('assertClientInputName', () => {
  it('does not throw for allowed input names', () => {
    expect(() => assertClientInputName('moveTo')).not.toThrow();
  });

  it('throws a ConvexError for a forbidden input name', () => {
    expect(() => assertClientInputName('spawnItem')).toThrow(ConvexError);
    expect(() => assertClientInputName('spawnItem')).toThrow('spawnItem');
  });
});

describe('normalizeHumanName', () => {
  it('trims whitespace', () => {
    expect(normalizeHumanName('  Анна ')).toBe('Анна');
  });

  it('rejects empty string', () => {
    expect(() => normalizeHumanName('')).toThrow(ConvexError);
    expect(() => normalizeHumanName('   ')).toThrow(ConvexError);
  });

  it('rejects 21 characters', () => {
    expect(() => normalizeHumanName('a'.repeat(21))).toThrow(ConvexError);
  });

  it('accepts 20 characters', () => {
    expect(normalizeHumanName('a'.repeat(20))).toBe('a'.repeat(20));
  });

  it('rejects names with control characters / newlines', () => {
    expect(() => normalizeHumanName('a\nb')).toThrow(ConvexError);
  });
});
