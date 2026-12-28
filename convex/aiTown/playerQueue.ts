export type PlayerTask =
  | { kind: 'walk_to'; x: number; y: number }
  | { kind: 'pick_up'; itemId: string }
  | { kind: 'trade'; objectId: string }
  | { kind: 'plant_seed'; plotId: string; seedType?: 'wheat' | 'flax' }
  | { kind: 'water_plot'; plotId: string }
  | { kind: 'harvest_plot'; plotId: string }
  | { kind: 'steal_crop'; plotId: string }
  | { kind: 'pick_apple'; treeId: string }
  | { kind: 'steal_apple'; treeId: string }
  | { kind: 'gather_node'; nodeId: string }
  | { kind: 'fish' }
  | { kind: 'collect_water' }
  | { kind: 'post_note'; text: string }
  | { kind: 'remove_note'; noteId: string }
  | { kind: 'mill_load'; count: number; itemType?: 'wheat_seeds' | 'stone' }
  | { kind: 'mill_take' }
  | { kind: 'mill_steal'; ownerId: string };

export const MAX_QUEUE_LENGTH = 16;

const VALID_KINDS = new Set(['walk_to', 'pick_up', 'trade', 'plant_seed', 'water_plot', 'harvest_plot', 'steal_crop', 'pick_apple', 'steal_apple', 'gather_node', 'fish', 'collect_water', 'post_note', 'remove_note', 'mill_load', 'mill_take', 'mill_steal']);

export function isValidTask(raw: unknown): raw is PlayerTask {
  if (typeof raw !== 'object' || raw === null) {
    return false;
  }
  const obj = raw as Record<string, unknown>;
  const kind = obj.kind;
  if (typeof kind !== 'string' || !VALID_KINDS.has(kind)) {
    return false;
  }

  if (kind === 'walk_to') {
    return (
      typeof obj.x === 'number' &&
      Number.isFinite(obj.x) &&
      typeof obj.y === 'number' &&
      Number.isFinite(obj.y)
    );
  }

  if (kind === 'pick_up') {
    return typeof obj.itemId === 'string' && obj.itemId.length > 0;
  }

  if (kind === 'trade') {
    return typeof obj.objectId === 'string' && obj.objectId.length > 0;
  }

  if (kind === 'plant_seed') {
    if (typeof obj.plotId !== 'string' || obj.plotId.length === 0) return false;
    if (obj.seedType !== undefined && obj.seedType !== 'wheat' && obj.seedType !== 'flax') return false;
    return true;
  }

  if (kind === 'water_plot' || kind === 'harvest_plot' || kind === 'steal_crop') {
    return typeof obj.plotId === 'string' && obj.plotId.length > 0;
  }

  if (kind === 'pick_apple' || kind === 'steal_apple') {
    return typeof obj.treeId === 'string' && obj.treeId.length > 0;
  }

  if (kind === 'gather_node') {
    return typeof obj.nodeId === 'string' && obj.nodeId.length > 0;
  }

  if (kind === 'fish' || kind === 'collect_water') {
    return true;
  }

  if (kind === 'post_note') {
    return typeof obj.text === 'string';
  }

  if (kind === 'remove_note') {
    return typeof obj.noteId === 'string' && obj.noteId.length > 0;
  }

  if (kind === 'mill_load') {
    if (typeof obj.count !== 'number' || !Number.isInteger(obj.count) || obj.count <= 0) return false;
    if (obj.itemType !== undefined && obj.itemType !== 'wheat_seeds' && obj.itemType !== 'stone') return false;
    return true;
  }

  if (kind === 'mill_take') {
    return true;
  }

  if (kind === 'mill_steal') {
    return typeof obj.ownerId === 'string' && obj.ownerId.length > 0;
  }

  return false;
}

export function parsePlayerQueue(raw?: string): PlayerTask[] {
  if (raw == null || raw.length === 0) {
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) {
    return [];
  }
  return parsed.filter((item): item is PlayerTask => isValidTask(item));
}

export function serializePlayerQueue(queue: PlayerTask[]): string | undefined {
  if (queue.length === 0) {
    return undefined;
  }
  return JSON.stringify(queue);
}

export function enqueueTasks(
  queue: PlayerTask[],
  tasks: PlayerTask[],
): PlayerTask[] {
  const result = [...queue];
  for (const task of tasks) {
    if (isValidTask(task) && result.length < MAX_QUEUE_LENGTH) {
      result.push(task);
    }
  }
  return result;
}

export function dropFirst(queue: PlayerTask[]): PlayerTask[] {
  if (queue.length === 0) {
    return [];
  }
  return queue.slice(1);
}
