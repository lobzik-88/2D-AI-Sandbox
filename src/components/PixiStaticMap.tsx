import { PixiComponent, applyDefaultProps } from '@pixi/react';
import * as PIXI from 'pixi.js';
import { AnimatedSprite, WorldMap } from '../../convex/aiTown/worldMap';
import * as campfire from '../../data/animations/campfire.json';
import * as gentlesparkle from '../../data/animations/gentlesparkle.json';
import * as gentlewaterfall from '../../data/animations/gentlewaterfall.json';
import * as gentlesplash from '../../data/animations/gentlesplash.json';
import * as windmill from '../../data/animations/windmill.json';
import * as weaponShop from '../../data/animations/weapon_shop.json';
import * as tavern from '../../data/animations/tavern.json';
import * as fishRipple from '../../data/animations/fish_ripple.json';
import * as cottage from '../../data/animations/cottage.json';
import * as cottage1 from '../../data/animations/cottage_1.json';
import * as cottage2 from '../../data/animations/cottage_2.json';
import * as signpost from '../../data/animations/signpost.json';
import { ALL_SIGNS } from '../../data/plotSigns.ts';

const animations = {
  'campfire.json': { spritesheet: campfire, url: '/ai-town/assets/spritesheets/campfire.png' },
  'gentlesparkle.json': {
    spritesheet: gentlesparkle,
    url: '/ai-town/assets/spritesheets/gentlesparkle32.png',
  },
  'gentlewaterfall.json': {
    spritesheet: gentlewaterfall,
    url: '/ai-town/assets/spritesheets/gentlewaterfall32.png',
  },
  'windmill.json': { spritesheet: windmill, url: '/ai-town/assets/spritesheets/windmill.png' },
  'gentlesplash.json': { spritesheet: gentlesplash,
    url: '/ai-town/assets/spritesheets/gentlewaterfall32.png',},
  'weapon_shop.json': { spritesheet: weaponShop, url: '/ai-town/assets/spritesheets/weapon_shop.png' },
  'tavern.json': { spritesheet: tavern, url: '/ai-town/assets/spritesheets/tavern.png' },
  'fish_ripple.json': { spritesheet: fishRipple, url: '/ai-town/assets/spritesheets/fish_ripple.png' },
  'cottage.json': { spritesheet: cottage, url: '/ai-town/assets/spritesheets/cottage.png' },
  'cottage_1.json': { spritesheet: cottage1, url: '/ai-town/assets/spritesheets/cottage_1.png' },
  'cottage_2.json': { spritesheet: cottage2, url: '/ai-town/assets/spritesheets/cottage_2.png' },
  'signpost.json': { spritesheet: signpost, url: '/ai-town/assets/spritesheets/signpost.png' },
};

// Sprites with layer >= OVERHEAD_LAYER (big buildings) are rendered in a separate layer above the
// characters (see PixiGame) so players walking behind a building are visually occluded by it.
const OVERHEAD_LAYER = 3;

function addAnimatedSprites(container: PIXI.Container, sprites: AnimatedSprite[], millRestored = false) {
const spritesBySheet = new Map<string, AnimatedSprite[]>();
for (const sprite of sprites) {
  const sheet = sprite.sheet;
  if (!spritesBySheet.has(sheet)) {
    spritesBySheet.set(sheet, []);
  }
  spritesBySheet.get(sheet)!.push(sprite);
}
for (const [sheet, sprites] of spritesBySheet.entries()) {
  const animation = (animations as any)[sheet];
  if (!animation) {
    console.error('Could not find animation', sheet);
    continue;
  }
  const { spritesheet, url } = animation;
  const texture = PIXI.BaseTexture.from(url, {
    scaleMode: PIXI.SCALE_MODES.NEAREST,
  });
  const spriteSheet = new PIXI.Spritesheet(texture, spritesheet);
  spriteSheet.parse().then(() => {
    for (const sprite of sprites) {
      const animName =
        sheet === 'windmill.json' && millRestored ? 'pixels_large' : sprite.animation;
      const pixiAnimation = spriteSheet.animations[animName];
      if (!pixiAnimation) {
        console.error('Failed to load animation', sprite);
        continue;
      }
      const pixiSprite = new PIXI.AnimatedSprite(pixiAnimation);
      pixiSprite.animationSpeed = 0.1;
      pixiSprite.autoUpdate = true;
      pixiSprite.x = sprite.x;
      pixiSprite.y = sprite.y;
      pixiSprite.width = sprite.w;
      pixiSprite.height = sprite.h;
      container.addChild(pixiSprite);
      pixiSprite.play();
    }
  });
}

}

export const PixiStaticMap = PixiComponent('StaticMap', {
  create: (props: { map: WorldMap; hiddenSignIds?: string[]; millRestored?: boolean; [k: string]: any }) => {
    const map = props.map;
    const numxtiles = Math.floor(map.tileSetDimX / map.tileDim);
    const numytiles = Math.floor(map.tileSetDimY / map.tileDim);
    const bt = PIXI.BaseTexture.from(map.tileSetUrl, {
      scaleMode: PIXI.SCALE_MODES.NEAREST,
    });

    const tiles = [];
    for (let x = 0; x < numxtiles; x++) {
      for (let y = 0; y < numytiles; y++) {
        tiles[x + y * numxtiles] = new PIXI.Texture(
          bt,
          new PIXI.Rectangle(x * map.tileDim, y * map.tileDim, map.tileDim, map.tileDim),
        );
      }
    }
    const screenxtiles = map.bgTiles[0].length;
    const screenytiles = map.bgTiles[0][0].length;

    const container = new PIXI.Container();
    const allLayers = [...map.bgTiles, ...map.objectTiles];

    // blit bg & object layers of map onto canvas
    for (let i = 0; i < screenxtiles * screenytiles; i++) {
      const x = i % screenxtiles;
      const y = Math.floor(i / screenxtiles);
      const xPx = x * map.tileDim;
      const yPx = y * map.tileDim;

      // Add all layers of backgrounds.
      for (const layer of allLayers) {
        const tileIndex = layer[x][y];
        // Some layers may not have tiles at this location.
        if (tileIndex === -1) continue;
        const ctile = new PIXI.Sprite(tiles[tileIndex]);
        ctile.x = xPx;
        ctile.y = yPx;
        container.addChild(ctile);
      }
    }

    const hiddenSigns = new Set(props.hiddenSignIds ?? []);
    const hiddenSignPos = new Set(
      ALL_SIGNS.filter((s) => hiddenSigns.has(s.id)).map(
        (s) => `${s.x * map.tileDim + 8},${s.y * map.tileDim}`,
      ),
    );
    addAnimatedSprites(
      container,
      map.animatedSprites.filter(
        (s) =>
          s.layer < OVERHEAD_LAYER &&
          !(s.sheet === 'signpost.json' && hiddenSignPos.has(`${s.x},${s.y}`)),
      ),
      !!props.millRestored,
    );

    container.x = 0;
    container.y = 0;

    // Set the hit area manually to ensure `pointerdown` events are delivered to this container.
    container.interactive = true;
    container.hitArea = new PIXI.Rectangle(
      0,
      0,
      screenxtiles * map.tileDim,
      screenytiles * map.tileDim,
    );

    return container;
  },

  applyProps: (instance, oldProps, newProps) => {
    applyDefaultProps(instance, oldProps, newProps);
  },
});

export const PixiOverheadSprites = PixiComponent('OverheadSprites', {
  create: (props: { map: WorldMap; millRestored?: boolean; [k: string]: any }) => {
    const container = new PIXI.Container();
    // Never intercept pointer events: this layer only draws buildings above characters.
    // (Without this the layer's sprites swallow hit-tests and the shop click area below becomes dead.)
    container.eventMode = 'none';
    container.interactiveChildren = false;
    addAnimatedSprites(
      container,
      props.map.animatedSprites.filter((s) => s.layer >= OVERHEAD_LAYER),
      !!props.millRestored,
    );
    return container;
  },

  applyProps: (instance, oldProps, newProps) => {
    applyDefaultProps(instance, oldProps, newProps);
  },
});

