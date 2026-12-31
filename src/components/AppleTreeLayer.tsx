import { PixiComponent, applyDefaultProps } from '@pixi/react';
import * as PIXI from 'pixi.js';
import type { AppleTreeState } from '../../convex/aiTown/apples.ts';

const HOME_TREE_TEXTURE_URL = '/ai-town/assets/third-party/pixel_trees/home_apple_tree.png';
const APPLE_ICON_URL = '/ai-town/assets/emoji/1f34e.png';
const TILE = 32;
const HOME_TREE_SCALE = 0.65;

let homeTreeBase: PIXI.BaseTexture | undefined;
let appleIconBase: PIXI.BaseTexture | undefined;

function getHomeTreeTexture(): PIXI.Texture {
  homeTreeBase ??= PIXI.BaseTexture.from(HOME_TREE_TEXTURE_URL, { scaleMode: PIXI.SCALE_MODES.NEAREST });
  return new PIXI.Texture(homeTreeBase);
}

function getAppleIconTexture(): PIXI.Texture {
  appleIconBase ??= PIXI.BaseTexture.from(APPLE_ICON_URL, { scaleMode: PIXI.SCALE_MODES.LINEAR });
  return new PIXI.Texture(appleIconBase);
}

function drawAppleTrees(container: PIXI.Container, trees: AppleTreeState[] | undefined) {
  container.removeChildren();
  for (const tree of trees ?? []) {
    // Публичная яблоня уже нарисована тайлами базовой карты — не дублируем её
    // и не показываем emoji-бейдж (владелец, 31.12.2026: на Win7 эмодзи = квадраты).
    if (!tree.ownerId) continue;

    const sprite = new PIXI.Sprite(getHomeTreeTexture());
    // Pixel Trees apple_tree.png: 64×80, опорная точка (32,75) — ставим основание
    // на нижний край тайла личной яблони.
    sprite.anchor.set(0.5, 75 / 80);
    sprite.scale.set(HOME_TREE_SCALE);
    sprite.x = (tree.x + 0.5) * TILE;
    sprite.y = (tree.y + 1) * TILE;
    container.addChild(sprite);

    if (tree.apples > 0) {
      const style = new PIXI.TextStyle({
        fontFamily: 'sans-serif, monospace',
        fontSize: 12,
        fill: 0xffffff,
        stroke: 0x1a1205,
        strokeThickness: 3,
        align: 'center',
      });
      const badge = new PIXI.Container();
      const apple = new PIXI.Sprite(getAppleIconTexture());
      apple.anchor.set(1, 0.5);
      apple.width = 16;
      apple.height = 16;
      apple.x = -2;
      const count = new PIXI.Text(`${tree.apples}`, style);
      count.anchor.set(0, 0.5);
      count.x = 0;
      badge.addChild(apple, count);
      badge.x = (tree.x + 0.5) * TILE;
      badge.y = tree.y * TILE - 24;
      container.addChild(badge);
    }
  }
  container.eventMode = 'none';
  container.interactiveChildren = false;
}

/**
 * Яблони (25.12.2026): рисуются отдельным слоем ПОВЕРХ персонажей
 * (как крупные здания), чтобы крона/ствол визуально перекрывали героя,
 * хотя проходимость у личной яблони как у грядки (препятствия нет).
 */
export const AppleTreeLayer = PixiComponent('AppleTreeLayer', {
  create: (props: { trees?: AppleTreeState[]; [k: string]: any }) => {
    const container = new PIXI.Container();
    drawAppleTrees(container, props.trees ?? []);
    return container;
  },
  applyProps: (instance, oldProps, newProps) => {
    applyDefaultProps(instance, oldProps, newProps);
    const key = (trees: AppleTreeState[] | undefined) =>
      (trees ?? [])
        .map((t) => `${t.id}:${t.x}:${t.y}:${t.apples}:${t.ownerId ?? ''}`)
        .join('|');
    if (key(oldProps.trees) !== key(newProps.trees)) {
      drawAppleTrees(instance as PIXI.Container, newProps.trees ?? []);
    }
  },
});
