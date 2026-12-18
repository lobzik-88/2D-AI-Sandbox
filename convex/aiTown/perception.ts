import { distance } from '../util/geometry';
import type { WorldMap } from './worldMap';
import type { Player } from './player';
import { getItemType } from './itemTypes';
import type { Zone } from '../../data/zones';

export const AGENT_VISION_RADIUS = 12;

export interface PerceptionItem {
  id: string;
  type: string;
  name: string;
  emoji: string;
  distance: number;
}

export interface PerceptionAgent {
  id: string;
  name?: string;
  position: { x: number; y: number };
  distance: number;
  activity?: string;
}

export interface AgentPerception {
  self: {
    id: string;
    position: { x: number; y: number };
    zoneId?: string;
    activity?: string;
    inventory: Record<string, number>;
    gold: number;
  };
  map: { width: number; height: number };
  landmarks: {
    id: string;
    name: string;
    kind: string;
    description: string;
    bounds: { x: number; y: number; width: number; height: number };
  }[];
  visionRadius: number;
  visible: {
    items: PerceptionItem[];
    agents: PerceptionAgent[];
  };
}

export interface WorldItem {
  id: string;
  type: string;
  position: { x: number; y: number };
}

type PerceptionParams = {
  map: WorldMap;
  players: Iterable<Player>;
  items: WorldItem[];
  selfId: string;
  names?: Record<string, string>;
  visionRadius?: number;
};

export function buildPerception(params: PerceptionParams): AgentPerception {
  const { map, players, items, selfId, names, visionRadius } = params;
  const radius = visionRadius ?? AGENT_VISION_RADIUS;

  // Find self player
  let self: Player | undefined;
  for (const p of players) {
    if (p.id === selfId) {
      self = p;
      break;
    }
  }
  if (!self) {
    throw new Error(`Player ${selfId} not found`);
  }

  // Self zone and activity
  const zoneId = map.getZoneAt(self.position.x, self.position.y)?.id;
  const activity = self.activity?.description;

  // Self inventory as Record<string, number>
  const inventory: Record<string, number> = {};
  for (const cell of self.inventory) {
    if (cell != null) {
      inventory[cell.itemType] = (inventory[cell.itemType] || 0) + cell.count;
    }
  }

  // Landmarks: all zones are public knowledge
  const landmarks: AgentPerception['landmarks'] = map.zones.map((z) => ({
    id: z.id,
    name: z.name,
    kind: z.kind,
    description: z.description,
    bounds: z.bounds,
  }));

  // Visible items: within radius, sorted by distance asc
  const visibleItems: PerceptionItem[] = [];
  for (const item of items) {
    const dist = distance(self.position, item.position);
    if (dist <= radius) {
      const itemType = getItemType(item.type);
      visibleItems.push({
        id: item.id,
        type: item.type,
        name: itemType?.name ?? item.type,
        emoji: itemType?.emoji ?? '?',
        distance: Math.round(dist * 100) / 100,
      });
    }
  }
  visibleItems.sort((a, b) => a.distance - b.distance);

  // Visible agents: other players within radius, sorted by distance asc
  const visibleAgents: PerceptionAgent[] = [];
  for (const p of players) {
    if (p.id === selfId) continue;
    const dist = distance(self.position, p.position);
    if (dist <= radius) {
      visibleAgents.push({
        id: p.id,
        name: names?.[p.id],
        position: p.position,
        distance: Math.round(dist * 100) / 100,
        activity: p.activity?.description,
      });
    }
  }
  visibleAgents.sort((a, b) => a.distance - b.distance);

  return {
    self: {
      id: self.id,
      position: self.position,
      zoneId,
      activity,
      inventory,
      gold: self.gold,
    },
    map: { width: map.width, height: map.height },
    landmarks,
    visionRadius: radius,
    visible: {
      items: visibleItems,
      agents: visibleAgents,
    },
  };
}
