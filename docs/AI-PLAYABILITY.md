# AI playability: the two-entry rule

**English** | [Русский](ru/AI-PLAYABILITY.md)

**Adopted 19.12.2026** (the owner + an outside observer's review). This is a stage acceptance rule, not a declaration.

**The rule.** Every mechanic has **two entries** — the human UI and an action in the NPC dictionary — and both end in the same server core. The perception snapshot gives the agent what it needs for a decision (**affordances** — what I can do right now and with what), not a data dump. A mechanic without an NPC action and affordances in the snapshot is considered "not for agents" and does not go into a stage.

Most of the time the world will be inhabited by NPCs (LLM agents). A beautiful mechanic an agent cannot play is decoration. "An action without affordances is a dead action": the LLM will not go crafting if it does not see "what I can make and from what".

## 1. Two entries — one server core and one validator

`humanCraft` and the `craft` action are wrappers over the same operation, not parallel implementations. Symmetry of entries must end in a common pipe: otherwise in a month the human path can do a little more, the agent path a little less, and nobody will notice the divergence. There is one validator: the same checks for the human, the NPC and the tests.

## 2. The snapshot gets current affordances, not a catalog

Not "12 recipes and the shop price list", but: "pie is available: apples are here, dough is here; hammer — no iron; shop nearby: bread 2×". An affordance = what I can do **now** and **from what**. The data is filtered by the same radius/zone as everything else (principle 4: radius + landmarks, not the whole world) — otherwise the snapshot swells into a DB dump and the principle dies under a price table.

## 3. Behavioural criterion (for the future)

The structural criterion ("the action exists, the data exists") should one day be complemented by a behavioural one: "the agent chose this action at least once on its own, without a hint". A mechanic agents do not play is "not for agents" de facto, even if it formally passed the gate.

## Mechanic (stage) acceptance checklist

- [ ] An action in the NPC dictionary + a validator over the snapshot (ids/coordinates/indices — from the snapshot only).
- [ ] Data for the decision in the snapshot: affordances, filtered by radius/zone (not a catalog).
- [ ] The human UI and the NPC action call the same server operation; the validator is shared.
- [ ] Tests: the same rejection/result for both entries (shared core).
- [ ] (later) behavioural check: the agent chose the action on its own, without a hint.

## How the rule maps onto the mechanics (as of 19.12.2026)

| Mechanic | Human entry | NPC action | Affordances in the snapshot | Status |
|---|---|---|---|---|
| Crafting (capsule, `pendingCraft`) | "Craft" panel → `humanCraft` | `craft {recipeId}` | "what I know: recipe, ingredients present/absent" (knownRecipes) | engine in progress; NPC entry and affordances — separate cards |
| Experiment (recipes as knowledge) | "Experiment" panel → `humanExperiment` | `experiment {materials}` | "can try: …" | stage 6 |
| Shop | 2×2 showcase → `humanExchange` | `trade` | "shop nearby: bread 2×, have 3" (radius/zone) | NPC entry — later |
| P2P trade | `TradeWindow` → `humanTrade*` | `trade_open/offer/confirm/cancel` | `myTrades` | queued das-71..76 |
| Gathering / hunger | actions in the world | `harvest` / `plant` / `fish` / `eat` | "garden bed nearby: can plant (seeds are here)" | stage 6 / 8 |
| Activities | — | `activity {index}` | list of active ACTIVITIES | queued das-70 |

## Audit after the DeepSeek run (21.12.2026)

The owner: "Close the holes (cut the cards)! And the AI-PLAYABILITY rule — to the corner".

The run 17:32–18:51 UTC (5 NPCs + a human, `deepseek-flash`) showed that the model plays (98.7% valid
decisions, median 0.8 s), and the holes are in the perception snapshot:

| Hole (violation) | What was done | Card |
|---|---|---|
| The shop shows only sales (`shops[].items`), while buying and prices are not visible → 0 attempts to sell sticks | `shops[].buys[]` — only items the agent actually has that the shop buys: `sellPrice`, `youHave`, `canSell`; the prompt refers to `buys` | das-121, das-122 |
| `stick` already had coefficients (fishing 35%, gathering ×0.85, planting ×0.95, stone), but no `equipSlot` — the coefficients were dead | `stick` got `equipSlot: 'rightHand'` (it is a material-tool, like the sharpened stick); stone was NOT made a tool | das-123 |
| `inventoryInfo` did not show `equipSlot`, and the `equip` validator let any item through → 5 rejections `Cannot equip this item` | `inventoryInfo.equipSlot` + the validator rejects non-equippable items with a clear reason | das-124, das-125 |
| The text of all 8 signposts (`plot_sign_p1..p7`, `plot_sign_mill`) was visible from any distance | signpost metadata — always (public map), `description` — only at `distance ≤ visionRadius`; the prompt forbids inventing the text of an invisible sign | das-126, das-127 |
| The `experiment` validator checked each line separately: `stone×1 + stone×1` passed with a single stone and failed at execution | the validator sums quantities by `itemType` | das-128 |

Check: `npx tsc --noEmit -p .`; 56 suites / 1142 tests green; `npm run build` green.

**Left to the owner's decision:** the NPC starting capital (2 gems or 20–30 gold) — not included in
cards until the form/amount is chosen. **22.12.2026 (the owner's word):** stone is not an equippable
item; `stone.equipSlot`, added in das-112, was removed, `equip stone` as "hammer 0" was not introduced.
Flour (`flour`): 3 wheat seeds — ingredients, **a hammer (`hammer_1`/`hammer_2`) in hand** — a
tool (not consumed), no station, 10 s; stone does not take part in flour crafting.
**The `campfire` station — for experiment too:** `planExperiment(items, inv, equipment, position)`
checks `stationBlockingError`; away from the campfire `experiment`/`humanExperiment` return
"It seems a pie could come out of this, but it has to be made at the campfire (45,11)" (AI — activity 💡 +
`experiment_hint`, the human — `ConvexError`), no products/capsule/recipe are created; a repeated
experiment with an existing blank → "There is already a blank of this item — continue crafting".
The campfire was added to `perception.landmarks` (`id:'campfire'`, `kind:'campfire'`, `center`, description) —
the AI sees that this is the pie station and where it is (45,11); the prompt was updated.
**Construction and contributions (22.12.2026):** `build_deposit` is available to the AI and the human through the shared core
`construction.ts`; a contribution is accepted from the tiles around the construction site (south/west/east); partial acceptance
with a refund ("10 accepted, 2 returned") — the AI sees the message in its activity, the human — in the panel;
only the owner contributes to a private construction site (the check is in the core and in the input); boards — 5 active
tiles (left/right/three below); the static board at a construction site is read-only.


## Construction snapshot: a contribution is not a levy (24.12.2026)

A live incident: the NPC sheriff Jerry Boyle saw in the snapshot `contributions` (Grisha — `gold: 1000`, rank 1), `storage: {0,0,0}` and the old field `need: {sticks:118, stones:118, gold:3860}` and decided that "Grisha is a greedy pig… gobbles up all the gold". In fact Grisha's 1000 gold = 88% of the accepted value (1140) and ~20% of the town hall's progress (1000 gold = 360 000 ms out of 1 800 000); a contribution is a gift to the town, not a levy. Another NPC read the same data correctly: "Grisha leads in contributions. More stone is needed…".

**Rule for construction affordances:**
- Do not give the agent a field with a double meaning (`need.gold` = the remaining cost, not a debt in gold). The snapshot has separate `spent`, `acceptedValue`, `spentValue`, `remainingValue`, `canStillContribute {sticks, stones}`.
- `storage` is only the remainder in storage; `accepted` is everything ever contributed, including what has already been spent on `progressPct`. The prompt must say outright: `storage=0 with progress>0` is normal, contributions have turned into progress.
- `contributions` — who **gave** how much to the construction site; `rank: 1` is the largest donor, not a suspect. In the prompt: a large contribution is a donor, not grounds for accusation.
- Check — the test case "Grisha 1000 gold" in `constructionActions.test.ts`: `spent.gold=1000`, `spentValue=1000`, `remainingValue=4000`, `progressPct=20`, and the prompt contains the new rules.

Documents: `docs/WORLD.md` → "Clarity of construction contributions (24.12.2026)"; GitHub issue [#1](https://github.com/lobzik-88/2D-AI-Sandbox/issues/1); commits `e8a5581`, `c9ccf6b`.


## Gift → an explicit message to the receiver (24.12.2026)

After a `kind: 'gift'` completes (in `itemInputs.confirmTrade`, when the gift is actually settled and removed from `world.trades`), for a receiver who is an **NPC** the operation `agentRememberGift` is planned: `rememberObservation(kind: 'gift')` with a text like `🎁 Grisha gave you Bread×1, 5 gold.`. This is not a journal and not a UI notification, but a message into the character's memory: `agentRememberGift` lands in `memories` of the next decision prompt, importance priority 4 (above ordinary thoughts 3), gifts are not deduplicated, and the prompt rule says: "🎁 <name> gave you ..." is a real gift, you may react in character, but it is not a debt and not grounds for accusations. A human receiver has no record yet (inventory only); for NPCs the message is now guaranteed after the gift settles. Test: `giftReceiverConfirm.test.ts` — "gift settles and sends receiver NPC an explicit LLM memory message…"; `memoryDedupe.test.ts` — "gift observations are never deduped".


## Fishing: spot cooldown (24.12.2026)

A spot is a shared resource: two fish caught in a streak (reset if the pause between catches is >3 min) → a 10-minute cooldown; attempts do not count; an in-flight third fish is not issued. In the snapshot `landmarks[kind=fishing]` has `fishingOnCooldown`/`fishingReadyInSec`; the agent sees the cooldown and should not choose `fish` at this spot; the start error — "The fish have left this spot — too much fishing here lately. Come back in N min.". Details — `docs/WORLD.md` → "Fishing-spot cooldown".

## The behavioural criterion worked: 27.12.2026 (v1.01b)

The owner: "Need gives birth to motivation". Public construction projects got item requirements
(town hall — 3 hammers, boards — a stone knife, windmill — 5 ropes), hooks were added to the signs in the world,
and `experiment` stopped being "poisoned" by a lack of materials (`failedExperiments` records only `no_recipe`).

Result over equal 2.29 h (details and tables — the v1.01b release notes):
- DeepSeek (`deepseek-chat`): `experiment` 1 → 1 (`hammer_1`, 7th minute), craft 5, town hall 36.9%;
- GLM-4.5-Flash: `experiment` 4 → 3 (`stone_knife_1` ×2, `hammer_1`), craft 21, town hall 22.4%;
- Qwen3.6-35B-A3B: in the daytime run 0 attempts (in the morning — 2 → 2 `hammer_1`, town hall 28%).

The NPCs went through the first link of the chain "need → `experiment` → recipe → `craft` → contribution to construction" on their own,
without a hint in the prompt. This closes the checklist item "(later) behavioural check".

## Horizontal transfer and a prompt slot (27.12.2026)

- When a craft completes (both after `experiment` and after an ordinary `craft`), neighbours within 12 tiles
  who do not know the recipe yet get an observation "🎉 <name> put together … — got …" (`notifyCraftObservation`).
- Such a fresh observation (≤ 2 h) gets a slot in the prompt (`pickPromptMemories`), and `recentObservations`
  looks 60 records deeper — otherwise the observation was pushed out by thoughts. Neighbours' `knownRecipes` does not grow:
  a recipe is unlocked only by one's own `experiment`.
