# Event log — `events`

**English** | [Русский](ru/RESEARCH-LOGGING.md)

## Why

A town simulation generates thousands of ticks per day or two. Without a log it is a "black box": it is unclear
why an NPC made this or that decision, how the world reacted, where a conflict arose.

The event log solves three tasks of a researcher:

1. **Analysing NPC behaviour.** Who, when and what did they do: movements, conversations, inventory,
   LLM-agent actions (plan/reject/execute).
2. **Behavioural criterion of AI playability.** [docs/AI-PLAYABILITY.md](AI-PLAYABILITY.md) —
   every new mechanical NPC action must be visible in the log's `kind` fields (are there
   NPC wrappers for pickUp/drop/exchange?).
3. **Analysing LLM inputs.** `decision` events: prompt, latency, validation — to assess
   model reliability and prompt stability.

## The `events` table

| Field      | Type    | Description |
|-----------|--------|----------|
| `worldId` | `id<'worlds'>` | World ID |
| `t`       | `number` | Timestamp of the simulation step |
| `actor`   | `string` | Actor name (e.g. `agent-0`) |
| `kind`    | `string` | Event type |
| `payload` | `string` (JSON) | Depends on `kind` |

### `kind` = `input`

Raw human input (through `Game.handleInput`):

```json
{ "name": "move", "args": { "dx": 1, "dy": 0 }, "ok": true, "error": null }
```

### `kind` = `decision`

An LLM-agent decision (from `agentOperations`):

```json
{
  "agentId": "agent-0",
  "model": "llama-3.1",
  "promptChars": 1234,
  "latencyMs": 2500,
  "rawReply": "I will go to the shop and buy some bread",
  "valid": ["buy_item"],
  "rejected": [
    { "type": "out_of_range", "reason": "The pond is too far away" }
  ]
}
```

### `kind` = `fallback`

A random activity when the plan is empty (idle, wander, eat, sleep):

```json
{ "activity": "wander", "target": "kitchen" }
```

## What else is in Convex

| Table              | What it stores                                    | Note              |
|----------------------|------------------------------------------------|-------------------------|
| `inputs`             | Server inputs of the engine                         | Kept ~2 weeks, vacuum 04:20 UTC |
| `messages`           | Conversation messages                            | NPC conversations         |
| `memories`           | Agent memory (summaries, reflections)             | + `memoryEmbeddings`    |
| `archivedPlayers`    | Departed/archived players               |                         |
| `archivedConversations` | Closed conversations                          |                         |
| `archivedAgents`     | Archived agents                       |                         |
| `worlds`             | Current state of the world                         | Latest snapshot only |

## How to export

### Through the Convex CLI

```bash
npx convex data events --format json > events.json
npx convex data worlds --format json > worlds.json
npx convex data memories --format json > memories.json
npx convex data messages --format json > messages.json
```

### Python → JSONL (one event per line)

```python
import json, sys

with open(sys.argv[1]) as f:
    for row in json.load(f):
        sys.stdout.write(json.dumps(row, ensure_ascii=False) + '\n')
```

## Limitations

- **No determinism.** `Math.random` in fallback activities, the LLM is stochastic —
  the same simulation cannot be reproduced exactly.
- **"Motives" from LLM text are rationalizations.** An NPC describes "why" it acted that way,
  but that is a post-hoc explanation, not an internal decision-making mechanism.
- **N=5 NPCs is a case study.** Behavioural conclusions are not statistically representative;
  the log serves qualitative analysis, not A/B tests.
