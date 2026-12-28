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

