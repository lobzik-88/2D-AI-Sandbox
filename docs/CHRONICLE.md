# Simulation chronicle (for a future narrator)

**English** | [Русский](ru/CHRONICLE.md)

**Status:** research MVP, 24.12.2026. No LLM calls — only deterministic assembly of material.

## Why

To collect a "big log" of the town's life that can later be given to an LLM narrator: chapters, the residents' thoughts and deeds, construction, votes, notes on the board and brief conversation summaries. Full conversation transcripts do not go into the chronicle: by the owner's rule — **one summary per conversation from `memories`** (type `conversation`, deduplicated by `conversationId`).

## Sources

- `events` — `decision` (raw `rawReply`: `record_thought` thoughts + actions), system events (`town_hall_news`, `social_work_completed`, `mechanic_unlock`, `vote_started`, `build_deposit`, `trade_invited/declined/accepted`, `fishing_spot_cooldown` etc.), `input` (`postNote`, `vote`, `buildDeposit`).
- `memories` — only `data.type = 'conversation'`; one record per `conversationId` (one of the two participants is chosen, not duplicated).
- `worlds`, `playerDescriptions`, `agentDescriptions` — the town's cast, character cores, current state (town, town hall, mechanics, voting, treasury).

**Not included:** full conversation messages (`messages`), `move`/`wait`/`read_note`/`input` plumbing, `ate`, `note_read`, `fallback`; consecutive exact repeats by one author within 2 minutes are collapsed. Routine actions (`gathering a resource`, `fishing`, `eating`, `trading`) remain a short line — for the scale of the scene.

## Chapters

Chapters are tied to construction sites: a new chapter starts on a construction completion event.

- **Chapter 1. Start** — from the first event of the simulation to the completion of the town hall (including everything before `town_hall_news`).
- **Chapter 2. Town hall built** — starts with `town_hall_news`; the town name, votes on mechanics/priorities (windmill / boards / private property) and everything up to the next completed construction site go here. The chapter is "in progress" for now.
- The next completed public construction project (`social_work_completed`, e.g. the windmill restoration) will start chapter 3.

Chapter boundaries are automatic; a re-run rebuilds the files. The last chapter has the status "in progress".

## Running

From the repository root:

```bash
python3 scripts/chronicle.py --sim 1
```

Result: `chronicle/simulation-1/chapter-01.md`, `chapter-02.md`, `state.json`. The script reads Convex itself through `convex data` (a local dev deployment is needed); the event export limit is 10,000 (the current simulation is ~5k; growth will need a cursor/pagination — a separate task).

## "Touching data" and boundaries

Nothing is deleted in the DB: `events`/`messages`/`memories` remain raw material and history. A chapter boundary = an anchor event; `state.json` stores chapter starts/ends. The next run either rebuilds the chapters or (after `admin:resetWorld`) a new run with `--sim 2` creates a new folder. If space must be freed physically — archive the export and clean only temporary files, not the DB.

## What about dialogues and reflection

- After a conversation ends every NPC gets an LLM summary (`rememberConversation`) → `memories` type `conversation`; in the chronicle — one summary per conversation.
- Reflection in the code is not "after 500 messages" but when the sum of importance of the NPC's last ≤100 memories since the previous reflection > 500 (≈70–100 memories at importance 5–7). Currently there are 0 reflections.
- A reflection is stored as `reflection` with an embedding and can be pulled into **conversations** through vector search; in the decision prompt `recentObservations` takes only `observation` and `conversation`, so reflection barely affects NPC decisions for now. If influence on behaviour is needed — a separate fix.

## Later (not now)

A narrator: a prompt with a style/format receives the chronicle chapters (or their compression) and writes a story; a local model or a separate profile could be used. For now — only collecting the chronicle.
