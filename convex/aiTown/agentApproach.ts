// Pure helpers for auto-approach: walk to the target before executing a plan action.
import { SHOP_DEFS, shopByZone, canSellToShop, type ShopDef } from './shop';
import { nodeApproach } from './forage';
import { PUBLIC_APPLE_TREE_APPROACH, PUBLIC_APPLE_TREE_APPROACHES } from './apples';
import { FISHING_APPROACH } from '../../data/zones';
import { distance } from '../util/geometry';
import { isOnConstructionInteraction, constructionInteractionTiles } from './construction';
import { isInstalledBoardTileBlocked, isStaticBoardTileBlocked } from './board';
import { isMillRestored, isNearMill, millApproachTile } from './millInputs';
import type { Player } from './player';
import type { AgentAction } from './agentActions';

export function chooseTargetShop(
  lines: { itemType: string; qty: number }[],
  opts?: { currentZoneId?: string; stocks?: Record<string, Record<string, number>> },
): ShopDef | undefined {
  const serves = (def: ShopDef): boolean => {
    for (const line of lines) {
      if (line.qty > 0) {
        const sells = def.sells.some((l) => l.itemType === line.itemType);
        if (!sells) return false;
        const st = opts?.stocks?.[def.id];
        if (st !== undefined) {
          if ((st[line.itemType] ?? 0) < line.qty) return false;
        }
      } else if (line.qty < 0) {
        if (!canSellToShop(line.itemType, def.id)) return false;
      }
    }
    return lines.length > 0;
  };
  if (opts?.currentZoneId) {
    const cur = shopByZone(opts.currentZoneId);
    if (cur && serves(cur)) return cur;
  }
  return SHOP_DEFS.find(serves);
}

function gameStocks(game: any): Record<string, Record<string, number>> | undefined {
  const shops = game?.world?.shops;
  if (!Array.isArray(shops) || shops.length === 0) return undefined;
  const out: Record<string, Record<string, number>> = {};
  for (const sh of shops) {
    const m: Record<string, number> = {};
    for (const st of sh.stock ?? []) m[st.itemType] = st.count;
    out[sh.id] = m;
  }
  return out;
}

export function approachForAction(
  game: any,
  player: Player,
  action: AgentAction,
): { x: number; y: number } | undefined {
  const zone = game?.worldMap?.getZoneAt?.(player.position.x, player.position.y);
  switch (action.type) {
    case 'shop': {
      const target = chooseTargetShop(action.lines, {
        currentZoneId: zone?.id,
        stocks: gameStocks(game),
      });
      if (!target) return undefined;
      if (zone?.id === target.zoneId) return undefined;
      return target.approach;
    }
    case 'plant_seed':
    case 'water_plot':
    case 'harvest_plot':
    case 'steal_crop': {
      const plot = (game?.world?.plots ?? []).find((p: any) => p.id === action.plotId);
      if (!plot) return undefined;
      const d = distance(player.position, { x: plot.x + 0.5, y: plot.y + 0.5 });
      if (d <= 1.4) return undefined;
      const occupied = (x: number, y: number): boolean => {
        for (const p of game?.world?.players?.values?.() ?? []) {
          if (p.id === player.id) continue;
          if (Math.floor(p.position.x) === x && Math.floor(p.position.y) === y) return true;
        }
        return false;
      };
      const candidates = [
        { x: plot.x, y: plot.y },
        { x: plot.x + 1, y: plot.y },
        { x: plot.x, y: plot.y + 1 },
        { x: plot.x + 1, y: plot.y + 1 },
      ].filter((c) => !occupied(c.x, c.y));
      if (candidates.length === 0) return { x: plot.x, y: plot.y };
      candidates.sort(
        (a, b) =>
          distance(player.position, { x: a.x + 0.5, y: a.y + 0.5 }) -
          distance(player.position, { x: b.x + 0.5, y: b.y + 0.5 }),
      );
      return candidates[0];
    }
    case 'pick_apple':
    case 'steal_apple': {
      const tree = (game?.world?.appleTrees ?? []).find((t: any) => t.id === action.treeId);
      if (!tree) return undefined;
      const d = distance(player.position, { x: tree.x + 0.5, y: tree.y + 0.5 });
      if (d <= 1.4) return undefined;
      const occupied = (x: number, y: number): boolean => {
        for (const p of game?.world?.players?.values?.() ?? []) {
          if (p.id === player.id) continue;
          if (Math.floor(p.position.x) === x && Math.floor(p.position.y) === y) return true;
        }
        return false;
      };
      // Pathfinding stops at integer grid points, while pick_apple checks distance to the
      // tree tile CENTRE (<=1.5). A tile that is adjacent centre-to-centre can be 1.58 away
      // from its grid point (e.g. (19,29) -> (20.5,29.5)), so filter candidates by the
      // actual grid-point distance; otherwise NPCs pick (19,29), get "Слишком далеко" and loop.
      const inReachAtGridPoint = (c: { x: number; y: number }) =>
        distance({ x: c.x, y: c.y }, { x: tree.x + 0.5, y: tree.y + 0.5 }) <= 1.5;
      const candidates = (tree.ownerId
        ? [
            { x: tree.x, y: tree.y },
            { x: tree.x + 1, y: tree.y },
            { x: tree.x, y: tree.y + 1 },
            { x: tree.x + 1, y: tree.y + 1 },
          ]
        : PUBLIC_APPLE_TREE_APPROACHES.map((c) => ({ x: c.x, y: c.y }))
      ).filter((c) => inReachAtGridPoint(c) && !occupied(c.x, c.y));
      if (candidates.length === 0) {
        return tree.ownerId ? { x: tree.x, y: tree.y } : { x: PUBLIC_APPLE_TREE_APPROACH.x, y: PUBLIC_APPLE_TREE_APPROACH.y };
      }
      candidates.sort(
        (a, b) =>
          distance(player.position, { x: a.x + 0.5, y: a.y + 0.5 }) -
          distance(player.position, { x: b.x + 0.5, y: b.y + 0.5 }),
      );
      return candidates[0];
    }
    case 'gather_node': {
      const node = (game?.world?.nodes ?? []).find((n: any) => n.id === action.nodeId);
      if (!node) return undefined;
      const d = distance(player.position, { x: node.x + 0.5, y: node.y + 0.5 });
      // Добыча разрешена на расстоянии ≤1.5 (itemInputs.distToTile > 1.5), в т.ч. с диагонального тайла (√2≈1.414).
      if (d <= 1.5) return undefined;
      const occupied = (x: number, y: number): boolean => {
        for (const p of game?.world?.players?.values?.() ?? []) {
          if (p.id === player.id) continue;
          if (Math.floor(p.position.x) === x && Math.floor(p.position.y) === y) return true;
        }
        return false;
      };
      const blockedTile = (x: number, y: number): boolean => {
        for (const layer of game?.worldMap?.objectTiles ?? []) {
          if (layer?.[x]?.[y] !== undefined && layer[x][y] !== -1) return true;
        }
        return false;
      };
      const legacy = nodeApproach(node.x, node.y);
      const hasCustomApproach = legacy.x !== node.x || legacy.y !== node.y;
      if (hasCustomApproach && !occupied(legacy.x, legacy.y)) return legacy;
      // Камень/узел на своём тайле: стоим на самом тайле или рядом (в радиусе
      // действия ≤1.5), выбирая ближайший свободный проходимый тайл — иначе
      // pathfinding падает «Failed to route», когда тайл занят другим игроком.
      // Для деревьев (kind='tree', единственный штатный подход 46,y) при занятом
      // подходе нужны и диагональные тайлы (46,y±1): с них центр дерева в радиусе √2≤1.5,
      // поэтому NPC может собирать ветки, даже если человек стоит на 46,y (29.12.2026).
      const candidates = [
        legacy,
        { x: node.x, y: node.y },
        { x: node.x + 1, y: node.y },
        { x: node.x - 1, y: node.y },
        { x: node.x, y: node.y + 1 },
        { x: node.x, y: node.y - 1 },
        { x: node.x + 1, y: node.y + 1 },
        { x: node.x + 1, y: node.y - 1 },
        { x: node.x - 1, y: node.y + 1 },
        { x: node.x - 1, y: node.y - 1 },
      ].filter((c, i, arr) =>
        arr.findIndex((o) => o.x === c.x && o.y === c.y) === i &&
        !occupied(c.x, c.y) &&
        !blockedTile(c.x, c.y),
      );
      if (candidates.length === 0) return legacy;
      candidates.sort(
        (a, b) =>
          distance(player.position, { x: a.x + 0.5, y: a.y + 0.5 }) -
          distance(player.position, { x: b.x + 0.5, y: b.y + 0.5 }),
      );
      return candidates[0];
    }
    case 'fish': {
      const near =
        zone?.kind === 'fishing' ||
        (game?.worldMap?.isNearZoneKind
          ? game.worldMap.isNearZoneKind('fishing', player.position.x, player.position.y, 2)
          : false);
      if (near) return undefined;
      let best: { x: number; y: number } | undefined;
      let bestD = Infinity;
      for (const ap of Object.values(FISHING_APPROACH)) {
        const d = distance(player.position, { x: ap.x + 0.5, y: ap.y + 0.5 });
        if (d < bestD) {
          bestD = d;
          best = ap;
        }
      }
      return best;
    }
    case 'mill_load':
    case 'mill_take':
    case 'mill_steal': {
      if (!isMillRestored(game?.world)) return undefined;
      if (isNearMill(player.position)) return undefined;
      return millApproachTile(player.position);
    }
    case 'build_deposit':
    case 'vote':
    case 'buy_land':
    case 'build_house': {
      const sites = (game?.world?.constructions ?? []) as any[];
      let site: any;
      if (action.type === 'vote' || action.type === 'buy_land' || action.type === 'build_house') {
        site = sites.find((s) => s.id === 'town_hall' || s.kind === 'town_hall') ?? sites[0];
      } else {
        const actionSiteId = (action as any).siteId as string | undefined;
        site =
          (actionSiteId ? sites.find((s) => s.id === actionSiteId) : undefined) ??
          sites.find((s) => s.status === 'building' && (s.ownerId == null || s.ownerId === player.id)) ??
          sites.find((s) => s.status === 'building') ??
          sites[0];
      }
      if (!site) return undefined;
      if (isOnConstructionInteraction(player.position, site)) return undefined;
      const townHallDone = site.status === 'completed';
      const blocked = (tx: number, ty: number): boolean => {
        if (isStaticBoardTileBlocked(tx, ty, townHallDone)) return true;
        if (isInstalledBoardTileBlocked(tx, ty, game?.world?.constructions)) return true;
        if (!townHallDone && tx === 53 && ty === 19) return true; // доска у стройки, пока она строится
        const map = game?.worldMap;
        for (const layer of map?.objectTiles ?? []) {
          if (layer?.[tx]?.[ty] !== undefined && layer[tx][ty] !== -1) return true;
        }
        for (const o of game?.world?.objects ?? []) {
          if (Math.floor(o.position.x) === tx && Math.floor(o.position.y) === ty) return true;
        }
        for (const p of game?.world?.players?.values?.() ?? []) {
          if (p.id === player.id) continue;
          if (Math.floor(p.position.x) === tx && Math.floor(p.position.y) === ty) return true;
        }
        return false;
      };
      const candidates = constructionInteractionTiles(site).filter((t) => !blocked(t.x, t.y));
      if (candidates.length === 0) return undefined;
      candidates.sort(
        (a, b) =>
          distance(player.position, { x: a.x + 0.5, y: a.y + 0.5 }) -
          distance(player.position, { x: b.x + 0.5, y: b.y + 0.5 }),
      );
      return candidates[0];
    }
    default:
      return undefined;
  }
}
