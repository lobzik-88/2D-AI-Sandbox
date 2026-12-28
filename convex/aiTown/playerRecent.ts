import { parseAgentActions, replacePlayerIdsInText, type AgentAction } from './agentActions';
import { itemTypeName } from './itemTypes';
import { currentLocale, type Locale } from '../i18n';
import { stFor } from '../i18n/server';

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

function itemName(itemType: unknown, lang: Locale): string {
  const id = typeof itemType === 'string' ? itemType : '';
  return (id && itemTypeName(id, lang)) || id || '?';
}

function itemsText(items: unknown, lang: Locale): string {
  if (!Array.isArray(items)) return '';
  return items
    .map((it: any) => `${itemName(it?.itemType, lang)}×${Number(it?.count) || 1}`)
    .join(', ');
}

function describeAction(
  action: AgentAction,
  names: Record<string, string> | undefined,
  lang: Locale,
): { emoji: string; text: string; kind: 'thought' | 'action' } | null {
  const s = (ru: string, params?: Record<string, string | number>) => stFor(lang, ru, params);
  // В ленте «последние мысли/действия» игроки показываются именами, а не техническими id (p:10 → Гриша).
  const person = (id: unknown): string => {
    const key = typeof id === 'string' ? id : String(id ?? '');
    return names?.[key] ?? key;
  };
  switch (action.type) {
    case 'record_thought': {
      const text = replacePlayerIdsInText(
        String(action.text ?? '').trim(),
        names,
        lang === 'en' ? 'neighbor' : 'сосед',
      );
      return text ? { emoji: '💭', text, kind: 'thought' } : null;
    }
    case 'move':
      return { emoji: '🚶', text: s('идёт к ({x}, {y})', { x: action.x, y: action.y }), kind: 'action' };
    case 'wait':
      return { emoji: '⏳', text: s('ждёт {sec} с', { sec: action.seconds }), kind: 'action' };
    case 'pick_up':
      return { emoji: '🫳', text: s('поднимает предмет'), kind: 'action' };
    case 'drop':
      return { emoji: '📤', text: s('выбрасывает {item}', { item: itemName(action.itemType, lang) }), kind: 'action' };
    case 'equip':
      return { emoji: '🎒', text: s('надевает {item}', { item: itemName(action.itemType, lang) }), kind: 'action' };
    case 'unequip':
      return { emoji: '🎒', text: s('снимает {slot}', { slot: action.slot }), kind: 'action' };
    case 'activity':
      return { emoji: '🎭', text: s('занимается своим делом'), kind: 'action' };
    case 'trade_open':
      return {
        emoji: '🤝',
        text: action.kind === 'gift'
          ? s('предлагает подарок {name}', { name: person(action.playerId) })
          : s('предлагает обмен {name}', { name: person(action.playerId) }),
        kind: 'action',
      };
    case 'trade_offer': {
      const parts = [
        ...(Array.isArray(action.items) ? action.items : []).map(
          (it) => `${itemName(it.itemType, lang)}×${Number(it.count) || 1}`,
        ),
        ...(action.gold ? [s('{n} золота', { n: action.gold })] : []),
      ];
      return parts.length
        ? { emoji: '🤝', text: s('выставляет на обмен: {parts}', { parts: parts.join(', ') }), kind: 'action' }
        : { emoji: '🤝', text: s('обсуждает условия обмена'), kind: 'action' };
    }
    case 'trade_confirm':
      return {
        emoji: action.confirmed === false ? '❌' : '✅',
        text: action.confirmed === false ? s('отменяет сделку') : s('подтверждает сделку'),
        kind: 'action',
      };
    case 'trade_cancel':
      return { emoji: '❌', text: s('отменяет сделку'), kind: 'action' };
    case 'trade_accept':
      return { emoji: '✅', text: s('принимает обмен'), kind: 'action' };
    case 'trade_decline':
      return { emoji: '❌', text: s('отклоняет обмен'), kind: 'action' };
    case 'shop': {
      const lines = Array.isArray(action.lines) ? action.lines : [];
      const parts = lines.map((l) =>
        Number(l.qty) < 0
          ? s('продаёт {item}×{n}', { item: itemName(l.itemType, lang), n: -Number(l.qty) })
          : s('покупает {item}×{n}', { item: itemName(l.itemType, lang), n: Number(l.qty) || 1 }),
      );
      return { emoji: '🛒', text: parts.length ? s('в лавке: {parts}', { parts: parts.join(', ') }) : s('идёт в лавку'), kind: 'action' };
    }
    case 'craft':
      return { emoji: '🔨', text: s('мастерит {id}', { id: action.recipeId }), kind: 'action' };
    case 'plant_seed':
      return { emoji: '🌱', text: s('сажает семена'), kind: 'action' };
    case 'water_plot':
      return { emoji: '💧', text: s('поливает грядку'), kind: 'action' };
    case 'harvest_plot':
      return { emoji: '🌾', text: s('собирает урожай'), kind: 'action' };
    case 'pick_apple':
      return { emoji: '🍎', text: s('срывает яблоко'), kind: 'action' };
    case 'steal_apple':
      return { emoji: '🥷', text: s('крадёт яблоко'), kind: 'action' };
    case 'gather_node':
      return { emoji: '⛏️', text: s('добывает ресурс'), kind: 'action' };
    case 'fish':
      return { emoji: '🎣', text: s('рыбачит'), kind: 'action' };
    case 'collect_water':
      return { emoji: '💧', text: s('набирает воду'), kind: 'action' };
    case 'experiment': {
      const mats = itemsText(action.items, lang);
      return { emoji: '🧪', text: mats ? s('ставит опыт: {mats}', { mats }) : s('ставит опыт'), kind: 'action' };
    }
    case 'talk':
      return { emoji: '💬', text: s('говорит с {name}', { name: person(action.playerId) }), kind: 'action' };
    case 'talk_accept':
      return { emoji: '✅', text: s('принимает разговор'), kind: 'action' };
    case 'talk_decline':
      return { emoji: '❌', text: s('отклоняет разговор'), kind: 'action' };
    case 'post_note':
      return { emoji: '📝', text: s('пишет на доске: «{text}»', { text: action.text }), kind: 'action' };
    case 'remove_note':
      return { emoji: '🧹', text: s('снимает записку'), kind: 'action' };
    case 'read_note':
      return { emoji: '📖', text: s('читает записку'), kind: 'action' };
    case 'eat':
      return { emoji: '🍽️', text: s('ест {item}', { item: itemName(action.itemType, lang) }), kind: 'action' };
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
  lang: Locale = currentLocale(),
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
      const described = describeAction(action, names, lang);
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
