import { PixiComponent, applyDefaultProps } from '@pixi/react';
import * as PIXI from 'pixi.js';
import type { ConstructionSite } from '../../convex/aiTown/construction.ts';
import type { BoardDef } from '../../convex/aiTown/board.ts';
import {
  houseSiteOrigin,
  TOWN_HALL_BOARD_POS,
  TOWN_HALL_SITE_TILES,
} from '../../convex/aiTown/construction.ts';

const TILESET_URL = '/ai-town/assets/gentle-obj.png';
const BELLTOWER_URL = '/ai-town/assets/belltower.png';
const TILE = 32;
const TILESET_COLS = 45; // gentle-obj.png 1440 px / 32
const BOARD_TILE_ID = 844;

let tilesetBase: PIXI.BaseTexture | undefined;
let bellBase: PIXI.BaseTexture | undefined;
const tileCache = new Map<number, PIXI.Texture>();
const houseTextureCache = new Map<string, PIXI.BaseTexture>();

function getTileTexture(id: number): PIXI.Texture {
  let tex = tileCache.get(id);
  if (tex) return tex;
  tilesetBase ??= PIXI.BaseTexture.from(TILESET_URL, { scaleMode: PIXI.SCALE_MODES.NEAREST });
  const col = id % TILESET_COLS;
  const row = Math.floor(id / TILESET_COLS);
  tex = new PIXI.Texture(tilesetBase, new PIXI.Rectangle(col * TILE, row * TILE, TILE, TILE));
  tileCache.set(id, tex);
  return tex;
}

function getBellTexture(): PIXI.Texture {
  bellBase ??= PIXI.BaseTexture.from(BELLTOWER_URL, { scaleMode: PIXI.SCALE_MODES.NEAREST });
  return new PIXI.Texture(bellBase);
}

function getHouseTexture(model: string): PIXI.BaseTexture {
  let base = houseTextureCache.get(model);
  if (base) return base;
  const url = `/ai-town/assets/spritesheets/${model}.png`;
  base = PIXI.BaseTexture.from(url, { scaleMode: PIXI.SCALE_MODES.NEAREST });
  // Defensive: fall back to 'cottage' if the model's texture fails to load.
  base.on('error', (_tex, err) => {
    console.warn(`ConstructionLayer: house texture "${url}" failed (${err}), falling back to "cottage"`);
    const fallback = houseTextureCache.get('cottage');
    if (fallback) houseTextureCache.set(model, fallback);
  });
  houseTextureCache.set(model, base);
  return base;
}

function drawConstruction(
  container: PIXI.Container,
  sites: ConstructionSite[],
  lands: Array<{ id: string; house?: { model: string; siteId: string } }> = [],
  boards: BoardDef[] = [],
) {
  container.removeChildren();
  // Новые доски (board:2/board:3) — динамический слой выше bg, только когда установлены.
  for (const b of boards) {
    if (b.id === 'board:0' || b.id === 'board:1' || b.id === 'board:town_hall') continue;
    const sprite = new PIXI.Sprite(getTileTexture(BOARD_TILE_ID));
    sprite.x = Math.round(b.x * TILE);
    sprite.y = Math.round(b.y * TILE);
    container.addChild(sprite);
  }
  for (const site of sites) {
    if (site.kind === 'house' && site.status === 'building') {
      // Стройплощадка дома — один набор тайлов 3×2 (как у ратуши), по центру участка 4×4.
      const origin = houseSiteOrigin(site);
      for (let row = 0; row < TOWN_HALL_SITE_TILES.length; row++) {
        for (let col = 0; col < TOWN_HALL_SITE_TILES[row].length; col++) {
          const tileId = TOWN_HALL_SITE_TILES[row][col];
          const sprite = new PIXI.Sprite(getTileTexture(tileId));
          sprite.x = Math.round((origin.x + col) * TILE);
          sprite.y = Math.round((origin.y + row) * TILE);
          container.addChild(sprite);
        }
      }
      continue;
    }
    if (site.kind === 'house') {
      // Завершённый частный дом — выбранная модель в полном цвете.
      const land = lands.find(l => l.house?.siteId === site.id);
      const model = land?.house?.model ?? 'cottage';
      const base = getHouseTexture(model);
      const sprite = new PIXI.Sprite(new PIXI.Texture(base));
      sprite.anchor.set(0.5, 1);
      sprite.x = (site.x + site.width / 2) * TILE;
      sprite.y = (site.y + site.height) * TILE;
      container.addChild(sprite);
      continue;
    }
    if ((site.kind === 'board' || site.kind === 'mill') && site.status === 'building') {
      // Общественные стройки (das-163): доска 1×1 — один строительный тайл,
      // мельница 6×6 — набор 3×2 по центру площадки; после завершения слой доски/мельницы
      // рисует следующий слой, здесь стройку больше не показываем.
      if (site.kind === 'board') {
        const sprite = new PIXI.Sprite(getTileTexture(TOWN_HALL_SITE_TILES[1]?.[1] ?? 927));
        sprite.x = Math.round(site.x * TILE);
        sprite.y = Math.round(site.y * TILE);
        container.addChild(sprite);
      } else {
        const origin = houseSiteOrigin(site);
        for (let row = 0; row < TOWN_HALL_SITE_TILES.length; row++) {
          for (let col = 0; col < TOWN_HALL_SITE_TILES[row].length; col++) {
            const tileId = TOWN_HALL_SITE_TILES[row][col];
            const sprite = new PIXI.Sprite(getTileTexture(tileId));
            sprite.x = Math.round((origin.x + col) * TILE);
            sprite.y = Math.round((origin.y + row) * TILE);
            container.addChild(sprite);
          }
        }
      }
      continue;
    }
    if (site.kind === 'town_hall' && site.status === 'building') {
      // Доска объявлений 844 перед стройкой — рисуем только пока ратуша строится.
      const board = new PIXI.Sprite(getTileTexture(BOARD_TILE_ID));
      board.x = TOWN_HALL_BOARD_POS.x * TILE;
      board.y = TOWN_HALL_BOARD_POS.y * TILE;
      container.addChild(board);
      // Стройка: тайлы ратуши поверх доски.
      for (let row = 0; row < site.height; row++) {
        for (let col = 0; col < site.width; col++) {
          const tileId = TOWN_HALL_SITE_TILES?.[row]?.[col] ?? TOWN_HALL_SITE_TILES[0]?.[0] ?? 759;
          const sprite = new PIXI.Sprite(getTileTexture(tileId));
          sprite.x = (site.x + col) * TILE;
          sprite.y = (site.y + row) * TILE;
          container.addChild(sprite);
        }
      }
    } else if (site.kind === 'town_hall') {
      // Завершённая ратуша — колокольня.
      const bell = new PIXI.Sprite(getBellTexture());
      bell.anchor.set(0.5, 1);
      bell.x = (site.x + site.width / 2) * TILE;
      bell.y = (site.y + site.height) * TILE;
      container.addChild(bell);
    }
  }
  container.eventMode = 'none';
  container.interactiveChildren = false;
}

export const ConstructionLayer = PixiComponent('ConstructionLayer', {
  create: (props: {
    sites: ConstructionSite[];
    lands?: Array<{ id: string; house?: { model: string; siteId: string } }>;
    boards?: BoardDef[];
    [k: string]: any;
  }) => {
    const container = new PIXI.Container();
    drawConstruction(container, props.sites ?? [], props.lands ?? [], props.boards ?? []);
    return container;
  },
  applyProps: (instance, oldProps, newProps) => {
    applyDefaultProps(instance, oldProps, newProps);
    const oldLandsKey = (oldProps.lands ?? []).map((l: any) => `${l.house?.siteId}:${l.house?.model ?? ''}`).join('|');
    const newLandsKey = (newProps.lands ?? []).map((l: any) => `${l.house?.siteId}:${l.house?.model ?? ''}`).join('|');
    const oldSitesKey = (oldProps.sites ?? []).map((s: any) => `${s.id}:${s.status}`).join('|');
    const newSitesKey = (newProps.sites ?? []).map((s: any) => `${s.id}:${s.status}`).join('|');
    const oldBoardsKey = (oldProps.boards ?? []).map((b: any) => b.id).join('|');
    const newBoardsKey = (newProps.boards ?? []).map((b: any) => b.id).join('|');
    if (oldSitesKey !== newSitesKey || oldLandsKey !== newLandsKey || oldBoardsKey !== newBoardsKey) {
      drawConstruction(instance as PIXI.Container, newProps.sites ?? [], newProps.lands ?? [], newProps.boards ?? []);
    }
  },
});
