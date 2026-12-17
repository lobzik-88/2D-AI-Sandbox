import { ConvexError } from 'convex/values';

import {
  CLIENT_INPUT_NAMES,
  assertClientInputName,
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
      'earnGold',
      'finishDoSomething',
      'createAgent',
      'rememberConversation',
      'agentSendMessage',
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
