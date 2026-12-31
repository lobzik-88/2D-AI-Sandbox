import { Container, Graphics, Sprite, Text } from '@pixi/react';
import { TextStyle } from 'pixi.js';
import { plotStage, nodeReady, GROW_MS, type NodeKind } from '../../convex/aiTown/forage.ts';
import { liveCraftProgressMs } from '../../convex/aiTown/crafting.ts';
import type { ServerGame } from '../hooks/serverGame.ts';
import type { SerializedPlot, SerializedNode } from '../../convex/aiTown/world.ts';
import type { Player } from '../../convex/aiTown/player.ts';
import { serverNow } from '../serverClock.ts';
import { t } from '../../convex/i18n';
import { useLocale } from '../locale.ts';
import { emojiAssetUrl } from '../emojiAssets.ts';

const VIEWPORT_RADIUS = 12;
const BAR_HEIGHT = 5;

// Map sprites from CC0 packs (Kenney Tiny Farm / Twemoji PNGs) so the map works
// without system emoji fonts (Windows 7 / Yandex Browser).
const FARM_DIR = '/ai-town/assets/third-party/kenney_tiny-farm/';
const PLOT_SOIL = `${FARM_DIR}soil.png`;
const CROP_STAGE_SUFFIX: Record<'planted' | 'growing' | 'ripe', string> = {
  planted: 'seed',
  growing: 'grow',
  ripe: 'ripe',
};

const NODE_EMOJI: Record<string, string> = {
  bush: '\u{1F33F}',
  tree: '\u{1F333}',
  rock: '\u{1FAA8}',
};

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function formatSec(sec: number, lang: 'ru' | 'en'): string {
  return t(lang, 'ui.common.seconds', { n: Math.ceil(sec) });
}

/* ------------------------------------------------------------------ */
/*  ForageLayer                                                        */
/* ------------------------------------------------------------------ */

export function ForageLayer({
  game,
  tileDim,
  viewport,
  now: gameNowProp,
  player,
  onPlotClick,
  onNodeClick,
}: {
  game: ServerGame;
  tileDim: number;
  viewport?: { x: number; y: number; width: number; height: number };
  /** Игровые часы (на паузе замирают на pausedAt); без пропа — системное время. */
  now?: number;
  player: Player | undefined;
  onPlotClick?: (plotId: string, screenX: number, screenY: number) => void;
  onNodeClick?: (nodeId: string, screenX: number, screenY: number) => void;
}): JSX.Element | null {
  const lang = useLocale();
  const plots = game.world.plots ?? [];
  const nodes = game.world.nodes ?? [];
  const now = gameNowProp ?? serverNow();

  // Viewport center in world space (optional: without it all plots/nodes are rendered — there are few of them).
  const halfTiles = VIEWPORT_RADIUS;
  const cxTile = viewport ? (viewport.x + viewport.width / 2) / tileDim : undefined;
  const cyTile = viewport ? (viewport.y + viewport.height / 2) / tileDim : undefined;
  const inView = (worldX: number, worldY: number) =>
    cxTile === undefined ||
    cyTile === undefined ||
    (Math.abs(worldX / tileDim - cxTile) <= halfTiles && Math.abs(worldY / tileDim - cyTile) <= halfTiles);

  interface ChildData {
    type: 'plot' | 'node' | 'player';
    x: number;
    y: number;
    spriteX: number;
    spriteY: number;
    emoji: string;
    icon?: string;
    overlay?: string;
    iconScale?: number;
    alpha: number;
    progress?: {
      ratio: number;
      remainingMs: number;
    };
    action?: 'water' | 'gather' | 'work' | 'craft';
    text?: string;
    onClick?: () => void;
  }

  const childData: ChildData[] = [];

  // ---- plots ------------------------------------------------------- */
  for (const plot of plots) {
    const worldX = plot.x * tileDim + tileDim / 2;
    const worldY = plot.y * tileDim + tileDim / 2;
    if (!inView(worldX, worldY)) continue;

    const stage = plotStage(plot, now);

    // Progress bar: growing with future readyAt
    let progress: ChildData['progress'] | undefined;
    if (stage === 'growing' && plot.readyAt && plot.readyAt > now) {
      const elapsed = now - (plot.readyAt - GROW_MS);
      progress = {
        ratio: clamp01(elapsed / GROW_MS),
        remainingMs: plot.readyAt - now,
      };
    }

    const crop = (plot.crop ?? 'wheat') as 'wheat' | 'flax';
    const overlay =
      stage === 'empty'
        ? undefined
        : `${FARM_DIR}${crop}_${CROP_STAGE_SUFFIX[stage]}.png`;

    childData.push({
      type: 'plot',
      x: plot.x,
      y: plot.y,
      spriteX: worldX,
      spriteY: worldY,
      alpha: 1,
      emoji: '',
      icon: PLOT_SOIL,
      overlay,
      iconScale: 2,
      progress,
      action: stage === 'planted' && !progress ? 'water' : undefined,
      text: progress ? formatSec(progress.remainingMs / 1000, lang) : undefined,
      onClick: onPlotClick ? () => onPlotClick(plot.id, worldX, worldY) : undefined,
    });
  }

  // ---- nodes ------------------------------------------------------- */
  for (const node of nodes) {
    const worldX = node.x * tileDim + tileDim / 2;
    const worldY = node.y * tileDim + tileDim / 2;
    if (!inView(worldX, worldY)) continue;

    const ready = nodeReady(node, now);
    const alpha = ready ? 1 : 0.4;
    const emoji = NODE_EMOJI[node.kind as NodeKind] ?? NODE_EMOJI.bush;
    const icon = emojiAssetUrl(emoji);

    let progress: ChildData['progress'] | undefined;
    if (!ready && node.depletedUntil && node.depletedUntil > now) {
      progress = {
        ratio: clamp01(1 - (node.depletedUntil - now) / 600_000),
        remainingMs: node.depletedUntil - now,
      };
    }

    childData.push({
      type: 'node',
      x: node.x,
      y: node.y,
      spriteX: worldX,
      spriteY: worldY,
      alpha,
      emoji: icon ? '' : emoji,
      icon,
      iconScale: 0.42,
      progress,
      action: ready ? 'gather' : undefined,
      text: progress ? formatSec(progress.remainingMs / 1000, lang) : undefined,
      onClick: onNodeClick ? () => onNodeClick(node.id, worldX, worldY) : undefined,
    });
  }

  // ---- player pendingWork / pendingCraft -------------------------- */
  if (player) {
    let pbar: ChildData['progress'] | undefined;
    let paction: 'work' | 'craft' | undefined;

    if (player.pendingWork && player.pendingWork.until > now) {
      const pw = player.pendingWork;
      pbar = {
        ratio: clamp01((now - pw.startedAt) / (pw.until - pw.startedAt)),
        remainingMs: pw.until - now,
      };
      paction = 'work';
    } else if (player.pendingCraft) {
      const pc = player.pendingCraft;
      const cell = player.inventory[pc.cellIndex];
      if (cell?.capsule != null) {
        const capsule = cell.capsule;
        const speedMult = typeof player.hungerSpeedMult === 'function' ? player.hungerSpeedMult() : 1;
        const progressMs = liveCraftProgressMs(capsule, pc.startedAt, now, speedMult);
        const remaining = capsule.durationMs - progressMs;
        if (remaining > 0) {
          pbar = {
            ratio: clamp01(progressMs / capsule.durationMs),
            remainingMs: remaining,
          };
          paction = 'craft';
        }
      }
    }

    if (pbar) {
      const px = player.position.x * tileDim + tileDim / 2;
      const py = player.position.y * tileDim + tileDim / 2;
      if (inView(px, py)) {
        childData.push({
          type: 'player',
          x: Math.floor(player.position.x),
          y: Math.floor(player.position.y),
          spriteX: px,
          spriteY: py,
          alpha: 1,
          // The activity emoji above the character is drawn by Character.tsx already; only the bar/timer here.
          emoji: '',
          progress: pbar,
          action: paction,
          text: formatSec(pbar.remainingMs / 1000, lang),
        });
      }
    }
  }

  return (
    <Container eventMode="none" interactiveChildren={false}>
      {childData.map((d, i) => (
        <Container key={`${d.type}-${d.x}-${d.y}-${i}`} alpha={d.alpha}>
          {/* progress bar */}
          {d.progress && (
            <>
              <Graphics
                draw={(g: any) => {
                  const bw = 20;
                  const bx = d.spriteX - bw / 2;
                  // Player: activity emoji sits at y-24 (Character.tsx) → bar higher, at y-50.
                  // Plots/nodes: their 24px emoji is anchored at y-12 → bar at y-40, timer text above it.
                  const by = d.spriteY - (d.type === 'player' ? 50 : 40);
                  // PIXI 7.2 API (beginFill/drawRect/endFill/lineStyle); .rect().fill() is Pixi v8 and throws here.
                  g.clear();
                  g.lineStyle(1, 0xffffff, 1);
                  g.beginFill(0x333333, 1);
                  g.drawRect(bx, by, bw, BAR_HEIGHT);
                  g.endFill();
                  g.beginFill(pbarFill(d.action), 1);
                  g.drawRect(bx, by, bw * d.progress!.ratio, BAR_HEIGHT);
                  g.endFill();
                }}
              />
              <Text
                text={d.text}
                style={new TextStyle({ fontSize: 10, fill: 0xffffff, stroke: 0x1a1205, strokeThickness: 3, fontFamily: 'sans-serif, monospace', align: 'center' })}
                x={d.spriteX}
                y={d.spriteY - (d.type === 'player' ? 60 : 50)}
                anchor={0.5}
              />
            </>
          )}
          {/* plot soil base / node icon (local PNG assets; no system emoji font needed) */}
          {d.icon && (
            <Sprite
              image={d.icon}
              anchor={{ x: 0.5, y: 0.5 }}
              x={d.spriteX}
              y={d.spriteY}
              scale={d.iconScale ?? 1}
              eventMode={d.onClick ? 'static' : 'none'}
              {...(d.onClick ? { pointerdown: (e: any) => { e.stopPropagation(); d.onClick?.(); } } : {})}
            />
          )}
          {d.overlay && (
            <Sprite
              image={d.overlay}
              anchor={{ x: 0.5, y: 0.5 }}
              x={d.spriteX}
              y={d.spriteY}
              scale={d.iconScale ?? 1}
              eventMode="none"
            />
          )}
          {!d.icon && d.emoji !== '' && (
            <Text
              text={d.emoji}
              style={new TextStyle({ fontSize: 24 })}
              x={d.spriteX}
              y={d.spriteY - 12}
              anchor={0.5}
              {...(d.onClick ? { pointerdown: (e: any) => { e.stopPropagation(); d.onClick?.(); } } : {})}
            />
          )}
        </Container>
      ))}
    </Container>
  );
}

function pbarFill(kind: string | undefined): number {
  switch (kind) {
    case 'work': return 0xFFC107;
    case 'craft': return 0x9C27B0;
    default: return 0x4CAF50;
  }
}
