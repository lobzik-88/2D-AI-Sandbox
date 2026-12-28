# LLM providers: chat and embeddings separately

**English** | [Русский](ru/LLM-PROVIDERS.md)

Since 21.12.2026 (plan `notes/plans/2d-sandbox-llm-providers-20261221.md`, implementation in
`convex/util/llm.ts`) NPC chat and memory embeddings are configured **independently**. You can keep
local chat and local embeddings, move only chat to the cloud (DeepSeek / any
OpenAI-compatible endpoint) or the other way round. The old variables and the local nginx proxy `:8099`
keep working unchanged.

## How the configuration is chosen

1. **Legacy base** — the previous variables: `LLM_API_URL`, `LLM_MODEL`,
   `LLM_EMBEDDING_MODEL`, `LLM_API_KEY`, `LLM_PROVIDER`, `OPENAI_API_KEY`,
   `TOGETHER_API_KEY`, `OLLAMA_HOST`/`OLLAMA_MODEL`/`OLLAMA_EMBEDDING_MODEL`.
   If no new variable is set, `getLLMConfig()` returns exactly the same
   configuration as before (plus the `chat` and `embeddings` fields).
2. **Chat override** — any of `LLM_CHAT_PROVIDER`, `LLM_CHAT_URL`, `LLM_CHAT_MODEL`,
   `LLM_CHAT_API_KEY` enables a separate chat config. Without an override, chat comes from the legacy base.
3. **Embedding override** — any of `LLM_EMBEDDING_PROVIDER`, `LLM_EMBEDDING_URL`,
   `LLM_EMBEDDING_MODEL`, `LLM_EMBEDDING_API_KEY` enables a separate embedding config.
   Without an override, embeddings come from the legacy base.
4. **Per-agent chat profile** (since 28.12.2026) — optional `LLM_AGENT_PROFILES` (JSON object)
   maps a character id (`f3`…`f8`) or a character name to its own chat profile
   (`provider`, `url`, `model`, `apiKey` or `apiKeyEnv`, `stopWords`). Used for the NPC decision
   call and for NPC conversation replies (start / continue / leave); memory extraction and
   embeddings stay on the shared chat/embeddings config. Keys are matched in order (exact, then
   trimmed lower-case); an unknown character falls back to the shared chat config. Invalid JSON,
   a non-object profile or a missing `model` throws an explicit error.

Base URLs are normalized: trailing `/` and `/v1` are stripped so that you do not end up with
`/v1/v1/chat/completions`. The code adds `/v1/chat/completions` and `/v1/embeddings` itself.

## Variables

| Variable | Role | Note |
|---|---|---|
| `LLM_CHAT_PROVIDER` | chat | `custom` / `local` (a local OpenAI-compatible server), `deepseek`, `openai`, `together`, `ollama`, `openai-compatible`; if not set and a URL is given, the provider is guessed from the host (`api.deepseek.com` → `deepseek`) |
| `LLM_CHAT_URL` | chat | base without `/v1`; for `deepseek` the default is `https://api.deepseek.com`; if not set — legacy `LLM_API_URL` (or the provider default) |
| `LLM_CHAT_MODEL` | chat | required for an override (if it does not match the legacy provider/URL) |
| `LLM_CHAT_API_KEY` | chat | otherwise `DEEPSEEK_API_KEY` / `OPENAI_API_KEY` / `TOGETHER_API_KEY` / legacy `LLM_API_KEY` when the URL is the same |
| `LLM_CHAT_REASONING_EFFORT` | chat | optional; for `deepseek` the default is `none` (otherwise V4 spends `max_tokens` on `reasoning_content` and `content` is empty) |
| `LLM_AGENT_PROFILES` | chat per character | optional JSON map, e.g. `{"f3":{"provider":"deepseek","model":"deepseek-chat","apiKeyEnv":"DEEPSEEK_API_KEY"},"f7":{"provider":"custom","url":"http://host.docker.internal:8090","model":"qwen3.6-35b-a3b"}}`; profile fields: `provider`, `url`, `model` (required), `apiKey` or `apiKeyEnv`, `stopWords`; unknown key → shared chat |
| `MAX_PARALLEL_DECISIONS` | decisions | optional, default `1`; how many NPC `agentDoSomething` decisions may be in flight at once (15 s window). Raise it (e.g. `4`–`6`) for a cloud model or a local multi-slot server; keep `1` for a single-slot local model |
| `LLM_EMBEDDING_PROVIDER` | embeddings | same as chat |
| `LLM_EMBEDDING_URL` | embeddings | base without `/v1`; for example `http://127.0.0.1:8083` |
| `LLM_EMBEDDING_MODEL` | embeddings | for example `bge-m3` (dim 1024) |
| `LLM_EMBEDDING_API_KEY` | embeddings | otherwise the provider key/legacy key when the URL is the same |

The old `LLM_API_URL`, `LLM_MODEL`, `LLM_EMBEDDING_MODEL`, `LLM_API_KEY` remain a
legacy fallback. `LLM_DISABLE_THINKING=1` (Gemma and other local reasoning models)
turns into `chat_template_kwargs.enable_thinking=false` **only** for the providers
`custom`/`local`/`ollama`. Cloud APIs (`deepseek`, `openai`, `openai-compatible`) do not receive this field. For `deepseek`, by default
`reasoning_effort: "none"` is sent (NPCs answer briefly; otherwise `max_tokens=400` can be spent on
`reasoning_content` and return an empty `content`); this is overridden by `LLM_CHAT_REASONING_EFFORT`.

## Examples

**Current local mode (change nothing):**
```
LLM_API_URL=http://host.docker.internal:8099
LLM_MODEL=gemma-4-26b-a4b
LLM_EMBEDDING_MODEL=bge-m3
LLM_DISABLE_THINKING=1
```

**Chat → DeepSeek, embeddings → local bge-m3 through nginx `:8099`:**
```
LLM_API_URL=http://host.docker.internal:8099
LLM_EMBEDDING_MODEL=bge-m3
LLM_CHAT_PROVIDER=deepseek
LLM_CHAT_MODEL=deepseek-flash
LLM_CHAT_API_KEY=<DeepSeek key>   # or DEEPSEEK_API_KEY in the Convex env
# LLM_DISABLE_THINKING may stay 1 — it is not sent to deepseek
```
In this example `embeddings` stay on `LLM_API_URL` (`:8099` → `:8083`), while chat goes to
`https://api.deepseek.com/v1/chat/completions`.

**Both loops set explicitly (no local nginx):**
```
LLM_CHAT_PROVIDER=deepseek
LLM_CHAT_URL=https://api.deepseek.com
LLM_CHAT_MODEL=deepseek-flash
LLM_CHAT_API_KEY=<key>
LLM_EMBEDDING_PROVIDER=openai-compatible
LLM_EMBEDDING_URL=http://127.0.0.1:8083
LLM_EMBEDDING_MODEL=bge-m3
```

Keep keys only in the Convex env (`convex env set ...`), not in the nginx config and not in git.
`llm-proxy.conf` remains the transport of the local mode; cloud chat does not need it.

## Compatibility and rollback

- The default without new variables does not change: the existing world, nginx `:8099`, bge-m3 and
  Gemma 4 26B work as before.
- The old providers (`LLM_PROVIDER=convex|openai|together|ollama`, legacy custom)
  are kept; the errors `LLM_MODEL is required` / `LLM_EMBEDDING_MODEL is required` are kept.
- Rolling back cloud chat — remove the `LLM_CHAT_*` variables (and restore `LLM_MODEL` if it was
  changed); embeddings are not touched by that.
- Check: `convex/util/llmProviders.test.ts` (21 tests: legacy fallback, split, DeepSeek,
  URL normalization, keys, thinking flag, real request URLs/bodies through mock fetch, and the
  per-agent `LLM_AGENT_PROFILES` resolver: character-id lookup, `apiKeyEnv`, fallback, invalid
  JSON / missing model errors, provider inference).

## Limitations

- Per-agent chat profiles are implemented for decisions and conversation replies; memory
  extraction, reflections and embeddings still use the shared chat/embeddings config, and a
  separate model per world is not implemented (one world uses one `LLM_AGENT_PROFILES` env).
- `deepseek-flash`/`deepseek-v4-pro` are reasoning models: a short request produces a noticeable
  `reasoning_content`; watch the decision `max_tokens` (currently 400) and the price. `deepseek-chat`
  answers without reasoning.
- Cloud embeddings are possible only if the provider gives a vector of dim 1024 (currently
  `EMBEDDING_DIMENSION=1024`); by default memory stays on the local `bge-m3`.

## Tested in a live world (27.12.2026)

- **DeepSeek (chat):** `LLM_CHAT_PROVIDER=deepseek`, `LLM_CHAT_URL=https://api.deepseek.com`,
  `LLM_CHAT_MODEL=deepseek-chat`, `LLM_CHAT_API_KEY` — host world, 2.29 h: 835 decisions, latency p50 1.07 s,
  fallback 1.56%, `decision_err` 0. `deepseek-chat` answers without `reasoning_content` (in `/models` there are
  `deepseek-flash`, `deepseek-v4-pro` — reasoning models); embeddings stayed local
  (`LLM_API_URL=http://host.docker.internal:8099` → `bge-m3` :8083).
- **Local chat (custom) in a VM:** `LLM_CHAT_URL=http://10.0.2.2:8089` (profile `game_qwen35`,
  `qwen3.6-35b-a3b`); with a cold mmap cache of the weights — `LLM_TIMEOUT_MS=180000` (the default 45 s give
  3 `AbortError`s → auto-pause).
- **GLM through proxy :8096:** `LLM_CHAT_PROVIDER=custom`, `LLM_CHAT_URL=http://10.0.2.2:8096` (Z.ai),
  `LLM_CHAT_MODEL=glm-4.5-flash` — works, but with free Z.ai p95 can be 60–70 s (auto-pause after
  3 timeouts is cured by `testing:resume`; the watchdog `ai-town-glm-guard.service`).
