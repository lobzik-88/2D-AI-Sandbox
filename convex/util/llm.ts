import { getServiceToken } from 'convex/server';

const OPENAI_EMBEDDING_DIMENSION = 1536;
const TOGETHER_EMBEDDING_DIMENSION = 768;
const OLLAMA_EMBEDDING_DIMENSION = 1024;

export const EMBEDDING_DIMENSION: number = OLLAMA_EMBEDDING_DIMENSION;

export function detectMismatchedLLMProvider() {
  switch (EMBEDDING_DIMENSION) {
    case OPENAI_EMBEDDING_DIMENSION:
      if (process.env.LLM_PROVIDER !== 'convex' && !process.env.OPENAI_API_KEY) {
        throw new Error(
          "Are you trying to use OpenAI? If so, run: npx convex env set OPENAI_API_KEY 'your-key'",
        );
      }
      break;
    case TOGETHER_EMBEDDING_DIMENSION:
      if (!process.env.TOGETHER_API_KEY) {
        throw new Error(
          "Are you trying to use Together.ai? If so, run: npx convex env set TOGETHER_API_KEY 'your-key'",
        );
      }
      break;
    case OLLAMA_EMBEDDING_DIMENSION:
      break;
    default:
      if (!process.env.LLM_API_URL) {
        throw new Error(
          "Are you trying to use a custom cloud-hosted LLM? If so, run: npx convex env set LLM_API_URL 'your-url'",
        );
      }
      break;
  }
}

export type LLMProvider =
  | 'convex'
  | 'openai'
  | 'together'
  | 'ollama'
  | 'custom'
  | 'deepseek'
  | 'openai-compatible';

export interface LLMRoleConfig {
  provider: LLMProvider;
  url: string; // Normalized base URL without trailing slash or /v1
  model: string;
  stopWords: string[];
  apiKey?: string;
}

export interface LLMConfig {
  // Legacy flat view (resolved chat role + embedding model); kept for callers/tests.
  provider: LLMProvider;
  url: string; // Should not have a trailing slash
  chatModel: string;
  embeddingModel: string;
  stopWords: string[];
  apiKey?: string;
  /** Chat and embeddings are resolved independently: cloud chat + local bge-m3 is valid. */
  chat: LLMRoleConfig;
  embeddings: LLMRoleConfig;
}

interface LegacyBaseConfig {
  provider: LLMProvider;
  url: string;
  chatModel?: string;
  embeddingModel?: string;
  stopWords: string[];
  apiKey?: string;
}

function envValue(name: string): string | undefined {
  const raw = process.env[name];
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/** Убирает хвостовые слэши и /v1, чтобы не получить /v1/v1/chat/completions. */
export function normalizeBaseUrl(raw: string): string {
  let url = raw.trim();
  while (url.endsWith('/')) url = url.slice(0, -1);
  if (url.endsWith('/v1')) url = url.slice(0, -3);
  while (url.endsWith('/')) url = url.slice(0, -1);
  return url;
}

function parseProvider(raw: string | undefined, envName: string): LLMProvider | undefined {
  if (!raw) return undefined;
  switch (raw.trim().toLowerCase()) {
    case 'local':
    case 'custom':
      return 'custom';
    case 'ollama':
      return 'ollama';
    case 'convex':
      return 'convex';
    case 'openai':
      return 'openai';
    case 'together':
      return 'together';
    case 'deepseek':
      return 'deepseek';
    case 'openai-compatible':
    case 'openai_compatible':
      return 'openai-compatible';
    default:
      throw new Error(`Unknown ${envName}: ${raw}`);
  }
}

function inferProviderFromUrl(rawUrl: string): LLMProvider {
  try {
    const host = new URL(normalizeBaseUrl(rawUrl)).hostname.toLowerCase();
    if (host === 'api.deepseek.com' || host.endsWith('.deepseek.com')) return 'deepseek';
    if (host === 'api.openai.com' || host.endsWith('.openai.com')) return 'openai';
    if (host === 'api.together.xyz' || host.endsWith('.together.xyz')) return 'together';
  } catch {
    // URL может быть невалидным/пустым — провайдер всё равно не угадать.
  }
  return 'openai-compatible';
}

function defaultUrlForProvider(provider: LLMProvider): string | undefined {
  switch (provider) {
    case 'convex':
      return 'https://ai-gateway.convex.dev';
    case 'openai':
      return 'https://api.openai.com';
    case 'together':
      return 'https://api.together.xyz';
    case 'deepseek':
      return 'https://api.deepseek.com';
    case 'ollama':
      return envValue('OLLAMA_HOST') ?? 'http://127.0.0.1:11434';
    default:
      return undefined;
  }
}

function providerApiKey(provider: LLMProvider): string | undefined {
  switch (provider) {
    case 'deepseek':
      return envValue('DEEPSEEK_API_KEY');
    case 'openai':
      return envValue('OPENAI_API_KEY');
    case 'together':
      return envValue('TOGETHER_API_KEY');
    default:
      return undefined;
  }
}

/** chat_template_kwargs понимает локальный llama-server (Gemma), но не облачные API. */
export function shouldDisableThinking(provider: LLMProvider): boolean {
  return provider === 'custom' || provider === 'ollama';
}

function getLegacyBaseConfig(): LegacyBaseConfig {
  const provider = process.env.LLM_PROVIDER;
  if (provider === 'convex') {
    if (EMBEDDING_DIMENSION !== OPENAI_EMBEDDING_DIMENSION) {
      throw new Error('EMBEDDING_DIMENSION must be 1536 for the Convex AI Gateway');
    }
    return {
      provider,
      url: 'https://ai-gateway.convex.dev',
      chatModel: process.env.GATEWAY_CHAT_MODEL ?? 'openai/gpt-6-luna',
      embeddingModel: 'openai/text-embedding-ada-002',
      stopWords: [],
    };
  }
  if (provider ? provider === 'openai' : process.env.OPENAI_API_KEY) {
    if (EMBEDDING_DIMENSION !== OPENAI_EMBEDDING_DIMENSION) {
      throw new Error('EMBEDDING_DIMENSION must be 1536 for OpenAI');
    }
    return {
      provider: 'openai',
      url: 'https://api.openai.com',
      chatModel: process.env.OPENAI_CHAT_MODEL ?? 'gpt-4o-mini',
      embeddingModel: process.env.OPENAI_EMBEDDING_MODEL ?? 'text-embedding-ada-002',
      stopWords: [],
      apiKey: process.env.OPENAI_API_KEY,
    };
  }
  if (process.env.TOGETHER_API_KEY) {
    if (EMBEDDING_DIMENSION !== TOGETHER_EMBEDDING_DIMENSION) {
      throw new Error('EMBEDDING_DIMENSION must be 768 for Together.ai');
    }
    return {
      provider: 'together',
      url: 'https://api.together.xyz',
      chatModel: process.env.TOGETHER_CHAT_MODEL ?? 'meta-llama/Llama-3-8b-chat-hf',
      embeddingModel:
        process.env.TOGETHER_EMBEDDING_MODEL ?? 'togethercomputer/m2-bert-80M-8k-retrieval',
      stopWords: ['<|eot_id|>'],
      apiKey: process.env.TOGETHER_API_KEY,
    };
  }
  if (process.env.LLM_API_URL) {
    return {
      provider: 'custom',
      url: process.env.LLM_API_URL,
      chatModel: process.env.LLM_MODEL,
      embeddingModel: process.env.LLM_EMBEDDING_MODEL,
      stopWords: [],
      apiKey: process.env.LLM_API_KEY,
    };
  }
  // Assume Ollama
  if (EMBEDDING_DIMENSION !== OLLAMA_EMBEDDING_DIMENSION) {
    detectMismatchedLLMProvider();
    throw new Error(
      `Unknown EMBEDDING_DIMENSION ${EMBEDDING_DIMENSION} found` +
        `. See convex/util/llm.ts for details.`,
    );
  }
  // Alternative embedding model:
  // embeddingModel: 'llama3'
  // const OLLAMA_EMBEDDING_DIMENSION = 4096,
  return {
    provider: 'ollama',
    url: process.env.OLLAMA_HOST ?? 'http://127.0.0.1:11434',
    chatModel: process.env.OLLAMA_MODEL ?? 'llama3',
    embeddingModel: process.env.OLLAMA_EMBEDDING_MODEL ?? 'mxbai-embed-large',
    stopWords: ['<|eot_id|>'],
  };
}

function resolveChatRole(legacy: LegacyBaseConfig): LLMRoleConfig {
  const oProvider = envValue('LLM_CHAT_PROVIDER');
  const oUrl = envValue('LLM_CHAT_URL');
  const oModel = envValue('LLM_CHAT_MODEL');
  const oKey = envValue('LLM_CHAT_API_KEY');
  const hasOverride = Boolean(oProvider || oUrl || oModel || oKey);

  if (!hasOverride) {
    if (!legacy.chatModel) throw new Error('LLM_MODEL is required');
    return {
      provider: legacy.provider,
      url: normalizeBaseUrl(legacy.url),
      model: legacy.chatModel,
      stopWords: legacy.stopWords,
      apiKey: legacy.apiKey,
    };
  }

  const provider =
    parseProvider(oProvider, 'LLM_CHAT_PROVIDER') ??
    (oUrl ? inferProviderFromUrl(oUrl) : legacy.provider);
  const rawUrl = oUrl ?? defaultUrlForProvider(provider) ?? legacy.url;
  if (!rawUrl) throw new Error('LLM_CHAT_URL is required');
  const url = normalizeBaseUrl(rawUrl);
  const sameLegacyUrl = url === normalizeBaseUrl(legacy.url);
  const model =
    oModel ??
    (provider === legacy.provider || sameLegacyUrl ? legacy.chatModel : undefined);
  if (!model) throw new Error('LLM_CHAT_MODEL is required');
  const apiKey =
    oKey ??
    providerApiKey(provider) ??
    (provider === legacy.provider || sameLegacyUrl ? legacy.apiKey : undefined);
  return {
    provider,
    url,
    model,
    stopWords: provider === legacy.provider ? legacy.stopWords : [],
    apiKey,
  };
}

function resolveEmbeddingRole(legacy: LegacyBaseConfig): LLMRoleConfig {
  const oProvider = envValue('LLM_EMBEDDING_PROVIDER');
  const oUrl = envValue('LLM_EMBEDDING_URL');
  const oModel = envValue('LLM_EMBEDDING_MODEL');
  const oKey = envValue('LLM_EMBEDDING_API_KEY');
  const hasOverride = Boolean(oProvider || oUrl || oModel || oKey);

  if (!hasOverride) {
    if (!legacy.embeddingModel) throw new Error('LLM_EMBEDDING_MODEL is required');
    return {
      provider: legacy.provider,
      url: normalizeBaseUrl(legacy.url),
      model: legacy.embeddingModel,
      stopWords: legacy.stopWords,
      apiKey: legacy.apiKey,
    };
  }

  const provider =
    parseProvider(oProvider, 'LLM_EMBEDDING_PROVIDER') ??
    (oUrl ? inferProviderFromUrl(oUrl) : legacy.provider);
  const rawUrl = oUrl ?? defaultUrlForProvider(provider) ?? legacy.url;
  if (!rawUrl) throw new Error('LLM_EMBEDDING_URL is required');
  const url = normalizeBaseUrl(rawUrl);
  const sameLegacyUrl = url === normalizeBaseUrl(legacy.url);
  const model =
    oModel ??
    (provider === legacy.provider || sameLegacyUrl ? legacy.embeddingModel : undefined);
  if (!model) throw new Error('LLM_EMBEDDING_MODEL is required');
  const apiKey =
    oKey ??
    providerApiKey(provider) ??
    (provider === legacy.provider || sameLegacyUrl ? legacy.apiKey : undefined);
  return {
    provider,
    url,
    model,
    stopWords: provider === legacy.provider ? legacy.stopWords : [],
    apiKey,
  };
}

function optionalString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Резолвит chat-роль конкретного агента по JSON-профилям из LLM_AGENT_PROFILES.
 * keys проверяются по порядку (например [agentId, characterId]); при отсутствии
 * совпадения возвращается base. Чистая функция — пригодна для тестов.
 */
export function resolveAgentChatRole(
  base: LLMRoleConfig,
  profilesJson: string | undefined,
  keys: Array<string | undefined | null>,
): LLMRoleConfig {
  const rawJson = profilesJson?.trim();
  if (!rawJson) return base;

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('LLM_AGENT_PROFILES must be valid JSON');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('LLM_AGENT_PROFILES must be valid JSON');
  }
  const profiles = parsed as Record<string, unknown>;
  const profileKeys = Object.keys(profiles);

  let matchedKey: string | undefined;
  let matchedRaw: unknown;
  for (const rawKey of keys) {
    const key = rawKey?.trim();
    if (!key) continue;
    if (Object.prototype.hasOwnProperty.call(profiles, key)) {
      matchedKey = key;
      matchedRaw = profiles[key];
      break;
    }
    const lowerKey = key.toLowerCase();
    const ciKey = profileKeys.find((k) => k.trim().toLowerCase() === lowerKey);
    if (ciKey !== undefined) {
      matchedKey = ciKey;
      matchedRaw = profiles[ciKey];
      break;
    }
  }
  if (matchedKey === undefined) return base;
  if (typeof matchedRaw !== 'object' || matchedRaw === null || Array.isArray(matchedRaw)) {
    throw new Error(`LLM_AGENT_PROFILES["${matchedKey}"] must be an object`);
  }
  const profile = matchedRaw as Record<string, unknown>;

  const model = optionalString(profile.model);
  if (!model) {
    throw new Error(`LLM_AGENT_PROFILES["${matchedKey}"] requires a non-empty "model"`);
  }

  const profileUrl = optionalString(profile.url);
  const provider =
    parseProvider(optionalString(profile.provider), `LLM_AGENT_PROFILES["${matchedKey}"].provider`) ??
    (profileUrl ? inferProviderFromUrl(profileUrl) : undefined) ??
    base.provider;
  const rawUrl = profileUrl ?? defaultUrlForProvider(provider) ?? base.url;
  const url = normalizeBaseUrl(rawUrl);
  const apiKeyEnv = optionalString(profile.apiKeyEnv);
  const apiKey =
    optionalString(profile.apiKey) ??
    (apiKeyEnv ? envValue(apiKeyEnv) : undefined) ??
    providerApiKey(provider) ??
    (url === normalizeBaseUrl(base.url) ? base.apiKey : undefined);
  const stopWords = Array.isArray(profile.stopWords)
    ? profile.stopWords.filter((word): word is string => typeof word === 'string')
    : undefined;
  return {
    provider,
    url,
    model,
    stopWords: stopWords ?? (provider === base.provider ? base.stopWords : []),
    apiKey,
  };
}

/** Chat-роль агента: профиль по ключам (characterId и т.п.) или общий chat из env. */
export function getAgentChatConfig(...keys: Array<string | undefined | null>): LLMRoleConfig {
  return resolveAgentChatRole(
    getLLMConfig().chat,
    envValue('LLM_AGENT_PROFILES'),
    keys,
  );
}

export function getLLMConfig(): LLMConfig {
  const legacy = getLegacyBaseConfig();
  const chat = resolveChatRole(legacy);
  const embeddings = resolveEmbeddingRole(legacy);
  return {
    // Legacy flat fields: chat connection + embedding model name.
    provider: chat.provider,
    url: chat.url,
    chatModel: chat.model,
    embeddingModel: embeddings.model,
    stopWords: chat.stopWords,
    apiKey: chat.apiKey,
    chat,
    embeddings,
  };
}

async function authHeaders(config: LLMRoleConfig): Promise<Record<string, string>> {
  const key = config.provider === 'convex' ? await getServiceToken('ai-gateway') : config.apiKey;
  return key ? { Authorization: 'Bearer ' + key } : {};
}

// Overload for non-streaming
export async function chatCompletion(
  body: Omit<CreateChatCompletionRequest, 'model'> & {
    model?: CreateChatCompletionRequest['model'];
  } & {
    stream?: false | null | undefined;
  },
  chatOverride?: LLMRoleConfig,
): Promise<{ content: string; retries: number; ms: number }>;
// Overload for streaming
export async function chatCompletion(
  body: Omit<CreateChatCompletionRequest, 'model'> & {
    model?: CreateChatCompletionRequest['model'];
  } & {
    stream?: true;
  },
  chatOverride?: LLMRoleConfig,
): Promise<{ content: ChatCompletionContent; retries: number; ms: number }>;
export async function chatCompletion(
  body: Omit<CreateChatCompletionRequest, 'model'> & {
    model?: CreateChatCompletionRequest['model'];
  },
  chatOverride?: LLMRoleConfig,
) {
  const chat = chatOverride ?? getLLMConfig().chat;
  body.model = body.model ?? chat.model;
  // DeepSeek V4 по умолчанию тратит max_tokens на reasoning_content и возвращает пустой
  // content; для коротких NPC-ответов просим reasoning_effort=none (можно переопределить
  // через LLM_CHAT_REASONING_EFFORT).
  const reasoningEffort =
    envValue('LLM_CHAT_REASONING_EFFORT') ??
    (chat.provider === 'deepseek' ? 'none' : undefined);
  const stopWords = body.stop ? (typeof body.stop === 'string' ? [body.stop] : body.stop) : [];
  if (chat.stopWords) stopWords.push(...chat.stopWords);
  console.log(body);
  const {
    result: content,
    retries,
    ms,
  } = await retryWithBackoff(async () => {
    const result = await fetch(chat.url + '/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(await authHeaders(chat)),
      },
      // A single stuck generation must not freeze the whole town: abort and let the agent fall back.
      signal: AbortSignal.timeout(Number(process.env.LLM_TIMEOUT_MS ?? 45_000)),

      body: JSON.stringify({
        ...(chat.provider === 'convex' && body.model === 'openai/gpt-6-luna'
          ? { ...body, reasoning: { effort: 'none' } }
          : body),
        ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
        // Gemma 4 26B A4B "thinks" by default; for NPC turns we want the answer only.
        // Только локальный/custom-провайдер: облачные API (DeepSeek/OpenAI) не знают
        // chat_template_kwargs и могут отвергнуть неизвестное поле.
        // Если вызывающий код передал свой chat_template_kwargs (напр. decision с
        // включённым размышлением) — не перетираем его.
        ...(!body.chat_template_kwargs && process.env.LLM_DISABLE_THINKING === '1' && shouldDisableThinking(chat.provider)
          ? { chat_template_kwargs: { enable_thinking: false } }
          : {}),
        // Qwen3.6 (qwen35moe) has hybrid recurrent/SSM layers; llama-server's
        // slot prompt reuse can trigger a GPU fault on partial state rollback.
        // Sending cache_prompt:false per request avoids slot reuse (llama.cpp API).
        ...(process.env.LLM_DISABLE_PROMPT_CACHE === '1' && shouldDisableThinking(chat.provider)
          ? { cache_prompt: false }
          : {}),
      }),
    });
    if (!result.ok) {
      const error = await result.text();
      console.error({ error });
      if (result.status === 404 && chat.provider === 'ollama') {
        await tryPullOllama(body.model!, error);
      }
      throw {
        retry: result.status === 429 || result.status >= 500,
        error: new Error(`Chat completion failed with code ${result.status}: ${error}`),
      };
    }
    if (body.stream) {
      return new ChatCompletionContent(result.body!, stopWords);
    } else {
      const json = (await result.json()) as CreateChatCompletionResponse;
      const content = json.choices[0].message?.content;
      if (content === undefined) {
        throw new Error('Unexpected result from OpenAI: ' + JSON.stringify(json));
      }
      console.log(content);
      return content;
    }
  });

  return {
    content,
    retries,
    ms,
  };
}

export async function tryPullOllama(model: string, error: string) {
  if (error.includes('try pulling')) {
    console.error('Embedding model not found, pulling from Ollama');
    const embedding = getLLMConfig().embeddings;
    const pullResp = await fetch(embedding.url + '/api/pull', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: model }),
    });
    console.log('Pull response', await pullResp.text());
    throw { retry: true, error: `Dynamically pulled model. Original error: ${error}` };
  }
}

export async function fetchEmbeddingBatch(texts: string[]) {
  const config = getLLMConfig();
  const embeddingsRole = config.embeddings;
  if (embeddingsRole.provider === 'ollama') {
    return {
      ollama: true as const,
      embeddings: await Promise.all(
        texts.map(async (t) => (await ollamaFetchEmbedding(t)).embedding),
      ),
    };
  }
  const {
    result: json,
    retries,
    ms,
  } = await retryWithBackoff(async () => {
    const result = await fetch(embeddingsRole.url + '/v1/embeddings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(await authHeaders(embeddingsRole)),
      },

      body: JSON.stringify({
        model: embeddingsRole.model,
        input: texts.map((text) => text.replace(/\n/g, ' ')),
      }),
    });
    if (!result.ok) {
      throw {
        retry: result.status === 429 || result.status >= 500,
        error: new Error(`Embedding failed with code ${result.status}: ${await result.text()}`),
      };
    }
    return (await result.json()) as CreateEmbeddingResponse;
  });
  if (json.data.length !== texts.length) {
    console.error(json);
    throw new Error('Unexpected number of embeddings');
  }
  const allembeddings = json.data;
  allembeddings.sort((a, b) => a.index - b.index);
  return {
    ollama: false as const,
    embeddings: allembeddings.map(({ embedding }) => embedding),
    usage: json.usage?.total_tokens,
    retries,
    ms,
  };
}

export async function fetchEmbedding(text: string) {
  const { embeddings, ...stats } = await fetchEmbeddingBatch([text]);
  return { embedding: embeddings[0], ...stats };
}

export async function fetchModeration(content: string) {
  const config = getLLMConfig();
  // The gateway does not expose the OpenAI moderations endpoint.
  const moderationConfig =
    config.chat.provider === 'convex'
      ? {
          ...config.chat,
          provider: 'openai' as const,
          url: 'https://api.openai.com',
          apiKey: process.env.OPENAI_API_KEY,
        }
      : config.chat;
  const { result: flagged } = await retryWithBackoff(async () => {
    const result = await fetch(moderationConfig.url + '/v1/moderations', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(await authHeaders(moderationConfig)),
      },

      body: JSON.stringify({
        input: content,
      }),
    });
    if (!result.ok) {
      throw {
        retry: result.status === 429 || result.status >= 500,
        error: new Error(`Embedding failed with code ${result.status}: ${await result.text()}`),
      };
    }
    return (await result.json()) as { results: { flagged: boolean }[] };
  });
  return flagged;
}

// Retry after this much time, based on the retry number.
const RETRY_BACKOFF = [1000, 10_000, 20_000]; // In ms
const RETRY_JITTER = 100; // In ms
type RetryError = { retry: boolean; error: any };

export async function retryWithBackoff<T>(
  fn: () => Promise<T>,
): Promise<{ retries: number; result: T; ms: number }> {
  let i = 0;
  for (; i <= RETRY_BACKOFF.length; i++) {
    try {
      const start = Date.now();
      const result = await fn();
      const ms = Date.now() - start;
      return { result, retries: i, ms };
    } catch (e) {
      const retryError = e as RetryError;
      if (i < RETRY_BACKOFF.length) {
        if (retryError.retry) {
          console.log(
            `Attempt ${i + 1} failed, waiting ${RETRY_BACKOFF[i]}ms to retry...`,
            Date.now(),
          );
          await new Promise((resolve) =>
            setTimeout(resolve, RETRY_BACKOFF[i] + RETRY_JITTER * Math.random()),
          );
          continue;
        }
      }
      if (retryError.error) throw retryError.error;
      else throw e;
    }
  }
  throw new Error('Unreachable');
}

// Lifted from openai's package
export interface LLMMessage {
  /**
   * The contents of the message. `content` is required for all messages, and may be
   * null for assistant messages with function calls.
   */
  content: string | null;

  /**
   * The role of the messages author. One of `system`, `user`, `assistant`, or
   * `function`.
   */
  role: 'system' | 'user' | 'assistant' | 'function';

  /**
   * The name of the author of this message. `name` is required if role is
   * `function`, and it should be the name of the function whose response is in the
   * `content`. May contain a-z, A-Z, 0-9, and underscores, with a maximum length of
   * 64 characters.
   */
  name?: string;

  /**
   * The name and arguments of a function that should be called, as generated by the model.
   */
  function_call?: {
    // The name of the function to call.
    name: string;
    /**
     * The arguments to call the function with, as generated by the model in
     * JSON format. Note that the model does not always generate valid JSON,
     * and may hallucinate parameters not defined by your function schema.
     * Validate the arguments in your code before calling your function.
     */
    arguments: string;
  };
}

// Non-streaming chat completion response
interface CreateChatCompletionResponse {
  id: string;
  object: string;
  created: number;
  model: string;
  choices: {
    index?: number;
    message?: {
      role: 'system' | 'user' | 'assistant';
      content: string;
    };
    finish_reason?: string;
  }[];
  usage?: {
    completion_tokens: number;

    prompt_tokens: number;

    total_tokens: number;
  };
}

interface CreateEmbeddingResponse {
  data: {
    index: number;
    object: string;
    embedding: number[];
  }[];
  model: string;
  object: string;
  usage: {
    prompt_tokens: number;
    total_tokens: number;
  };
}

export interface CreateChatCompletionRequest {
  /**
   * ID of the model to use.
   * @type {string}
   * @memberof CreateChatCompletionRequest
   */
  model: string;
  // | 'gpt-4'
  // | 'gpt-4-0613'
  // | 'gpt-4-32k'
  // | 'gpt-4-32k-0613'
  // | 'gpt-3.5-turbo'; // <- our default
  /**
   * The messages to generate chat completions for, in the chat format:
   * https://platform.openai.com/docs/guides/chat/introduction
   * @type {Array<ChatCompletionRequestMessage>}
   * @memberof CreateChatCompletionRequest
   */
  messages: LLMMessage[];
  /**
   * What sampling temperature to use, between 0 and 2. Higher values like 0.8 will make the output more random, while lower values like 0.2 will make it more focused and deterministic.  We generally recommend altering this or `top_p` but not both.
   * @type {number}
   * @memberof CreateChatCompletionRequest
   */
  temperature?: number | null;
  /**
   * An alternative to sampling with temperature, called nucleus sampling, where the model considers the results of the tokens with top_p probability mass. So 0.1 means only the tokens comprising the top 10% probability mass are considered.  We generally recommend altering this or `temperature` but not both.
   * @type {number}
   * @memberof CreateChatCompletionRequest
   */
  top_p?: number | null;
  /**
   * How many chat completion choices to generate for each input message.
   * @type {number}
   * @memberof CreateChatCompletionRequest
   */
  n?: number | null;
  /**
   * If set, partial message deltas will be sent, like in ChatGPT. Tokens will be sent as data-only [server-sent events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events#Event_stream_format) as they become available, with the stream terminated by a `data: [DONE]` message.
   * @type {boolean}
   * @memberof CreateChatCompletionRequest
   */
  stream?: boolean | null;
  /**
   *
   * @type {CreateChatCompletionRequestStop}
   * @memberof CreateChatCompletionRequest
   */
  stop?: Array<string> | string;
  /**
   * The maximum number of tokens allowed for the generated answer. By default,
   * the number of tokens the model can return will be (4096 - prompt tokens).
   * @type {number}
   * @memberof CreateChatCompletionRequest
   */
  max_tokens?: number;
  /**
   * Number between -2.0 and 2.0. Positive values penalize new tokens based on
   * whether they appear in the text so far, increasing the model\'s likelihood
   * to talk about new topics. See more information about frequency and
   * presence penalties:
   * https://platform.openai.com/docs/api-reference/parameter-details
   * @type {number}
   * @memberof CreateChatCompletionRequest
   */
  presence_penalty?: number | null;
  /**
   * Number between -2.0 and 2.0. Positive values penalize new tokens based on
   * their existing frequency in the text so far, decreasing the model\'s
   * likelihood to repeat the same line verbatim. See more information about
   * presence penalties:
   * https://platform.openai.com/docs/api-reference/parameter-details
   * @type {number}
   * @memberof CreateChatCompletionRequest
   */
  frequency_penalty?: number | null;
  /**
   * Modify the likelihood of specified tokens appearing in the completion.
   * Accepts a json object that maps tokens (specified by their token ID in the
   * tokenizer) to an associated bias value from -100 to 100. Mathematically,
   * the bias is added to the logits generated by the model prior to sampling.
   * The exact effect will vary per model, but values between -1 and 1 should
   * decrease or increase likelihood of selection; values like -100 or 100
   * should result in a ban or exclusive selection of the relevant token.
   * @type {object}
   * @memberof CreateChatCompletionRequest
   */
  logit_bias?: object | null;
  /**
   * A unique identifier representing your end-user, which can help OpenAI to
   * monitor and detect abuse. Learn more:
   * https://platform.openai.com/docs/guides/safety-best-practices/end-user-ids
   * @type {string}
   * @memberof CreateChatCompletionRequest
   */
  user?: string;
  /** llama.cpp (custom/ollama): kwargs для chat-шаблона, напр. { enable_thinking: true }. */
  chat_template_kwargs?: Record<string, unknown>;
  /** llama.cpp: отключить переиспользование кэша промпта в слоте. */
  cache_prompt?: boolean;
  tools?: {
    // The type of the tool. Currently, only function is supported.
    type: 'function';
    function: {
      /**
       * The name of the function to be called. Must be a-z, A-Z, 0-9, or
       * contain underscores and dashes, with a maximum length of 64.
       */
      name: string;
      /**
       * A description of what the function does, used by the model to choose
       * when and how to call the function.
       */
      description?: string;
      /**
       * The parameters the functions accepts, described as a JSON Schema
       * object. See the guide[1] for examples, and the JSON Schema reference[2]
       * for documentation about the format.
       * [1]: https://platform.openai.com/docs/guides/gpt/function-calling
       * [2]: https://json-schema.org/understanding-json-schema/
       * To describe a function that accepts no parameters, provide the value
       * {"type": "object", "properties": {}}.
       */
      parameters: object;
    };
  }[];
  /**
   * Controls which (if any) function is called by the model. `none` means the
   * model will not call a function and instead generates a message.
   * `auto` means the model can pick between generating a message or calling a
   * function. Specifying a particular function via
   * {"type: "function", "function": {"name": "my_function"}} forces the model
   * to call that function.
   *
   * `none` is the default when no functions are present.
   * `auto` is the default if functions are present.
   */
  tool_choice?:
    | 'none' // none means the model will not call a function and instead generates a message.
    | 'auto' // auto means the model can pick between generating a message or calling a function.
    // Specifies a tool the model should use. Use to force the model to call
    // a specific function.
    | {
        // The type of the tool. Currently, only function is supported.
        type: 'function';
        function: { name: string };
      };
  // Replaced by "tools"
  // functions?: {
  //   /**
  //    * The name of the function to be called. Must be a-z, A-Z, 0-9, or
  //    * contain underscores and dashes, with a maximum length of 64.
  //    */
  //   name: string;
  //   /**
  //    * A description of what the function does, used by the model to choose
  //    * when and how to call the function.
  //    */
  //   description?: string;
  //   /**
  //    * The parameters the functions accepts, described as a JSON Schema
  //    * object. See the guide[1] for examples, and the JSON Schema reference[2]
  //    * for documentation about the format.
  //    * [1]: https://platform.openai.com/docs/guides/gpt/function-calling
  //    * [2]: https://json-schema.org/understanding-json-schema/
  //    * To describe a function that accepts no parameters, provide the value
  //    * {"type": "object", "properties": {}}.
  //    */
  //   parameters: object;
  // }[];
  // /**
  //  * Controls how the model responds to function calls. "none" means the model
  //  * does not call a function, and responds to the end-user. "auto" means the
  //  * model can pick between an end-user or calling a function. Specifying a
  //  * particular function via {"name":\ "my_function"} forces the model to call
  //  *  that function.
  //  * - "none" is the default when no functions are present.
  //  * - "auto" is the default if functions are present.
  //  */
  // function_call?: 'none' | 'auto' | { name: string };
  /**
   * An object specifying the format that the model must output.
   *
   * Setting to { "type": "json_object" } enables JSON mode, which guarantees
   * the message the model generates is valid JSON.
   * *Important*: when using JSON mode, you must also instruct the model to
   * produce JSON yourself via a system or user message. Without this, the model
   * may generate an unending stream of whitespace until the generation reaches
   * the token limit, resulting in a long-running and seemingly "stuck" request.
   * Also note that the message content may be partially cut off if
   * finish_reason="length", which indicates the generation exceeded max_tokens
   * or the conversation exceeded the max context length.
   */
  response_format?: { type: 'text' | 'json_object' };
}

// Checks whether a suffix of s1 is a prefix of s2. For example,
// ('Hello', 'Kira:') -> false
// ('Hello Kira', 'Kira:') -> true
const suffixOverlapsPrefix = (s1: string, s2: string) => {
  for (let i = 1; i <= Math.min(s1.length, s2.length); i++) {
    const suffix = s1.substring(s1.length - i);
    const prefix = s2.substring(0, i);
    if (suffix === prefix) {
      return true;
    }
  }
  return false;
};

export class ChatCompletionContent {
  private readonly body: ReadableStream<Uint8Array>;
  private readonly stopWords: string[];

  constructor(body: ReadableStream<Uint8Array>, stopWords: string[]) {
    this.body = body;
    this.stopWords = stopWords;
  }

  async *readInner() {
    for await (const data of this.splitStream(this.body)) {
      if (data.startsWith('data: ')) {
        try {
          const json = JSON.parse(data.substring('data: '.length)) as {
            choices: { delta: { content?: string } }[];
          };
          if (json.choices[0].delta.content) {
            yield json.choices[0].delta.content;
          }
        } catch (e) {
          // e.g. the last chunk is [DONE] which is not valid JSON.
        }
      }
    }
  }

  // stop words in OpenAI api don't always work.
  // So we have to truncate on our side.
  async *read() {
    let lastFragment = '';
    for await (const data of this.readInner()) {
      lastFragment += data;
      let hasOverlap = false;
      for (const stopWord of this.stopWords) {
        const idx = lastFragment.indexOf(stopWord);
        if (idx >= 0) {
          yield lastFragment.substring(0, idx);
          return;
        }
        if (suffixOverlapsPrefix(lastFragment, stopWord)) {
          hasOverlap = true;
        }
      }
      if (hasOverlap) continue;
      yield lastFragment;
      lastFragment = '';
    }
    yield lastFragment;
  }

  async readAll() {
    let allContent = '';
    for await (const chunk of this.read()) {
      allContent += chunk;
    }
    return allContent;
  }

  async *splitStream(stream: ReadableStream<Uint8Array>) {
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let lastFragment = '';
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) {
          lastFragment += decoder.decode();
          // Flush the last fragment now that we're done
          if (lastFragment !== '') {
            yield lastFragment;
          }
          break;
        }
        const data = decoder.decode(value, { stream: true });
        lastFragment += data;
        const parts = lastFragment.split('\n\n');
        // Yield all except for the last part
        for (let i = 0; i < parts.length - 1; i += 1) {
          yield parts[i];
        }
        // Save the last part as the new last fragment
        lastFragment = parts[parts.length - 1];
      }
    } finally {
      reader.releaseLock();
    }
  }
}

export async function ollamaFetchEmbedding(text: string) {
  const embeddingsRole = getLLMConfig().embeddings;
  const { result } = await retryWithBackoff(async () => {
    const resp = await fetch(embeddingsRole.url + '/api/embeddings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ model: embeddingsRole.model, prompt: text }),
    });
    if (resp.status === 404) {
      const error = await resp.text();
      await tryPullOllama(embeddingsRole.model, error);
      throw new Error(`Failed to fetch embeddings: ${resp.status}`);
    }
    return (await resp.json()).embedding as number[];
  });
  return { embedding: result };
}
