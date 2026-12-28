# Map editor (drawing board + drafts)

**English** | [Русский](ru/MAP-EDITOR.md)

Built into the game screen: the **"Map"** button in the bottom row (next to "Help"). It opens a
full-screen drawing window over the game. Interactive objects (shops, garden beds, nodes, zones,
boards) are not placed by the editor — only map tiles and drafts.

## What it can do

- Opens with a blank **10×10** map (ground — grass, tile 271; the other layers are empty).
- **Brush** paints the tile selected in the palette; **eraser** clears a tile to `-1`; **eyedropper** takes
  the topmost non-empty tile from a cell and switches to its layer. No fill tool.
- **Palette** shows only tiles with pixels (in `gentle-obj.png` 1036 visible out of 1440;
  404 fully transparent cells such as #1372 are hidden). The checkbox "Empty (invisible) tiles" turns on
  the display of all 1440 (for example the transparent blocker `367`); if the eyedropper takes an invisible tile, the checkbox
  turns on by itself.
- **Grid** — display toggle (on by default).
- **Undo/Redo**, zoom 25–200% (for the world copy 64×48 the default is 50%).
- **"World copy"** — loads the current map of the default world (width/height, `bgTiles`, `objectTiles`,
  decorative `animatedSprites` — as a visual background only, not editable).
- **"New map"** — resets to an empty 10×10 (with confirmation if there are unsaved changes).
- **Size** — "width × height" fields (2…96 tiles per side) and the "Resize" button.
  Works both before drawing and during it: content within the intersection is kept; new
  ground cells are filled with grass; if shrinking leaves painted tiles outside the new bounds —
  a confirmation is asked.
- **Layers** — the real layers of the `maps` document, in game order:
  - `0 Ground` — `bgTiles[0]`, walkable background;
  - `1 Decor` — `bgTiles[1]`, walkable decor over the ground;
  - `2 Objects` — `objectTiles[0]`, blocking tiles (in the game any tile `!= -1` in `objectTiles`
    blocks movement);
  - `3 Objects 2` — `objectTiles[1]`, a second blocking layer (empty in the current map, kept for
    format compatibility).
- **"Show blocked"** — red hatching over cells where any `objectTiles` layer
  is non-empty (invisible blockers `367` are visible too).
- **Drafts** — a shared server-side list without a login (everyone has common access). The name is set by the server:
  `Draft 1`, `Draft 2`, … on the first save; "Save draft" again updates
  the same document. In the list you can open or delete a draft.

## Storage

Convex table **`mapDrafts`** (`convex/schema.ts`, API — `convex/mapDrafts.ts`):
`name, width, height, tileSetUrl, tileSetDimX, tileSetDimY, tileDim, bgTiles, objectTiles,
animatedSprites, createdAt, updatedAt`. The tileset is the existing `/ai-town/assets/gentle-obj.png`
(45×32 tiles, id 0…1439). Drafts are **not** written to `maps`/`worlds` and do not affect the current world;
promotion to a playable world is manual, after review.
- **Tile numbering:** `id = row * 45 + col` (0-based, top-left tile is 0:0); valid ids
  0…1439. `#1372` = row 30, column 22 — an empty transparent PNG cell; `#1488` is outside the grid
  (a tileset larger than 45×32 is needed).

## Files

- `src/components/MapEditorModal.tsx` — the drawing window (canvas rendering of layers, palette, tools,
  draft list, resize).
- `src/mapEditorUtils.ts` — pure map operations (blank, paint, resize, pick tile, collision).
- `src/App.tsx` — the "Map" button in the footer and the modal.
- `assets/map.svg` — the button icon.
- Tests: `convex/mapDrafts.test.ts`, `src/mapEditorUtils.test.ts`.

## Manual check

1. Open the game → "Map" → a 10×10 canvas with grass should open, the palette on the right.
2. Pick a tile in the palette, draw on the canvas, press "Save draft" → the name
   "Draft N" appears, the entry appears in "Drafts…".
3. Change the size (e.g. 12×11) → the drawing is kept, "Save draft" updates the entry.
4. "World copy" → a 64×48 map with decorative sprites; the layer/blocked toggles and
   the eyedropper work.
