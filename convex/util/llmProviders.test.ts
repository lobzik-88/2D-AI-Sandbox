import {
  describe,
  test,
  expect,
  beforeAll,
  beforeEach,
  afterEach,
  afterAll,
  jest,
} from '@jest/globals';
import {
  getLLMConfig,
  getAgentChatConfig,
  resolveAgentChatRole,
  normalizeBaseUrl,
  shouldDisableThinking,
  chatCompletion,
  fetchEmbeddingBatch,
} from './llm';
import type { LLMRoleConfig } from './llm';

const ENV_KEYS = [
  'LLM_PROVIDER',
  'LLM_API_URL',
  'LLM_MODEL',
  'LLM_EMBEDDING_MODEL',
  'LLM_API_KEY',
  'LLM_CHAT_PROVIDER',
  'LLM_CHAT_URL',
  'LLM_CHAT_MODEL',
  'LLM_CHAT_API_KEY',
  'LLM_EMBEDDING_PROVIDER',
  'LLM_EMBEDDING_URL',
  'LLM_EMBEDDING_MODEL',
  'LLM_EMBEDDING_API_KEY',
  'LLM_DISABLE_THINKING',
  'LLM_DISABLE_PROMPT_CACHE',
  'LLM_CHAT_REASONING_EFFORT',
  'LLM_TIMEOUT_MS',
  'DEEPSEEK_API_KEY',
  'OPENAI_API_KEY',
  'TOGETHER_API_KEY',
  'OLLAMA_HOST',
  'OLLAMA_MODEL',
  'OLLAMA_EMBEDDING_MODEL',
  'GATEWAY_CHAT_MODEL',
  'OPENAI_CHAT_MODEL',
  'OPENAI_EMBEDDING_MODEL',
  'TOGETHER_CHAT_MODEL',
  'TOGETHER_EMBEDDING_MODEL',
  'LLM_AGENT_PROFILES',
  'AGENT_CHAT_TEST_KEY',
];

const originalEnv: Record<string, string | undefined> = {};
const originalFetch = globalThis.fetch;
let fetchHandler: (url: string, init?: any) => Promise<any>;
const fetchCalls: Array<{ url: string; init: any }> = [];

function setEnv(values: Record<string, string>) {
  for (const [key, value] of Object.entries(values)) process.env[key] = value;
}

function legacyLocalEnv() {
  return {
    LLM_API_URL: 'http://host.docker.internal:8099',
    LLM_MODEL: 'gemma-4-26b-a4b',
    LLM_EMBEDDING_MODEL: 'bge-m3',
    LLM_API_KEY: 'local-key',
  };
}

function jsonResponse(body: any) {
  return {
    ok: true,
    status: 200,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as any;
}

beforeAll(() => {
  for (const key of ENV_KEYS) originalEnv[key] = process.env[key];
});

beforeEach(() => {
  for (const key of ENV_KEYS) delete process.env[key];
  fetchCalls.length = 0;
  fetchHandler = async () => {
    throw new Error('unexpected fetch');
  };
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = String(input);
    fetchCalls.push({ url, init });
    return fetchHandler(url, init);
  }) as any;
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
  globalThis.fetch = originalFetch;
});

afterAll(() => {
  for (const key of ENV_KEYS) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
});

describe('LLM provider split (chat / embeddings)', () => {
  test('legacy LLM_API_URL env behaves exactly as before and normalizes URL', () => {
    setEnv({ ...legacyLocalEnv(), LLM_API_URL: 'http://host.docker.internal:8099/' });
    const config = getLLMConfig();
    expect(config.chat).toEqual({
      provider: 'custom',
      url: 'http://host.docker.internal:8099',
      model: 'gemma-4-26b-a4b',
      stopWords: [],
      apiKey: 'local-key',
    });
    expect(config.embeddings).toEqual({
      provider: 'custom',
      url: 'http://host.docker.internal:8099',
      model: 'bge-m3',
      stopWords: [],
      apiKey: 'local-key',
    });
    expect(config.provider).toBe('custom');
    expect(config.url).toBe('http://host.docker.internal:8099');
    expect(config.chatModel).toBe('gemma-4-26b-a4b');
    expect(config.embeddingModel).toBe('bge-m3');
  });

  test('legacy validation errors are preserved', () => {
    setEnv({ LLM_API_URL: 'http://local:8099', LLM_EMBEDDING_MODEL: 'bge-m3' });
    expect(() => getLLMConfig()).toThrow('LLM_MODEL is required');

    for (const key of ENV_KEYS) delete process.env[key];
    setEnv({ LLM_API_URL: 'http://local:8099', LLM_MODEL: 'gemma-4-26b-a4b' });
    expect(() => getLLMConfig()).toThrow('LLM_EMBEDDING_MODEL is required');
  });

  test('cloud chat (DeepSeek) + legacy local embeddings is valid', () => {
    setEnv({
      ...legacyLocalEnv(),
      LLM_CHAT_PROVIDER: 'deepseek',
      LLM_CHAT_MODEL: 'deepseek-flash',
      DEEPSEEK_API_KEY: 'deepseek-secret',
    });
    const config = getLLMConfig();
    expect(config.chat).toEqual({
      provider: 'deepseek',
      url: 'https://api.deepseek.com',
      model: 'deepseek-flash',
      stopWords: [],
      apiKey: 'deepseek-secret',
    });
    expect(config.embeddings.provider).toBe('custom');
    expect(config.embeddings.url).toBe('http://host.docker.internal:8099');
    expect(config.embeddings.model).toBe('bge-m3');
    expect(config.embeddings.apiKey).toBe('local-key');
  });

  test('chat URL infers DeepSeek provider, strips /v1 trailing slash and uses DEEPSEEK_API_KEY', () => {
    setEnv({
      ...legacyLocalEnv(),
      LLM_CHAT_URL: 'https://api.deepseek.com/v1/',
      LLM_CHAT_MODEL: 'deepseek-flash',
      DEEPSEEK_API_KEY: 'dk',
    });
    const config = getLLMConfig();
    expect(config.chat.provider).toBe('deepseek');
    expect(config.chat.url).toBe('https://api.deepseek.com');
    expect(config.chat.apiKey).toBe('dk');
  });

  test('chat override without model for a different provider is rejected clearly', () => {
    setEnv({
      LLM_API_URL: 'http://local:8099',
      LLM_EMBEDDING_MODEL: 'bge-m3',
      LLM_CHAT_PROVIDER: 'deepseek',
      DEEPSEEK_API_KEY: 'dk',
    });
    expect(() => getLLMConfig()).toThrow('LLM_CHAT_MODEL is required');
  });

  test('override only chat model reuses legacy URL/key/stopWords', () => {
    setEnv({ ...legacyLocalEnv(), LLM_CHAT_MODEL: 'gemma-other' });
    const config = getLLMConfig();
    expect(config.chat.url).toBe('http://host.docker.internal:8099');
    expect(config.chat.model).toBe('gemma-other');
    expect(config.chat.apiKey).toBe('local-key');
    expect(config.chat.provider).toBe('custom');
  });

  test('embeddings override can point to a separate local bge-m3 endpoint', () => {
    setEnv({
      ...legacyLocalEnv(),
      LLM_EMBEDDING_URL: 'http://127.0.0.1:8083/v1/',
      LLM_EMBEDDING_MODEL: 'bge-m3',
    });
    const config = getLLMConfig();
    expect(config.chat.provider).toBe('custom');
    expect(config.chat.url).toBe('http://host.docker.internal:8099');
    expect(config.embeddings).toEqual({
      provider: 'openai-compatible',
      url: 'http://127.0.0.1:8083',
      model: 'bge-m3',
      stopWords: [],
      apiKey: undefined,
    });
  });

  test('unknown provider env value throws', () => {
    setEnv({ ...legacyLocalEnv(), LLM_CHAT_PROVIDER: 'mystery' });
    expect(() => getLLMConfig()).toThrow('Unknown LLM_CHAT_PROVIDER: mystery');
  });

  test('normalizeBaseUrl and shouldDisableThinking', () => {
    expect(normalizeBaseUrl('https://api.deepseek.com/v1/')).toBe('https://api.deepseek.com');
    expect(normalizeBaseUrl('http://127.0.0.1:8099///')).toBe('http://127.0.0.1:8099');
    expect(normalizeBaseUrl('http://x/v1beta')).toBe('http://x/v1beta');
    expect(shouldDisableThinking('custom')).toBe(true);
    expect(shouldDisableThinking('ollama')).toBe(true);
    expect(shouldDisableThinking('deepseek')).toBe(false);
    expect(shouldDisableThinking('openai-compatible')).toBe(false);
  });

  test('chatCompletion sends chat_template_kwargs only to local custom provider', async () => {
    const chatBody = { choices: [{ message: { role: 'assistant', content: 'ok' } }] };
    fetchHandler = async () => jsonResponse(chatBody);
    setEnv({ ...legacyLocalEnv(), LLM_DISABLE_THINKING: '1', LLM_DISABLE_PROMPT_CACHE: '1' });
    const res = await chatCompletion({ messages: [{ role: 'user', content: 'hi' }], max_tokens: 5 });
    expect(res.content).toBe('ok');
    expect(fetchCalls).toHaveLength(1);
    const { url, init } = fetchCalls[0];
    expect(url).toBe('http://host.docker.internal:8099/v1/chat/completions');
    expect(init.headers.Authorization).toBe('Bearer local-key');
    const body = JSON.parse(init.body);
    expect(body.model).toBe('gemma-4-26b-a4b');
    expect(body.chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(body.cache_prompt).toBe(false);
  });

  test('DeepSeek chat gets no chat_template_kwargs while embeddings still go to bge-m3', async () => {
    fetchHandler = async (url: string) => {
      if (url.endsWith('/v1/chat/completions')) {
        return jsonResponse({ choices: [{ message: { role: 'assistant', content: '{"actions":[]}' } }] });
      }
      if (url.endsWith('/v1/embeddings')) {
        return jsonResponse({ data: [{ index: 0, embedding: [0.1, 0.2] }], usage: { total_tokens: 2 } });
      }
      throw new Error(`unexpected URL ${url}`);
    };
    setEnv({
      ...legacyLocalEnv(),
      LLM_CHAT_PROVIDER: 'deepseek',
      LLM_CHAT_MODEL: 'deepseek-flash',
      DEEPSEEK_API_KEY: 'dk',
      LLM_DISABLE_THINKING: '1',
      LLM_DISABLE_PROMPT_CACHE: '1',
    });

    await chatCompletion({ messages: [{ role: 'user', content: 'hi' }], max_tokens: 5 });
    const { url: chatUrl, init: chatInit } = fetchCalls[0];
    expect(chatUrl).toBe('https://api.deepseek.com/v1/chat/completions');
    expect(chatInit.headers.Authorization).toBe('Bearer dk');
    const chatBody = JSON.parse(chatInit.body);
    expect(chatBody.model).toBe('deepseek-flash');
    expect(chatBody.chat_template_kwargs).toBeUndefined();
    expect(chatBody.cache_prompt).toBeUndefined();
    expect(chatBody.reasoning_effort).toBe('none');

    const emb = await fetchEmbeddingBatch(['hello']);
    expect(emb.embeddings).toEqual([[0.1, 0.2]]);
    const { url: embUrl, init: embInit } = fetchCalls[1];
    expect(embUrl).toBe('http://host.docker.internal:8099/v1/embeddings');
    expect(embInit.headers.Authorization).toBe('Bearer local-key');
    const embBody = JSON.parse(embInit.body);
    expect(embBody.model).toBe('bge-m3');
    expect(embBody.input).toEqual(['hello']);
  });
});

describe('per-agent chat profiles (LLM_AGENT_PROFILES)', () => {
  const BASE_CHAT: LLMRoleConfig = {
    provider: 'custom',
    url: 'http://host.docker.internal:8099',
    model: 'gemma-4-26b-a4b',
    stopWords: ['<|eot_id|>'],
    apiKey: 'local-key',
  };

  test('no LLM_AGENT_PROFILES returns base chat role', () => {
    setEnv(legacyLocalEnv());
    expect(getAgentChatConfig('alice')).toEqual(getLLMConfig().chat);
    expect(getAgentChatConfig()).toEqual(getLLMConfig().chat);
    expect(resolveAgentChatRole(BASE_CHAT, undefined, ['alice'])).toEqual(BASE_CHAT);
    expect(resolveAgentChatRole(BASE_CHAT, '   ', ['alice'])).toEqual(BASE_CHAT);
  });

  test('profile by character id overrides model/url/provider/apiKey', () => {
    setEnv({
      ...legacyLocalEnv(),
      LLM_AGENT_PROFILES: JSON.stringify({
        'char-1': {
          provider: 'openai',
          url: 'https://api.openai.com/v1/',
          model: 'gpt-4o-mini',
          apiKey: 'sk-agent',
        },
      }),
    });
    expect(getAgentChatConfig('char-1')).toEqual({
      provider: 'openai',
      url: 'https://api.openai.com',
      model: 'gpt-4o-mini',
      stopWords: [],
      apiKey: 'sk-agent',
    });
  });

  test('apiKeyEnv resolves from process.env and other fields fall back to base', () => {
    setEnv({
      ...legacyLocalEnv(),
      AGENT_CHAT_TEST_KEY: '  env-secret  ',
      LLM_AGENT_PROFILES: JSON.stringify({
        alice: { model: 'other-model', apiKeyEnv: 'AGENT_CHAT_TEST_KEY' },
      }),
    });
    expect(getAgentChatConfig('alice')).toEqual({
      provider: 'custom',
      url: 'http://host.docker.internal:8099',
      model: 'other-model',
      stopWords: [],
      apiKey: 'env-secret',
    });
  });

  test('unmatched key falls back to base chat role', () => {
    setEnv({
      ...legacyLocalEnv(),
      LLM_AGENT_PROFILES: JSON.stringify({ bob: { model: 'bob-model' } }),
    });
    expect(getAgentChatConfig('alice')).toEqual(getLLMConfig().chat);
    expect(getAgentChatConfig(undefined, null, '', '  ')).toEqual(getLLMConfig().chat);
  });

  test('invalid JSON in LLM_AGENT_PROFILES throws', () => {
    setEnv({ ...legacyLocalEnv(), LLM_AGENT_PROFILES: '{not valid json' });
    expect(() => getAgentChatConfig('alice')).toThrow(
      'LLM_AGENT_PROFILES must be valid JSON',
    );
    expect(() => resolveAgentChatRole(BASE_CHAT, '[1,2]', ['alice'])).toThrow(
      'LLM_AGENT_PROFILES must be valid JSON',
    );
  });

  test('matched profile without non-empty model throws with key name', () => {
    setEnv({
      ...legacyLocalEnv(),
      LLM_AGENT_PROFILES: JSON.stringify({
        alice: { provider: 'openai', apiKey: 'k' },
        bob: { model: '   ' },
      }),
    });
    expect(() => getAgentChatConfig('alice')).toThrow(/alice/);
    expect(() => getAgentChatConfig('bob')).toThrow(/bob/);
  });

  test('keys are tried in order; exact match wins over case-insensitive match', () => {
    const profiles = JSON.stringify({
      alice: { model: 'exact-model' },
      Alice: { model: 'case-model' },
      Bob: { model: 'bob-model' },
    });
    expect(resolveAgentChatRole(BASE_CHAT, profiles, ['alice']).model).toBe('exact-model');
    expect(resolveAgentChatRole(BASE_CHAT, profiles, ['ALICE']).model).toBe('exact-model');
    expect(resolveAgentChatRole(BASE_CHAT, profiles, ['  alice  ']).model).toBe('exact-model');
    expect(resolveAgentChatRole(BASE_CHAT, profiles, ['nobody', 'bob']).model).toBe('bob-model');
    expect(resolveAgentChatRole(BASE_CHAT, profiles, ['nobody', ' BOB ']).model).toBe('bob-model');
    // точное совпадение проверяется раньше регистронезависимого
    const exactFirst = JSON.stringify({
      'Agent-1': { model: 'case-model' },
      'agent-1': { model: 'exact-model' },
    });
    expect(resolveAgentChatRole(BASE_CHAT, exactFirst, ['agent-1']).model).toBe('exact-model');
  });

  test('provider is inferred from profile URL when not given explicitly', () => {
    setEnv({ ...legacyLocalEnv(), DEEPSEEK_API_KEY: 'dk-env' });
    const deepseek = resolveAgentChatRole(
      BASE_CHAT,
      JSON.stringify({
        alice: { model: 'deepseek-flash', url: 'https://api.deepseek.com/v1/' },
      }),
      ['alice'],
    );
    expect(deepseek).toEqual({
      provider: 'deepseek',
      url: 'https://api.deepseek.com',
      model: 'deepseek-flash',
      stopWords: [],
      apiKey: 'dk-env',
    });

    const local = resolveAgentChatRole(
      BASE_CHAT,
      JSON.stringify({
        bob: { model: 'local-model', url: 'http://127.0.0.1:8090/v1/' },
      }),
      ['bob'],
    );
    expect(local).toEqual({
      provider: 'openai-compatible',
      url: 'http://127.0.0.1:8090',
      model: 'local-model',
      stopWords: [],
      apiKey: undefined,
    });
  });

  test('explicit provider aliases and stopWords override are honored', () => {
    const role = resolveAgentChatRole(
      BASE_CHAT,
      JSON.stringify({
        alice: {
          provider: 'local',
          model: 'custom-model',
          stopWords: ['STOP'],
        },
      }),
      ['alice'],
    );
    expect(role).toEqual({
      provider: 'custom',
      url: 'http://host.docker.internal:8099',
      model: 'custom-model',
      stopWords: ['STOP'],
      apiKey: 'local-key',
    });
  });

  test('chatCompletion honors chatOverride role', async () => {
    const chatBody = { choices: [{ message: { role: 'assistant', content: 'ok' } }] };
    fetchHandler = async () => jsonResponse(chatBody);
    setEnv(legacyLocalEnv());
    const override: LLMRoleConfig = {
      provider: 'deepseek',
      url: 'https://api.deepseek.com',
      model: 'deepseek-flash',
      stopWords: [],
      apiKey: 'override-key',
    };
    const res = await chatCompletion(
      { messages: [{ role: 'user', content: 'hi' }], max_tokens: 5 },
      override,
    );
    expect(res.content).toBe('ok');
    expect(fetchCalls).toHaveLength(1);
    const { url, init } = fetchCalls[0];
    expect(url).toBe('https://api.deepseek.com/v1/chat/completions');
    expect(init.headers.Authorization).toBe('Bearer override-key');
    expect(JSON.parse(init.body).model).toBe('deepseek-flash');
  });
});
