# 2D AI Sandbox world — map, zones, shops, water and the quarry

**English** | [Русский](ru/WORLD.md)

A reference for the current state of the live world (updated 27.12.2026; changes by date are in the sections below). All coordinates are **0-based tiles**:
the top-left tile of the map = `(0,0)`, axes: `x` to the right, `y` down; the map is **64×48** tiles of 32 px each.
Zone ranges are inclusive: `bounds {x, y, width, height}` covers `x..x+width × y..y+height`
(`width=height=0` → exactly one tile). `findZoneAt` rounds fractional player coordinates down (`floor`).

## Zones (`data/zones.ts`, 12 in total)

The order in the `ZONES` array matters: `findZoneAt` returns the first matching zone, so the fishing spots
are listed before the water zones, and `garden` before `river` (their bboxes overlap at x20..21, y28..30).

| id | Name | kind | Bounds (tiles) |
|---|---|---|---|
| fishing_1 | Fishing spot — upper reach | fishing | 22 × 6 (one tile) |
| fishing_2 | Fishing spot — quiet pool | fishing | 28 × 18 |
| fishing_3 | Fishing spot — pond inlet | fishing | 28 × 31 |
| fishing_4 | Fishing spot — north pond shore | fishing | 32 × 35 |
| fishing_5 | Fishing spot — east pond shore | fishing | 36 × 35 |
| garden | Vegetable garden | garden | 12..21 × 28..36 |
| pond | Pond | water | 27..38 × 31..39 |
| river | River (upper) | water | 20..37 × 0..27 |
| river_lower | River (lower) | water | 24..32 × 28..30 |
| mine | Quarry | mining | 0..4 × 37..41 |
| shop | Shop | shop | 8..14 × 4..11 |
| tavern | Tavern | shop | 42..48 × 10..12 |

On 20.12.2026 the zones `home` (House), `kitchen` (Kitchen) and `workshop` (Workshop) were removed as no longer relevant: household affairs
moved to homesteads (every bought house has its own `house.ts` zone with `kitchen`/`garden`/… features; the home kitchen
gives campfire recipes faster ×0.7, and the workshop is a place bought
from the treasury for crafting g3+ (see `docs/ROADMAP.md`, "Owner's plans"). The values `craft`/`home` in `ZoneKind` are kept for the future.

Rules (checked by `convex/aiTown/zones.test.ts`): all zones are within the map; ids are unique;
only a fishing spot may overlap a water zone (the spot is nested in water); ordinary zones do not
overlap; non-water/non-fishing zones: the centre is walkable, blockers ≤25%; water zones: ≥1 water tile and
≥10% walkable tiles; every spot is a water tile with a walkable bank nearby (≤2 tiles).

## Water and fishing

- Water tiles are `bgtiles[0]` with an id from `WATER_TILE_IDS` (`convex/aiTown/worldMap.ts`):
  `319, 361, 362, 363, 406, 407, 408, 451, 452, 453, 499, 544, 589, 634`. All the water is one connected
  body: the river flows from the north (x20..37, y0..30) into the pond (x27..38, y31..39).
- `WorldMap.isWaterAt(tileX, tileY)`, `WorldMap.isWaterNear(x, y)` (a neighbour in 8 directions, the centre ≤1.6
  tiles from the player's position), `WorldMap.isNearZoneKind(kind, x, y, margin)` — a Chebyshev square around the zones.
- **`collect_water`** (21.12.2026): it is enough to stand right next to the water (`isWaterNear(pos)`); the requirement of the `water|fishing` zone was removed — edge tiles are often outside the bounds of water zones. The same check is in the "🤝 Interact: collect water" button (Game.tsx).
  Water is collected in 5 s and gives 1 `water`. In river bboxes you cannot collect water while standing on land far from the riverbed.
- **`fish`**: only if the player is within **2 tiles** of the spot tile (`zone.kind==='fishing'` or
  `isNearZoneKind('fishing', x, y, 2)`). You cannot stand on the water — the fisher is on the bank; at 4 of the 5 spots
  the nearest walkable bank is within 2 tiles. Time 25 s; catch chance depends only on the tool in hand:
  stick 35%, sharpened stick 50%, fishing rod g1 75%, fishing rod g2 85%, hammer 20%, empty/other 25%.
  The spot has no cooldown.
- **Ripple animation** (`fish_ripple`): one 32×32 `AnimatedSprite` per spot (5 pcs, `layer: 2`), in
  `data/gentle.js → animatedsprites` with `x = tile.x*32, y = tile.y*32`, sheet `fish_ripple.json`,
  animation `ripple`. The sheet `public/assets/spritesheets/fish_ripple.png` is 320×32, 10 frames
  `[empty, a0,a1,a2, b0,b1,b2, c0,c1,c2]` (32×32, transparent background; the ripple is 8×8 at native size).
  There is one animation, 45 frames = three cycles of 15 (12 empty + 3 ripples):
  cycle 1 — the ripple in cell (0,0) → px (1,1) from the tile corner; cycle 2 — cell (1,2) → px (12,23);
  cycle 3 — cell (2,1) → px (23,12); the cells are 3×3, the transition by the formula `(x+1, y+2) mod 3`.
  At `animationSpeed = 0.1` a splash occurs every 15 frames (2.5 s), lasts 0.5 s, the full circle is 7.5 s.
  `data/animations/fish_ripple.json`, wired in `src/components/PixiStaticMap.tsx` (`animations`).
  Frame sources: `/archive/assets/pixelart/lazydev-village/critters/fish_ripple_0..2.png` (8×8).

## Shops (`convex/aiTown/shop.ts`, `SHOP_DEFS`)

Two shops; shared code: `ShopDef {id, zoneId, objectId, name, position, hitRect, approach, sells,
initialStock, buys {types, kinds, capsules}}`. Functions: `buyPrice(itemType, shopId='shop:0')`,
`sellPrice(itemType, shopId)`, `canSellToShop`, `capsuleSellPrice(recipeId)`, `shopDef`, `shopByZone`,
`initialShopStock(shopId)`, `stockOf`, `exchangeItems(inv, gold, lines, stock, shopId)`.
**Prices (20.12.2026):** all world prices are ×10 — the catalog `value` is the item's price itself. Shops **sell at the item's price +10%**
(`shopLotPrice(itemType) = round(value × 1.1)`, the field `sells[].buyPrice`), **buy from the player at the item's price** (`sellPrice = value`).
Example: `stick` — price 10, sale to the player 11, purchase 10. Starting gold — 120. The old `SHOP_ASSORTMENT` / `SHOP_INITIAL_STOCK` are gone.

**Town treasury (22.12.2026):** from every **purchase** at a shop 10% of the margin (`buyPrice − value`) goes to `world.council.gold`; a player's sale to a shop does not replenish the treasury. `exchangeItems` returns `tax`, the `exchange` input adds it to the treasury and writes the event `treasury {source:'shop_margin', shopId, playerId, amount, treasuryGold}`. The treasury balance and the city name are visible **only when interacting with the town hall** — in the `ConstructionPanel` panel, the "🏛 About the town" block (after construction completes, a "🏛 About the town · Town hall" button appears on the ring); there is no treasury in the HUD/inventory. The town has no name yet (`world.cityName` is absent; the panel says "the name has not been chosen yet"), it will be chosen by a vote from the owner's options. Money for the sale of town plots (when `world.lands` appear) — 100% to the treasury. Old worlds without `council` get `{gold:0}` on load (`World`), `init` creates the field at once. Spending — later by a vote of residents (a steelworks with iron ore, a public house, a library, a church), not now.

### Shop (`shop:0`, kind-zone `shop`, object `obj:shop`, building weapon_shop)

- Sells: `stick` 11, `stone` 11, `rope` 33, `wheat_seeds` 22, `flax_seeds` 22 (stock 50 each; `flax_seeds` added 25.12.2026).
- Buys: `stick` 10, `rope` 30, `stone` 10, `wheat_seeds` 20, `flax_seeds` 20, `gem` (500) + any items `kind: 'tool'`
  (tools, by value) + `kind: 'gear'` (clothing) + blanks (`under_crafting`, see below).
- Does not sell or buy food.

### Tavern (`shop:1`, kind zone `tavern`, object `obj:tavern`, tavern building)

- Sells (stock 10 each): pies `apple_pie` 66 / `fish_pie` 66 (while these ids are not in the catalog —
  `pie` 66 is sold; after the crafting cards the new ids are picked up automatically), `flour` 55 (when
  it appears in the catalog), `apple` 22, `fish` 44, `bread` 33.
- Buys: the same products by value (`bread` 30, `apple` 20, `fish` 40, `pie` 60, …) + `gem` (500) + tools
  (`kind: 'tool'`) + blanks. Does not buy clothing or base resources.
- Shops do NOT sell tools, clothing, gems and blanks (`buyPrice` → `Нет в продаже`).

### Blanks (crafting capsules, `under_crafting`)

Both shops buy blanks: price = `floor(value of the final tool / 2)` regardless of
progress (`capsuleSellPrice`; `hammer_1` 40, `hammer_2` 80, `fishing_rod_2` 80, `stone_knife_1` 20).
The exchange line `{itemType:'under_crafting', qty:-N}` writes off the first N capsules of the inventory one by one, each with
its own price; the stock records the `under_crafting` counter (it is not sold back). The sum of different capsules
is summed by their prices. A blank cannot be bought. In the UI the “Blank” card shows the sale as “½🪙”.

### Exchange, zones and clicks

- Zones: `shop` (8..14×4..11) and `tavern` (42..48×10..12) — both `kind: 'shop'`. `exchange` picks the
  shop by the player's zone: `shop.zoneId === zone.id` (fallback for old worlds: `shop:0`→`shop`).
  Errors: “You are not in a shop” (not in the zone), “Shop not found”, “Not enough gold”, “Not for sale”,
  “Not sold”, “Not enough goods in the shop”, “Not enough items to sell”, “No room in the
  inventory”.
- Clicking a building — native `pointerdown` on the canvas in `PixiGame` (the old PIXI click layer has been removed):
  `viewport.toWorld(clientX-rect.left, clientY-rect.top)` and a check against `SHOP_DEFS[].hitRect` (world px):
  Shop `{272..400 × 144..320}`, Tavern `{1372..1540 × 168..288}` (the bottom of the tavern is trimmed by one tile, the campfire
  at y=352 is not touched). Over `hitRect` the cursor is `pointer` (pointermove/pointerleave on the canvas).
  The click emits `onShopClick(shopId)` → `Game.tsx` stores `shopId` → `ShopPopup` shows the name,
  assortment, stock and prices of the selected shop; only those types
  that this shop buys get into the showcase from the inventory.
- “Trade” with the shop closed: `world:humanTrade({worldId, token, shopId})` leads to
  `def.approach` (Shop `(10,10)`, Tavern `(45,10)`) and `trade` by `objectId`.
- NPC: `perception.shops[]` with `zoneId` and prices `buyPrice(itemType, shop.id)`; the `shop` validator in
  `agentActions` looks up the shop by `zoneId === self.zoneId`; the prompt lists the assortments.

## Quarry and mining

- Boulder 2×2 `(1..2, 37..38)` (bg 271 + decor `bgtiles[1]` 231/232/276/277, blockers `objmap[0]=367`).
  On the map there is a second identical boulder `(20..21, 23..24)` — it is not part of the zone.
- Zone `mine` (`kind: 'mining'`): `0..4 × 37..41` — 25 tiles, 4 blockers (16%), center `(2,39)` passable.
- Rock nodes (`GATHER_NODES` in `convex/aiTown/forage.ts`): `(1,39)` and `(2,39)` — at the foot of the boulder.
  Other nodes: bushes `(23,30)`, `(24,30)`, `(22,31)`, tree `(22,36)`.
- `gather_node` for stone is allowed only in the `kind: 'mining'` zone (“Stone is mined only in the
  quarry”), distance to the node ≤1.5 tiles, tool in hand — stick or hammer (g1/g2); time
  25 s; gathering yields `stone`: stick 1, `hammer_1`/`hammer_2` — 2 stones guaranteed.
- Bonus rolls on gathering completion (rock + hammer, two independent `Math.random()`):
  `hammer_1`: gem 5% + third stone 25%; `hammer_2`: gem 10% + third stone 50%; stick — no rolls.
  Both bonuses can drop at once. The gem (`value` 500) goes into the inventory; if there is no room — it falls on the
  ground at the feet (`world.items`).
- Node recovery (`nodeRespawnMs`): stone — **30 s** (`ROCK_RESPAWN_MS`), bushes/tree — 180 s
  (`NODE_RESPAWN_MS`). While the node is depleted — `nodeReady` false (“Everything here is already gathered — wait”);
  busy with another worker — “Busy” (one node = one worker at a time; two nodes → two can
  work in parallel).

## Map: buildings, layers, assets

- `animatedsprites.layer` layers: 1 — ground/decor (campfire, sparks), 2 — water/effects (splash, fish ripples),
  3 — “overhead”: buildings above the characters (`OVERHEAD_LAYER = 3` in `PixiStaticMap.tsx`; drawn as a separate
  layer in `PixiGame` and covering the players). `layer ≥ 3` does not participate in the PIXI hit test.
- `weapon_shop`: sheet `weapon_shop.png` 128×176, entry `{x:272,y:144,w:128,h:176,layer:3,
  sheet:"weapon_shop.json",animation:"static"}`.
- `tavern` (replaced the tent at x44–46,y7–9): sheet `tavern.png` 168×152, entry
  `{x:1372,y:168,w:168,h:152,layer:3,sheet:"tavern.json",animation:"static"}`; base blockers
  `x43..47 × y7..9` (15 tiles); campfire `campfire.json` at `(45,11)` px (1440,352).
- Windmill: `windmill.json`, bottom-left tile `(2,33)`, sprite px `(64,880)`, `layer: 3`;
  base blockers `x4..6 × y30..32` (in x4..6,y31 there was already a slope). Two other windmills were removed
  (pixels (1664,576) and (1120,608)), their blockers were lifted. **Since 21.12.2026 the windmill is abandoned — the animation is stopped**
  (`animation: "static"`, `"static": ["pixels_large1.png"]` added to `windmill.json`); later it is bought as a plot,
  on it flour g2 is faster and cheaper than by hand (from 2 seeds and higher grade).
- Other animations: `data/animations/*.json` → `public/assets/spritesheets/*.png`; hooking up new
  sheets — in `animations` in `PixiStaticMap.tsx` (`{spritesheet, url}`), `AnimatedSprite.animationSpeed = 0.1`.

### How to edit the map without wiping the world

1. Edit `data/gentle.js` (`bgtiles`, `objmap`, `animatedsprites`) / `data/zones.ts` / `data/animations`.
2. `npx convex dev --once` (data is bundled into `admin:refreshMap`/`admin:refreshShops`/`admin:refreshMineNodes`).
3. **Stop the engine**: `npx convex run testing:stop` — otherwise `saveWorld` (`db.replace`) overwrites
   the `world` document from the in-memory snapshot of the running `runStep` window.
4. Apply: `admin:refreshMap` (maps: bgTiles/objectTiles/animatedSprites/zones), if needed
   `admin:refreshShops` (objects/shops + zoneId + new stocks) and/or `admin:refreshMineNodes`
   (rock nodes to the coordinates from `GATHER_NODES`).
5. `npx convex run testing:resume`; clients — F5. The world, players, inventories and items are preserved.
   `admin:resetWorld` + `init {"numAgents":0}` are needed only for a full re-creation of the world/agents.


## Gathering: what a human sees and how they interact (21.12.2026)

- **Markers on the map** (`ForageLayer.tsx`, rendered in `PixiGame` without filtering by viewport — there are few objects):
  garden beds — emoji by stage (🟫 empty / 🌱 planted / 🌿 growing / 🌾 ripe) + ripening progress bar and timer;
  nodes — 🌿 bush / 🌳 tree / 🪨 stone, depleted ones have alpha 0.4 + recovery progress; the character has a bar of
  the current work/crafting. Fishing spots — a small 🐟 above each 1-tile water spot (kind `fishing`).
- **The “🤝 Interact” button** (`Game.tsx`, DOM over the canvas, bottom center) appears when the character
  stands next to an object; what exactly can be done depends on the context (priority):
  1. fishing spot within 2 tiles (the same check as on the server) → “fish” (`humanFish` with `spotId` —
     the server sets `walk_to` to a passable shore from `FISHING_APPROACH` (`data/zones.ts`) and then `fish`);
  2. nearest garden bed/node within 1.5 tiles radius → “plant wheat” / “plant flax” (if there are both kinds of seeds in the backpack — two buttons; if one — one) / “water” / “harvest” / “gather”;
  3. water at the shore (`isWaterNear`, without requiring the water/fishing zone) → “draw water”.
- **The human's only entry into gathering is the button at the bottom.** Clicks on the map on garden beds, nodes, stone, water and fishing
  spots trigger nothing (this is a normal click-to-walk); emoji markers on the map are not interactive. The hover
  hint remained only for plot signposts (and the hand cursor at shops/boards).
- **Progress visuals:** the activity emoji above the character is drawn by `Character.tsx` (y−24); `ForageLayer` for
  the player does not draw a duplicate emoji, only the progress bar (y−50) and the timer (y−60). At garden beds/nodes the bar is
  raised to y−40, the timer to y−50, so as not to overlap their emoji (y−12, 24px).
- **AI players** see the gathering zones: `perception.landmarks` = all 12 zones (including 5 fishing spots of kind `fishing`,
  `mine`, `garden`, `pond`, `river`) + 7 plot signposts; `visible.nodes` (kind/ready/backInSec) and
  `visible.plots` (stage/readyInSec) — within sight radius; the system prompt describes `plant_seed`, `water_plot`,
  `harvest_plot`, `gather_node`, `fish`, `collect_water`; `validateAgentActions` accepts them, execution in
  `agent.ts` → input with engine checks. Proximity condition: garden beds/nodes ≤1.5 tiles, fish — standing on the shore ≤2
  tiles from the spot, water — right up against the water; the prompt has added “first come close (move)”. Sticks now
  grow on trees x45 (36/38/40): the tiles are impassable, `humanGatherNode` leads to `nodeApproach` → (46,y).

## Bulletin boards (`convex/aiTown/board.ts`)

Two boards are **sprites drawn on the map**: bg layer `844` (wooden board) + collider `objmap 367`
(like a stump/obstacle — the tile is impassable). Coordinates (tiles): **`board:0` — (12,12)** south of the shop (moved from (8,12) 23.12.2026 so as not to stand in the p7 house zone),
**`board:1` — (43,13)** south of the tavern (`BOARD_POSITIONS`; `BOARD_POS` — legacy alias of the first board).

- Approach: neighboring passable tiles `approach` — (12,13) and (43,14); `humanPostNote`/`humanRemoveNote`
  (convex/world.ts) accept `boardId` and set `walk_to` to the approach of the chosen board.
- Interaction: `nearBoard(pos)` — distance ≤ `BOARD_REACH = 1.5` from the center of the board tile; checked
  in `postNote`/`removeNote`/`readNote` (convex/aiTown/itemInputs.ts) and on the client before opening the panel
  (otherwise the toast “Too far — come to the board”). The board is shared: `world.notes`, ≤12 notes, ≤50 words, TTL 10 min (since 26.12.2026; was 24 h).
- **AI reading (das-119, 21.12.2026; radius 25.12.2026):** the board enters the snapshot `boards[]` only within **`BOARD_AWARENESS_RADIUS = 12` tiles** (≈15% of the map area, less than 1/4); farther — the NPC knows nothing about the board and new notes. Within the radius, but not at the board: `newCount` and `notes[{id, createdAt, isNew}]` are visible **without author and text**; **the author (`authorId`/`authorName`) and text (`text`) — only with `inReach=true`**. `newCount` — the number of unread. Agent vocabulary: `read_note {noteId}` (goes to the nearest board, `nearBoard`, activity
  “reading a note…”, event `note_read`, resets `isNew` via `lastBoardReadAt`), `post_note` and
  `remove_note` (any note can be removed — one's own or someone else's, 24.12.2026; previously — only one's own).
  `lastBoardReadAt` is updated only by a successful `read_note`, not by deciding
  next to the board. The prompt forbids inventing other actions for the board. The board is for **announcements**, not just a recipe base: `post_note` is appropriate for observations, requests, news and advice; the prompt says outright that the occasion does not have to be a recipe (21.12.2026, following the owner's remark “this is a bulletin board, not a KB offer board!”).
- Events: `logEvent(now, player.id, 'note_posted'|'note_removed', {noteId})` — signature `(t, actor, kind, payload)`;
  if fewer arguments are passed, `saveWorld` fails on event validation and the engine stops (it was 21.12, fixed).
- Closing the panel: Esc; clicking the background closes on `click` with protection against the first click for 250 ms and does not fall through to the map.
- Click: `onMapPointerUp` in `PixiGame.tsx` — if the click tile matches `BOARD_POSITIONS`, `onBoardClick` is called (the click does not go to the map, the character does not walk); hand cursor — native `pointermove`. `BoardPanel` (“📌 Announcements”) is rendered in `Game.tsx` next to `ShopPopup` — **a DOM component cannot be rendered inside `<Stage>`** (@pixi/react: that is a PIXI tree; a nested DOM component breaks the Stage → the map disappears, the camera “jumps” to the character on entry).

## Plots for houses (plan of 20.12.2026; on the map — plot signposts)

7 plots of 4×4 tiles (origin, bounds `{x, y, width:4, height:4}` → tiles x..x+3 × y..y+3):

| # | origin (x,y) | tiles | side |
|---|---|---|---|
| p1 | 40, 44 | x40–43 × y44–47 | south |
| p2 | 48, 44 | x48–51 × y44–47 | south |
| p3 | 56, 40 | x56–59 × y40–43 | south-east |
| p4 | 26, 0 | x26–29 × y0–3 | north, by the water (the house is shifted 2 tiles left; the footprint is impassable; garden beds on the right x32, y0..2) |
| p5 | 16, 4 | x16–19 × y4–7 | north |
| p6 | 28, 20 | x28–31 × y20–23 | center (in the river bbox, but not on the water) |
| p7 | 4, 12 | x4–7 × y12–15 | north-west |

- **Status (21.12.2026):** the mock-up houses have been **removed** from the map; on the top-left tile of each plot stands
  `signpost.png` (16×32, `layer: 1`, passable, no blockers; px = `tile.x*32+8, tile.y*32`), the coordinates —
  `PLOT_SIGNS` in `data/plotSigns.ts` + `MILL_SIGN` at **(5,35)** (px 168,1120) with the text “Abandoned windmill,
  coming soon for sale” (`ALL_SIGNS`, 8 signposts; `plot_sign_mill` in landmarks). The text “The plot will soon be available for purchase” (`PLOT_SIGN_TEXT`) **is not drawn
  permanently on the map**: the human sees a pop-up tooltip on hovering over the sprite (`PixiGame.tsx`,
  native `pointermove` → `signHover` → `PIXI.Text` above the signpost, hand cursor); AI players see 7 signposts
  in `perception.landmarks` (`id: plot_sign_p1..p7`, `kind: 'plot_sign'`, description “Sign: …”). The house sprites
  `cottage*.png`/`cottage*.json` are used in `ConstructionLayer` for completed private houses.
- **Implemented (23.12.2026):** `world.lands` — 7 plots 4×4 with an owner and a house (`lands.ts`). The **lands** mechanic
  is unlocked by a vote (`mechanics.ts`, `world.unlockedMechanics`): until the “Plots for private houses” option wins
  `buyLand`/`buildHouse` are rejected (`isLandsUnlocked`). Plot prices 700–1000: p1 700, p2 700, p3 750, p6 850, p7 900,
  p4 1000, p5 1000. Houses are proportionally cheaper: `cottage` 850, `cottage_1` 1500, `cottage_2` 2100. A house is built by the same
  construction site as the town hall, only the owner's contribution (`ownerId`), quotas 25/25/50; time — **10 minutes with a full storage**
  (`HOUSE_FULL_STORAGE_DURATION_MS = 600000`, `houseConstructionDurationMs`); the quota rules 25/25/50 and the acceleration
  of construction with a full storage are preserved; 10% is withheld into the treasury from **all accepted gold**
  (`CONSTRUCTION_GOLD_TAX_RATE = 0.1`, `ConstructionSite.treasuryTaxGold`, event `treasury {source:'construction_gold_tax'}`);
  sticks and stones are not taxed. Selling a plot — 100% into the treasury `world.council.gold`. The current live world awaits
  the completion of the 2nd round of voting for mechanics (the world is paused, `unlockedMechanics` is still empty). Buying/selling and voting
  of landowners — for the future.
## Homeowner: house zone, features and perks (23.12.2026)

- **House zone** (`convex/aiTown/house.ts`): a completed private construction site (`kind:'house'`, `status:'completed'`) + a ring
  of 1 tile around the plot (`HOUSE_ZONE_MARGIN = 1`) — a 6×6 rectangle (`houseZonesFromWorld`). The house is counted only
  for the plot owner; `houseZoneAt`/`isInHouseZone` check the position (the player's tile inside the zone), `isHomeCookingAvailable`
  — owner + feature + position.
- **House features** (`land.house.features`): validated by the Convex validator `houseFeatureValidator` and
  `normalizeHouseFeatures`. Allowed values: `kitchen`, `garden`, `bed`, `chest`. A new house gets
  `DEFAULT_HOUSE_FEATURES = ['kitchen','garden']`; old houses without the field are treated as having the same set. The set is extensible:
  purchased upgrades are added here later (for example, a bed in the town hall/furniture shop adds `bed` and unlocks
  "rest at home"/changes its multiplier; `houseRestMultiplier` already returns 1.5 with `bed` and 1.0 without — the rest itself will appear
  at the frozen stage 8). The locked chest is in the backlog.
- **Home kitchen:** the owner in their own house zone with the `kitchen` feature can cook **the same campfire station recipes**
  (including experiment), without being near the campfire; duration ×0.7 (`HOUSE_COOK_DURATION_MULT = 0.7`, 30% faster).
  Implemented in `crafting.ts` (`stationBlockingError(..., homeCook)`, `craftDurationMs(..., {homeCook})`), `itemInputs.ts`
  (`craft`/`experiment`), `convex/world.ts` (`humanCraft`/`humanExperiment`) and `InventoryPanel.tsx`. In AI perception
  there is now `myHouse` (landId/siteId/model/features/x,y,w,h/inZone/canCookHere/cookDurationMult/restMultiplier/gardenBeds);
  in the prompt — a neutral rule about the zone and the kitchen feature.
- **Private garden:** after the house is completed, `ensurePrivateGardenPlots` (in `World` and on the `Game` tick) idempotently adds
  **2 private garden beds** (`garden_<landId>_1..2`; the third was abolished on 25.12.2026, an apple tree instead of it): layout `PRIVATE_GARDEN_LAYOUT`; for p4 "Northern Source" — to the right of the house: `(32,2)` and `(32,4)` (both shifted 1 tile down on 25.12.2026 so that the progress of the upper garden bed does not go off screen),
  fields `ownerId`/`landId` in `world.plots` (the 4 public garden beds without `ownerId` are unchanged). Planting/watering/harvesting
  on a private garden bed can only be done by the owner; inputs from others return the error "Someone else's garden bed…" / "Someone else's crop…".
  If the house does not have the `garden` feature, the garden beds are not created.
- **Crop theft:** on someone else's ripe private garden bed the action `steal_crop {plotId}` is available (for a human — the button
  "🤝 Interact: steal crop <owner name>"). Duration 5 s (`STEAL_MS`), `pendingWork.kind='steal'`.
  During the theft and after it, the character's `activity` is set to "Stealing crop from <name>" (🥷) / "Stolen: 10 … from <name>",
  so other NPCs see it in `visible.agents[].activity` just like "Trading"/"Fishing"/"Crafting". In `perception`
  private garden beds have `ownerId`, `ownerName`, `isOwn`, `canSteal`; `harvest_plot` on someone else's bed is forbidden.
  Completing the theft yields the crop (`wheat` — 10 wheat seeds; `flax` — 3 flax seeds + 4 flax fibers, 25.12.2026), clears the garden bed and writes the event `crop_stolen {plotId, ownerId, ownerName, crop, items:[{itemType,count}], itemType, count}` (for wheat the fields are compatible: `itemType:'wheat_seeds', count:10`); the prompt got a neutral rule about private garden beds.
  Theft is possible only from someone else's ripe bed; one's own/public/unripe one cannot be stolen.

## Gathering: constants and nodes (21.12.2026)

- **Gathering nodes** (`GATHER_NODES`, `convex/aiTown/forage.ts`): 3 trees in the grove **x45: (45,36), (45,38), (45,40)** (sticks,
  2 each) + 2 stones (1,39), (2,39); 5 nodes in total. Tree tiles are impassable — `GATHER_NODE_APPROACH`/`nodeApproach()`
  routes `humanGatherNode` to an adjacent passable tile (46,y). `admin:refreshNodes` rebuilds `world.nodes` from `GATHER_NODES`.
- **Timing (updated 25.12.2026):** stones have **no** cooldown — the stone does not disappear (`nodeRespawnMs('rock') = 0`); after gathering a stone the character "catches their breath" for 5 s (`GATHER_RECOVERY_MS = 5_000`, `player.gatherCooldownUntil`, blocks the next gathering; activity "Catching breath: 5 s.", in perception `self.gatherCooldownSec`). Twigs/bushes still keep a **10 s** cooldown (`NODE_RESPAWN_MS = 10_000`); later — a cooldown like the apple tree/fishing spot. Seed growth — **5 min** (`GROW_MS = 300_000`); gathering 25 s, fishing 25 s, water 5 s, watering 5 s, harvest 10 s, planting 25 s.
- Tests: 32 suites / 897 tests.

## Experiment: recipe requirements and hints (21.12.2026)

- **Input:** `items` — only materials from the inventory (`self.inventory`); equipped items do not count as materials.
- **Recipe matching:** `findRecipesByInputs(items)` returns ALL recipes with the same input multiset;
  `planExperiment(items, inv, equipment)` (`convex/aiTown/crafting.ts`) picks a feasible one (requirements + materials).
- **Requirements (`experimentBlockingHint`):** `needsKnife` → "Take a knife in hand and try again";
  `needsHammer` → "Take a hammer in hand and try again"; an upgrade recipe without `baseItem` in the inventory →
  "Needed for the upgrade: <name> (in the inventory)". If the recipe is correct but the requirement is not met —
  materials are not spent, a hint is returned (`kind: 'hint'`). "Nothing comes of this" — only when
  the composition matched no recipe at all. Lack of materials — "Not enough materials".
- **Correct recipe + met requirements = ALWAYS success (21.12.2026, owner's decision).** There is no random chance
  any more: `EXPERIMENT_CHANCE` (full 0.5 / upgrade 0.3, lived in `crafting.ts` since the first crafting module — commit
  `1a7fe8b`, das-67, 19.12.2026 18:02 UTC) has been removed; the "Nothing came out…" branch is gone. Only errors
  of composition/requirements/space in the inventory remain, in which case materials are not spent.
- **Where the hint arrives:** for a human — the `humanExperiment` mutation performs the same check synchronously and throws
  `ConvexError(message)` → the "Experiment" panel shows the text (in `InventoryPanel` `ConvexError` errors
  are read from `err.data`), plus a reminder line in the panel "Materials are taken from the inventory. The tool (knife,
  hammer) must be in hand". For AI characters — the engine `experiment` handler does not throw an exception but
  writes the hint into `player.activity` (`description: hint, emoji: '💡', until: now+6000`, event
  `experiment_hint`), from where it gets into `self.activity` of the next decision's perception; in the experiment prompt
  a rule was added: materials — from `self.inventory`, tool — `equip`, on the hint "Take in hand …"
  equip and repeat.
- **Success of an upgrade recipe in the experiment** now also consumes `baseItem` (previously 1 stone could give fishing rod_2 without
  fishing rod_1 in the inventory). The hole "1 stone → upgrade_fishing_rod" is also closed: without a hammer in hand and the base
  item in the inventory there will be a hint, not an attempt.
- Tests: `crafting.test.ts` — `planExperiment` (knife/hammer/baseItem/no_recipe, all matches
  of `findRecipesByInputs`: `{stone:1}` → `upgrade_fishing_rod` + `upgrade_hoe`); 904 tests / 32 suites in total.

## AI prompts, perception of gathering points and 2 LLM slots (21.12.2026)

- **Bug "AI does not see garden beds/nodes":** `agentOperations.buildPerception` was called without `plots`/`nodes`, and `decisionArgs()` in
  `agent.ts` and the `agentDoSomething` validator did not pass them → `visible.plots` and `visible.nodes` for NPCs were ALWAYS `[]`
  (so nobody planted/watered/gathered, although they saw the zones in landmarks). Fixed: `decisionArgs()` puts
  `plots: game.world.plots`, `nodes: game.world.nodes`; `agentDoSomething` accepts `plots`/`nodes` (optional,
  `serializedPlot`/`serializedNode`); `buildPerception` receives them. Verified in the log: for an NPC within a radius of 12 tiles
  `visible.plots` contains plot:0..3 with stage (empty/planted). Zones/signposts are still in `landmarks` with bounds;
  in the prompt a rule: whatever is not in visible — go to the bounds landmark (garden → garden beds, x45 y36-40 → sticks, mine x1-2 y39 →
  stones, water/fishing → water/fish).
- **Prompts compressed and cleaned of example phrases** (so the model does not latch onto samples and does not produce clichés):
  - `agentPrompt.ts` system prompt **7238 → 3468 characters (−52%)**: one compact list of actions with the same
    JSON schemas (`\"type\":\"...\"`), repetitions, English/Russian duplicates, value examples (specific words/ids/
    names), negative placeholder examples removed; the rules of deals/reachability/trust in the snapshot are collected into 5 lines;
  - `convex/agent/conversation.ts`: start/continue/leave — short instructions, the example phrase about "Hey" and
    long repetitions removed, the requirement of a Russian answer left in place; `agentPrompts` — 1–2 short phrases, no examples;
  - `convex/agent/memory.ts`: summary/importance/reflection — compact wording, examples of the form
    "e.g. brushing teeth / e.g. \"5\" / Example: ..." removed; reflection asks for a plain JSON array `{insight, statementIds}`;
  - `data/characters.ts`: 5 identities compressed to 1–2 short sentences (87–151 chars instead of long paragraphs);
    live `agentDescriptions` updated via `admin:updateProfiles`.
  Average decision request size: was ~13–14.4k characters, now ~10.5k (−25%); the system part −52%.
- **NPC navigation to zones (bug "Bob thinks but cannot find the garden", 21.12.2026):** two causes. (1) `recentActivity` in
  `agentOperations.ts` counted even a short thought `record_thought` (💭, 5 s) and `wait` (⏳) as activity → after
  arrival and a thought, the next call of `agentDoSomething` instead of an LLM decision went into the random
  `wanderDestination` branch and led the NPC away (Bob walked away from the garden to (41,20) with the label "Going to the garden"). Now
  `transientActivity` (💭/⏳) are excluded from `recentActivity` — after a thought the NPC thinks in place. (2) The LLM poorly
  translated the zone `bounds` into a tile; `center: {x,y}` was added to `perception.landmarks` — an integer passable tile inside
  the bounds, closest to the geometric center of the zone (absent for `water`/`fishing` and signposts). In the prompt:
  "Land zones in landmarks have an integer center tile: … move exactly to that landmark's center". Live check:
  Bob p:18 reached (14,32) and planted seeds on `plot:0` ("Planted wheat seeds on garden bed plot:0").
- **Third bug "Bob cannot plant":** `convex/aiTown/agentPlan.ts` → `KNOWN_TYPES` did not contain `plant_seed`,
  `water_plot`, `harvest_plot` (only gather_node/fish/collect_water were there) → `parseStoredPlan` silently dropped these
  actions from the NPC's plan: the thought "Planted seeds…" was written, the `plantSeed` input was not called, the garden bed stayed empty,
  the NPC "thought" again. Added to KNOWN_TYPES, test `agentPlan.test.ts` (4 actions + fish/collect_water).
  Live check: `plot:0` got `plantedAt`, Bob's seeds were written off, activity "Done in 25.01 s — as usual";
  Pete at the same time gathers sticks at (46,36). Observation 08:39/08:42: gemma-4-26b with `-np 2` hung twice, the watchdog
  restarted it (restarts 1086/1087), after 08:43:06 stable, 0 errors.
- **Watering after planting (21.12.2026):** agents planted but went on without watering — growth did not start. Added to the prompt
  the chain: `plant_seed` (25 s work) → `water_plot` on the same garden bed (without watering growth does NOT proceed!) → `harvest_plot` after
  ~5 min; you can put plant_seed and water_plot in one plan one after another (after the work, watering executes itself). In
  `completeWork` (`player.ts`) the activity after planting now contains the reminder "water the garden bed (water_plot)…",
  after watering — "harvest in ~5 min (harvest_plot)" (visible in `self.activity` of the next decision). Tests player.test
  check the reminders; deploy 08:49 UTC on the fly.
- **Incoming trade/gift invitations (21.12.2026):** when the prompt was compressed, the rule about `tradeInvites` was lost —
  Alice saw the invitation in the snapshot (`tinv:…`) but kept gathering stones and did not answer, the human waited "Waiting for
  an answer…". Restored: in the action list `trade_accept`/`trade_decline` are explained (accept — the other party will come;
  gift is simply accepted with an empty side), in the rules the first line: "if tradeInvites is not empty — answer the
  invitation as your FIRST action: trade_accept or trade_decline". In `agent.ts` with `incomingInvite` the agent resets
  a non-trade plan (if the plan does not yet contain trade_accept/trade_decline) and the activity, so that the LLM decision with the answer
  starts immediately; a plan with a ready answer is not reset. Deploy 09:01:07 UTC, test `agentPrompt.test` for
  `tradeInvites is not empty`.
- **LLM: 2 slots (`-np 2`).** Profile `memory_gemma4_26b` in `~/.config/gpu-orchestrator/models.json`:
  `-np 2 -c 32768` → **2 slots of 16384** context each (`/props` total_slots=2, `/slots` [(0,16384),(1,16384)]); backup
  `models.json.bak-20261221-pre-np2`. The container was recreated through the orchestrator: `docker rm -f llama-memory-gemma4-26b` →
  `cli down --yes` (state.current lied "already running", the tick was idle) → `cli up memory_gemma4_26b` (healthy, StartedAt
  08:15:58Z). Measurement on 2 slots: 2 parallel requests of 24 tokens — 0.64–0.66 s each (after warm-up), 4
  parallel — in batches 0.47/0.92 s; one cold 1.70 s. The resident model on gpu1/gpu2; the `ai-town-game-capsule`
  capsule must be raised again for play/test (on 22.12 15:47 UTC `ai-town-game-capsule-7` was raised, grade 5, `game_qwen35`, TTL 8 h; the previous `ai-town-game-capsule-6` expired at 14:03 and brought down the LLM — see "Soft pause when LLM fails").

- **Hunger v1 (das-118, 21.12.2026) + rebalance 22.12:** stage 8 "Needs" started with hunger — the engine of
  NPC proactivity. Hunger 0–9 (start 8), −1 every **12 min** (22.12: was 8 min; 8→0 now **96 min**,
  the penalty below 5 comes after ~36 min; in campfire warmth ×0.8 → −1 per 15 min); below 5 — −10% to walking speed and crafting flow
  for each point below 5 (floor 0.5 at 0). Food (`ItemType.hungerRestore`, 22.12 ×2): bread **6**, apple **4**,
  pie (apple/fish) **8**, fish **2**, flour **2**, wheat seeds 0. Input `eat {playerId, itemType?}` (server core;
  `humanEat` + the "Eat" button in the inventory; for NPCs the plan action `eat {itemType}`). In the NPC snapshot
  `self.needs.hunger {value,max,label}` (sated/normal/hungry/hungry faint) and `inventoryInfo[].hungerRestore`;
  `needsHints()` in the user JSON: 6–9 silent, 5 — warning, 1–4 — penalty, 0 — faint; the prompt rule
  "hunger is the same need as the others" without behavioural nudges. For the human — a "Hunger N/9" bar
  in the inventory and the NPC card. Stamina/rest, health 0–100 and three bars — postponed (das-104..110
  cancelled as superseded). Tests `needs.test.ts`. Reason for the rebalance: at 8 min/point and food ×1 NPCs ate
  roughly once every 12 minutes of active play, 47% of decisions (432 of 927) mentioned hunger/food — distracting.
- **Soft pause when LLM fails (22.12.2026):** `convex/aiTown/llmHealth.ts`: `recordLlmFailure` counts
  LLM errors; **3 consecutive errors within a 3 min window** (`LLM_FAILURE_THRESHOLD=3`, `LLM_FAILURE_WINDOW_MS=180000`)
  → `worldStatus.status='stoppedByDeveloper'`, `pauseReason='LLM unavailable — the game was paused automatically'`,
  `stopEngine`; the heartbeat does not restart such a world. A successful model response (`recordLlmSuccess`) resets the counter;
  `startEngine` on "Resume" clears the counter/reason, shifts the world timestamps by the pause duration —
  hunger does not tick; it also removes stale thoughts (💭) and "waits" (⏳) from players (`resume.ts`), so that
  a pre-pause "Hungry (3/9)" does not make them eat at hunger 9. `admin:clearTransientActivities` — the same manually on pause. `FreezeButton` shows the reason in the title. Incident 22.12 14:04–15:31 UTC: the capsule
  `ai-town-game-capsule-6` expired by its 8-hour TTL, `llama-game` :8089 exited, the proxy returned 502;
  the world ticked for another 1.5 hours without an LLM, all NPCs starved to 0 (last meal 14:03). After the fix:
  `admin:setAllHunger {hunger:9}` (on pause) set hunger 9 for all 6 players; the new capsule
  `ai-town-game-capsule-7` (grade 5, `game_qwen35`, TTL 8 h), `testing:resume` 15:48; the world is running.

## 22.12.2026: Stick, tool descriptions, timer and crafting continuation

- **Terminology:** the `stick` item is everywhere called **"Stick"** (was "Twig"); description — "A sturdy stick: in hand it helps to fish, gather sticks, mine stone and plant seeds". The prompt, gathering activity ("Gathering sticks"), tests and README/WORLD/ROADMAP are brought to "stick"; the grove/trees at x45 still give `stick` (2 each).
- **Tool descriptions:** for `stick`, `sharpened_stick`, `hammer_1/2`, `fishing_rod_1/2`, `hoe_1/2`, `stone_knife_1/2` the `description` now includes a qualitative effect in hand (no numbers); in the prompt `equip` explains that a stick/fishing rod help to fish, a stick/hammer mine stone, a hammer gives more stone, a stick/knife speed up gathering sticks, a stick/hoe — planting, a hammer is needed for flour/upgrades, a knife — for a sharpened stick; a separate rule: **a tool only works when equipped in hand** (`equip`), in the pocket it is useless (except ingredients). `plant_seed`, `gather_node`, `fish`, `craft` got short hints about tools/campfire.
- **Crafting timer:** `ForageLayer` and the "Crafting" panel (`InventoryPanel`) compute progress via `liveCraftProgressMs(capsule, pendingStartedAt, now, hungerMult)` = `progressMs + (now - pendingCraft.startedAt) * hungerSpeedMult`; previously they showed only `capsule.progressMs` (during active crafting it is 0 → "45 s" did not decrease). In the panel: "Blank: N% · K s left" (or "ready"); the timer above the character ticks every second. `bakeCraftProgress` on interruption/leaving now accounts for `hungerSpeedMult` (previously it lost the hunger slowdown), the "Crafting" activity too.
- **Continuation after interruption:** the capsule progress is kept on movement/leaving; `canContinueCraft` also checks `needsHandTool` (flour — hammer in hand). Pies (`apple_pie`/`fish_pie`, 45 s) — the `campfire` station: continuing requires standing within a radius of 2 tiles from the campfire (45,11), same as starting; outside the campfire `humanCraft` now throws `ConvexError(stationBlockingError)` in advance → "It seems a pie could come out of this, but it must be made at the campfire (45,11)" (previously the input failed in the engine invisibly for the player), the "Crafting" panel shows the reason and blocks "Continue" with the same hint; the capsule is not lost. `humanCraft` also checks in advance busyness, recipe knowledge, the tool and `canStartCraft`/`canContinueCraft`; the panel shows `ConvexError.data` from `catch`.
- **The experiment also respects the station (22.12.2026):** `planExperiment(..., position)` and `experimentBlockingHint` check `stationBlockingError`; an `experiment` with `water+flour+fish/apple` outside the campfire does not write off the products, does not set a capsule and does not open the recipe, but writes to `self.activity` (💡, 6 s) and the `experiment_hint` event the clear hint **"It seems a pie could come out of this, but it must be made at the campfire (45,11)"**; `humanExperiment` synchronously throws the same text in `ConvexError` → the "Experiment" panel shows it to the human. A repeated experiment when a blank of this item is already in the inventory returns the hint "There is already a blank of this item — continue crafting" (the second set of products is not spent, a second capsule is not created) — for both AI and a human. The `experiment`/`craft` prompt says directly: pies and station recipes — only at the campfire (landmark campfire, 45,11, ≤2 tiles); on a hint in `self.activity` go to the campfire and repeat.
- **Campfire in AI perception:** an object was added to `perception.landmarks`: `{id:'campfire', name:'Campfire', kind:'campfire', description:'Campfire: a station for cooking pies; within a radius of 3 tiles it is warm…', bounds:{45,11,1,1}, center}` (center — the nearest passable tile at the campfire, if the tile itself is occupied) — 21 landmarks in total (12 zones + 8 signposts + campfire). In the prompt: "Campfire (landmark campfire, 45,11): a station for pies; you can cook and continue a pie blank only within a radius of 2 tiles (stand on the campfire's center)"; in the navigation rules `campfire → campfire/pies`. Previously the AI knew about the campfire only from the prompt line and `self.warm` when nearby; now it sees it as a landmark with a coordinate.
- **Verified:** 55 suites / 1138 tests green; `tsc --noEmit` clean; `npm run build` ok. Interruption/continuation tests added for all recipe classes: `fish_pie`, `apple_pie` (campfire, refusal outside the campfire), `flour` (hammer in hand), `upgrade_stone_knife` (upgrade, hammer), `sharpened_stick:full` (knife), `hammer_1` (no tool); experiment outside the campfire for fish_pie/apple_pie, at the campfire, repeated capsule; perception — campfire landmark (21). Live world p:2082: the `fish_pie` capsule with progress 41 632 / 45 000 ms was preserved after interruption; to continue — at the campfire.

## Stage 9 (partially) — town hall construction and public contributions (22.12.2026)

- **Core (`convex/aiTown/construction.ts`):** the town hall price is 5000: 125 sticks (25%) + 125 stones (25%) + 2500 gold (50%); it can be paid fully in money, 5000. Contributions are accepted partially: if 10 is left to the end and 12 is contributed — accept 10, return 2 with a message, do not block the transaction. Spend order: sticks → stones → money. The timer runs only while there is something to spend; from one resource at most 50%; base 30 min (money-only), full resource set 22.5 min, one resource type 26.25 min. Contributions are public (per player, accepted only), cannot be withdrawn; a private construction — owner only (`ownerId`). `World.constructions` (optional; an old world gets the town hall construction on load without a wipe), `Game.tick` → `advanceConstructions`, `movement.blocked` blocks the 3×2 and the static board.
- **Location:** `belltower.png` 80×208 at **X52–54 × Y17–18** (3×2; forest behind at y13–16), blockers on all 6 cells; construction site tiles 759/760/761/805/927/929 (top 759 760 761, bottom 805 927 929); board 844 at **(53,19)** static, read-only, text "Construction of the city town hall by donations from citizens…"; interactive tiles of the construction: x51 y17–19, x55 y17–19, y19 x52–54 (9 tiles, south/west/east; the board is impassable).
- **Boards:** all boards have 5 active tiles (left/right + 3 below); `nearBoard` checks the active tiles; the server post/remove note use them; clicks on active tiles lead to the board/open the panel if the player stands on one of them. The static board `board:town_hall` is not part of the notes bank and does not allow writing/removing.
- **Human:** `world.humanBuildDeposit` (precheck on a copy, `ConvexError` with a clear reason) → input `buildDeposit`; panel `ConstructionPanel` (progress %, status, sticks/stones/gold needed, storage, contribution fields, public contributions journal, refund message). Opens by clicking the construction site (standing on the ring) or the button "🏗 Contribute…".
- **AI:** the action `build_deposit {sticks?, stones?, gold?}` in `agentActions` (parse/validate) and in the unified `AGENT_ACTION_TYPES` (previously lost in `parseStoredPlan` — fixed 22.12), `agentApproach` leads to the nearest passable tile of the ring (not the board), `agent.ts` executes the input, `perception.constructions[]` + landmark `construction_town_hall` (progressPct, storage, accepted, contributions — public journal with rank/value/isSelf, need, canContribute, inReach), the prompt describes the action and the rules (without behavioural nudges). An AI contribution is deducted from the inventory/gold only in the accepted part, activity 🏗 with a message. **A request for more than exists is not rejected (22.12):** `depositConstruction(..., available)` takes everything the player has and writes, for example, "Not that many sticks: asked for 105, but you have 40 — took 40. Accepted: sticks 40"; the validator rejects only when there is nothing to take at all (0 of the requested resources available). The same works for a human (`humanBuildDeposit`). Live contributions 22.12: Grisha 1000 gold, Bob `p:2` — 16 stones + 1 stick + 10 gold, Pete `p:8` — 14 sticks + 5 stones + 10 gold, Stella `p:4` — 4 sticks + 11 stones, Lucky `p:0` — 1 stick; town hall progress ≈30%.
- **Render:** `ConstructionLayer` — site tiles/board/`belltower.png`; a progress bar and label above the construction; on completion the site tiles are replaced by the tower; the board is drawn dynamically, so it is visible in old worlds too.
- **Check:** 55 suites / 1138 tests green, `tsc`/build clean, Convex deploy 22.12 13:24; the world keeps living (the town hall is being built, contributions come in). Town hall functions after construction (buying plots, news, voting) — next stage.

## City votes (22.12.2026, launched in the live world)

- **Data:** `world.voting = {enabled: boolean, ballot?: {id, kind: 'city_name' | 'project', question, options[{id,label}], votes[{playerId,optionId,at}], status:'open'|'closed', round?, createdAt, closedAt?, winnerOptionId?}, previous?: ballot}`. If a second round is running, the closed ballot of the first round is in `previous`. Old worlds get `voting: {enabled:false}` on load (`World`), `init` creates it immediately. When disabled `enabled=false` the voting is hidden.
- **Rules:** all residents vote (NPCs and the human), one player — one vote; until closing the vote can be changed (a repeated `vote` replaces it); after `closed` votes are not accepted. **An explicit leader** — strictly more than half of all players in the world (currently 6 residents → 4 votes are needed). If there is no explicit leader, when the first round closes **a second round is created automatically** (`round: 2`, new id `<id>_r2`, votes reset): the candidates with the maximum number of votes advance to it; if the leader is the only one — everyone who shares second place is added to them; if only one candidate was voted for (the others have 0) — they are the winner immediately. In the second round the one with the most votes wins, on a tie — the first in the order of finalists (there is no third round). If there are no votes — there is no winner. `city_name`: the winner becomes `world.cityName` only after the final round. `project`: only the winner is recorded (spending the treasury/construction — the next stage).
- **List of names (8, owner 22.12) —** in `data/cityNameOptions.ts`; the list is not duplicated here. Nothing is hardcoded in the prompts/voting logic.
- **Launch/closing:** the vote for the city name starts after the town hall is built **automatically** on a tick (`autoStartCityNameVote`, 24.12.2026 — see the section "Auto-start of the city name vote"); the manual admin commands below remain for special cases and work only on pause so the engine doesn't overwrite the world: `convex run admin:startCityNameVote` — creates a ballot from 8 names and enables voting (`{\"enabled\":false}` — prepare without enabling; `{\"question\":\"...\"}` — a custom question); the general `admin:startVote {\"kind\":\"city_name\"|\"project\",\"question\":\"...\",\"options\":[...]}` (2–8 options, id `o1..oN`) for other votes; `admin:setVotingEnabled {\"enabled\":true|false}`; `admin:closeVote` — close the round: with an explicit leader return the winner (for `city_name` write `cityName`), without one — return `runoff:true` and the already open second-round ballot (`ballot`, `previous`). The second round runs as a regular vote, then `admin:closeVote` again.
- **Human:** in the "🏛 About the city" panel at the town hall (only standing on the ring) with voting enabled a block "🗳 <question>" appears: option buttons with the number of votes, a check mark for one's own vote, re-voting, a success/error message; in the second round — a "2nd round" mark and the results of the first round under the question; the mutation `world.humanVote` checks that the human is at the town hall and sends the `vote` input. Outside the panel/without the town hall one cannot vote. With voting disabled there is no block.
- **AI:** `AgentPerception.voting` appears only when `voting.enabled=true` (`ballot` with `round`, `options`, `counts`, `votesTotal`, `myVoteOptionId`, `status`, `winnerOptionId`); when disabled — no field. In the system prompt the line `{\"type\":\"vote\",\"ballotId\":...,\"optionId\":...}` and the neutral voting rule are added **only** with an open vote; a disabled vote does not change the prompt. Since 24.12.2026 the rule and the action line explain `myVoteOptionId`: this is your current vote, it is counted; a repeated `vote` for the same option changes nothing, a `vote` for another option replaces the vote (while `status=open`). Action `vote` (parse/validate in `agentActions`, `AGENT_ACTION_TYPES`), auto-approach to the town hall ring (`agentApproach`), execution of the `vote` input (activity 🗳 "Vote: …"); the validator rejects: no voting / closed / someone else's `ballotId` / no such option. `perception.voting` — public information about the voting progress.
- **Check:** 56 suites / 1142 tests (`voting.test.ts`, `news.test.ts`, `constructionActions.test.ts`): disabled/enabled voting, one vote/re-vote, someone else's id/options/closed, majority, tie → second round, leader without majority → leader + second place, one candidate without majority, final list of 8, tie in the second round, no votes, input+activity, World default/serialize, parse/validate vote, prompt only when open; news; removal of the construction board and closing of contributions. `tsc`/build clean; Convex deploy 18:50.

## Fix for flour stacking and other stackable crafting results (22.12.2026)

- **Symptom:** the player had several "bowls" of flour of 1 each in the inventory (4+1+1+1+1+1), although `flour` stacks up to 10.
- **Cause:** completing crafting in `Player.tick` (`convex/aiTown/player.ts`) unconditionally wrote `inv[cellIndex] = { itemType: recipe.output, count: 1 }` into the capsule cell — without merging with the existing stack. For tools (`stackLimit 1`) this is fine, for flour — not; each new craft created a separate bowl. `addItemsToInventory` (pickup, shop, rewards) stacked correctly, hence "sometimes it stacks, sometimes it doesn't".
- **Fix:** `inventory.ts` — `mergeInventoryStacks(inv)`: collapses duplicates of stackable items (up to `stackLimit`, keeping the first cells, not touching capsules and items with a limit of 1); the `Player` constructor calls `normalizeInventory` + `mergeInventoryStacks` — old duplicates (including the owner's live bowls) are fixed on world load; `Player.tick` on crafting completion for a stackable result frees the capsule cell and puts the result via `addItemsToInventory` (merges into the existing stack), for `stackLimit 1` — leaves it in the capsule cell as before.
- **Live check:** before the deploy `p:2082` had 6 flour cells (4+1+1+1+1+1 = 9); after the 18:33 deploy and the next world load — one `flour ×10` cell. Tests: `inventory.test.ts` (`mergeInventoryStacks`: 2 bowls → 1 stack; limit 10; capsules and `sharpened_stick` untouched), `player.test.ts` (flour crafting merges into the existing stack and frees the capsule; the constructor fixes old duplicates). 55 suites / 1138 tests.

## Starting a vote from the town hall by a human (22.12.2026)

- In the "🏛 About the city" panel at the built town hall (only standing on the ring) a block **"🗳 City vote"** appeared with the button **"Initiate a vote"**. The form: a question, **separate fields for each option** ("Option 1", "Option 2", …; the "+ Add option" button up to 8, remove extras with ✕; spaces inside an option are part of one option, for example "Steel Works"), a counter of filled ones, a timer in hours (default 24, from 1 minute to 168 hours), the "Launch vote" button. While a vote is open the form is not shown; after a closed result a new one can be launched. This is a vote "on any question" (kind `project`): to gather the will of the residents on what to build/do — not only about renaming.
- **Chain:** button → `world.humanStartVote {worldId, question, options, durationMs?, token?}` (checks: the human is on the town hall ring, the town hall is completed, `validateVoteProposal` validation, no open ballot) → input **`startVote`** (`votingInputs.startVote`): creates a `Ballot` `id=ballot_<now>`, kind `project`, options `o1..oN`, `endsAt = now + durationMs`; `world.voting = {enabled:true, ballot}`; activity 🗳 "Vote: …"; everything live, without pause (goes through the engine). The AI immediately sees `voting` in the snapshot and the `vote` rule in the prompt (open ballot); they vote as usual, auto-close by full turnout/timer. A second vote on top of an open one is rejected ("A vote is already running — wait for it to finish").
- `validateVoteProposal` validation in `voting.ts`: the question is non-empty ≤200 characters; 2–8 options, each ≤80, no duplicates (case-insensitive), empty lines are dropped; timer 1 min–7 days. UI errors are shown in the form. The manual `admin:startVote`/`startCityNameVote` remain for admin scenarios.
- Tests `voting.test.ts` (+1: validation + startVote input + ban on a second open one) → **56 suites / 1142 tests**; tsc/build clean; deploy 19:38; the live world is running, the old city-name ballot is closed, the new one is not launched — waiting for the owner's button.

## Bulletin boards: preview and the "Read announcements" button (22.12.2026)

- A click on the bulletin board (on the board itself or its active tile) no longer shows the toast "Too far — come to the board": a **preview panel** opens (like the shop/town hall) with the heading "📌 Bulletin board", the hint "Come to the board and press "Read announcements"" and the button **"Read announcements"**.
- The button calls `world.humanApproachBoard {worldId, boardId?, token?}`: `enqueueTasks` → `walk_to` to the nearest active tile of the board (`boardApproachTile` in `board.ts`). As soon as the character stands on an active tile, `BoardPanel` switches to the full view (list of announcements + form), staying open; if closed on the way — it opens again (`pendingBoardId` in `Game.tsx`, like `pendingShopId`/`pendingConstructionSiteId`). From afar the texts of announcements/forms are not shown; the static construction board (while it exists) works the same way — one can read only up close.
- `PixiGame` on a click on the board always just calls `onBoardClick(board.id)`; `BoardPanel` got the props `inReach` and `onWalkingToBoard`. `constructionApproachTile`/`boardApproachTile` — a common approach "like the shop". Test `boardApproachTile` in `boardRead.test.ts`; **56 suites / 1142 tests**; tsc/build clean; deploy 19:30; the world is running.

## Clicking the town hall — a preview like the shop (22.12.2026)

- A click on the outline of the town hall (or another construction) in the world no longer shows the error "Come to the construction site" — a **preview panel** opens (an empty menu, like ShopPopup): heading, hint and button. For a built town hall the button is **"Find out the news"**, for one under construction — "Contribute", for anything else — "Approach".
- The button calls the mutation `world.humanApproachConstruction {worldId, siteId?, token?}`: it sets `enqueueTasks` → `walk_to` to the nearest free tile of the construction ring (`constructionApproachTile`; while the board at the construction exists, its cell `(53,19)` is excluded; after completion — it is free). As soon as the character reaches the ring, the panel itself switches to the full view (in `Game.tsx` — `pendingConstructionSiteId` + an effect, like `pendingShopId`); if the panel is closed on the way, it opens again on arrival.
- In the preview from afar the treasury/news/voting are not shown — only after approaching. `PixiGame` a click on a construction just calls `onConstructionClick(site.id)`; `ConstructionPanel` with `!isOnConstructionInteraction` renders the preview. Test `constructionApproachTile` in `construction.test.ts`; 56 suites / 1142 tests; deploy 19:24; the world is running.

## Vote timer and auto-close (22.12.2026)

- The ballot has `endsAt = now + durationMs` (by default **1.5 h = 90 min**, `VOTING_DEFAULT_DURATION_MS = 90 * 60 * 1000` since 24.12.2026 — was 24 h; `durationMs` can be set in `admin:startVote`/`startCityNameVote`, the manual form in the UI still opens with 24 h, 1 min–168 h). `Game.tick` on every tick calls `autoAdvanceVoting(world.voting, now, [...world.players.keys()])` and closes the vote itself when **all current residents have voted** (every id from `world.players` has a vote in `ballot.votes`) or `now >= endsAt`; votes of those who left remain in the tally and can be decisive, but a player leaving does not close the vote (25.12.2026). With an explicit leader — the winner, otherwise an automatic 2nd round with a new `endsAt`; for `city_name` the winner is written immediately to `world.cityName`, to events — `vote_update {reason:'all_voted'|'timer', round, runoff, winner, cityName}`. The manual `admin:closeVote` remains for early closing. Old ballots without `endsAt` are closed by turnout.
- UI: in the voting block `⏱` a countdown and the caption "Will close itself when all residents have voted or the timer expires". AI: `voting.ballot.endsAt`/`secondsLeft`, a prompt rule about auto-close.
- **Vote result (22.12.2026):** at a turnout of 6/6 votes the auto-close `all_voted` fired, the winner was written to `world.cityName`, event `vote_update`. Tests: 56 suites / 1139 (case of the timer, auto-close and a 2nd round by timer).

## Town hall built: construction board removed, news, vote launched (22.12.2026)

- **Town hall completed** 22.12.2026 at 18:37:51 UTC (**21:37 MSK**), `progressMs 1800000`, `status: completed`; contributors — by the public contributions journal.
- **Construction board removed:** `ConstructionLayer` draws tile 844 only when `status === 'building'`; `boardsFor(true)`/`boardAtOrActiveTile(..., true)`/`isStaticBoardTileBlocked(..., true)`/`allBoardDef(..., true)` exclude `board:town_hall` after completion; `movement.ts` and `agentApproach.ts` get `isTownHallCompleted(...)` — the cell `(53,19)` is passable again; clicks/the "Read the construction announcement" button disappear (`Game.tsx`, `PixiGame.tsx`).
- **Contributions closed after construction (for AI and humans):** `canContributeToConstruction` returns false for a completed construction; `perception.constructions[]` for completed gives `need:{0,0,0}`, `canContribute:false`, the landmark — "construction is completed. Contributions are no longer accepted"; `agentPrompt` dynamically **removes** the line `{\"type\":\"build_deposit\"}` and all reminders "choose build_deposit right away"/contribution rules if there are no active (`status:'building'`) constructions; the validator still rejects a contribution to a completed one. Test: `constructionActions.test.ts` "completed construction is closed for contributions".
- **News at the town hall:** `world.news: []` (old worlds get `[]`), `news.ts` (validator, `createNewsItem`, `appendNews`, up to 1000 characters, default author "City Administration"), `admin:postNews {\"text\",\"author?\"}` (only on pause). In the "🏛 About the city" panel at the town hall — a block "📰 City news" (newest on top, author and MSK time); in `AgentPerception.news` (newest on top, up to 30) and a neutral rule in the prompt only when there is news. **First news published:** "The town hall was built on 22.12.2026 at 21:37 (MSK) by the citizens: Lucky, Bob, Grisha, Pete, Stella, Alice."
- **Auto-news about a mechanic vote win (23.12.2026):** `news.ts:mechanicUnlockedNewsText(mechanic, now, optionLabel?)` — the text "Residents voted for «<option>»: now … (date/time MSK)"; for `lands` — "…now plots can be bought at the town hall and private houses built", for `boards`/`mill`/`public_house` — their own wording, for an unknown mechanic — a fallback by label. Published automatically once on unlocking: in `Game.tick` (auto-close of the vote) and in `admin:closeVote` (manual close on pause), with the `mechanic_news` event. The missed news about the plot vote was published in the live world on 23.12.2026 at 11:27 (MSK): "Residents voted for «Plots for private houses»: now plots can be bought at the town hall and private houses built (23.12.2026 at 11:27 (MSK))."
- **Gathering with a tool from either hand (23.12.2026):** `forage.ts:bestHandTool/bestGatherTool` choose the best tool from `rightHand` and `leftHand` (stone: `hammer_2` → `hammer_1` → `stick`; tree/bush: `stick` → knives; planting: `hoe_2` → `hoe_1` → `stick`; fishing: fishing rod → sharpened → stick). Previously `handTool()` took only `rightHand ?? leftHand`, so with a hoe in the right hand and a hammer in the left the stone gathering failed in the engine ("a stick or hammer is needed"), and the human did not see the reason — now a hammer from the left hand works. `humanGatherNode` got a synchronous precheck of the tool and node readiness (the error pops up as a toast). Tests: `forage.test.ts` (bestGatherTool), `itemInputs.test.ts` (hammer in the left hand), `perception.test.ts`.
- **The plot signpost is removed when house construction starts (23.12.2026):** for a plot with `land.house` (construction or house) `PixiStaticMap` does not draw `signpost.png` (filter by `PLOT_SIGNS`/`ALL_SIGNS`, remount by `hiddenSignKey`), `PixiGame` does not show the hover tooltip for that signpost, and `perception` does not give the AI the `plot_sign_<landId>` landmark. Test: `perception.test.ts` (plot_sign_p1 disappears with a house at p1).
- **The plot owner is visible in the town hall and to AI (23.12.2026):** `landValidator` got an optional `ownerName`; `agent.ts decisionArgs` enriches `lands[]` with names from `playerDescriptions`, `perception.lands[]` gives `ownerName` (fallback from `names`/`ownerId`), the `landsRule` prompt shows `ownerName` and asks to call the owner by name, not by id. In the town hall panel an occupied plot now says `bought: <Name>` (instead of `occupied`), the hover label of a bought plot — `Plot "Name" is already bought: <Owner name>` (if the name is known); when construction starts the label is still hidden. Tests `perception.test.ts` (ownerName and the label).
- **The hammer_2 recipe fixed (23.12.2026):** the full `hammer_2` craft coincided with `fishing_rod_2` (1 stone + 1 stick + 1 rope) — because of this the experiment with that set always chose fishing rod 2. Now `hammer_2` (full): **2 stones + 1 stick + 1 rope** (`needsHammer: true`); `upgrade_hammer` unchanged: `hammer_1` (in the inventory) + 1 rope. The set 1 stone + 1 stick + 1 rope is now unambiguously `fishing_rod_2`. The experiment for upgrade recipes accepts both "tool + material" (`hammer_1 + rope` → `upgrade_hammer`) and "material only" (`rope` if `hammer_1` is in the inventory); the hammer for the work can be in either hand (left/right). Locked in by tests `crafting.test.ts` / `itemInputs.test.ts`.
- **Gem from the quarry and tool hints (23.12.2026):** the gem chance on a stone existed before too (`rockBonusChances`: `hammer_1` — 5% gem and 25% a third stone; `hammer_2` — 10% and 50%; stick/hands — 0%), but the drop was silent. Now `Player.completeWork` on a lucky roll writes to activity: `💎 What luck! A real gem fell into the rock debris for you!` (if the pocket is full — "…fell to the ground at your feet!"), emoji 💎 and keeps the message for 8 s instead of 4. A hint after the work was also added: `forage.ts:betterToolHint(kind, usedTool, available, nodeKind?)` — if you have (in hands/pocket) a tool better than the one used, the time message (gathering/planting/fishing) gets added `💡 It seems with a hammer/fishing rod/hoe/stick/knife in hand it would have turned out better.`; for a better grade of the same family — "💡 Not bad, but it seems you have a better tool in your backpack.". Works for humans and NPCs (activity is visible in perception). Tests: `forage.test.ts` (betterToolHint), `player.test.ts` (gem + hints).
- **What the house gives in the UI (23.12.2026):** a block `HousePerks` "🏡 What you get along with the house" was added to `ConstructionPanel` — shown in the town hall in the "Plots" section before the list and in the private house panel (during construction "What will be when the house is completed", after completion "Your house — what you have"): the comfort of a home hearth (campfire pies/dishes without the campfire, ~×1.4 faster, tastier), your own garden (3 private garden beds, only the owner can harvest, neighbours can steal), your own corner on the map. The texts are a colourful description of already implemented mechanics (kitchen ×0.7, 3 garden beds, theft).
- **Plot signs after sales open + nice names (23.12.2026):** `plotSigns.ts:plotSignText(name, unlocked, owned)` — before opening the old inscription, after opening a free plot shows "Plot "<name>" is for sale, it can be bought at the town hall", a bought one without a house — "Plot "<name>" is already bought"; used in hover (`PixiGame`), in AI perception (`plot_sign_<id>.description`) and in the landmark name; when building a house the sign is still hidden. `lands.ts`: optional `name`/`description` added to `landValidator`, nice names and descriptions in `LAND_DEFS`/`defaultLands`: p1 "Southern Reach", p2 "Sunny South", p3 "Eastern Dawn", p4 "Northern Source", p5 "Forest Shop", p6 "Quiet Ford", p7 "Western Edge"; helpers `landDisplayName`/`landDisplayDescription`/`houseSiteDisplayName` (live old lands without fields get names from `LAND_DEFS`); the town hall UI shows the name and description instead of `P1`, house headings/labels — "House "Northern Source"" instead of "House p4"; the AI gets `name`/`description` in `lands[]` and the rule to use `name`. Tests: `lands.test.ts`, `perception.test.ts` (text of the signs), `agentPrompt.test.ts`.
- **AI players: buying a plot and building a house (check 23.12.2026):** the path `validateAgentAction → agentApproach (town hall ring) → agent.ts handleInput` was checked; a bug was found and fixed: `case 'build_house'` lost `model` (only `playerId`/`landId` went into `buildHouse`, so any NPC house became `cottage`) — now `model` is passed. Tests `agent.test.ts` ("AI buys a plot and starts building a house": `buy_land → buyLand`, `build_house → buildHouse with model cottage_2`), `landInputs.test.ts` (purchase/construction/models/mechanic gate) — green. Live world: `unlockedMechanics=['lands']`, plots are for sale (700–1000), but NPCs currently have 94–500 gold (Bob 500), so `canBuy=false` for everyone and they cannot buy yet — the mechanic works, they need earnings up to the price; the `canBuy` threshold is `self.gold >= price`.
- **House construction starts without writing off money (23.12.2026):** `buildHouse`/`humanBuildHouse` check the owner and the model, create a `ConstructionSite` `house_<landId>` (`status:'building'`, `storage:{sticks:0,stones:0,gold:0}`, `progressMs:0`, `cost = HOUSE_PRICES[model]`) and set `land.house` with the `kitchen`+`garden` features; **gold is not written off immediately** — the house price is paid by the owner's contributions to the construction (quotas 25/25/50; 10% of accepted gold to the treasury; while the storage is empty, progress does not advance). `ConstructionLayer` while the house is being built draws **one 3×2 construction site set** with the same tiles as the town hall (`TOWN_HALL_SITE_TILES` 759/760/761/805/927/929), at the center of the 4×4 plot (`houseSiteOrigin`: `x + 0.5, y + 1` tiles; 6 tiles, not 16); the progress bar and label `🏗 House pN: %` are given by `PixiGame`; after completion — the full sprite of the chosen model (`cottage`/`cottage_1`/`cottage_2`). In `ConstructionPanel` for a construction the block "To build a house" is shown: the price, **total needed** (sticks/stones/gold by quotas), "can be paid fully in gold — cost", contributed/left by value; the cards are renamed to "Sticks/stones/value left"; the buttons for a house — "Build your house" (instead of "Contribute") in the panel, preview and the bottom button of `Game.tsx`. Private garden beds (3) appear only after the house is completed.
- **Town hall panel scrolls (23.12.2026):** `ConstructionPanel` — `PANEL_CLASS` got `max-h-[90vh] overflow-y-auto` so that the long "About the city" panel (plots, news, voting, construction) scrolls inside the window; the news content is still limited by `max-h-56 overflow-y-auto`.
- **Vote launched:** on pause `admin:startCityNameVote {"enabled":true}`, then `testing:resume`; the name vote is running (8 names from `data/cityNameOptions.ts`, round 1). Closing the round — `admin:closeVote` on pause (if someone does not have >4 votes, a second round opens automatically).
- **The construction pipeline is generalized for future houses:** `build_deposit` got an optional `siteId` (parse/validate/execute/approach); without `siteId` an active construction is chosen to which the player can contribute (the owner for a private one), a completed town hall does not intercept the action; the prompt suggests `siteId` when there are several active constructions; in the "About the city" panel the city blocks (treasury/name/news/voting) are shown only for `kind:'town_hall'`; for a private house the heading is "🏠", the button without "About the city". A test with two constructions (completed town hall + house) in `constructionActions.test.ts`. Remaining for houses: `world.lands`/purchase/creation of a `ConstructionSite` with `ownerId` and geometry — the next stage; the construction core, quotas, contributions, completion and the UI panel are already common.
- **Check:** 56 suites / 1142 tests, `tsc`/build clean, Convex deploy 18:50; the world is running.

## Check

- Tests: `npm test` — 55 suites / 1138 tests; `tsc --noEmit`; `zones.test.ts` — zone invariants,
  `shop.test.ts` — assortments/exchange/capsules, `forage.test.ts`/`player.test.ts` — nodes, rolls, cooldowns.
- User checks: refresh the page after map edits (F5/Ctrl+F5 for PNG assets).

## Accounts, pause and hunger (22.12.2026)

- **Login window** (`src/components/LoginModal.tsx`): opens only by the "Log in" button at the bottom (event `ai-town-open-login`), before that the world can be viewed and characters read. Login 4–16 characters (Latin letters/digits/_), PIN — 4 digits. A new login creates an account in `playerAccounts`; the PIN is stored as a SHA-256 hash. In the header on the right — the badge `👤 login` and "Log out of account".
- **Re-login and session rotation (23.12.2026):** each successful `accounts.login` issues a new `sessionToken`; `login` re-binds the account's existing character (`account.playerId`) to the new token — on pause by patching `world.players`, on the fly with the `rekeyHuman` input; old queued `join` inputs of this account are removed. `joinWorld` on pause also synchronously re-binds the `human` token of its character and does not create a duplicate; `Player.join` with `preferredPlayerId` reuses the existing character (updates the token) and is idempotent for the same token. If localStorage holds a stale `acct:` token, `InteractButton` catches "Session is stale — log in again", clears the token (`clearPlayerToken`) and opens the login window; the "Log out of account" button in the header is a manual reset. The old character (for example, `p:2082` at the town hall) returns to the same owner, a duplicate `p:id` is not created.
- **Progress saving**: `playerAccounts.profile` stores the inventory (including crafting capsules), equipment, gold, `knownRecipes`, hunger, name and the last `playerId`. `Game.saveDiff` synchronizes the profile on every step and on archiving; `joinWorld` passes the profile and `preferredPlayerId` to `Player.join`, so after leaving/reconnecting resources, recipes and the same `p:id` come back (if it is free). The session is the token `acct:<login>:<secret>`, stored in `localStorage['ai-town-player-token']`.
- **Owner account** `lbzk` has been created; the profile `p:2082` is bound to it (gold 2114, 16 occupied cells, recipes `hammer_1`, `hoe_1`, `stone_knife_2`, `fishing_rod_2`, `flour`, `fish_pie`, `apple_pie`).
- **Pause does not tick**: `startEngine` on resuming shifts the world's absolute timestamps by the idle duration (`convex/aiTown/resume.ts`: `lastNeedsAt`, `lastInput`, activity, crafting, work, path, agent timers, construction, plots, nodes, notes, deals). Hunger, crafting and construction continue from the same place; the human is not kicked by the idle timeout.
- **"All talk is about food"**: from `buildConversationContext` the `hunger N/9` was removed (only "Very hungry." remains at ≤3); `needsHints` is silent at 6–9, below 6 — at 5 the warning "Hunger is creeping up (5/9)…", at 1–4 the penalty −10%…, at 0 a faint.
- **NPCs see the construction (verified in the live world 22.12):** in `buildPerception` every snapshot contains `constructions[]` (`town_hall`: `progressPct`, `status`, `storage`, `accepted`, `need`, `canContribute`, `inReach`) and the landmark `construction_town_hall` with `center` (the nearest passable tile of the ring) and the description "Construction "Town Hall": N%. Contribute… with the build_deposit action…"; the system prompt has the `build_deposit` schema and the rule about construction. In live events Pete `p:8` formed a valid plan `build_deposit {sticks:10, stones:5}`, but the contribution was not executed: `parseStoredPlan` in `agentPlan.ts` filtered types by a **second hand-written list**, which did not have `build_deposit`, and silently dropped the action. **Fixed:** the unified list `AGENT_ACTION_TYPES` is exported from `agentActions.ts`, `agentPlan.ts` builds `KNOWN_TYPES` from it; tests — round-trip `build_deposit` in `agentPlan.test.ts` and the full path "plan → approach to the ring → input `buildDeposit`" in `agentApproachExecution.test.ts`. **Live confirmation 22.12:** at 12:35:16 UTC Bob `p:2` after the fix reached the construction and contributed **16 stones** (`buildDeposit` → `build_deposit`, `accepted.stones:16`); at 12:55:15 UTC Pete `p:8` contributed **10 sticks and 5 stones** (`accepted:{sticks:10,stones:5}`). Contributions: Grisha 1000 gold, Bob 16 stones, Pete 10 sticks + 5 stones; `progressMs` 360000→464400 (≈25.8%).
- **Why Pete "stomped around" at the town hall (22.12):** several times he wrote in his thoughts "I can contribute", but the LLM chose only `move` to `(54,19)` / `(53,19)` (the board tile is occupied) instead of `build_deposit`; the validator did not reject the action — the model simply did not produce it. The contradictory instruction "move to landmark.center for construction" was removed from the prompt; now it is explicit: **for a construction do not use move to the center/ring — choose `build_deposit` right away**, the approach to a free tile of the ring is done by itself (`inReach:false` does not interfere). After this Pete contributed (see above).
- **Stella and the empty gift (22.12):** Stella `p:4` at 12:30:52 opened `trade_open kind:gift` to Grisha but offered an empty offer (`items: [], gold: 0`), `confirmTrade` returned "The gift is empty — put items in first", Grisha cancelled the deal — nothing was actually gifted; before that she stood at `(52,20)` outside the construction ring (the tile `(52,19)` was occupied) and in the decision chose gift instead of `build_deposit`. **Fixed:** `validateAgentAction` rejects an empty `trade_offer` for `kind:gift` (test in `agentActions.test.ts`); the prompt states explicitly that `inReach:false` does not interfere with `build_deposit` (the approach to a free tile of the ring by itself), and that an empty gift is not confirmed — do not open a gift without items.
- **Public contributions journal available to AI (22.12):** `constructions[].contributions` is now in every NPC's snapshot: `{playerId, name, sticks, stones, gold, value, rank, isSelf}`, sorted by descending `value` (value in gold equivalent: stick/stone = 10, gold = 1; `rank` 1 = leader; `isSelf` — one's own row). In the prompt — only a neutral description of the snapshot fields (`name, rank, value, isSelf`), without calls to "catch up/call others": the owner wants NPCs to decide for themselves whether to pay attention to the journal. In `ConstructionPanel` the journal is also sorted by contribution and numbered. `accepted` remains an aggregate by type.
- **Construction hover tooltip removed (22.12):** the static progress bar above the site remained, but on hover a second tooltip `🏗 Town Hall: N%` is no longer drawn (`PixiGame.tsx` `tipAt`: for construction `pointer: true, tip: null`).
- Tests: 55 suites / 1138 tests (`account.test.ts`, `resume.test.ts`, `agentPlan.test.ts`, `agentApproachExecution.test.ts`, `agentActions.test.ts`, `constructionActions.test.ts`), `tsc`/build clean.

- **Experiment-upgrade hammer_1 + rope (23.12.2026, ~09:50):** `findRecipesByInputs` now matches an upgrade recipe both by `inputs+baseItem` (hammer_1+rope → upgrade_hammer) and by `inputs` alone (rope). The hammer for crafting is accepted in either hand (`hammerGradeInHand` checks left/right); in the UI `InventoryPanel` a hint was added to choose the tool from the inventory + the upgrade material. `hammer_2` full — 2 stones + stick + rope; `fishing_rod_2` — 1+1+1.

- **Passage at the fishing spot (23.12.2026):** the tiles x19..20, y3 by the shore were invisibly blocked by the collision `objmap[0]=458` (an almost transparent object, visually grass); in `data/gentle.js` the blocker was removed for x19..20,y3 — the passage north at the favourite fishing spot was widened from 2 to 4 tiles (x19..22, y3). Applied to the live world: `testing:stop → admin:refreshMap → testing:resume` (F5 at the client). A cheap option; the logic of spacing/queueing in narrow places (reservation/avoidance) is in the backlog as an expensive option.

- **House p4 shifted to the water + garden beds to the right (23.12.2026):** p4 "Northern Source" was moved 2 tiles left (land/site `x=26`, footprint x26..29×y0..3, surroundings — river/grass, not water), the garden beds `garden_p4_1..3` were moved to `x=32, y=0..2` (accessible grass to the right of the house, can be approached from the south/east). The house is still impassable: `blocked()`/`isConstructionTileBlocked` block the whole construction footprint (including a completed house) — you can't get inside. `LAND_DEFS` p4 x=26, `PRIVATE_GARDEN_OVERRIDES.p4`; the p4 signpost was moved to (26,0); live world: `testing:stop → admin:relocateP4House → admin:refreshMap → testing:resume`. Tests `house.test` (p4 slots), `lands.test` (p4 x=26).


## Bulletin board moved to (12,12) (23.12.2026)

- At the owner's request, board `board:0` was moved from `(8,12)` to `(12,12)` "with all attributes and settings": bg tile `844` (layer `bgtiles[1]`) and collider `367` (`objmap[0]`) were moved into `data/gentle.js` and the editor copies `src/editor/maps/gentle.js`, `gentle-full.js`; `BOARD_POSITIONS[0]` and legacy `BOARD_POS` → `(12,12)`, approach `(12,13)`; id `board:0`, notes/limits/TTL/clicks/approaches unchanged. The old cell `(8,12)` is freed (that's now garden bed p6 per the owner's plan), the new `(12,12)` is impassable; active tiles (11,12)/(13,12)/(11,13)/(12,13)/(13,13). In `PixiStaticMap` the board is drawn from the map; the live world was updated via `testing:stop → admin:refreshMap → testing:resume`. Tests `board.test`, `boardRead.test`, `boardActions.test`, `affordances.test`, `agentApproachExecution.test` were updated for the new coordinates; `docs/WORLD.md`/`ROADMAP.md` updated.


## Planned layout of houses, zones and garden beds — in production (23.12.2026)

- **House footprints:** `lands.ts:HOUSE_FOOTPRINT_POS` — p1 `(39,44)` (x−1), p2 `(48,44)`, p3 `(56,40)`, p4 `(26,0)`, p5 `(15,3)` (x−1,y−1), p6 `(27,20)` (x−1), p7 `(3,13)` (x−1,y+1); `createHouseSite` takes coordinates from there, `land` stays at its previous coordinates (ownership/plaque/town hall). A house may stand offset within its plot's zone; free plots will get a house at the planned spot upon purchase/construction.
- **House zones:** `house.ts:houseZoneRect` — the zone is tied to the **plot** (`land ± 1`), not to the site; `HOUSE_ZONE_OVERRIDES.p4 = {x:25,y:-1,width:8,height:6}` → p4 `x25..32 × y-1..4` (the only changed zone). The rest: p1 `x39–44 y43–48`, p2 `x47–52 y43–48`, p3 `x55–60 y39–44`, p5 `x15–20 y3–8`, p6 `x27–32 y19–24`, p7 `x3–8 y11–16`. `houseZonesFromWorld` looks up the site by `land.house.siteId`/`house_<landId>`/ownerId, without coordinate matching.
- **Personal garden beds:** `house.ts:PRIVATE_GARDEN_LAYOUT` (all 7 plots, verified — 21 cells in their zone on free tiles): p1 `x44 y47/45/43`, p2 `x47 y47/45/43`, p3 `x55 y39/41/43`, p4 `(32,1),(32,3),(30,4)`, p5 `y8 x15/17/19`, p6 `x32 y19/21/23`, p7 `x8 y16/14/12`. `privateGardenSlots` takes the layout by plot id (fallback — west `x-1`).
- **Live world:** the existing houses p2 (`building`, `x48..51,y44..47`) and p4 (`completed`, `x26..29,y0..3`) did not move; `admin:applyPlannedLayout` (pause-only) moved 3 existing garden beds of p4 with their plantings to the new cells (`garden_p4_1`→(32,1), `_2`→(32,3), `_3`→(30,4)), `plantedAt/readyAt` preserved; the board plaque stayed at (12,12). Tests `house.test` (zones from the plot, p4 override, slots), `lands.test` (footprint), `landInputs.test` updated.


## Pause does not tick plant growth — in the UI either (23.12.2026)

- **Server:** `resume.ts:shiftWorldTimestampsOnResume` in `startEngine` shifts `plots[].plantedAt/readyAt` (as well as `nodes.depletedUntil`, `pendingCraft`, `pendingWork`, hunger, construction sites, etc.) by the pause duration `gapMs = now − engine.currentTime`; verified on the live world: after a 55-min pause `garden_p4_1`'s `plantedAt`/`readyAt` shifted by exactly +3 316 678 ms, the stage/remaining growth did not change. No timer abuse during pause.
- **Why it seemed to tick:** the client drew the stage/progress of garden beds and nodes, the `pendingWork/pendingCraft` bars and the "collect/steal" button based on `Date.now()` — the system clock kept running during pause, and the growth bar crawled even though the server would reject harvesting.
- **Fix:** `worldStatus.pausedAt?` — `stopEngine` writes `engine.currentTime` (the moment of stopping in engine time), `startEngine` clears it; `resume.ts:effectiveGameNow(status, pausedAt, wallNow)` returns system time only when `running`, and on `stoppedByDeveloper`/`inactive` — `pausedAt`. `Game.tsx` computes `gameNow` and passes it to `PixiGame` → `ForageLayer` (`now`), and also uses it for `plotStage`/`nodeReady`, the interaction button, and board note TTLs. `ForageLayer` no longer takes `Date.now()` for plants/nodes/character progress — on pause growth freezes visually and continues from the same point after resume.
- **Tests:** `resume.test.ts` — "shifting by the pause preserves the stage and remaining growth" (without the shift a garden bed on pause would have become ripe) and `effectiveGameNow` (running → wall, paused/inactive → pausedAt).


## Character cast v2 — in production (23.12.2026)

Approved roster and visuals:
- **Amelie** — f3 (formerly p:0 Lucky)
- **Uwe** — f4 (formerly p:2 Bob)
- **Scarlett** — f8 (formerly p:4 Stella)
- **M. Cooper** — f6 (formerly p:6 Alice)
- **Father Kell** — f5 (formerly p:8 Pete)
- **Jerry Boyle** — f7 (new, p:6712 / a:6713)

What was done:
- `data/characters.ts`: 6 `Descriptions` in an order matching the indices of the old NPCs (0–4) and the new Boyle (5); in `identity` — the character's core (~600–800 characters), in `plan` — the goal/current available task.
- **Decision prompt:** `decisionArgs()` in `agent.ts` passes `identity`/`plan`; `agentOperations.ts` accepts them (optional) and passes them to `buildDecisionMessages`; `buildSystemPrompt` adds the block "You are playing a character: … / Your goal: …" (if provided). The full card isn't dumped into the system prompt — only the core.
- **Conversation prompt:** `agentPrompts` in `convex/agent/conversation.ts` adds `Your goal: …` after identity.
- **Live world migration:** `admin:migrateCharacterCastV2` (requires the engine stopped): updates `playerDescriptions` (name, identity, sprite), `agentDescriptions` (identity, plan), author names in `world.notes`, clears memory/embeddings of the old NPCs (a new character doesn't drag along the old soul), queues `createAgent` for Boyle (Descriptions[5]). After `testing:resume` Boyle was created as `p:6712`/`a:6713`.
- Tests: 60 suites / 1338 tests passed; `tsc --noEmit` clean; `npm run build` OK; Convex functions deployed 18:27.
- The live world is switched to the new cast; `worldStatus.status = running`, `pausedAt = None`. After the work is finished the game is paused until the go-ahead for a world wipe.


## World wipe for cast v2 (23.12.2026)

By the owner's command, after approval of cast v2, a full reset was performed:
- `admin:resetWorld` → `testing.wipeAllTables` (all tables except `embeddingsCache`; accounts/sessions are cleared too — on sign-in the login is created anew).
- `convex run init`: fresh world, 6 NPCs with the new cast (Amelie p:0/f3, Uwe p:2/f4, Scarlett p:4/f8, M. Cooper p:6/f6, Father Kell p:8/f5, Jerry Boyle p:10/f7).
- State of the fresh world: `status=running`, `constructions=[town_hall building]` (progress 0, storage 0), `lands=[]`, `unlockedMechanics=[]`, `council.gold=0`, `cityName=None`, `voting.enabled=false`. NPCs start with empty pockets and gather resources themselves.
- Frontend: `systemctl --user start ai-town-web.service` (Vite :5173, LAN 200); the `lbzk` account after the wipe is recreated if needed.


## Incident 23.12.2026: the engine stalled after a decision — truncated emoji

Symptom: the world was `running`, but `engines.currentTime`/`processedInputNumber` stood still and new decisions weren't coming; in `convex logs` — `Uncaught Error: Received invalid json: unexpected end of hex escape at line 1 column ...` from `aiTown/main:runStep` → `saveStep`. Cause: `.slice(0, N)` over UTF-16 cut a surrogate pair of an emoji (e.g. `🪨`) in `shortThought`/`activity.description` or `rawReply`/`eventJson`; a lone surrogate in a string broke Convex's JSON transport at `ctx.runMutation(saveWorld)`. Treatment: `convex/util/text.ts` (`safeSlice`, `stripLoneSurrogates`), applied in `agentPlan.ts:shortThought`, `agentOperations.ts` (desc/error/rawReply/notice), `events.ts:eventJson`, `itemInputs.ts` (excerpt), `agent/memory.ts`; tests `convex/util/text.test.ts`. After the fix the engine is `running`, lag ~1 s; 61 suites / 1341 tests passed. The model has nothing to do with it: Qwen answers ~10–12 s/decision, 6 NPCs on one slot give a cycle of ~60–70 s.


## v1.0b tail finished by Hermes (24.12.2026)

The `das-159` audit gave a red verdict, but the finding was false (`mechanicCycleTick.test.ts:131` checks the ballot after completed lands — there it really is boards+mill). The owner handed the rest of the queue to Hermes; without a coder, the following were done and merged into `main`: `das-159` + `das-172` (mechanic cycle in `Game.tick`/`closeVote`), `das-160…164` (two new boards, gating in perception/agent/movement/UI, dynamic board tiles and windmill animation), `das-165…169` (`millInputs.ts`: loading seeds/flour/stealing, `humanMill*`, task queue, `advanceMill` tick, `MillPanel`, agent actions/approach/perception and mill prompt lines), `das-170…171` (`accounts.register`, "Create character" in `LoginModal`). `convex dev --once` — functions ready 05:37:02 UTC; tests **68 suites / 1551**; queue `das-159…172` — `done`, the conveyor is left paused pending the owner's decision.


## City name cleanup (24.12.2026)

Per the owner's word, the name that won the 22.12 vote was removed from all materials: NPC prompts and core descriptions, documentation, tests, notes, character cards, the skill and memory digests. It remained **only as one of the options** in `data/cityNameOptions.ts` (for future votes). In character cards the wording "moved to …" was replaced with "a quiet town in the middle of nowhere" / "in this town"; in the live world after the 23.12 wipe `cityName` is not set.


## Clarity of construction contributions (24.12.2026)

Incident: Jerry Boyle, seeing the town hall's contribution log (Grisha — 1000 gold, rank 1), `storage` = 0 and the `need` field, decided that "Grisha eats all the gold and doesn't give any stones." In fact Grisha's 1000 gold is 88% of the accepted value (1140) and ~20% of the construction progress (1000 gold = 360 000 ms out of 1 800 000); a contribution is a gift to the town, not a levy.

Fixed in the NPC snapshot and prompt:
- `PerceptionConstruction`: the ambiguous `need` removed; added `spent` (how much of what was contributed has already been spent on `progressPct`), `acceptedValue` / `spentValue` / `remainingValue` (value in gold equivalent: total contributed / already converted into progress / remaining until completion; `remainingValue` is covered by sticks, stones or gold), `canStillContribute {sticks, stones}` (quota limit, optional). `storage` is explicitly the remaining stock in the warehouse, `accepted` — total contributed over all time.
- `agentPrompt.ts`: the construction rule was rewritten — the contribution log shows who **gave** how much; `storage=0 with progress>0` is normal (contributions turned into progress); `remainingValue` is not a "gold debt"; the largest contribution is a donor, not grounds for accusation.
- `ConstructionPanel`: quota limits and full payment in gold are worded separately; the label "Remaining by value (gold or resources)"; added an explanation that the warehouse is only what hasn't been spent yet.
- Tests: `constructionActions.test.ts` (the "Grisha 1000 gold" case), `perception.test.ts`, `agentPrompt.test.ts` — 124 passed; full run 68 suites / 1552; deploy `06:25:58 UTC` functions ready; world running. GitHub issue [#1](https://github.com/lobzik-88/2D-AI-Sandbox/issues/1); lesson for affordances — `docs/AI-PLAYABILITY.md` → "Construction snapshot: contribution ≠ levy".


## Memory of a gift (24.12.2026)

`itemInputs.confirmTrade`, after a successful settlement of `kind: 'gift'`, queues the `agentRememberGift` operation for the recipient NPC: `rememberObservation` with `kind: 'gift'`, importance 4, text `🎁 <giver name> gave you <items/gold>.`. The message lands in `memories` of the next decision prompt (rule in `agentPrompt.ts`: a real gift, you can react to it, but it's not a debt). `kind: 'gift'` added in `convex/agent/schema.ts`; `pickPromptMemories` and `agentOperations` let it through; gifts are not deduplicated. A human recipient so far only gets the item in their inventory. Tests: `giftReceiverConfirm.test.ts`, `memoryDedupe.test.ts`, `agentPrompt.test.ts`; deploy — after the run.


## Fishing spot cooldowns (24.12.2026)

A shared (not personal) cooldown per fishing spot — 5 fixed spots `fishing_1…fishing_5`; state in `world.fishingSpots` (`Record<spotId, {streak, lastCatchAt, cooldownUntil?}>`), module `convex/aiTown/fishing.ts`:

- Only fish **actually caught and added to the inventory** are counted; failed attempts don't advance the streak.
- 2 catches at one spot in one streak → the spot goes on a **10-minute** cooldown (`FISHING_COOLDOWN_MS = 600_000`), the streak resets.
- If **more than 3 minutes** passed between adjacent catches (`FISHING_STREAK_WINDOW_MS = 180_000`), the first is zeroed: the current catch again counts as the first. Exactly 3:00 is still in the window (`>`).
- After the cooldown expires, a new streak starts at 1.
- When on cooldown: `fish` immediately throws an error (before `pendingWork`): **"The fish have left this spot — too much was caught here recently. Come back in N min."** (`N = max(1, ceil(remaining_ms / 60000))`).
- In-flight: if a player started a cast before the second catch, and by completion the spot is already on cooldown — they don't get a third fish, the same phrase is shown in `activity`; `registerFishCatch` ignores calls while a cooldown is active.
- `sample`: `fish` in `itemInputs.ts` determines the nearest spot (`getZoneAt` → `WorldMap.nearestZoneOfKind('fishing', x, y, 2)`), stores `pendingWork.targetId`; `Player.completeWork` on a successful catch calls `registerFishCatch` and writes the `fishing_spot_cooldown` event when the cooldown starts; `humanFish` checks the cooldown immediately and returns a `ConvexError` as a toast.
- NPC snapshot: `landmarks` of kind fishing get `fishingOnCooldown: true` and `fishingReadyInSec`; in `agentPrompt.ts` added the rule "don't pick fish at a spot with fishingOnCooldown=true, pick another or wait" and a note in the `fish` action description. `fishingSpots` is passed in `agentDoSomething`/`buildPerception`.
- World pause: `resume.ts` shifts `lastCatchAt`/`cooldownUntil` by `gapMs` (like `nodes.depletedUntil`), the cooldown is not frozen.
- Tests: `fishing.test.ts` (reset >3 min, exactly 3 min, cooldown, format/minutes, in-flight guard), `itemInputs.test.ts` (`targetId`, cooldown error), `player.test.ts` (2 catches → cooldown, third in-flight without fish, reset >3 min), `perception.test.ts` (fishingOnCooldown/fishingReadyInSec), `agentPrompt.test.ts` (rule), `resume.test.ts` (shift).

## Auto-start of the city name vote after the town hall is built (24.12.2026)

Previously the city name vote was started only manually (`admin:startCityNameVote` on pause) or by a button from the "About the city" panel — after the town hall was built it didn't start on its own (there was no start timer; the only timer was for closing — `endsAt`). Now:

- `voting.ts:autoStartCityNameVote({voting, townHallCompleted, cityName, now})` — a pure function; `Game.tick` calls it every tick right after the town hall construction news. Starts a `kind:'city_name'` ballot of 8 names (`data/cityNameOptions.ts`, `createCityNameBallot`, question "What should the city be called?"), `voting = {enabled:true, ballot}`, timer **1.5 h** (`VOTING_DEFAULT_DURATION_MS = 90 min`), `endsAt = now + 1.5 h`.
- Start conditions: town hall `completed`; `world.cityName` not set; **no open vote** (of any kind); a city name vote has not yet taken place — neither the current nor the `previous` ballot has `kind:'city_name'`. Idempotent: after the start the ballot already exists, it isn't created again.
- "Catch-up" logic: if the town hall is already built and there hasn't been a city name vote yet (as in the live world on 24.12 after the 23.12 wipe), the very first tick after deploy starts it itself — no manual start on pause needed.
- News: `news.ts:cityNameVoteStartedNewsText(now, endsAt, optionsCount)` — "The town hall has been erected (<MSK date>) — voting for the city name has begun, options: 8. Voting will close <MSK date>." is added to `world.news` (id `news:city_name_vote:<now>`); event `vote_started {ballotId, kind, options, endsAt, newsId}`.
- Closing — as before: `autoAdvanceVoting` on the tick (everyone voted or `now >= endsAt`), with no clear leader — a 2nd round; `cityName` is written after the final round. Manual `admin:startCityNameVote`/`admin:closeVote` and the "Initiate vote" button in the panel remain (for custom questions — `kind:'project'`).
- **Live check (24.12.2026 09:52:40 UTC / 12:52 MSK):** after the `convex dev --once` deploy, the live world's tick itself created `ballot_1798105960737` (`city_name`, round 1, open, 8 names, `endsAt` 25.12.2026 12:52:40 MSK), `voting.enabled=true`, the news and the `vote_started` event are in place.
- Tests: `voting.test.ts` (+7: start after the town hall/8 names/1.5 h, doesn't start without the town hall, with `cityName` already set, on top of an open ballot, again after a closed 1st/2nd round, idempotency, after a project vote), `news.test.ts` (+1 news text). Full run: 69 suites / 1573 tests; `tsc` and `npm run build` clean.

## Auto-start of the mechanic cycle (24.12.2026)

Previously the mechanic voting cycle (`world.mechanicCycle`: `boards` / `mill` / `lands`) didn't start on its own: `advanceMechanicCycle` returned immediately if `cycle.active` wasn't set, and `active` was only set by `processBallotResult` on a closed project ballot. In a clean world (after the wipe and the city name vote) mechanics didn't start voting on their own — `nextStageDecision` (startBallot/autoUnlock) was never called in prod.

- `convex/aiTown/mechanicCycleTick.ts`: `advanceMechanicCycle`, with an empty `active`, calls `startIdleStage(world, cycle, now)`. The stage starts itself only if: the town hall is `completed` (`isTownHallCompleted`); the city name vote is finished (`world.cityName` set OR the current ballot is `city_name` with `status='closed'`, including the "0 votes — no winner" case); there is no open ballot; a closed project vote on mechanics without a winner is not restarted (`isMechanicsBallot`: options with `mechanic` or a recognizable tag). Then: ≥2 remaining mechanics → a new ballot (`createNextBallot`: id `ballot_<completed>_<remaining>`, question "Voting on mechanics", options `opt_<mech>`, timer `VOTING_DEFAULT_DURATION_MS` (1.5 h), news "Voting on mechanics has begun: …"); 1 remaining → auto-unlock (`active` + `completed` + `mechanicUnlockedNewsText`); 0 → nothing.
- Order in `Game.tick`: `autoStartCityNameVote` → `autoAdvanceVoting` (closes the city name vote and writes `cityName`) → `processBallotResult` (if a project ballot with a winning mechanic closed) → `advanceMechanicCycle` (in the same tick starts the mechanics ballot). `admin.closeVote` on pause still only closes the round; mechanics start on the first tick after `testing:resume`.
- Also eliminated a duplicate in `completed`: when an active mechanic finishes, `completed = dedupe([...completed, activeId])` — the winner is already in `completed` after `processBallotResult`, previously it was added a second time (and the next ballot id was `ballot_boards-boards_…`).
- Tests: `mechanicCycleTick.test.ts` (+9: start after the town hall + closed city name vote (3 mechanics), cityName without a ballot, town hall under construction → no, open city ballot → no, closed mechanics ballot without a winner isn't restarted, 1 remaining → auto-unlock, all finished → no, no duplicate in `completed`); full run **69 suites / 1582 tests**, `tsc`/`build` clean; deploy `convex dev --once` 10:07:44 UTC. Live world: the city name vote is running (`ballot_1798105960737`, 4/7 votes), `mechanicCycle = {completed: []}`, `unlockedMechanics = []` — nothing started prematurely; mechanics will open in the same tick when the city name vote closes.

## Board: `remove_note` for any note (24.12.2026)

Per the owner's word, the R2D-21/22 restriction "an NPC only removes their own notes" was lifted (`authorId === self` → `authorId === any`): there's a lot of spam on the board, and only a human or the author could remove it.

- `convex/aiTown/agentActions.ts` (`validateAgentActions`, `case 'remove_note'`): the check `note.authorId !== perception.self.id` was removed; only the check that `noteId` exists in `boards[].notes` remains (otherwise `remove_note: unknown noteId`). The engine handler `itemInputs.ts:removeNote` didn't check the author before either (only `nearBoard`), nor did `humanRemoveNote`/the `BoardPanel` UI.
- `convex/aiTown/agentPrompt.ts`: the `remove_note` action line — "remove a note from the board (any one — your own or someone else's; the NPC will walk to the board itself)"; the `boards` rule — "remove_note — remove any note from the board (your own or someone else's — e.g. spam or an outdated announcement)", the "don't delete other people's notes" was removed.
- Tests: `boardActions.test.ts` — `remove_note` of someone else's `n:other` is now `undefined` (valid), `n:unknown` is still an error; `boardRead.test.ts` unchanged. Full run — as part of 69 suites / 1582 tests; deploy 10:07:44 UTC.


## Voting prompt: `myVoteOptionId` — your current vote (24.12.2026)

During the vote run, NPCs re-voted every 1–2 minutes, sometimes without a thought and without a reason. At the same time the `vote` input always passed with `ok:true` — the model wasn't relying on its current vote: the field `myVoteOptionId` exists in the snapshot, but the prompt rule didn't explain it.

Per the owner's word (24.12.2026), a neutral explanation was added to `agentPrompt.ts` (only with an open ballot, like the whole voting rule):
- the `vote` action line: "…one vote per player; myVoteOptionId in the ballot is your current vote; until the vote closes you can change it…";
- the `voting` rule: "myVoteOptionId (if the field is present) — the option you already voted for: this is your current vote, it is counted; voting again for the same option changes nothing, a vote for a different option replaces your vote (while status=open)."

Test: `voting.test.ts` — in the test "prompt: vote appears only when an open vote is enabled" checks of both phrases were added; 69 suites / 1582 tests, `tsc`/build clean; deploy `convex dev --once` 10:51:28 UTC.

## Voting timer reduced to 1.5 hours (24.12.2026, owner's decision)

24 h for a vote is overkill: in a day NPCs eat through all the sandbox content, and the timer is only insurance against non-voters. Facts from 24.12: the city name vote opened at 12:52:40, the first 5 votes came in over 18 min (12:54–13:10), the sixth — on the 74th min; one non-voter held the mechanic cycle (`unlockedMechanics=[]`, `lands=0`) until 25.12 12:52. Pace: ~240 decisions/h, 17 notes/h, 19 removals/h, 58 reads/h, 3.5 trades/h, 13 "ate"/h — per day ~5.8 thousand decisions and ~400 notes.

- `voting.ts`: `VOTING_DEFAULT_DURATION_MS = 90 * 60 * 1000` (1.5 h; was 24 h) — applies to `createBallot` without `durationMs`, `createCityNameBallot`/`autoStartCityNameVote`, `validateVoteProposal` without `durationMs`, and the 2nd round (`closeBallot` creates a runoff without `durationMs` → also 1.5 h).
- `mechanicCycleTick.ts:createNextBallot` — `durationMs: VOTING_DEFAULT_DURATION_MS` (was hardcoded 24 h).
- `admin.ts:setVoteEndsAt {endsAt?|durationMs?}` — a new pause-only mutation: move the deadline of an open ballot (for playtesting).
- The manual form in the UI (`ConstructionPanel`) is untouched: opens with 24 h, range 1 min–168 h.
- Tests: `voting.test.ts` — `VOTING_DEFAULT_DURATION_MS === 90*60*1000` and `endsAt = now + 1.5 h`; `mechanicCycleTick.test.ts` — `endsAt` of the starting mechanics ballot = `now + 90 min`; 69 suites / 1582 tests, tsc/build clean; deploy `convex dev --once` 11:14:54 UTC.
- **Check of the timer and the auto-start of the cycle (24.12.2026):** `testing:stop` → `admin:setVoteEndsAt` → `testing:resume`: the vote closed automatically (`reason:all_voted`), `world.cityName` was written. In the same tick `startIdleStage` opened the mechanics ballot (3 options: boards / windmill / plots, `endsAt` +1.5 h) and the `mechanic_news` news item. There was no second round.

## Windmill: construction props at the foot instead of a construction site (24.12.2026, owner's word)

The owner's question during the windmill vote: "will there be a construction site at the windmill's place? I'd prefer that construction props simply appear at the foot of the non-working windmill, and that the construction mechanic works too". Before: with `unlockedMechanics` containing `mill`, the tick creates `social_mill` (x2,y28,6×6, cost 2500), and `ConstructionLayer` drew a standard 3×2 construction site (`TOWN_HALL_SITE_TILES`) on top of the windmill centered on the site — i.e. "construction" right on the windmill's body.

Now:
- `convex/aiTown/construction.ts`: `MILL_SITE_PROP_TILE_IDS = [760, 927]` (a pallet/crate with boards and a shovel from the tileset) and `millSitePropPositions(site)` — centered on x (`site.x + floor(width/2)`), two cells under the lower edge (`y = site.y + height`, `+1`). For `social_mill` (2,28,6×6) these are tiles **(5,34)** and **(5,35)** — the owner's choice (D5/D6), walkable grass (per objmap) outside the construction outline; the windmill's door is not blocked.
- `src/components/ConstructionLayer.tsx`: for `kind:'mill'` in `building` status only these two prop tiles are drawn; the 3×2 construction site is no longer overlaid on the windmill. The non-working windmill itself is as it was (animated sprite `windmill.json`, `animation: static`); after completion `pixels_large` is enabled (the existing `millRestored` mechanism).
- **The construction mechanic did not change:** `social_mill` 6×6, cost 2500, contribution with sticks/stones/gold (the treasury pays automatically), the interaction/approach ring (`constructionInteractionTiles`: bottom y=34 x2..7 — right at the foot), `completed` → `world.mill.restoredAt`, the news "Residents restored the windmill…", the windmill animation; `mill_load`/`mill_take`/`mill_steal` and `MillPanel` work as before.
- Test: `construction.test.ts` — `millSitePropPositions({2,28,6,6})` = `[(5,34,760),(5,35,927)]`, tiles are outside the outline and walkable (objmap). 69 suites / **1583** tests; `tsc`/build clean; deploy `convex dev --once` 11:47:29 UTC.

## Windmill under construction: passage to the quarry and the plaque (24.12.2026, owner's remarks)

The city development vote closed by timer at 15:46:53 MSK (Father Kell never voted: 6/7, windmill 4/7), in the same tick: `unlockedMechanics = ['mill']`, `social_mill` (x2,y28,6×6, cost 2500) was created in `building` status, the news "Residents voted for "Restoration of the windmill"…", the treasury began paying into the construction.

**1. Blocking of the passage to the quarry.** `isConstructionTileBlocked` blocked the whole `social_mill` rectangle 6×6 (x2..7, y28..33) — a BFS over the map (objmap + construction outlines) showed: 70 tiles, the entire quarry (x0..4, y37..41) and the approaches to the stone nodes (1,39)/(2,39), cut off from the vegetable garden (16,31). Fixed: in `construction.ts:isConstructionTileBlocked` a site with `kind === 'mill'` is skipped (`continue`) — the windmill's body is already covered by its own colliders in objmap, and the props at the foot lie on grass and are not blockers. After the fix 1916 tiles are reachable again (as before the construction); at 15:55:36 MSK Uwe is already standing at (2,39) "Mining stone 🪨". Test: BFS "vegetable garden → tiles near the stone nodes" in `construction.test.ts` (69 suites / **1584**; deploy 12:51:36 UTC → 15:51 MSK).

**2. The "Abandoned windmill, for sale soon" plaque at the construction site.** Owner: "at the windmill's construction site there's still a plaque about an upcoming sale". Introduced `data/plotSigns.ts:millSignState(constructions, millRestored)` → `'hidden' | 'restored' | 'abandoned'`: while `social_mill` is in `building` — `'hidden'`; after restoration — `'restored'`; before — `'abandoned'`. Applied in three places:
- `PixiGame.tsx`: `hiddenSignIds` includes `'mill'` when `hidden` → `PixiStaticMap` filters the signpost sprite (168,1120) and remounts by `hiddenSignKey`; hover over the plaque doesn't trigger (`hiddenSigns.has('mill')`);
- `perception.ts`: when `hidden` the `plot_sign_mill` landmark is not returned (7 of 8 plot_sign markers remain); when `restored` the plaque description for the AI is now `MILL_RESTORED_SIGN_TEXT` ("The windmill has been restored…"), not the outdated "for sale soon";
- `plotSigns.ts` — the single source of state for the UI and the AI (like `plotSignText` for plots).
After the construction is finished the plaque is visible again with the text "The windmill has been restored". Test: `perception.test.ts` — hidden when `building` (7 plot_sign, no `plot_sign_mill`), restored text when `completed` (69 suites / **1585**; deploy 12:55:27 UTC → 15:55 MSK).

## Windmill completion news: "on donations and taxes" (24.12.2026, owner's word)

Owner: "will there be a news item that the windmill construction was completed on donations and taxes? If not, it needs to be done". Before: when `social_mill` was completed, `Game.tick` produced the news `Residents restored the windmill (MSK date).` — without names and without mentioning taxes.

Now: `news.ts:millRestoredNewsText(contributions, now)` (used in `game.ts` in the block `millSite.status === 'completed' && world.mill.restoredAt === undefined`):
- separates contributions: entries with `playerId === 'treasury'` or `name === 'Казна'` are summed into "taxes from the treasury" (`gold`), the other non-zero contributions give a list of donor names (no duplicates, order of first contribution, zero ones skipped);
- both sources: `The windmill has been restored with donations from townspeople (Grisha, M. Cooper, Uwe) and taxes (694 gold from the treasury) (24.12.2026 at 16:xx (MSK)).`
- donations only: `…with donations from townspeople: Amelie (MSK date).`
- treasury only: `…with taxes from townspeople: 694 gold from the treasury (MSK date).`
- empty: the old text `Residents restored the windmill (MSK date).`
The human player's name (Grisha, `p:51`, contribution 500 gold + 24 sticks + 38 stones) lands in the list first. Test: `news.test.ts` (+1; 69 suites / **1586**). Deploy `convex dev --once` 13:06:38 UTC (16:06 MSK) — before the construction finished (progress 81.8% at 16:05).

**Check of the windmill completion (24.12.2026):** `social_mill` is completed (`progressMs 1800000/1800000`), in the same tick the news `news:social_work:mill:…` was created; the sum of the tax part (723) confirmed that the text is computed dynamically from `contributions` at the moment of completion; the news appeared on the board.

## Board audit and the windmill bug (24.12.2026)

**Bulletin boards (fixes from the audit):**
- **Word length limit `NOTE_MAX_WORD_CHARS = 75`** (`convex/aiTown/board.ts`; owner's word: "we'll cap it at 75 characters… total across all notes ~54K, the server will swallow that"). The first impulse was a general `NOTE_MAX_CHARS = 300`, the owner replaced it with a per-word limit: 50 words × 75 = up to ~3.8K characters per note (theoretical maximum 3799), for 12 active notes ≈ 45K, with headroom "around 54K". `validateNoteText`: empty → "Empty note"; >50 words → "Too long — no more than 50 words"; a word >75 → "Word too long — no more than 75 characters". `BoardPanel`: `postEnabled` accounts for `maxWordLen ≤ 75`, counter "words/50 · word max/75" (turns red when exceeded); the `post_note` prompt line — "≤50 words, word ≤75 characters". Tests `board.test.ts` (+4: exactly 75 — ok, 76 — rejected, 50×75 — ok, a long word among short ones — rejected).
- **`removeNote` input no longer stays silent:** `itemInputs.ts` — first a check that an active note with such a `noteId` exists; otherwise the error "Note not found or already expired", the `note_removed` event isn't written. Test `itemInputs.test.ts` updated (was "does not throw", became "throws… no event").
- **The static construction board does not accept note mutations:** `humanPostNote`/`humanRemoveNote` (`convex/world.ts`) require `boardId` among active and non-static boards (`!b.staticText`) — previously `boardId: 'board:town_hall'` passed the id check, and `boardDef()` silently substituted it with `board:0`. Now "Board not found". (Couldn't be reproduced through the UI — the static panel has no form.)
- Not changed (deliberately): the shared notes channel without board binding (fixed by the test `boards share one notes channel`); `read_note` resets `isNew` for all notes at once (`lastBoardReadAt = now`) — it's a "mark that the board has been read", not about a single note; the human client receives `world.notes` in full — "not visible from afar" only in the UI.

**The windmill bug "one seed ticks the grinding" (owner's word: "loaded 9 more seeds and instantly got 5 flour"):**
- Cause: `mill.ts:advanceMill` accrued `progressMs += now − startedAt` **always**, even when the cell had fewer than a pair of seeds (the windmill isn't actually grinding). With one seed progress accumulated for minutes; loading 9 more seeds (10 = 5 pairs) converted all 5 pairs into flour at once.
- Fix: `canGrind = seeds >= 2 && flour < capacity`; if not grinding — `progressMs = 0`, `startedAt = now` (idle time doesn't accumulate, an unfinished cycle is reset); after the while loop, if there's nothing more to grind (seeds <2 or the cell is full) — `progressMs = 0`. `loadSeeds` for an existing cell: if it was idle (`seeds < 2`), the cycle starts anew (`progressMs = 0`, `startedAt = now`), otherwise progress and `startedAt` are preserved. Multi-flour output for a long tick (10 s → 2 pairs) is preserved.
- Tests `mill.test.ts` (+3: idle with one seed doesn't accumulate progress, loading 9 → 5 flour in 25 s, not instantly; the remainder of progress resets on the last pair; loading into an idle cell starts from a clean cycle). 69 suites / **1593** tests; tsc/build clean; deploy 13:43:38 UTC (16:43 MSK).
- Check after deploy: all cells have `progressMs = 0` (accumulated reset), `flourMilled = 30`; the cycle waits for `flourMilled ≥ 40`; flour steals 0.

### 24.12.2026 (later): a hanging conversation invitation (NPC talk_decline was lost)

- Symptom: Grisha (human) invited Jerry Boyle via `startConversation`; Boyle replied `talk_decline` ("That Grisha again, trying to chat..."), but the conversation didn't close — Grisha "stood there and couldn't gather anything" (`tickQueue` for a human does `return` while `world.playerConversation(this)` finds a conversation); other NPCs also got the rejection "already in a conversation", and `enqueueTasks` (walk_to + harvest_plot) returned `ok:true` and didn't execute. Only relogging helped.
- Cause: the model puts `record_thought` before the answer: `valid: ["record_thought","talk_decline","record_thought","activity"]`. In `Agent.tick` the `if (invitedNow)` branch looked only at the **first** action of the plan (`shiftPlan`), didn't find talk_accept/talk_decline, discarded the whole plan and lost the answer; the invitation stayed `invited` forever. (An early check at the start of `tick` kept the plan if the answer was somewhere in it — but the plan consumer didn't execute it.)
- Fix (`convex/aiTown/agent.ts`): in the `invitedNow` branch we skip `record_thought`/`wait` actions, keeping the remainder of the plan (`this.plan = rest`), and execute the first `talk_accept`/`talk_decline` we reach; non-answer actions (as before) discard the plan and go to a new decision.
- Also `conversation.ts:Conversation.start`: the error message for a busy invitee is now `Player ${invitee.id} is already in a conversation` (was `player.id` — confusing in the logs: "already in a conversation" was written about the inviter).
- Tests `conversationInviteDecision.test.ts` (+2: `talk_decline` after a leading `record_thought` is executed; `talk_accept` after `record_thought`+`wait` is executed). 69 suites / **1595**; deploy 18:57:34 MSK.
- Live (18:57): world running, `p:51` in the world; `flourMilled` 42 → at 18:53:27 the ballot `ballot_mill_boards-lands` "What will the town do next?" auto-started (Bulletin boards / Plots for private houses, until 20:23:27); at 18:57:24 M. Cooper (`p:6`) started a conversation herself — starting conversations works.

### 24.12.2026 (evening): the work timer lies if the client clock is behind

- Symptom (owner's word): "I'm drawing water, holding a fishing rod and a pickaxe, the timer shows 15 sec, but the water is drawn in the standard 5". The server (`activity`: "Done in 5.01 s") counts correctly; his Windows clock was behind the server by ~9–10 s (server 19:10:27 MSK, PC 19:10:18) — the client drew the remaining time as `pendingWork.until − Date.now()` by the local clock: 5 + 10 = 15 s.
- Fix: server time for the UI's game timers. `convex/world.ts` — query `serverNow {nonce?}` (returns `Date.now()`, `nonce` once every 30 s from the client so Convex recomputes the query instead of serving a cache); `convex/aiTown/serverClock.ts` — pure `clockOffsetMs(server, client)` / `applyClockOffset(client, offset)`; `src/serverClock.ts` — a module-level correction `setServerClockOffset` / `serverNow()`. `Game.tsx` syncs with the server every 30 s, `gameNow = effectiveGameNow(status, pausedAt, serverNow())`; moved to `serverNow()`: work progress bars (`ForageLayer` default), the crafting timer (`InventoryPanel`), the vote countdown (`ConstructionPanel`), the activity display (`PlayerDetails`), "how long ago" for notes (`BoardPanel`). `Player.tsx` stayed on `historicalTime` for activity emoji (synchronized with the simulation).
- Tests `serverClock.test.ts` (+2). 70 suites / **1597**; tsc/build ✓; deploy 19:13:33 MSK. Live at 19:13: `world:serverNow` responds, world running; vote `ballot_mill_boards-lands`: Boards 3 (Father Kell, Grisha, Uwe) — Plots 1 (Scarlett), until 20:23:27.

### 24.12.2026 (late evening): a completed board/windmill is no longer a construction site

- Bug: at `social_board_west` (10,35), after the construction finished, approaching still opened the construction panel (100% progress + contributions + log) instead of the board; the same for `social_mill` and for the context button next to the windmill.
- Fix: `isCompletedFunctionalSite(site)` in `construction.ts` (`status === 'completed' && kind in {board, mill}`) — such sites are excluded from context interaction (`Game.tsx`, step 3) and from clicking the site (`PixiGame.tsx`); `ConstructionPanel` returns null for a completed board/mill. The board opens via BoardPanel (the board `board:2/board:3` is already active via `installedBoardIds`), the windmill — via MillPanel (click on the windmill/sign + a new "🌾 Windmill" button in the nearby context).
- In `ConstructionPanel`, the construction blocks (progress, remaining, storage, public contribution log) are shown only when `status === 'building'`: for a completed town hall "About the city"/news/plots/voting remain, for a completed house — the house's perks.
- Tests: `construction.test.ts` (+2), full run 70 suites / 1599 tests, `tsc` clean, build ✓, deploy ✓; commit `175c448`, push 0/0.

### 24.12.2026 (night): the "last 5 thoughts/actions" feed shows names, not ids

- `playerRecent.ts`: `describeAction(action, names)` — `talk` → "talking with <name>", `trade_open` → "offering a gift/trade <name>"; without names — the previous id (fallback).
- `world.ts` query `playerRecent` loads the world's `playerDescriptions` and passes the map `playerId → name` to `extractRecentPlayerLog`.
- Answer to the owner's question: NPCs know names — in the snapshot `visible.agents[].name`, `conversationInvite.name`, `myTrades[].partnerName`, owners of garden beds/flour/lands — `ownerName`; the technical id is needed only in action fields (`talk {playerId}`).
- Test in `playerRecent.test.ts` (+1); 70 suites / 1600 tests; tsc clean; build ✓; deploy ✓.

### 24.12.2026 (night): delay after boards 20 → 15 minutes; run speedup to 1 minute

- `BOARDS_TRIGGER_DELAY_MS` = 15 min (was 20; owner's word). `mechanicCycleTick.ts` previously hardcoded `20 * 60 * 1000` in the `boards` trigger — now uses the constant. Tests updated (70/70 in two suites; full 1600).
- New admin mutation `admin:setBoardsBuiltAt({boardsBuiltAt})` (pause-only, via `pausedWorld`) — shift the moment the boards were built for playtesting.
- Check: `testing:stop` → `admin:setBoardsBuiltAt(now − 14 min)` → `testing:resume`; after ~1 min `advanceMechanicCycle` closed `boards` and auto-unlocked `lands` (one mechanic remained → no vote): `unlockedMechanics ['lands','boards','mill']`, `mechanicCycle.active 'lands'`, `completed ['mill','boards','lands']`, 7 plots created (`defaultLands`), the news was published.

### 24.12.2026 (night): Stone knife 2 gives 3 sticks at once

- `gatherYield` (`convex/aiTown/forage.ts`): bush/tree — hands/stick/knife_1/hammer 2 sticks, `stone_knife_2` — 3 sticks. The item description and prompt (`agentPrompt.ts`) updated.
- `bestGatherTool`/`toolScore`/`betterToolHint`: knife_2 is now preferred over the stick and knife_1 for gathering sticks (score 3 vs 2), NPCs get the "a better tool" hint when working with a stick/knife_1 if knife_2 is in hand/pocket.
- Tests `forage.test.ts`: +2 yield table rows, priority and hint cases; full run 70 suites / 1603 tests, tsc/build/deploy ✓.

### 24.12.2026 (night): trade/gift — "−/+" with auto-repeat

- In `TradeWindow` the "−/+" buttons for items and gold now work with holding too: a step immediately on press, then after a 350 ms pause a repeat every 50 ms (≈20/s; 140 gold — in ~7 s instead of 140 clicks), stopping on `pointerup/leave/cancel`; a keyboard click (Enter/Space) — one step as before. `touch-none select-none`, the context menu on long press is disabled.

### 24.12.2026 (night): NPC gift — the memory notification wasn't written because of a detached `scheduleOperation`

- Symptom (24.12.2026): when gifting 140 gold `confirmTrade` returned ok:false `Cannot read properties of undefined (reading 'pendingOperations')`, yet the gold actually transferred, and the gift memory message wasn't written (gift-memories: 0).
- Cause: in `itemInputs.confirmTrade` the method `game.scheduleOperation` was extracted into a variable and called without `this` → `this.pendingOperations` threw a TypeError AFTER `settleTrade`; `runStep` catches the input error and continues the tick, so the mutations were saved but the `agentRememberGift` operation was never queued. The test mock used an arrow function (doesn't need this) and didn't catch the bug.
- Fix: call it as a method `game.scheduleOperation('agentRememberGift', …)`; the mock in `giftReceiverConfirm.test.ts` converted to a method with `this.pendingOperations` (a detached call now fails in the test). 70 suites / 1603, tsc/build/deploy ✓.

### 24.12.2026 (night): the "Star" button → our repository; the setup.sh installer

- `src/App.tsx`: the "Star" button (starImg) on the start screen leads to `https://github.com/lobzik-88/2D-AI-Sandbox` (was — to the upstream a16z-infra/ai-town).
- `setup.sh` (in the repo root, chmod +x): an installer for a clean Linux/WSL2 machine, 9 stages — preflight (Linux, not root, git/node>=22/npm/docker+docker compose/curl/python3, `git ls-remote` of the repo, disk >=5 GB, ports 3210/3211/6791/5173/8099 with recognition of our own containers/frontend/llm-proxy), clone/pull of the repo (`lobzik-88/2D-AI-Sandbox`, main, cleanliness check), `docker compose up -d backend dashboard llm-proxy` + waiting for `/version` + admin key (`generate_admin_key.sh`) + `.env.local` (600; `VITE_CONVEX_URL` localhost or LAN IP), `npm ci` + `npx convex dev --once`, `npx convex run init` only if the world is absent (otherwise a question about a clean world via `admin:resetWorld`), the LLM menu (local :8099 / deepseek chat + local embeddings / deepseek chat + own embeddings / custom / skip) with `npx convex env set` and a chat+embeddings check (from the host `host.docker.internal` is replaced with 127.0.0.1), starting Vite in the background (`frontend.pid`, `frontend.log`), a smoke check and a final summary. Flags: `--dir`, `--repo`, `--branch`, `--llm`, `--dry-run`, `--yes`, `--help`; logs in `~/2d-ai-sandbox-setup-*.log`.
- Verified: `bash -n`, `--help`, `--dry-run -y` for the LLM branches local/deepseek/skip, idempotent recognition of occupied ports; tsc/build clean. A run on a clean VM was not performed.

## Apple trees: public and personal at houses (25.12.2026, option A)

**What was done.** The world has one **public apple tree** and **personal apple trees** at completed private houses with the `garden` flag; the third personal garden bed is abolished (`PRIVATE_GARDEN_BEDS = 2`), replaced by an apple tree. The sprite is `tree_round.png` from the Pixel Village Pack v1 by lazydev (CC0 1.0), copied to `public/assets/spritesheets/apple_tree.png` (32×48). Apples are the item `apple` (value 20, +4 hunger).

### Coordinates

- **Public apple tree:** `x20, y28–30` (owner, 25.12.2026). The interactive tile is **(20, 29)**; the collision of the existing tree tiles `(20,28)` and `(20,29)` in `data/gentle.js` is preserved (this is an impassable zone), the passable approach is **(20, 30)**. The 32×48 sprite is drawn with a "bottom-center" anchor at `(20.5, 30)` and covers tiles 28–29 with its crown; no new collisions were added.
- **Personal apple trees** (`PRIVATE_APPLE_TREE_LAYOUT`, `convex/aiTown/apples.ts`; verified: all 7 are in their house's zone, on free passable tiles, outside the house footprint and not on garden beds):

| Plot | House (footprint) | House zone | Apple tree |
|---|---|---|---|
| p1 | x39..42, y44..47 | x39..44, y43..48 | **x44, y43** |
| p2 | x48..51, y44..47 | x47..52, y43..48 | **x52, y43** |
| p3 | x56..59, y40..43 | x55..60, y39..44 | **x59, y39** |
| p4 | x26..29, y0..3 | x25..32, y-1..4 | **x30, y4** |
| p5 | x15..18, y3..6 | x15..20, y3..8 | **x19, y8** |
| p6 | x27..30, y20..23 | x27..32, y19..24 | **x27, y24** |
| p7 | x3..6, y13..16 | x3..8, y11..16 | **x3, y11** |

The passability of a personal apple tree is like that of a garden bed (the tile is passable, there is no obstacle in pathfinding), but the `AppleTreeLayer` draw layer is rendered **above characters**, so the crown visually overlaps the hero. For p1/p4/p5 the apple tree stands on the former tile of the third garden bed; for p2/p3/p6/p7 it is a separate point in the house zone (the third garden bed was removed).

### Fruiting balance (option A, approved by the owner)

| Tree | Apples maximum | Growth | Start | Timer |
|---|---|---|---|---|
| Public | 3 | +1 every **60 min** | 3 (full) | cumulative; idle when full, starts after the first apple is picked |
| Personal | 2 | +1 every **180 min** | 1 | same; the timer starts on the first tick |

- Calculation: 6 NPCs eat ~180 apples/day (hunger −1/12 min, apple +4); option A gives the public one 72/day + 7 personal ones at 16 each = 112, total **184/day** — roughly equal to the need without excess profit. The original 3/30 (144 + 1008 = 1152/day) was rejected as abuse (≈23 000 gold/day when sold to the tavern).
- The numbers are constants in `apples.ts`: `PUBLIC_APPLE_*`, `PRIVATE_APPLE_*`; easy to tweak after a playtest.

### Mechanic

- **Picking (`pick_apple` / input `pickApple` / `humanPickApple`):** only from the common or one's own personal apple tree; 4 s (`PICK_APPLE_MS`); one pick = one apple; a tile within 1.5 tiles of `(x,y)` is required; for the public one a human goes to the approach `(20,30)`; a busy tree (someone has `pendingWork` on it) — "Busy".
- **Stealing (`steal_apple` / input `stealApple` / `humanStealApple`):** only from someone else's personal apple tree with apples; 5 s (`STEAL_APPLE_MS`); activity "Steals an apple from <name>" (🥷) is visible to NPCs within sight radius; event `apple_stolen` with payload `{treeId, x, y, ownerId, ownerName, itemType:'apple', count:1}`; does not reset the fruiting timer. You cannot steal from the common apple tree (only `pick_apple`); nor from your own.
- **Tick:** `Game.tick` calls `ensureAppleTrees` (idempotently adds the public and personal trees to new houses) and `advanceAppleTrees(..., now)`; a full tree resets `nextAppleAt`.
- **Pause:** `resume.ts` shifts `appleTrees[].nextAppleAt` by `gapMs` — apples do not grow during the pause.
- **Storage:** `world.appleTrees: {id,x,y,apples,nextAppleAt?,ownerId?,landId?}[]` (`serializedAppleTree` in `world.ts`); old worlds get the trees on load; third garden beds with plantings are not deleted, empty ones are pruned (`pruneRetiredGardenPlots`).
- **AI:** in the snapshot `visible.appleTrees[]` (`id,x,y,kind:'public'|'personal',apples,maxApples,ownerId?,ownerName?,isOwn?,canPick,canSteal,nextAppleInSec?`); the action dictionary is extended with `pick_apple {treeId}` and `steal_apple {treeId}`; the validator checks `canPick`/`canSteal`; auto-approach in `agentApproach.ts` (for the public one — the nearest free passable neighbor from `PUBLIC_APPLE_TREE_APPROACHES`, for a personal one — the tree's tile/a neighbor). Prompt: neutral rules and action schemas, without behavioral nudges.
- **UI:** `AppleTreeLayer` (sprite + label `🍎 N` above the crown when `apples > 0`) is drawn above characters; the bottom button "🤝 Interact": "pick an apple" (common/own) or "steal an apple from <name>" (someone else's). There are no map clicks for apple trees (as for garden beds/nodes).
- **Live world:** on pause — `testing:stop` → `admin:applyAppleTrees` (removes empty `garden_pX_3`, adds trees, including `apple_tree_p4`) → check → `testing:resume` (raise the GPU capsule before resume).
- **Files:** `convex/aiTown/apples.ts` (+`apples.test.ts`), `house.ts` (2 garden beds, `pruneRetiredGardenPlots`), `world.ts`, `game.ts`, `player.ts`, `playerQueue.ts`, `itemInputs.ts`, `convex/world.ts`, `resume.ts`, `perception.ts`, `agentActions.ts`, `agentOperations.ts`, `agent.ts`, `agentApproach.ts`, `agentPrompt.ts`, `agent.test.ts`, `src/components/AppleTreeLayer.tsx`, `PixiGame.tsx`, `Game.tsx`, `playerRecent.ts`. License lists: new files were added to `licenses/polyform-files.txt` (155), 4 deleted `chronicle/` files were removed from the list (the tail of the lore cleanup); `NOTICE.md` — CC0 attribution of the sprite.


## 25.12.2026: p4 garden beds lowered by 1 tile (the owner's word)

Both personal garden beds of p4 "Northern Source" were moved down by 1 tile: `garden_p4_1` (32,1)→**(32,2)**, `garden_p4_2` (32,3)→**(32,4)** — the upper garden bed's progress bar/timer stuck out past the top edge of the screen. `PRIVATE_GARDEN_LAYOUT.p4` was updated; `admin:applyPlannedLayout` now moves the p4 beds to (32,2)/(32,4) while preserving plantings; `house.test` tests were updated. Live world — pause-only `testing:stop → admin:applyPlannedLayout → testing:resume`.


## 25.12.2026 (evening): all_voted, inventory defragmentation, flax, renames, stone cooldown

- **`all_voted`:** `autoAdvanceVoting(state, now, eligibleVoterIds)` counts "everyone voted" only if every **current** player from `world.players` has a vote in `ballot.votes`; votes of players who left the world remain in the ballot and are counted when it closes (including by timer) and can be decisive. A player leaving does not close the vote.
- **Inventory overflow:** `addItemsToInventory`, when space is short, first tries `mergeInventoryStacks` (merge incomplete stacks, free cells) and only then considers there is no space. Rewards of `gather`/`harvest`/`steal` go through `grantOrDropItem` (`player.ts`): the remainder that did not fit (stone/stick/gem/seeds/flax/harvest) is placed on the ground at the player's feet (`world.items`), not lost; the player decides whether to pick it up. The activity writes "… didn't fit — fell at your feet".
- **Flax:** new items `flax_seeds` ("Flax seeds", value 20, sold/bought at the shop `shop:0`) and `flax` ("Flax", value 10). Garden beds got `crop?: 'wheat'|'flax'` (absent = wheat); `plantSeed` accepts `seedType` (a human has two buttons "plant wheat"/"plant flax" if both kinds of seeds are present; for AI `plant_seed {plotId, seedType?}`, available kinds — `visible.plots[].plantable`). Flax harvest: **3 `flax_seeds` + 4 `flax`**; stealing — the same items; wheat harvest unchanged (10 `wheat_seeds`). Recipe `rope` = **2 `flax` → 1 `rope`**, `method:'full'`, without a campfire/station and without a hammer (a crafting capsule, unlocked by experiment like a regular recipe). The windmill does not accept flax (only wheat seeds). Flax oil — later. Prompt: neutral rules about `crop`/`plantable`/`seedType` and "flax is not milled".
- **Tool renames** (IDs did not change): `hammer_1` — "Stone hammer", `hammer_2` — "Sturdy stone hammer", `hoe_1` — "Primitive hoe", `hoe_2` — "Sturdy hoe", `stone_knife_1` — "Stone knife", `stone_knife_2` — "Comfortable stone knife"; descriptions were synchronized.
- **Stone cooldown:** `depletedUntil` is not set on stones (a stone can be hit again immediately after the work finishes); the character's personal 5 s cooldown (`Player.gatherCooldownUntil`, serialized, shifted in `resume.ts`) blocks `gatherNode` with the error "Catch your breath: N s more" (and synchronously in `humanGatherNode` with a toast); in `Game.tsx` the gathering button is not shown during the cooldown; in perception `self.gatherCooldownSec`, for nodes `canGather=false`; the AI validator for `gather_node` returns "catch your breath". Branches/bushes still have a 10 s cooldown.
- **Live world:** pause-only `testing:stop` → `admin:refreshShops` (add the `flax_seeds` lot to the `shop:0` stock) → check → `testing:resume` if needed. Old garden beds without `crop` are read as wheat; old players without `gatherCooldownUntil` — as without a cooldown.


## 25.12.2026 (second block): visibility of others for NPCs, board radius, second plot

### Visibility of other players (owner's decision)
- In an NPC's snapshot, other characters (`visible.agents[]`) show only `name`, `activity`, `equipment` (worn outside: clothes and tools in hands, slot order `hat, outfit, sandals, leftHand, rightHand, mittens`) and `goldPurse` — a verbal description of the purse. **Another player's inventory and exact amount of gold do not enter the snapshot** (and are not shown in conversation).
- `goldPurseDescription` and `GOLD_PURSE_TIERS` (`convex/aiTown/perception.ts`), 7 variants:

| Gold | Description |
|---|---|
| 0 | "an empty purse on the belt" |
| 1–49 | "a skinny purse — a couple of coins barely jingle in it" |
| 50–199 | "a small purse with coins — enough for small purchases" |
| 200–499 | "a weighty purse with coins" |
| 500–999 | "a tight purse — the gold noticeably weighs down the belt" |
| 1000–1999 | "a huge purse, it seems there is a whole fortune in there" |
| 2000+ | "the purse is bursting with gold — wealth like that can't be hidden" |

- In conversation (`convex/agent/conversation.ts`, `buildOtherPlayerAppearance`) the NPC sees the same about the interlocutor: what is worn and the purse description; the NPC's own context still contains its own gold/inventory. Prompt: a neutral rule about `visible.agents[].equipment`/`goldPurse` and a prohibition on inventing someone else's inventory/amount.

### Boards: awareness radius
- `BOARD_AWARENESS_RADIUS = 12` (`board.ts`). Outside the radius the board is not in `boards[]` — and there is no notification of new notes either. Within the radius: `newCount`, `notes[{id, createdAt, isNew}]` without author and text. At the board (`inReach=true`): `authorId`, `authorName`, `text`.
- This way NPCs see that there is a new note nearby but have to reach the board to learn the author and read the text; the four boards give different coverage zones. Notification about notes across the whole map (pagers/radios) is **deferred to the backlog** until the technology stage.
- Tests: `perception.test.ts`, `affordances.test.ts`, `board.test.ts`, `agentPrompt.test.ts`.

### Second plot — only after a finished house
- `secondLandPurchaseBlock(lands, constructions, playerId)` (`lands.ts`): if the player already has a plot without a house or the house is still under construction — buying a second plot is rejected with a soft message: "First build a house on the plot «<name>» — it is too early to buy a second plot yet." / "The house on the plot «<name>» is not finished yet — it is too early to buy a second plot yet."
- The check is in the engine (`landInputs.buyLand`), for a human (`humanBuyLand` → `ConvexError` in the plots panel) and at the AI level via `self.lastError` (the action reaches the engine, the error is stored in `lastActionError` and is visible in the next snapshot); a neutral rule was added to the prompt. Players without plots and with a finished house buy the next plot as before.
- Tests: `landInputs.test.ts`, `agentPrompt.test.ts`.


## 26.12.2026: audit "why NPCs don't experiment" and fixes around crafting

Context: a world run on Z.ai glm-4.5-flash; 0 successful `experiment` by NPCs and `knownRecipes=[]` for all six.
Analysis (the brief to the auditor is outside the repo): 5 NPC attempts, none reached the matcher: validation ×2, `talk_accept`
ate the plan ×1, timeout ×2 (92 and 99 s > 60 s). 14:50:48 Scarlett: `experiment {stick:1, stone:1}` — the exact
`hammer_1`, valid, response after 92 s → discarded.

- **`ACTION_TIMEOUT` 60 → 180 s** (`convex/constants.ts`; tail of glm-4.5-flash responses up to 172 s, 11% of decisions longer than 60 s).
- **Composition in the `experiment` error**: `Nothing comes of this (stick 1 + stone 1)`
  (`describeExperimentItems`, `crafting.ts` → `itemInputs.experiment`) — `self.lastError` and outcome memory
  (`🎯 experiment: …`) differ by composition, dedupe no longer merges everything into one record.
- **The "almost" gradient** (`experimentNearMiss`, `crafting.ts`): "Almost: exactly one item is missing." /
  "Almost: one item in the set is extra." — without the recipe and ingredient. Quantitative material error:
  "Not enough materials: stone 2, you have 1" (`planExperiment`, kind `materials`).
- **`self.failedExperiments`** (`Player.failedExperiments`, `perception.self.failedExperiments`, up to the last 5
  compositions) — a guaranteed snapshot block + a prompt rule "don't repeat them". Updated in `agent.ts`
  on `lastInputError` for `experiment`. Reason: `recentObservations` takes the last 10 observation +
  10 conversation, `pickPromptMemories(5)` sorts by importance×exp(-age/3 days) — outcome (importance 1)
  almost never surfaces, one cannot rely on memory.
- **`craft` by a known recipe without a blank**: `validateAgentAction('craft')` no longer requires a capsule
  in `self.capsules` — the `itemInputs.craft` handler can start a new capsule from `knownRecipes`.
  In the prompt: `craft {recipeId}` — an id from `self.knownRecipes` or `self.capsules`.
- **Prompt: recipes with composition**: "You know the recipes: hammer_1: stone 1 + stick 1; upgrade_hammer: rope 1,
  base: stone hammer."
- **Observation for neighbors**: `experiment_success` → `agentRememberCraft` (kind thought, without auto-learning) for
  NPCs within ≤12 tiles: "🎉 Grisha combined stick 1 + stone 1 — it turned out to be a stone hammer."
- **`record_thought` → memory**: `agentRememberThought` (kind thought, dedupe 15 min) — hypotheses survive a timeout.
- **`experiment.items` non-empty**: the prompt has the example `[{"itemType":"stick","count":1}]`.

### Same day, other behavior fixes

- **Late responses after `ACTION_TIMEOUT`**: `agentSendMessage` drops the response if `operationId` is no longer
  the agent's current operation (duplicate utterances); `agentFinishSendingMessage` always counts a message when the conversation is live
  → `numMessages` grows, the 8-message limit triggers (previously 4 at 12 and a 10-minute deadline).
- **Board: note TTL 24 h → 10 min** (`NOTE_TTL_MS = 10*60*1000`), prompt "lives 10 minutes", docs.
- **Hunger ≤1**: `gather_node` for `tree`/`bush` is disabled (validation in `agentActions` + engine `itemInputs.gatherNode`;
  stone is allowed); a rule in the prompt. Reason: at hunger 0 NPCs kept farming sticks.
- **Construction site**: `depositConstruction` instead of "not enough space": "Sticks not accepted: the stick quota is already filled
  (125 of 125). The construction site still needs: stones (up to 122 pcs.), gold (up to 2720)."; on partial acceptance
  "Returned: sticks 5 — the stick quota is already filled (125 of 125)"; `constructionRule` explains that
  `canStillContribute=0` is not "the warehouse is full".
- **Prompt: 💡 tool hint** — if `self.activity` contains "💡 It seems with <tool> in hand
  it would have turned out better" → `equip` the named tool and repeat the work; "a better tool" → the improved
  variant (fishing_rod_2/hammer_2/hoe_2/stone_knife_2).
- **Inventory UI**: when hovering over a cell — a tooltip with the item name at the cursor (flax and stick share one emoji 🌿).

Tests: 73 suites / 1689 pcs. (including `conversationLateReply.test.ts`, `crafting.test.ts` +5, `itemInputs.test.ts` +3,
`agentActions.test.ts` +1, `board.test.ts` +1).


## 26.12.2026 (evening): engine freezes — tick "catch-up" and OCC storm

Symptom: the world freezes for seconds (lag `now − engine.currentTime` 3–13 s, a simple `worldState` query 5 ms → 1–3.5 s),
in the backend log — `Optimistic concurrency control failed` (inputs/worlds/engines/worldStatus) and
`System error executing job ... restart dead worlds`.

- **`runStep` (`convex/aiTown/main.ts`):** if the engine has fallen behind the wall by more than `MAX_SIMULATION_LAG_MS` (2500 ms,
  `constants.ts`) — the engine clock jumps forward without simulating the gap (warn `Engine is ... behind — skipping ahead`).
  Previously a step caught up with time tick by tick (up to 600 ticks = 9.6 s of simulation, ~7–8 ms CPU per tick → seconds of CPU per step →
  new lag → cascade).
- **`Game.maxTicksPerStep` 600 → 160** — the simulation ceiling per step.
- **`restartDeadWorlds`:** `internalMutation` → `internalAction` (`worldsForRestartCheck` query + `kickDeadWorld`
  mutation) — the previous mutation read engines of all running worlds once a minute and conflicted with the per-second
  rewrite of engine by `saveWorld`.
- **Ops:** VM qemu disks (`night-local.qcow2`, `night-ext.qcow2`) were moved from the system SSD `sda` to
  `/archive/vm-disks/` (sdc), the units got `IOSchedulingClass=idle` added — it was their writes that saturated the SSD
  (weighted-ms 300–6000 %, PSI io 15–24 %) and slowed down the Convex host. After the move: `sda` 3 %, lag p50 0.64 s, max 1.3 s
  (2-minute measurement), 0 OCC and 0 skip in the logs.


## 27.12.2026: motivation through need — item requirements of construction sites

Owner: "Need generates motivation" — and gave the first requirement. Now public construction sites
cannot be closed with money/sticks/stones alone: items are needed (`toolsRequired` in `ConstructionSite`,
delivered ones — `toolsDelivered`, status `constructionToolsStatus` → `toolsStatus` in the agent snapshot and in the UI).

| Construction site | Items | Types |
|---|---|---|
| town hall (`town_hall`) | **3 hammers** | `hammer_1`, `hammer_2` |
| bulletin board (`social_board_west/south`) | **1 knife** | `stone_knife_1`, `stone_knife_2` |
| windmill (`social_mill`) | **5 ropes** | `rope` |

- A construction site does not complete (`status` stays `building`) until `progressMs` has reached 100% **and** all
  item requirements are delivered (`constructionToolsSatisfied`; previously `isConstructionCompleted`
  looked only at progress). At 100% without items it "waits for items" and accepts no more
  sticks/stones/gold — with the message "waiting for items: hammer 0 of 3".
- Delivery: a new entrypoint `buildDeposit` with the field `items: [{itemType, count}]` (agent — via `build_deposit`,
  human — the "Deliver: …" button in the construction site panel; `humanBuildDeposit` also accepts `items`).
  Anything beyond what is needed is not taken, a foreign item — rejection with a hint.
- **Shop: ropes are now 3** (was 50; `initialStock.rope = 3`) — so that the ropes for the windmill
  have to be made at least partly from flax (recipe `rope`: 2 flax). Tools (hammers/knives) are not
  sold in the shop — you have to make them yourself (recipe `hammer_1` = stone+stick, `stone_knife_1` =
  2 stones; unlocked by the `experiment` action).
- Prompt: in `build_deposit` and the construction site rule, `toolsRequired`/`toolsStatus` and the `items` field are described,
  in the landmark description of the construction site — "Items to deliver: hammer 0 of 3".
- Tests: `convex/aiTown/constructionTools.test.ts` (8 cases) + updated `construction.test.ts`
  (the town hall in tests completes after the hammers are delivered), `shop.test.ts` (rope 3).

## 27.12.2026 (day): hooks — into the world, not into the prompt (owner)

Narrative "hooks" (why build a town hall) live in the world texts that the agent sees itself:

- **Plot signs** (`data/plotSigns.ts`): before the mechanic opens — "Plot: sale will open after
  the town hall is built" (was "The plot can be bought soon"). Visible in `landmarks kind plot_sign` with
  `description` within the visibility radius (12 tiles) — and as a hint for the human on hover.
- **Windmill sign**: "Abandoned windmill: it can be restored after the town hall is built — if
  the townspeople vote for it" (was "…soon for sale").
- **Bulletin board at the town hall construction site** (`board:town_hall`, `staticText = CONSTRUCTION_BOARD_TEXT`):
  "Construction of the city town hall on donations from townspeople. After construction is complete, in the town hall
  you can buy a land plot, read the news and vote for laws and city decisions."
  Previously this board was only for humans (agent perception filtered it out) — now **static
  boards get into the agent's `boards[]`** within 12 tiles with a `staticText` field (no notes, `notes: []`).
  In the prompt — only the description of the field (`staticText` — a permanent announcement on the board), the "hooks" themselves are not in
  the prompt: let them guess from the world.
- Tests: `perception.test.ts` (new texts), `constructionTools.test.ts` (+`staticText` in boards[] and
  mention of the field in the prompt).

## 27.12.2026: `failedExperiments` taxonomy (audit)

`failedExperiments` was recorded on **any** `experiment` error (in `agent.ts` by `lastInputError`) — including
"Not enough materials: stone 2, you have 1" and other non-composition rejections. On motivational requirements this
became critical: an NPC tries a knife (recipe "stone 2"), has 1 stone → shortage error → "stone 2" got into
`failedExperiments` → the "don't repeat" rule forbade the correct recipe even after mining stone.

- Now the record is in `itemInputs.experiment`, **only** in the `plan.kind === 'no_recipe'` branch (including "Almost"):
  "stone 1 + stick 1" and the like. "Not enough materials" (kind `materials`), "already crafting", "no space" and
  validation rejections — are **not** recorded.
- From `agent.ts` the previous recording block by `lastInputError` was removed (single source of truth).
- Tests: `itemInputs.test.ts` — no_recipe/"Almost" are recorded; "Not enough materials: stone 2, you have 1" and
  "Invalid materials" — are not.

## 27.12.2026 (day): horizontal transfer — "forcing into the prompt"

Audit of runs on 27.12: an observation about someone else's discovery ("🎉 M. Cooper put together stick 1 + stone 1 — got a
stone hammer.") was written to neighbors' memory, but rarely made it to the prompt: `pickPromptMemories(5)` picks
the top 5 out of the last 20 (10 observation + 10 conversation) by importance×decay, and the observation was displaced by
thoughts/conversations (for Boyle — never; for Kell — once, after 1.2 h). Owner's decision: force it into the prompt.

- `pickPromptMemories` (`convex/agent/memory.ts`): a fresh craft observation (description starts with `🎉`,
  younger than 2 h) gets a slot on a par with a forced conversation; an old one (>2 h) — is not forced.
- `recentObservations`: the observations slice is deepened to 60, and a fresh `🎉` (≤2 h) is added to the pool, even if
  it has already been displaced from the last n thoughts.
- `knownRecipes` still does not grow (saw ≠ learned; the recipe opens through one's own `experiment`).
- Tests: `convex/agent/memory.test.ts` (+2 cases).

## 27.12.2026 (day): observation of a finished item — not only after experiment

Owner: "Murf crafted a hammer in front of Uwe (16:20:22 MSK 🔨 crafting hammer_1) — will he get a notification?
Or only on experiment? I suggest: on an unknown recipe, so that the same notification comes as
on a successful experiment!"

Previously `agentRememberCraft` ("🎉 … put together … — got …") was sent only from the `experiment` branch.
A normal `craft` by an already known recipe did not notify neighbors.

- The observation is now sent at the moment of **crafting completion** (`Player.tick`, when the capsule is ready):
  a shared function `notifyCraftObservation` (`convex/aiTown/craftObservation.ts`).
- Received by neighbors within 12 tiles, **who do not yet know the recipe** (`knownRecipes` does not contain `recipe.id`);
  to those who know — we do not send.
- From the `experiment` branch the old block was removed (otherwise a duplicate: experiment also completes through the same tick).
- `knownRecipes` of neighbors still does not grow — only the observation text in memory (+ force into the prompt for 2 h).
- Tests: `itemInputs.test.ts` — the existing case now ticks until completion; a new case "normal craft:
  a neighbor without the recipe receives the observation, one who knows — does not". 74 suites / 1700 tests.

## 29.12.2026: experiment overshoot — nearest unknown recipe with a small surplus

- **Rule (owner's decision):** if `experiment` gets no exact recipe match, it may still succeed for an **unknown** recipe (`knownRecipes` does not contain it) when:
  1. the set of item **types** offered is exactly equal to the recipe's input types (no foreign types — `stone×2 + stick×2 + rope×2` never yields `hammer_1`);
  2. every offered type count is ≥ the recipe's need and the total surplus is **≤ 2 items** (`MAX_EXPERIMENT_OVERSHOOT = 2`);
  3. recipe requirements are satisfied (tool in hand, base item, campfire/home station, no existing capsule).
- **Selection:** fewer surplus items first → cheaper recipe input cost (`recipeInputCost`, sum of `ITEM_TYPES[].value`, cheapest wins) → earlier in `RECIPES` on equal price. Example `stone×2 + stick×2 + rope×2` with a hammer: `fishing_rod_2` is rejected (surplus 3); `hoe_2` and `hammer_2` tie at surplus 2 and cost 60 → `hoe_2` (first in `RECIPES`), returning `stone×1 + rope×1`. `stick×1 + stone×3` → `hammer_1`, returning `stone×2`.
- **Extras are returned:** only `recipe.inputs` are consumed by `consumeCraftInputs`; the surplus stays in the inventory. Capsule/craft time and all requirements still apply. Overshoot never applies to `craft` — only to `experiment` and only to unknown recipes (near-miss hints/failedExperiments keep working for known recipes).
- **Message & events:** successful discovery adds the recipe to `knownRecipes`, logs `experiment_success` with `discovered`, `message` (localized via `experimentDiscoveryMessage`: "You made {output} — you have learned its recipe ({items})") and `overshoot`; `activity` shows `Крафтит: … — <message>`. Prompt (RU/EN) mentions the small overshoot rule. Files: `convex/aiTown/crafting.ts`, `itemInputs.ts`, `agentPrompt.ts`, `agentPromptEn.ts`, `convex/world.ts`, `convex/i18n/server.en.ts`; tests in `crafting.test.ts` / `itemInputs.test.ts`.

## 29.12.2026: eat stick — «сберовская нейронка хочет есть палки»

- `stick` now has `hungerRestore: -1` (`convex/aiTown/itemTypes.ts`), so eating it **lowers hunger by 1** (clamped at 0) — it makes the eater hungrier. New helper `isEdibleItem(itemType)` = hungerRestore is a non-zero number.
- `eat` handler (`convex/aiTown/itemInputs.ts`): an explicitly selected `itemType` is allowed for any `isEdibleItem` (stick included); auto-pick without `itemType` still chooses only normal food (`hungerRestore > 0`) so a stick is never eaten by accident. After eating a stick the player gets activity `🤢 «Какая гадость! Горькая и совсем не питательная.»` for 10 s; the `ate` event carries `{ itemType, hungerBefore, hungerAfter, message }`.
- Perception (`perception.ts`) still exposes in `inventoryInfo` only **positive** `hungerRestore`; the stick's `-1` is hidden from AI and from the item description (owner: nutrition must not be shown before tasting). `validateAgentAction` accepts `eat` via `isEdibleItem(action.itemType)` and presence in `inventoryInfo`, so agents may still choose `eat stick` on their own; the RU/EN decision prompt says nothing about stick nutrition. The only feedback is after tasting: activity/toast «Какая гадость! Горькая и совсем не питательная.».
- Human UI (`InventoryPanel.tsx`): for a selected stick the **Eat** button is active (`isEdibleItem`), tooltip is the plain «Съесть 1 шт.», clicking shows a toast «Какая гадость! Горькая и совсем не питательная.». Item description (`item.stick.desc` RU/EN) is unchanged and says nothing about edibility.
- Tests: `needs.test.ts` covers −1/clamp 0/activity/event, auto-eat skipping stick, perception hiding `-1`, agent validation of `eat stick`, prompt not revealing stick nutrition; full suite **83 suites / 1834 tests**, `tsc` 0, build ok.

## 29.12.2026: observation tells exactly what and how; prompts tell the truth

- **Craft observation (owner):** an AI neighbor must understand exactly **with what and how** the item was made. `notifyCraftObservation` now writes e.g.
  `🎉 Grisha put together stick×1 (stick 1) + stone×1 (stone 1) — got hammer_1 (stone hammer); bare-handed.`
  Each ingredient has its `itemType` and count (plus localized name), upgrades include the base item, the output has its `itemType` and name, and the requirement is explicit: `bare-handed`, `needs a knife in hand (stone_knife_1 or stone_knife_2)`, `needs a hammer in hand (hammer_1 or hammer_2)`, `needs a tool in hand: hammer_1 (...) or hammer_2 (...)`, `needs a station: campfire (45,11) or home kitchen`. Helpers: `describeExperimentItemsDetailed`, `describeRecipeRequirement` (`convex/aiTown/crafting.ts`), used by `craftObservation.ts` and `describeKnownRecipe`/`describeKnownRecipeEn`.
- **No hint rules added (owner):** the decision prompt still has no rule telling models to repeat a seen composition; the model has to figure it out. Only false statements were corrected: the `craft` line now says a tool is needed **if the recipe needs it**, and the `experiment` line says the same instead of the unconditional “tool must be equipped first” + “simple recipes work bare-handed” + “a correct recipe succeeds when its requirements are met”. Known-recipes lines now carry the same factual requirement (`; bare-handed` / `; needs a hammer in hand (...)`, etc.).
- **Tests:** `crafting.test.ts` — detailed itemType composition + requirements RU/EN; `itemInputs.test.ts` — exact observation text; full suite **83 suites / 1837 tests**, `tsc` 0, build ok.

## 29.12.2026: board hover/click only on the board tile; active tiles are ordinary ground

- Owner correction: the pointer + «📌 Доска объявлений» tooltip (and the far-click preview shortcut with «Читать объявления») must trigger **only on the impassable board tile** `(bx,by)`, not on the 5 active tiles around it. New helper `boardAtTile(tileX,tileY,townHallCompleted,installedIds)` in `convex/aiTown/board.ts`; `PixiGame.tsx` uses it for both hover and click. Active tiles now fall through to normal click-to-walk, so the player can walk right up to the board manually.
- Standing on any of the 5 active tiles still shows the context action and opens the full board panel with all buttons; «Повесить» and «Убрать» keep auto-walking the character to the front tile `board.approach` `(bx,by+1)` by script (`humanPostNote`/`humanRemoveNote` walk_to). `boardAtOrActiveTile` stays for server-side `nearBoard`/standing checks.
- Tests: `board.test.ts` covers `boardAtTile` (board tile hit, active tile undefined); 53 tests in board + constructionActions; `tsc` 0, build ok.

## 29.12.2026: tree branch gathering when a person blocks the only approach tile

- Bug: trees (`node:0..2` at x=45, y=36/38/40) have a single canonical approach `(46,y)`; if a human stands there, `approachForAction` found no free neighbor among the 4 cardinal candidates + tree tile and returned the occupied `legacy` tile → NPC stood/waited, then could switch to another branch after the human left.
- Fix (`convex/aiTown/agentApproach.ts`, `gather_node`): the in-reach threshold matches `itemInputs` (`d ≤ 1.5`, includes diagonal `√2 ≈ 1.414`), and the free-tile candidate list now includes all 8 neighbours. With the canonical approach occupied, the NPC picks a free diagonal tile `(46,y±1)` and gathers the same tree while the human stays put. If all candidates are occupied/blocked, fallback stays `legacy`.
- Tests: `agentApproach.test.ts` — rock expectations updated to nearest free diagonal; new tree test (blocked `(46,36)` → `(46,37)`, standing `(46,37)` → already in reach). Full suite **83 suites / 1838 tests**, `tsc` 0, build ok.

## 29.12.2026: gift receiver must not guess the item before the actual gift memory

- Investigation of the "gift receiver thanks for apple pie though got a fishing rod" report (Амели, 29.12 11:34 UTC): the perception snapshot never contains the giver's inventory, and `myTrades.partnerItems/partnerGold` are the only offer fields. At 11:34:20 Амели decided while the trade's `aOffer` was still empty; `setTradeOffer` with `fishing_rod_1` happened at 11:34:22. She named apple pie because of the forced craft observation memory "🎉 Гриша сложил ... apple_pie" (11:06:08, craft observations stay in prompt for 2h) — a model guess, not an inventory leak.
- Prompt hardening (`agentPrompt.ts`, `agentPromptEn.ts`): if the agent is the gift receiver (bId) and `partnerItems/partnerGold` are empty, the gift has NOT been given yet — do not guess/name the item, do not thank for it, do not try to eat/use it until `memories` contains «🎁 <имя> подарил(а) тебе <предмет>». Test added in `agentPrompt.test.ts`; full suite 83 / 1839, tsc 0, build ok.

## 29.12.2026: tool requirements are credited toward the price; hands can hand over tools; journal includes tools

- Owner: required items (hammers/knives/ropes) must reduce the gold/resource share of the price instead of inflating the total. `constructionToolsValue(site)` values each requirement by the cheapest accepted type (hammer_1 80, stone_knife_1 40, rope 30); `constructionPayableValue(site) = cost - toolsValue`; `constructionCapacityLeft` and `workMsPerUnit` use the payable value. Numbers: town hall 5000 → 125 sticks + 125 stones + 3 hammers (240) + 2260 gold (payable 4760); board 500 → 12 sticks + 12 stones + knife (40) + 220 gold (payable 460); social windmill 2500 → 62 + 62 + 5 ropes (150) + 1110 gold (payable 2350); mill restore 500 → 1 hammer (80) + 420 payable. Treasury (`treasuryGoldToPay`/`applyTreasuryPayment`) pays only `constructionCapacityLeft`.
- Tool handover now accepts a tool equipped in hands (inventory first, then equipment slots) in `world.humanBuildDeposit`, engine `itemInputs.buildDeposit`, and `validateAgentActions`; ConstructionPanel `countTool` counts inventory + equipment; `noneInInventory` says «нет в инвентаре или в руках».
- ConstructionPanel: small blocks now include a 4th block `Предметы по требованию: молоток 3/3`; the required-items note stays; added credit line (⚒ Предметы зачтены в цену: 240 🪙; деньгами/ресурсами остаётся 4760 🪙); paid line uses payable cost. Public ledger shows per-player tools (e.g. `🔨 Каменный молоток ×2`) and sorts by value including tools; `ConstructionContribution.tools` optional record; `depositConstructionTools` appends to the player's contribution.
- Current world migration: `admin.backfillConstructionTools` rebuilds per-player `tools` from `build_deposit_tools` events and recalculates progress under the payable base (run with engine stopped). Tests: construction 83 suites / 1844 tests; `tsc` 0, build ok.

## 29.12.2026: fix construction stalling at 99% with 1 gold left

- After the payable-base migration rounded `progressMs` up by a fraction of a millisecond, the last stored gold unit had less than one unit of progress left (`remaining < workPerItem`), so `maxByProgress` was 0 and `tickConstruction` accumulated `carryMs` forever — the town hall stuck at 99% with `storage.gold = 1`. Fix: when progress remains and storage is non-empty, `maxByProgress` is at least 1, so the final partial unit is consumed and `completeIfToolsReady` clamps progress to `durationMs`. Test added; backfill now floors progress. Full suite 83 / 1845, tsc 0, build ok.

## 29.12.2026: conversation opener follows the decision thought (record_thought → talk)

- Bug: an NPC decided `[record_thought, talk, ...]` (e.g. Купер: «Ратуша достроена. Нужно узнать рецепт муки от Гриши...»), approached, and started an unrelated conversation. `startConversationMessage` only got identity + residual plan + last two board notes + semantic memories; the fresh thought was lost. Also `buildConversationContext` injects the last two board notes, amplifying Амели's "ива/тёплый камень" notes in every dialogue (logged in backlog).
- Fix: `Agent` now stores `lastThought` + `lastThoughtAt` on `record_thought` (serialized optional fields); `queryPromptData` exposes them; `startConversationMessage` passes the thought to `agentPrompts` when it is ≤ 5 minutes old; the prompt says: `Ты только что подумал(а): «…». Начни разговор именно с этим намерением — скажи или спроси то, о чём думал(а), не уходи в сторону.` (EN translation added). Test in `conversation.test.ts`; full suite 83 / 1846, tsc 0, build ok.

## 29.12.2026: close button works while waiting in a conversation invite

- Bug: `PlayerDetails` always forced the selected player to the conversation partner whenever `humanConversation` existed, so clicking X while waiting for an NPC to accept (or while in an active chat) immediately reselected the partner and the dialog could not be closed. Fix: keep a `dismissedConversationId`; X sets it, rejects an incoming invite or sends `leaveConversation` (cancels pending outgoing invite / leaves active chat), and closes the panel immediately; the effect clears the dismissed id when the conversation disappears or a new one starts. `onLeaveConversation` now accepts any membership state (server `leaveConversation` stops the conversation for invited/walkingOver/participating). Build + tsc green. Related incident: local game capsule TTL expiry (`ai-town-game-capsule-15`, 8h) stopped `llama-game :8089`, causing 502/503 for qwen agents and a stuck `agentDoSomething`; restored with `switch game_qwen35` + `ai-town-game-capsule-16`.

## 29.12.2026: trade meeting tile checks the pathfinding grid point, not the tile center

- Bug: accepted trade/gift invite walkers target a free tile next to the partner. `freeNeighbor` tested collision at the tile center `(tx+0.5, ty+0.5)`, but pathfinding moves between integer grid points `(tx, ty)` and checks collision there. When the partner stood near a tile edge (e.g. Гриша at x=46.7536), the center looked free while the grid point was 0.246 < `COLLISION_THRESHOLD` 0.75 from the partner: `findRoute` fell back to another destination, and the invite stale-check reset the path to the blocked tile every tick — both characters froze in `needsPath` forever.
- Fix: exported `findFreeAdjacentTile` in `movement.ts` checks `blocked(this, now, {x: tx, y: ty}, claimantId)` at the grid point; `game.ts` uses it for both walkers. Tests in `tradeMeetingTile.test.ts`; full suite 84 / 1848, `tsc` 0, build ok. Live stuck invite resumed after deploy.
