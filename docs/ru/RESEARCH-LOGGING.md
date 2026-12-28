# Журнал событий — `events`

**Русский** | [English](../RESEARCH-LOGGING.md)

## Зачем

Симуляция town на день-два генерирует тысячи тиков. Без журнала — «чёрный ящик»: неясно,
почему NPC принял то или иное решение, как реагировал мир, где возник конфликт.

Журнал событий решает три задачи исследователя:

1. **Разбор поведения NPC.** Кто, когда и что делал: перемещения, разговоры, инвентарь,
   действия LLM-агентов (plan/reject/execute).
2. **Поведенческий критерий AI-играбельности.** [docs/AI-PLAYABILITY.md](AI-PLAYABILITY.md) —
   каждое новое механическое действие NPC должно быть видно в `kind`-полях журнала (есть ли
   NPC-обёртки для pickUp/drop/exchange?).
3. **Анализ LLM-входов.** `decision`-события: промпт, latency, валидация — для оценки
   надёжности модели и стабильности промптов.

## Таблица `events`

| Поле      | Тип    | Описание |
|-----------|--------|----------|
| `worldId` | `id<'worlds'>` | ID мира |
| `t`       | `number` | Timestamp шага симуляции |
| `actor`   | `string` | Имя актора (например `agent-0`) |
| `kind`    | `string` | Тип события |
| `payload` | `string` (JSON) | Зависит от `kind` |

### `kind` = `input`

Исходный ввод от человека (через `Game.handleInput`):

```json
{ "name": "move", "args": { "dx": 1, "dy": 0 }, "ok": true, "error": null }
```

### `kind` = `decision`

Решение LLM-агента (из `agentOperations`):

```json
{
  "agentId": "agent-0",
  "model": "llama-3.1",
  "promptChars": 1234,
  "latencyMs": 2500,
  "rawReply": "Я подойду к лавке и куплю хлеб",
  "valid": ["buy_item"],
  "rejected": [
    { "type": "out_of_range", "reason": "Пруд слишком далеко" }
  ]
}
```

### `kind` = `fallback`

Случайная активность при пустом плане (idle, wander, eat, sleep):

```json
{ "activity": "wander", "target": "kitchen" }
```

## Что ещё в Convex

| Таблица              | Что хранит                                    | Примечание              |
|----------------------|------------------------------------------------|-------------------------|
| `inputs`             | Серверные вводы движка                         | Хранится ~2 нед., vacuum 04:20 UTC |
| `messages`           | Сообщения диалогов                            | Конверсация NPC         |
| `memories`           | Память агентов (резюме, рефлексии)             | + `memoryEmbeddings`    |
| `archivedPlayers`    | Ушедшие/заархивированные игроки               |                         |
| `archivedConversations` | Закрытые диалоги                          |                         |
| `archivedAgents`     | Заархивированные агенты                       |                         |
| `worlds`             | Текущее состояние мира                         | Только последний снимок |

## Как выгрузить

### Через CLI Convex

```bash
npx convex data events --format json > events.json
npx convex data worlds --format json > worlds.json
npx convex data memories --format json > memories.json
npx convex data messages --format json > messages.json
```

### Python → JSONL (по одному событию на строку)

```python
import json, sys

with open(sys.argv[1]) as f:
    for row in json.load(f):
        sys.stdout.write(json.dumps(row, ensure_ascii=False) + '\n')
```

## Ограничения

- **Детерминизма нет.** `Math.random` в fallback-активностях, LLM стохастичен —
  одну и ту же симуляцию не воспроизвести точно.
- **«Мотивы» из LLM-текста — рационализации.** NPC описывает, «почему» он так поступил,
  но это постфактум-объяснение, не внутренний механизм принятия решений.
- **N=5 NPC — кейс-стади.** Выводы по поведению не статистически репрезентативны;
  журнал служит для qualitative анализа, не для A/B.
