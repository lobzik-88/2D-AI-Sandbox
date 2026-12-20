# Мир 2D AI Sandbox — карта, зоны, магазины, вода и каменоломня

Справочник по текущему состоянию живого мира (обновлено 20.12.2026). Все координаты — **0-based тайлы**:
левый верхний тайл карты = `(0,0)`, оси: `x` вправо, `y` вниз; карта **64×48** тайлов по 32 px.
Диапазоны зон включительные: `bounds {x, y, width, height}` покрывает `x..x+width × y..y+height`
(`width=height=0` → ровно один тайл). `findZoneAt` округляет дробные координаты игрока вниз (`floor`).

## Зоны (`data/zones.ts`, 15 шт.)

Порядок в массиве `ZONES` важен: `findZoneAt` возвращает первую подходящую зону, поэтому рыбные места
перечислены раньше водных зон, а `garden` раньше `river` (их bbox пересекается в x20..21, y28..30).

| id | Название | kind | Границы (тайлы) |
|---|---|---|---|
| fishing_1 | Рыбное место — верхний плёс | fishing | 22 × 6 (один тайл) |
| fishing_2 | Рыбное место — тихий омут | fishing | 28 × 18 |
| fishing_3 | Рыбное место — у входа в пруд | fishing | 28 × 31 |
| fishing_4 | Рыбное место — северный берег пруда | fishing | 32 × 35 |
| fishing_5 | Рыбное место — восточный берег пруда | fishing | 36 × 35 |
| garden | Огород | garden | 12..21 × 28..36 |
| pond | Пруд | water | 27..38 × 31..39 |
| river | Река (верховье) | water | 20..37 × 0..27 |
| river_lower | Река (низовье) | water | 24..32 × 28..30 |
| mine | Каменоломня | mining | 0..4 × 37..41 |
| home | Дом | home | 7..13 × 14..21 |
| kitchen | Кухня | craft | 44..52 × 21..28 |
| workshop | Мастерская | craft | 10..16 × 22..27 |
| shop | Лавка | shop | 8..14 × 4..11 |
| tavern | Таверна | shop | 42..48 × 10..12 |

Правила (проверяются `convex/aiTown/zones.test.ts`): все зоны в пределах карты; id уникальны;
пересекаться можно только рыбному месту с водной зоной (спот вложен в water); обычные зоны — не
пересекаются; не-водные/не-рыбные зоны: центр проходим, блокеров ≤25%; water-зоны: ≥1 водный тайл и
≥10% проходимых тайлов; каждый спот — водный тайл, рядом (≤2 тайлов) есть проходимый берег.

## Вода и рыбалка

- Водные тайлы — `bgtiles[0]` с id из `WATER_TILE_IDS` (`convex/aiTown/worldMap.ts`):
  `319, 361, 362, 363, 406, 407, 408, 451, 452, 453, 499, 544, 589, 634`. Вся вода — один связный
  водоём: река течёт с севера (x20..37, y0..30) и впадает в пруд (x27..38, y31..39).
- `WorldMap.isWaterAt(tileX, tileY)`, `WorldMap.isWaterNear(x, y)` (сосед по 8 направлениям, центр ≤1.6
  тайла от позиции игрока), `WorldMap.isNearZoneKind(kind, x, y, margin)` — Chebyshev-квадрат вокруг зон.
- **`collect_water`**: игрок в зоне `kind ∈ {water, fishing}` **и** стоит вплотную к воде (`isWaterNear`).
  Вода набирается за 5 с, даёт 1 `water`. В речных bbox нельзя набрать воду, стоя на суше вдали от русла.
- **`fish`**: только если игрок в пределах **2 тайлов** от тайла-спота (`zone.kind==='fishing'` или
  `isNearZoneKind('fishing', x, y, 2)`). Стоять на воде нельзя — рыбак на берегу; у 4 из 5 спотов
  ближайший проходимый берег в 2 тайлах. Время 25 с; шанс улова только от инструмента в руке:
  палка 35%, заострённая палка 50%, удочка g1 75%, удочка g2 85%, молоток 20%, пусто/прочее 25%.
  Кулдауна у спота нет.
- **Анимация ряби** (`fish_ripple`): один `AnimatedSprite` 32×32 на спот (5 шт., `layer: 2`), в
  `data/gentle.js → animatedsprites` с `x = тайл.x*32, y = тайл.y*32`, sheet `fish_ripple.json`,
  animation `ripple`. Лист `public/assets/spritesheets/fish_ripple.png` — 320×32, 10 кадров
  `[empty, a0,a1,a2, b0,b1,b2, c0,c1,c2]` (32×32, прозрачный фон; рябь 8×8 в нативном размере).
  Анимация одна, 45 кадров = три цикла по 15 (12 пустых + 3 ряби):
  цикл 1 — рябь в клетке (0,0) → px (1,1) от угла тайла; цикл 2 — клетка (1,2) → px (12,23);
  цикл 3 — клетка (2,1) → px (23,12); клетки 3×3, переход по формуле `(x+1, y+2) mod 3`.
  При `animationSpeed = 0.1` всплеск каждые 15 кадров (2.5 с), длится 0.5 с, полный круг 7.5 с.
  `data/animations/fish_ripple.json`, подключение в `src/components/PixiStaticMap.tsx` (`animations`).
  Исходники кадров: `/archive/assets/pixelart/lazydev-village/critters/fish_ripple_0..2.png` (8×8).

## Магазины (`convex/aiTown/shop.ts`, `SHOP_DEFS`)

Два магазина; общий код: `ShopDef {id, zoneId, objectId, name, position, hitRect, approach, sells,
initialStock, buys {types, kinds, capsules}}`. Функции: `buyPrice(itemType, shopId='shop:0')`,
`sellPrice(itemType, shopId)`, `canSellToShop`, `capsuleSellPrice(recipeId)`, `shopDef`, `shopByZone`,
`initialShopStock(shopId)`, `stockOf`, `exchangeItems(inv, gold, lines, stock, shopId)`.
Продажа в магазин = `value` предмета; покупка = цена лота (обычно 2×value). Старых `SHOP_ASSORTMENT` /
`SHOP_INITIAL_STOCK` больше нет.

### Лавка (`shop:0`, kind-зона `shop`, объект `obj:shop`, здание weapon_shop)

- Продаёт: `stick` 2, `stone` 2, `rope` 6, `wheat_seeds` 4 (сток по 50).
- Покупает: `stick`, `rope`, `stone`, `wheat_seeds`, `gem` (50) + любые предметы `kind: 'tool'`
  (инструменты, по value) + `kind: 'gear'` (одежда) + заготовки (`under_crafting`, см. ниже).
- Еду не продаёт и не покупает.

### Таверна (`shop:1`, kind-зона `tavern`, объект `obj:tavern`, здание tavern)

- Продаёт (сток по 10): пироги `apple_pie` 12 / `fish_pie` 12 (пока этих id нет в каталоге —
  продаётся `pie` 12; после карточек крафта новые id подхватываются автоматически), `flour` 10 (когда
  появится в каталоге), `apple` 4, `fish` 8, `bread` 6.
- Покупает: те же продукты по value (`bread` 3, `apple` 2, `fish` 4, `pie` 6, …) + `gem` + инструменты
  (`kind: 'tool'`) + заготовки. Одежду и базовые ресурсы не покупает.
- Магазины НЕ продают инструменты, одежду, гемы и заготовки (`buyPrice` → `Нет в продаже`).

### Заготовки (капсулы крафта, `under_crafting`)

Оба магазина покупают заготовки: цена = `floor(value итогового инструмента / 2)` независимо от
прогресса (`capsuleSellPrice`; `hammer_1` 4, `hammer_2` 8, `fishing_rod_2` 8, `stone_knife_1` 2).
Линия обмена `{itemType:'under_crafting', qty:-N}` списывает первые N капсул инвентаря поштучно со
своей ценой; в сток пишется счётчик `under_crafting` (обратно не продаётся). Сумма разных капсул
суммируется по их ценам. Купить заготовку нельзя. В UI карточка «Заготовка» показывает продажу «½🪙».

### Обмен, зоны и клики

- Зоны: `shop` (8..14×4..11) и `tavern` (42..48×10..12) — обе `kind: 'shop'`. `exchange` выбирает
  магазин по зоне игрока: `shop.zoneId === zone.id` (fallback для старых миров: `shop:0`→`shop`).
  Ошибки: «Вы не в лавке» (не в зоне), «Лавка не найдена», «Недостаточно золота», «Нет в продаже»,
  «Не продаётся», «В лавке недостаточно товара», «Недостаточно предметов для продажи», «Нет места в
  инвентаре».
- Клик по зданию — нативный `pointerdown` на canvas в `PixiGame` (старый PIXI-слой клика удалён):
  `viewport.toWorld(clientX-rect.left, clientY-rect.top)` и проверка по `SHOP_DEFS[].hitRect` (world px):
  Лавка `{272..400 × 144..320}`, Таверна `{1372..1540 × 168..288}` (низ таверны подрезан на тайл, костёр
  на y=352 не задевается). Над `hitRect` курсор `pointer` (pointermove/pointerleave на canvas).
  Клик отдаёт `onShopClick(shopId)` → `Game.tsx` хранит `shopId` → `ShopPopup` показывает имя,
  ассортимент, сток и цены выбранного магазина; в витрину из инвентаря попадают только те типы,
  которые этот магазин покупает.
- «Торговать» при закрытой лавке: `world:humanTrade({worldId, token, shopId})` ведёт к
  `def.approach` (Лавка `(10,10)`, Таверна `(45,10)`) и `trade` по `objectId`.
- NPC: `perception.shops[]` c `zoneId` и ценами `buyPrice(itemType, shop.id)`; валидатор `shop` в
  `agentActions` ищет магазин по `zoneId === self.zoneId`; промпт перечисляет ассортименты.

## Каменоломня и добыча

- Валун 2×2 `(1..2, 37..38)` (bg 271 + декор `bgtiles[1]` 231/232/276/277, блокеры `objmap[0]=367`).
  На карте есть второй такой же валун `(20..21, 23..24)` — он в зону не входит.
- Зона `mine` (`kind: 'mining'`): `0..4 × 37..41` — 25 тайлов, блокеров 4 (16%), центр `(2,39)` проходим.
- Rock-ноды (`GATHER_NODES` в `convex/aiTown/forage.ts`): `(1,39)` и `(2,39)` — у подножия валуна.
  Остальные ноды: кусты `(23,30)`, `(24,30)`, `(22,31)`, дерево `(22,36)`.
- `gather_node` по камню разрешён только в зоне `kind: 'mining'` («Камень добывают только в
  каменоломне»), дистанция до ноды ≤1.5 тайла, инструмент в руке — палка или молоток (g1/g2); время
  25 с; сборы дают `stone`: палка 1, `hammer_1`/`hammer_2` — 2 камня гарантированно.
- Бонусные роллы на завершении сбора (rock + молоток, два независимых `Math.random()`):
  `hammer_1`: гем 5% + третий камень 25%; `hammer_2`: гем 10% + третий камень 50%; палка — без роллов.
  Могут выпасть оба бонуса сразу. Гем (`value` 50) кладётся в инвентарь; если места нет — падает на
  землю у ног (`world.items`).
- Восстановление нод (`nodeRespawnMs`): камень — **30 с** (`ROCK_RESPAWN_MS`), кусты/дерево — 180 с
  (`NODE_RESPAWN_MS`). Пока нода истощена — `nodeReady` false («Здесь всё уже собрано — подожди»);
  занята другим работником — «Занято» (одна нода = один работник одновременно; нод две → двое могут
  работать параллельно).

## Карта: здания, слои, ассеты

- Слои `animatedsprites.layer`: 1 — земля/декор (костёр, искры), 2 — вода/эффекты (splash, рябь рыбы),
  3 — «overhead»: здания выше персонажей (`OVERHEAD_LAYER = 3` в `PixiStaticMap.tsx`; рисуются отдельным
  слоем в `PixiGame` и перекрывают игроков). `layer ≥ 3` не участвует в PIXI-хит-тесте.
- `weapon_shop`: лист `weapon_shop.png` 128×176, запись `{x:272,y:144,w:128,h:176,layer:3,
  sheet:"weapon_shop.json",animation:"static"}`.
- `tavern` (заменила палатку на x44–46,y7–9): лист `tavern.png` 168×152, запись
  `{x:1372,y:168,w:168,h:152,layer:3,sheet:"tavern.json",animation:"static"}`; блокеры основания
  `x43..47 × y7..9` (15 тайлов); костёр `campfire.json` на `(45,11)` px (1440,352).
- Ветряная мельница: `windmill.json`, левый нижний тайл `(2,33)`, спрайт px `(64,880)`, `layer: 3`;
  блокеры основания `x4..6 × y30..32` (в x4..6,y31 уже был склон). Две другие мельницы удалены
  (пиксели (1664,576) и (1120,608)), их блокеры сняты.
- Прочие анимации: `data/animations/*.json` → `public/assets/spritesheets/*.png`; подключение новых
  листов — в `animations` в `PixiStaticMap.tsx` (`{spritesheet, url}`), `AnimatedSprite.animationSpeed = 0.1`.

### Как править карту без вайпа мира

1. Правка `data/gentle.js` (`bgtiles`, `objmap`, `animatedsprites`) / `data/zones.ts` / `data/animations`.
2. `npx convex dev --once` (данные бандлятся в `admin:refreshMap`/`admin:refreshShops`/`admin:refreshMineNodes`).
3. **Остановить движок**: `npx convex run testing:stop` — иначе `saveWorld` (`db.replace`) перетирает
   `world`-документ из in-memory снапшота работающего `runStep`-окна.
4. Применить: `admin:refreshMap` (maps: bgTiles/objectTiles/animatedSprites/zones), при необходимости
   `admin:refreshShops` (objects/shops + zoneId + новые стоки) и/или `admin:refreshMineNodes`
   (rock-ноды на координаты из `GATHER_NODES`).
5. `npx convex run testing:resume`; клиентам — F5. Мир, игроки, инвентари и предметы сохраняются.
   `admin:resetWorld` + `init {"numAgents":0}` нужны только для полного пересоздания мира/агентов.

## Проверка

- Тесты: `npm test` — 30 сьютов / 755+ тестов; `tsc --noEmit`; `zones.test.ts` — инварианты зон,
  `shop.test.ts` — ассортименты/обмен/капсулы, `forage.test.ts`/`player.test.ts` — ноды, роллы, кд.
- Пользовательские проверки: обновить страницу после правок карты (F5/Ctrl+F5 для PNG-ассетов).
