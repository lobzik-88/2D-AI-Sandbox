import { PixiComponent, applyDefaultProps } from '@pixi/react';
import * as PIXI from 'pixi.js';
import type { AppleTreeState } from '../../convex/aiTown/apples.ts';

const TREE_TEXTURE_URL = '/ai-town/assets/spritesheets/apple_tree.png';
const TILE = 32;

let treeBase: PIXI.BaseTexture | undefined;

function getTreeTexture(): PIXI.Texture {
  treeBase ??= PIXI.BaseTexture.from(TREE_TEXTURE_URL, { scaleMode: PIXI.SCALE_MODES.NEAREST });
  return new PIXI.Texture(treeBase);
}

function drawAppleTrees(container: PIXI.Container, trees: AppleTreeState[] | undefined) {
  container.removeChildren();
  for (const tree of trees ?? []) {
    const sprite = new PIXI.Sprite(getTreeTexture());
    sprite.anchor.set(0.5, 1);
    // Спрайт 32×48 (1×1.5 тайла): основание стоит на нижнем краю тайла дерева.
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
      const badge = new PIXI.Text(`🍎 ${tree.apples}`, style);
      badge.anchor.set(0.5, 1);
      badge.x = (tree.x + 0.5) * TILE;
      // Верх кроны = (tree.y+1)*32 − 48; подпись чуть выше кроны.
      badge.y = tree.y * TILE - 18;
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
