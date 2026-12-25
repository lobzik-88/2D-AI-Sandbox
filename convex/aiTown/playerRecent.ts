import { parseAgentActions, type AgentAction } from './agentActions';
import { getItemType } from './itemTypes';

export type RecentPlayerEvent = {
  t: number;
  actor: string;
  kind: string;
  payload: string;
};

export type PlayerRecentEntry = {
  at: number;
  emoji: string;
  text: string;
  kind: 'thought' | 'action';
};

function itemName(itemType: unknown): string {
  const id = typeof itemType === 'string' ? itemType : '';
  return (id && getItemType(id)?.name) || id || '?';
}

function itemsText(items: unknown): string {
  if (!Array.isArray(items)) return '';
  return items
    .map((it: any) => `${itemName(it?.itemType)}×${Number(it?.count) || 1}`)
    .join(', ');
}

function describeAction(
  action: AgentAction,
  names?: Record<string, string>,
): { emoji: string; text: string; kind: 'thought' | 'action' } | null {
  // В ленте «последние мысли/действия» игроки показываются именами, а не техническими id (p:10 → Гриша).
  const person = (id: unknown): string => {
    const key = typeof id === 'string' ? id : String(id ?? '');
    return names?.[key] ?? key;
  };
  switch (action.type) {
    case 'record_thought': {
      const text = String(action.text ?? '').trim();
      return text ? { emoji: '💭', text, kind: 'thought' } : null;
    }
    case 'move':
      return { emoji: '🚶', text: `идёт к (${action.x}, ${action.y})`, kind: 'action' };
    case 'wait':
      return { emoji: '⏳', text: `ждёт ${action.seconds} с`, kind: 'action' };
    case 'pick_up':
      return { emoji: '🫳', text: 'поднимает предмет', kind: 'action' };
    case 'drop':
      return { emoji: '📤', text: `выбрасывает ${itemName(action.itemType)}`, kind: 'action' };
    case 'equip':
      return { emoji: '🎒', text: `надевает ${itemName(action.itemType)}`, kind: 'action' };
    case 'unequip':
      return { emoji: '🎒', text: `снимает ${action.slot}`, kind: 'action' };
    case 'activity':
      return { emoji: '🎭', text: 'занимается своим делом', kind: 'action' };
    case 'trade_open':
      return {
        emoji: '🤝',
        text: action.kind === 'gift' ? `предлагает подарок ${person(action.playerId)}` : `предлагает обмен ${person(action.playerId)}`,
        kind: 'action',
      };
    case 'trade_offer': {
      const parts = [
        ...(Array.isArray(action.items) ? action.items : []).map(
          (it) => `${itemName(it.itemType)}×${Number(it.count) || 1}`,
        ),
        ...(action.gold ? [`${action.gold} золота`] : []),
      ];
      return parts.length
        ? { emoji: '🤝', text: `выставляет на обмен: ${parts.join(', ')}`, kind: 'action' }
        : { emoji: '🤝', text: 'обсуждает условия обмена', kind: 'action' };
    }
    case 'trade_confirm':
      return {
        emoji: action.confirmed === false ? '❌' : '✅',
        text: action.confirmed === false ? 'отменяет сделку' : 'подтверждает сделку',
        kind: 'action',
      };
    case 'trade_cancel':
      return { emoji: '❌', text: 'отменяет сделку', kind: 'action' };
    case 'trade_accept':
      return { emoji: '✅', text: 'принимает обмен', kind: 'action' };
    case 'trade_decline':
      return { emoji: '❌', text: 'отклоняет обмен', kind: 'action' };
    case 'shop': {
      const lines = Array.isArray(action.lines) ? action.lines : [];
      const parts = lines.map((l) =>
        Number(l.qty) < 0
          ? `продаёт ${itemName(l.itemType)}×${-Number(l.qty)}`
          : `покупает ${itemName(l.itemType)}×${Number(l.qty) || 1}`,
      );
      return { emoji: '🛒', text: parts.length ? `в лавке: ${parts.join(', ')}` : 'идёт в лавку', kind: 'action' };
    }
    case 'craft':
      return { emoji: '🔨', text: `мастерит ${action.recipeId}`, kind: 'action' };
    case 'plant_seed':
      return { emoji: '🌱', text: 'сажает семена', kind: 'action' };
    case 'water_plot':
      return { emoji: '💧', text: 'поливает грядку', kind: 'action' };
    case 'harvest_plot':
      return { emoji: '🌾', text: 'собирает урожай', kind: 'action' };
    case 'pick_apple':
      return { emoji: '🍎', text: 'срывает яблоко', kind: 'action' };
    case 'steal_apple':
      return { emoji: '🥷', text: 'крадёт яблоко', kind: 'action' };
    case 'gather_node':
      return { emoji: '⛏️', text: 'добывает ресурс', kind: 'action' };
    case 'fish':
      return { emoji: '🎣', text: 'рыбачит', kind: 'action' };
    case 'collect_water':
      return { emoji: '💧', text: 'набирает воду', kind: 'action' };
    case 'experiment': {
      const mats = itemsText(action.items);
      return { emoji: '🧪', text: mats ? `ставит опыт: ${mats}` : 'ставит опыт', kind: 'action' };
    }
    case 'talk':
      return { emoji: '💬', text: `говорит с ${person(action.playerId)}`, kind: 'action' };
    case 'talk_accept':
      return { emoji: '✅', text: 'принимает разговор', kind: 'action' };
    case 'talk_decline':
      return { emoji: '❌', text: 'отклоняет разговор', kind: 'action' };
    case 'post_note':
      return { emoji: '📝', text: `пишет на доске: «${action.text}»`, kind: 'action' };
    case 'remove_note':
      return { emoji: '🧹', text: 'снимает записку', kind: 'action' };
    case 'read_note':
      return { emoji: '📖', text: 'читает записку', kind: 'action' };
    case 'eat':
      return { emoji: '🍽️', text: `ест ${itemName(action.itemType)}`, kind: 'action' };
    default:
      return null;
  }
}

/**
 * Turn raw decision events of one player into a compact feed of the latest
 * thoughts/actions. Only actions that survived validation in that decision are
 * shown (the payload's `valid` list is consumed by type, so an invalid action
 * of the same type as a valid one is not resurrected).
 */
export function extractRecentPlayerLog(
  events: RecentPlayerEvent[],
  playerId: string,
  limit = 5,
  names?: Record<string, string>,
): PlayerRecentEntry[] {
  const entries: PlayerRecentEntry[] = [];
  for (const e of events) {
    if (e.actor !== playerId || e.kind !== 'decision') continue;
    let payload: any;
    try {
      payload = JSON.parse(e.payload);
    } catch {
      continue;
    }
    if (typeof payload?.rawReply !== 'string') continue;
    const parsed = parseAgentActions(payload.rawReply);
    if (!parsed.actions.length) continue;
    const validByType = new Map<string, number>();
    const hasValidList = Array.isArray(payload.valid);
    if (hasValidList) {
      for (const t of payload.valid) {
        if (typeof t === 'string') validByType.set(t, (validByType.get(t) ?? 0) + 1);
      }
    }
    const rejectedTypes = new Set<string>(
      (Array.isArray(payload.rejected) ? payload.rejected : [])
        .map((r: any) => (typeof r === 'string' ? r : r?.type ?? r?.action?.type))
        .filter((t: unknown): t is string => typeof t === 'string'),
    );
    let seq = 0;
    for (const action of parsed.actions) {
      const type = (action as any).type;
      if (typeof type !== 'string') continue;
      if (hasValidList) {
        const left = validByType.get(type) ?? 0;
        if (left <= 0) continue;
        validByType.set(type, left - 1);
      } else if (rejectedTypes.has(type)) {
        continue;
      }
      const described = describeAction(action, names);
      if (!described) continue;
      entries.push({
        at: e.t + seq++,
        emoji: described.emoji,
        text: described.text,
        kind: described.kind,
      });
    }
  }
  entries.sort((a, b) => a.at - b.at);
  return entries.slice(-Math.max(1, limit)).reverse();
}
