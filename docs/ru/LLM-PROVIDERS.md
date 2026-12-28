# LLM-провайдеры: chat и embeddings раздельно

**Русский** | [English](../LLM-PROVIDERS.md)

С 21.12.2026 (план `notes/plans/2d-sandbox-llm-providers-20261221.md`, реализация в
`convex/util/llm.ts`) чат NPC и эмбеддинги памяти настраиваются **независимо**. Можно оставить
локальный chat и локальные эмбеддинги, увести только chat в облако (DeepSeek / любой
OpenAI-совместимый endpoint) или наоборот. Старые переменные и локальный nginx-прокси `:8099`
продолжают работать без изменений.

## Как выбирается конфигурация

1. **Legacy-база** — прежние переменные: `LLM_API_URL`, `LLM_MODEL`,
   `LLM_EMBEDDING_MODEL`, `LLM_API_KEY`, `LLM_PROVIDER`, `OPENAI_API_KEY`,
   `TOGETHER_API_KEY`, `OLLAMA_HOST`/`OLLAMA_MODEL`/`OLLAMA_EMBEDDING_MODEL`.
   Если ни одна новая переменная не задана, `getLLMConfig()` возвращает ровно ту же
   конфигурацию, что и раньше (плюс поля `chat` и `embeddings`).
2. **Chat-override** — любая из `LLM_CHAT_PROVIDER`, `LLM_CHAT_URL`, `LLM_CHAT_MODEL`,
   `LLM_CHAT_API_KEY` включает отдельный chat-конфиг. Если override нет — chat берётся из legacy-базы.
3. **Embedding-override** — любая из `LLM_EMBEDDING_PROVIDER`, `LLM_EMBEDDING_URL`,
   `LLM_EMBEDDING_MODEL`, `LLM_EMBEDDING_API_KEY` включает отдельный embedding-конфиг.
   Если override нет — embeddings берутся из legacy-базы.
4. **Профиль chat на персонажа** (с 28.12.2026) — необязательная переменная
   `LLM_AGENT_PROFILES` (JSON-объект) сопоставляет id персонажа (`f3`…`f8`) или имя
   персонажа с его chat-профилем (`provider`, `url`, `model`, `apiKey` или `apiKeyEnv`,
   `stopWords`). Используется для решения NPC и реплик в разговоре (start / continue / leave);
   извлечение памяти и embeddings остаются на общем chat/embeddings-конфиге. Ключи
   проверяются по порядку (точное совпадение, затем trim + нижний регистр); для неизвестного
   персонажа — общий chat-конфиг. Некорректный JSON, не-объектный профиль или пустая
   `model` дают явную ошибку.

Базовые URL нормализуются: убираются хвостовые `/` и `/v1`, чтобы не получилось
`/v1/v1/chat/completions`. Код сам добавляет `/v1/chat/completions` и `/v1/embeddings`.

## Переменные

| Переменная | Роль | Примечание |
|---|---|---|
| `LLM_CHAT_PROVIDER` | chat | `custom` / `local` (локальный OpenAI-совместимый сервер), `deepseek`, `openai`, `together`, `ollama`, `openai-compatible`; если не задан и задан URL — провайдер угадывается по хосту (`api.deepseek.com` → `deepseek`) |
| `LLM_CHAT_URL` | chat | база без `/v1`; для `deepseek` по умолчанию `https://api.deepseek.com`; если не задан — legacy `LLM_API_URL` (или дефолт провайдера) |
| `LLM_CHAT_MODEL` | chat | обязательна для override (если не совпадает с legacy-провайдером/URL) |
| `LLM_CHAT_API_KEY` | chat | иначе `DEEPSEEK_API_KEY` / `OPENAI_API_KEY` / `TOGETHER_API_KEY` / legacy `LLM_API_KEY` при том же URL |
| `LLM_CHAT_REASONING_EFFORT` | chat | опционально; для `deepseek` по умолчанию `none` (иначе V4 тратит `max_tokens` на `reasoning_content` и `content` пустой) |
| `LLM_AGENT_PROFILES` | chat на персонажа | опциональная JSON-карта, напр. `{"f3":{"provider":"deepseek","model":"deepseek-chat","apiKeyEnv":"DEEPSEEK_API_KEY"},"f7":{"provider":"custom","url":"http://host.docker.internal:8090","model":"qwen3.6-35b-a3b"}}`; поля профиля: `provider`, `url`, `model` (обязательно), `apiKey` или `apiKeyEnv`, `stopWords`; неизвестный ключ → общий chat |
| `MAX_PARALLEL_DECISIONS` | решения | опционально, по умолчанию `1`; сколько решений `agentDoSomething` NPC могут идти одновременно (окно 15 с). Поднимать (напр. `4`–`6`) для облачной модели или локального сервера с несколькими слотами; `1` — для локальной модели с одним слотом |
| `LLM_EMBEDDING_PROVIDER` | embeddings | аналогично chat |
| `LLM_EMBEDDING_URL` | embeddings | база без `/v1`; например `http://127.0.0.1:8083` |
| `LLM_EMBEDDING_MODEL` | embeddings | например `bge-m3` (dim 1024) |
| `LLM_EMBEDDING_API_KEY` | embeddings | иначе ключ провайдера/legacy при том же URL |

Старые `LLM_API_URL`, `LLM_MODEL`, `LLM_EMBEDDING_MODEL`, `LLM_API_KEY` остаются
legacy-fallbackом. `LLM_DISABLE_THINKING=1` (Gemma и другие локальные reasoning-модели)
превращается в `chat_template_kwargs.enable_thinking=false` **только** для провайдеров
`custom`/`local`/`ollama`. Облачным API (`deepseek`, `openai`, `openai-compatible`) это поле не отправляется. Для `deepseek` по умолчанию отправляется
`reasoning_effort: "none"` (NPC отвечают коротко; иначе `max_tokens=400` может уйти в
`reasoning_content` и вернуть пустой `content`); переопределяется `LLM_CHAT_REASONING_EFFORT`.

## Примеры

**Текущий локальный режим (ничего не менять):**
```
LLM_API_URL=http://host.docker.internal:8099
LLM_MODEL=gemma-4-26b-a4b
LLM_EMBEDDING_MODEL=bge-m3
LLM_DISABLE_THINKING=1
```

**Chat → DeepSeek, embeddings → локальный bge-m3 через nginx `:8099`:**
```
LLM_API_URL=http://host.docker.internal:8099
LLM_EMBEDDING_MODEL=bge-m3
LLM_CHAT_PROVIDER=deepseek
LLM_CHAT_MODEL=deepseek-flash
LLM_CHAT_API_KEY=<ключ DeepSeek>   # или DEEPSEEK_API_KEY в Convex env
# LLM_DISABLE_THINKING можно оставить 1 — к deepseek не уйдёт
```
В этом примере `embeddings` остаются на `LLM_API_URL` (`:8099` → `:8083`), а chat идёт в
`https://api.deepseek.com/v1/chat/completions`.

**Оба контура заданы явно (без локального nginx):**
```
LLM_CHAT_PROVIDER=deepseek
LLM_CHAT_URL=https://api.deepseek.com
LLM_CHAT_MODEL=deepseek-flash
LLM_CHAT_API_KEY=<ключ>
LLM_EMBEDDING_PROVIDER=openai-compatible
LLM_EMBEDDING_URL=http://127.0.0.1:8083
LLM_EMBEDDING_MODEL=bge-m3
```

Ключи хранить только в Convex env (`convex env set ...`), не в nginx-конфиге и не в git.
`llm-proxy.conf` остаётся транспортом локального режима; для облачного chat он не нужен.

## Совместимость и откат

- Дефолт без новых переменных не меняется: существующий мир, nginx `:8099`, bge-m3 и
  Gemma 4 26B работают как раньше.
- Старые провайдеры (`LLM_PROVIDER=convex|openai|together|ollama`, legacy custom)
  сохранены; ошибки `LLM_MODEL is required` / `LLM_EMBEDDING_MODEL is required` сохранены.
- Откат облачного chat — удалить `LLM_CHAT_*` переменные (и вернуть `LLM_MODEL`, если
  менялся); embeddings при этом не трогаются.
- Проверка: `convex/util/llmProviders.test.ts` (21 тест: legacy-fallback, split, DeepSeek,
  нормализация URL, ключи, thinking-флаг, реальные URL/тела запросов через mock fetch и
  резолвер per-agent `LLM_AGENT_PROFILES`: поиск по id персонажа, `apiKeyEnv`, fallback,
  ошибки некорректного JSON / пустой модели, вывод провайдера по URL).

## Ограничения

- Профили chat на персонажа реализованы для решений и реплик в разговоре; извлечение
  памяти, рефлексии и embeddings пока используют общий chat/embeddings-конфиг, а выбор
  модели на мир не реализован (один мир — одна переменная `LLM_AGENT_PROFILES`).
- `deepseek-flash`/`deepseek-v4-pro` — reasoning-модели: на короткий запрос уходит заметный
  `reasoning_content`; следите за `max_tokens` решений (сейчас 400) и ценой. `deepseek-chat`
  отвечает без reasoning.
- Облачные эмбеддинги возможны только если провайдер даёт вектор dim 1024 (сейчас
  `EMBEDDING_DIMENSION=1024`); по умолчанию память остаётся на локальном `bge-m3`.

## Проверено в живом мире (27.12.2026)

- **DeepSeek (chat):** `LLM_CHAT_PROVIDER=deepseek`, `LLM_CHAT_URL=https://api.deepseek.com`,
  `LLM_CHAT_MODEL=deepseek-chat`, `LLM_CHAT_API_KEY` — host-мир, 2,29 ч: 835 решений, latency p50 1,07 с,
  fallback 1,56 %, `decision_err` 0. `deepseek-chat` отвечает без `reasoning_content` (в `/models` значатся
  `deepseek-flash`, `deepseek-v4-pro` — reasoning-модели); embeddings остались локальные
  (`LLM_API_URL=http://host.docker.internal:8099` → `bge-m3` :8083).
- **Локальный chat (custom) в ВМ:** `LLM_CHAT_URL=http://10.0.2.2:8089` (профиль `game_qwen35`,
  `qwen3.6-35b-a3b`); при холодном mmap-кэше весов — `LLM_TIMEOUT_MS=180000` (дефолтные 45 с дают
  3 `AbortError` → авто-пауза).
- **GLM через прокси :8096:** `LLM_CHAT_PROVIDER=custom`, `LLM_CHAT_URL=http://10.0.2.2:8096` (Z.ai),
  `LLM_CHAT_MODEL=glm-4.5-flash` — работает, но у бесплатного Z.ai p95 бывает 60–70 с (авто-пауза после
  3 таймаутов лечится `testing:resume`; сторож `ai-town-glm-guard.service`).
