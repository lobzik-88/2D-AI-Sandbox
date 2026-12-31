# 2D AI Sandbox

**English** | [Русский](docs/ru/README.md)

A small 2D sandbox inhabited by LLM characters: each has a personality, memory and daily business — inventory, vegetable garden, fishing, crafting, needs and housing. A human enters the world and lives alongside them.

**Vision:** "either 2D Minecraft or a cartoon RimWorld" — a compact world (Darwinia-scale, not an endless Minecraft), a 2D browser client (PixiJS), no heavy rendering. The characters' brains are local/external LLMs (in the future — different models for different NPCs).

The project grew out of a spike on a fork of [AI Town](https://github.com/a16z-infra/ai-town) (MIT, Convex + PixiJS).

## Principles

- **A world for agents (the two-entry rule).** Every mechanic has two entries — the human UI and an action in the NPC dictionary — both wrappers over the same server core and the same validator. The NPC perception snapshot gets current affordances (what I can do right now and with what), filtered by radius/zone, rather than a catalog. A mechanic without an NPC action and affordances is "not for agents". This is the stage acceptance criterion: [docs/AI-PLAYABILITY.md](docs/AI-PLAYABILITY.md).
- **Mechanics one at a time** — each is self-contained and does not break the game if left unfinished.

## Terminology

- **meat user** — a human participant signed in to the world; can only play.
- **meat admin** — the first user to sign in (the first account with a login); gets the admin rights: wipe the world, export content and results, choose the world language.
- **AI player** — an LLM character (NPC) living in the world.

## Status

Working prototype **v1.1b** (release 29.12.2026; per-character LLM profiles and parallel decisions, mill repair, wipe v2, experiment overshoot, eat stick, construction tools credit, board/conversation/trade fixes): a world of **6 NPCs + a human player**, Russian and English localization (the language is a property of the world, `world.locale`; new worlds start in English), a local LLM behind an OpenAI-compatible proxy. Working:

- inventory v2, 12 zones, NPC perception and planning, two shops — the shop and the tavern, item catalog v3, crafting v2 (tools, sharpened stick, flour, pies; stations — campfire and home kitchen);
- **private house plots** (7 plots 700–1000, houses 850/1500/2100, construction 10 min with a full storage, 10% tax on gold to the treasury, house zone with `kitchen`/`garden`/`bed`/`chest` features, home kitchen ×0.7, 2 private garden beds and a private apple tree, crop theft with a visible activity);
- **town treasury** (10% of shop purchases + taxes), an "About the town" section in the town hall, town news and resident votes;
- **town development cycle**: a vote on the city name (8 options, 1.5 h timer, a tie goes to a 2nd round) → votes on mechanics (2–3 options, 1.5 h, 2nd round, the winner is implemented automatically, the last remaining option needs no vote) → a news item → the next vote;
- **bulletin boards** (4 of them: 2 basic and 2 built by public construction; one shared notes channel `world.notes`, 12 active notes, ≤50 words and a word ≤75 chars, 24 h TTL; any resident can read/write/remove a note; NPC actions `post_note`/`read_note`/`remove_note`);
- **windmill and milling** (restored by public construction for 2500; every player has their own cell for up to 20 flour; 2 seeds → 1 flour in 5 s; both humans and NPCs can load seeds and take/steal flour);
- **public construction projects** (town hall 5000, boards 500 each, windmill 2500: the treasury pays what it can, the rest is a public collection of sticks/stones/gold, a public log of contributions);
- **meat admin and clean start** (⚙ menu in the top bar: world language, two-step world wipe (accounts survive — only character progress is reset; the meat admin stays signed in and the setup screen asks only for the new world language; old tables are cleaned in batches below the 4096-read limit), Markdown exports of the chronicle and run report; first-run SetupWizard asks for world language, world name, login and PIN (after a wipe the existing admin only picks the language and creates the world); the first signed-in account becomes the meat admin, `requireMeatAdmin` guards wipe/exports/language); optional **decision thinking** for NPCs (`LLM_DECISION_THINKING=1`, per-call `enable_thinking`, reasoning budget 1024, `LLM_DECISION_MAX_TOKENS` 400 → 2048);
- **LLM routing** (optional per-character chat profiles via `LLM_AGENT_PROFILES`: character id or name → provider/url/model/`apiKeyEnv`; used for NPC decisions and conversation replies, memory/embeddings stay shared; unknown character falls back to the shared chat) and `MAX_PARALLEL_DECISIONS` (default 1; raise to 4–6 for a cloud model or a local multi-slot server);
- **character registration** ("Create character" button: name, login, 4-digit PIN; unique name and login; the profile and `p:id` stay with the account), login accounts, a pause does not tick timers, soft auto-pause when the LLM fails, hunger retuned (tick 12 min, food ×2), fishing-spot cooldown (2 fish in a row → 10 min).

Tests: **84 suites / 1849 tests**. World structure (map, zones, shops, water, quarry, houses, mechanics) — [docs/WORLD.md](docs/WORLD.md). Plans — [docs/ROADMAP.md](docs/ROADMAP.md).

## What is already there

- **World and NPCs:** a 64×48 tile map (camera window 45×32), **12 zones** (vegetable garden, pond, river ×2, 5 fishing spots, quarry, shop, tavern; coordinates and rules — [docs/WORLD.md](docs/WORLD.md)); **6 NPCs** (Amelie, Uwe, Scarlett, M. Cooper, Father Kell, Jerry Boyle) with profiles (personality, plan), memory (conversation summaries, reflections, relationships, gifts) and conversations in the world language; the LLM is one local model for everyone behind an nginx proxy (`llm-proxy.conf`).
- **NPC perception:** a snapshot of what is visible (radius 12): agents, items, garden beds, gathering nodes, apple trees, construction sites, lands, boards, the windmill, news, voting → action dictionary (move/wait/activity, record_thought, pick_up/drop/equip, gather_node/fish/collect_water, plant_seed/water_plot/harvest_plot/steal_crop, pick_apple/steal_apple, craft/experiment, shop, trade_*/talk, post_note/read_note/remove_note, mill_load/mill_take/mill_steal, build_deposit/buy_land/build_house, vote, eat) → a plan via the LLM → execution in the world tick; observations go to memory; status thoughts in the world language without internal ids. Prompts follow the world language (Russian or English); NPC and player names in the snapshot are human names, the technical id appears only in action fields.
- **Human player:** sign in with login and PIN or register via "Create character" (browser token — `src/playerToken.ts`), rename, walking, chat, inviting an NPC to a conversation, a task queue (go → pick up/trade), construction/windmill/board/voting panels. UI timers are synced with server time (the client clock may lag).
- **Inventory v2:** 6×6 cells, 6 equipment slots (head, body, legs, hands, two hands), gold; a starter kit on joining (clothes, stick, rope, seeds, food, 10 gems) and 120 gold; a Diablo-2-style panel; pick up/drop at distance ≤1.5; a coin (`coin`) is only a ground pile (up to 100), picked up into the `gold` purse.
- **Item catalog v3** (`convex/aiTown/itemTypes.ts`, 32 entries): Russian and English names, `stackLimit`, `value`, `grade` on tools, `equipSlot`, the `under_crafting` placeholder (a crafting capsule with parameters). A handy stone knife in hand cuts 3 sticks at once (normally 2).
- **Shops — the shop and the tavern:** two `ShopDef`s in `SHOP_DEFS` (`world.shops` with stocks, `shop`/`tavern` zones and `obj:shop`/`obj:tavern` objects); a 2×2 showcase of cards (name, emoji + price, `− [N] +`, a line "in the shop … I have"), atomic exchange in one go (`exchangeItems`, buying at value +10% / selling at value; all prices ×10). The shop sells sticks/stones/ropes/seeds, buys the same plus tools, clothes, gems and crafting blanks; the tavern sells and buys food (pies, apples, flour, fish, bread), buys gems, tools, blanks. Clicking a building (a native canvas listener + the shop's `hitRect`) opens the right shop window; "Trade" leads to its entrance.
- **Crafting:** 17 recipes (13 "full gathering" + 4 "upgrade"): fishing rod/hoe/hammer/stone knife of grades 1–2, sharpened stick, flour (`wheat_seeds` 3 + hammer in hand, 10 s), `apple_pie`, `fish_pie`, rope (`flax` 2 → `rope`, no campfire); stations — the campfire (45,11) and your own home kitchen (×0.7 of the campfire). A crafting capsule `under_crafting` sits in an inventory cell with the recipe, materials and saved progress; the crafter is busy while working; anyone holding the capsule can continue. Recipes are knowledge (`knownRecipes`), new ones are unlocked by experimenting (`experiment`).
- **Town hall (52–54×17–18):** once built — "About the town", the treasury, town news, buying plots, votes (question, options, timer; both the human and NPCs can vote, `vote`). The town hall is built by the whole community: contributions of sticks/stones/gold, a public log, progress advances on its own while the storage fills up.
- **Mechanic cycle (`mechanicCycle`):** `lands` / `boards` / `mill`; the city-name vote starts by itself after the town hall, then votes on mechanics; the winner is unlocked and implemented, the others stay queued; with one mechanic left it opens automatically. Triggers for the next stage: windmill — 40 flour, boards — 15 minutes after both boards are finished, lands — 3 finished houses. State and events live in `world.mechanicCycle`, news in `world.news`.
- **Bulletin boards:** `board:0` (12,12) and `board:1` (43,13) — always; `board:2` (10,35) and `board:3` (52,38) appear after the public construction projects `social_board_west`/`social_board_south` (500 per board). All boards share one notes channel `world.notes` (a note is not tied to a particular board): ≤12 active, ≤50 words, a word ≤75 chars, 24 h lifetime; author and time are visible; any resident can remove a note; once built, the construction site stops being a site and works as a board (`BoardPanel`).
- **Windmill and milling:** restored by the public construction project `social_mill` (2–7×28–33, 2500, construction props at the foot (5,34)/(5,35), after completion the windmill animation resumes). Every player has their own cell in `world.mill.cells[playerId]` (up to 20 flour): load N wheat seeds (`mill_load`) → milling 2 seeds → 1 flour every 5 s (×2 faster than hand milling) → take your flour (`mill_take`) or steal someone else's (`mill_steal`, the activity "Stealing flour from <name>" is visible to neighbours). NPCs come to the windmill on their own; the snapshot and prompt contain `mill.myCell`, `otherCells`, flags `canLoad/canTake/canSteal`.
- **Homeowner:** a zone of a finished private house with features (`land.house.features`: `kitchen`/`garden`/`bed`/`chest`; by default `kitchen`+`garden`); the home kitchen lets the owner run campfire recipes inside the house zone faster (×0.7); once the house is finished 2 private garden beds (`ownerId`/`landId`) and a private apple tree appear, only the owner can plant/water/harvest, and a stranger at a ripe bed gets the action "steal the harvest of <name>" (`steal_crop`, 5 s, the activity "Stealing crops from <name>" is visible to NPCs, event `crop_stolen`, +10 seeds); `bed` and `chest` are reserved for the future. **Apple trees (25.12.2026):** a public apple tree (x20, y28–30; sprite `tree_round.png`, 3 apples, +1/60 min) and private apple trees at houses (2 apples, +1/180 min); picking `pick_apple` (4 s), stealing from someone else's private tree `steal_apple` (5 s, activity "Stealing an apple from <name>", event `apple_stolen`); the apple tree is drawn above characters and is passable like a garden bed. Details — [docs/WORLD.md](docs/WORLD.md).
- **Water and fishing:** water is the river and the pond (209 tiles); zones `water` (only collect water) and 5 `fishing` zones (1 water tile by the bank: fishing + water). You can fish from the bank within 2 tiles of a spot; catch chance — bare hands 25%, stick 35%, sharpened stick 50%, fishing rod 1 — 75%, fishing rod 2 — 85%; a rod speeds fishing up (−10% time). **Fishing-spot cooldown:** 2 fish caught in a row → the spot "goes away" for 10 minutes (shared by everyone, error "The fish have left this spot…", in the snapshot `fishingOnCooldown`/`fishingReadyInSec`); a pause of more than 3 minutes between catches resets the streak. Collect water standing right next to the water (5 s). Every spot has a ripple animation `fish_ripple`.
- **Quarry:** the `mine` zone (kind `mining`, 0..4×37..41) by the boulder (1..2, 37..38); stone is mined only there (rock nodes (1,39)/(2,39), stick or hammer, 25 s). A hammer yields 2 stones; on completion there are independent rolls: `hammer_1` gem 5% / third stone 25%, `hammer_2` gem 10% / third stone 50%. Stone cooldown 30 s (bushes/trees — 180 s); a gem with a full inventory drops to the ground. Bushes/trees give 2 sticks (knife 2 — 3), a stick or knife speeds gathering up (×0.85), a hammer slows it down (×1.10).
- **Map and buildings:** a tavern instead of the tent (x42.9–48.1, y5.25–10, blockers x43–47×y7–9), weapon_shop, the windmill (2–7×28–33, restored and working), the town hall (52–54×17–18, bell tower), bulletin boards; buildings are on layer 3 (they cover characters), clicking buildings and the hand cursor are native `hitRect` listeners. Editing the map without wiping the world: `data/gentle.js`/`data/zones.ts` → `convex dev --once` → `testing:stop` → `admin:refreshMap` (and `admin:refreshShops`/`admin:refreshMineNodes` if needed) → `testing:resume` → F5 (details — docs/WORLD.md).
- **Simulation chronicle:** `scripts/chronicle.py` builds markdown chapters from events/memory without an LLM (thoughts, actions, system milestones, conversation summaries) — see [docs/CHRONICLE.md](docs/CHRONICLE.md).
- **Spike fixes:** working over LAN without secure context (`src/uuid.ts`), a 15-min idle timeout refreshing `lastInput`, `admin.resetWorld`, Russian prompts/profiles/UI, UI timer sync with server time.
- **Tooling:** Convex backend in Docker (self-hosted), Vite frontend, engine tests (jest, **84 suites / 1849 tests**), admin helpers for the map/world (`admin:refreshMap`, `admin:refreshShops`, `admin:refreshMineNodes`, `admin:setVoteEndsAt`, `admin:startCityNameVote`, `admin:setBoardsBuiltAt`), `testing:stop`/`testing:resume` for edits while paused.

## Known limitations (v1.1b)

- **Motivation through need works — but not equally on every model.** Since v1.0b public construction requires items (town hall — 3 hammers, boards — 1 stone knife, windmill — 5 ropes; the shop stocks 3 ropes), and the signs and the town-hall board have hooks in their texts ("after the town hall is built…"). Result on 27.12.2026 over equal 2.29 h: **DeepSeek (`deepseek-chat`)** — `hammer_1` on the 7th minute, 5 crafts, town hall 36.9%; **GLM-4.5-Flash** — 3 discoveries (`stone_knife_1` ×2, `hammer_1`), 21 crafts, town hall 22.4%; **Qwen3.6-35B-A3B** — 0 discoveries in the daytime run (the same Qwen in the morning: 2 `hammer_1` discoveries on the 81st minute, town hall 28.0%). Without need NPCs still do not explore; not every model gets as far as experimenting. Full tables are in the v1.01b release notes and `docs/ROADMAP.md`.
- **`setup.sh` does not install dependencies** (Node ≥ 22, Docker + compose, git, curl, python3) — it only checks them; the list and example commands are in "Installing on a clean machine".
- **Hunger v1** (stage 8 is frozen): no stamina, health or rest.
- **Visual and usability rough edges remain** — v1.1b is a gameplay release; UI polish is stage 11. Conversation context also includes the last two board notes: heavy note spam can dominate NPC dialogue (in the backlog).
- **LLM providers:** when the model is unavailable (quota, timeout) the world is put on automatic pause (`LLM unavailable — …`) — normal behaviour, not a breakage.
- Real time and UI polish are stage 11, still ahead.

## Quick start (local)

You need Node >= 22 (required by `convex` 1.51) and Docker with compose.

1. `docker compose up -d backend dashboard llm-proxy` — Convex (:3210/:3211), dashboard (:6791), LLM proxy (:8099; adjust `llm-proxy.conf` to your llama.cpp ports).
2. Admin key: `docker compose exec backend ./generate_admin_key.sh`; create `.env.local`:
   ```
   CONVEX_SELF_HOSTED_URL=http://127.0.0.1:3210
   CONVEX_SELF_HOSTED_ADMIN_KEY="<admin-key>"
   VITE_CONVEX_URL=http://localhost:3210
   ```
   (if you play from another computer — put the LAN IP in `VITE_CONVEX_URL`: the browser reads it.)
3. `npm ci`
4. `npx convex dev --once` — deploy functions; then `npx convex run init` — create the world.
5. LLM (OpenAI-compatible chat + embeddings, e.g. llama.cpp):
   ```
   npx convex env set LLM_API_URL http://host.docker.internal:8099
   npx convex env set LLM_MODEL <model>
   npx convex env set LLM_EMBEDDING_MODEL <embedding model>
   npx convex env set LLM_DISABLE_THINKING 1   # for reasoning models (Gemma 4 etc.)
   ```
   Chat and embeddings can be split between different providers (for example DeepSeek for chat and
   local bge-m3 for memory) — see [docs/LLM-PROVIDERS.md](docs/LLM-PROVIDERS.md);
   without the new variables the old behaviour is kept.
6. Frontend: `npm run dev:frontend` → http://localhost:5173/ai-town/. Press "Join" → "Create character" (name, login, 4-digit PIN) — and you are in the world.

`gpu-window.sh` is a wrapper for one particular server (llama.cpp inside a GPU queue window), it is not needed for a local run.

## Installing on a clean machine (setup.sh)

### What you need before running (dependencies)

`setup.sh` does **not** install dependencies itself — at stage 1 it checks them and stops with a hint about what is missing. Prepare the machine in advance:

| Dependency | What you need | What for |
|---|---|---|
| OS | Linux (tested: Ubuntu 22.04.5 LTS) or WSL2 (Docker Desktop must be running) | base |
| git | any version | cloning the repository |
| Node.js (+ npm, npx) | **≥ 22** (`convex` 1.51 requires at least that) | `npm ci`, `convex`, Vite |
| Docker Engine + `docker compose` plugin | v2 (`docker compose version`) | Convex backend, dashboard, llm-proxy |
| curl, python3 | any | checks in the install script |
| Free disk space | ≥ 5 GB | Docker images and `node_modules` |
| Ports | free: **3210** (Convex), **3211** (site-proxy), **6791** (dashboard), **5173** (Vite), **8099** (llm-proxy) | game services |

Run as a regular user (not root) and from their `docker` group (`newgrp docker` or re-login).

Example of preparing a clean Ubuntu 22.04/24.04:

```bash
sudo apt-get update && sudo apt-get install -y git curl python3 ca-certificates
# Node.js 22 (NodeSource)
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
# Docker Engine + compose plugin
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"   # then log in again
```

```bash
git clone https://github.com/lobzik-88/2D-AI-Sandbox.git
cd 2D-AI-Sandbox
bash setup.sh
```

The script goes through 9 stages: preflight (OS, rights, commands, ports, disk space), getting the code, `docker compose up -d backend dashboard llm-proxy` + admin key + `.env.local` (localhost or LAN-IP), `npm ci` and `npx convex dev --once`, `init` of the world (only if there is no world yet), choosing an LLM provider (a local server through `llm-proxy` :8099, DeepSeek chat + local or your own embeddings, `custom`) with a chat+embeddings check via `npx convex env set`, starting the frontend (Vite in the background), a smoke check and the final summary. Running it again is safe and does not touch an existing world. Tested on a clean Ubuntu 22.04.5 LTS VM (8 GB / 4 vCPU, 25.12.2026): a from-scratch install and a re-run both exit 0; the installer's self-check does not replace a playtest of the mechanics before the v1.0b release. After that run the installer was fixed (commit `2f2796e`: world recount after `init`, `frontend.log`/`.pid` in `.gitignore`, a safe `--yes` when resetting the world); the changes were checked with `bash -n`, `shellcheck` and `--dry-run`, a second clean run was not made (owner's decision, 27.12.2026).

Useful flags: `--dry-run` (only show the commands), `--yes` (no questions), `--dir <path>`, `--llm local|deepseek|deepseek-cloud-emb|custom|skip`, `--lang ru|en` (installer language, Russian by default; `en` switches the whole installer to English). Help: `bash setup.sh --help`.

## Layout

- `convex/` — Convex backend: the world engine (`aiTown/`: inventory, items, shop, crafting, perception, NPC plans, construction, votes, windmill, boards), agents and memory (`agent/`), accounts (`accounts.ts`), admin helpers (`admin.ts`).
- `src/` — React + PixiJS frontend.
- `data/` — map, characters, zones, assets.
- `scripts/chronicle.py` — building the simulation chronicle.
- `docs/ROADMAP.md` — the roadmap.
- `docs/WORLD.md` — world reference: map and coordinates, zones, water and fishing, shops, quarry, houses, windmill, boards, mechanics, editing the map without wiping.
- `docs/CHRONICLE.md` — simulation chronicle (thoughts, actions, milestones).
- `docs/AI-PLAYABILITY.md` — the AI playability rule (the two-entry rule).
- `docs/RESEARCH-LOGGING.md` — the event log and export for analysing simulations.
- `docs/LLM-PROVIDERS.md` — setting up chat/embeddings providers (local and cloud).
- `docs/MAP-EDITOR.md` — the map editor.
- `docs/ru/` — Russian originals of the documentation (README, NOTICE, WORLD, ROADMAP and the rest).
- `ARCHITECTURE.md` — the AI Town architecture description (upstream); the full upstream README is `docs/UPSTREAM-README.md`.

## License

Dual licensing (the boundary is per file, details in [NOTICE.md](NOTICE.md)):

- **AI Town code and materials** (upstream files, including modified derivatives) — **MIT**,
  `Copyright (c) 2023 a16z-infra`, see [LICENSE](LICENSE). List: [licenses/upstream-mit-files.txt](licenses/upstream-mit-files.txt).
- **Original 2D AI Sandbox work** — **PolyForm Noncommercial 1.0.0**,
  `Copyright (c) 2026 Mashkov G.O. (mashkov.g.o@gmail.com)`, see [LICENSE-NONCOMMERCIAL](LICENSE-NONCOMMERCIAL).
  List: [licenses/polyform-files.txt](licenses/polyform-files.txt).

Free for personal use, entertainment, hobby, research, study and non-commercial
projects — keeping the notices (`Required Notice`); forks and changes for these purposes are allowed.
**Commercial use is only by written permission** of the rightsholder
([GitHub Issues](https://github.com/lobzik-88/2D-AI-Sandbox/issues), [mashkov.g.o@gmail.com](mailto:mashkov.g.o@gmail.com) or [@lobzik-88](https://github.com/lobzik-88)).
