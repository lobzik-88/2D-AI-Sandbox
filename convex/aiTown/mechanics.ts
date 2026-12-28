import { v } from 'convex/values';
import { currentLocale, type Locale } from '../i18n';
import { stFor } from '../i18n/server';

/** Идентификаторы механик, разблокируемых голосованием. */
export const MECHANIC_IDS = ['lands', 'boards', 'mill', 'public_house'] as const;

export type MechanicId = (typeof MECHANIC_IDS)[number];

export const mechanicIdValidator = v.union(
  v.literal('lands'),
  v.literal('boards'),
  v.literal('mill'),
  v.literal('public_house'),
);

/** Метки механик — используются в бюллетенях голосования (раунд 2). */
export const MECHANIC_LABELS: Record<MechanicId, string> = {
  lands: 'Участки под частные дома',
  boards: 'Доски объявлений',
  mill: 'Восстановление мельницы',
  public_house: 'Публичный дом',
};

/** Локализованная метка механики (по умолчанию — язык активного мира). */
export function mechanicLabel(id: MechanicId, lang: Locale = currentLocale()): string {
  return stFor(lang, MECHANIC_LABELS[id]);
}

/**
 * Определить механику по строке из бюллетеня (label).
 *
 * Порядок проверок важен: `публичный дом` содержит `дом`, но не должен
 * попасть в `lands`. Условие для `lands` — `участ` ИЛИ ((`частн`/`домовлад`)
 * И `дом`). `публичный` проходит только в `public_house`.
 */
export function inferMechanicFromLabel(label: string): MechanicId | undefined {
  const s = label.trim().toLowerCase();

  if (
    s.includes('участ') ||
    ((s.includes('частн') || s.includes('домовлад')) && s.includes('дом'))
  ) {
    return 'lands';
  }
  if (s.includes('доск')) return 'boards';
  if (s.includes('мельниц')) return 'mill';
  if (s.includes('публичн')) return 'public_house';
  // English labels (bilingual ballots)
  if (s.includes('plot') || s.includes('land')) return 'lands';
  if (s.includes('board') || s.includes('notice')) return 'boards';
  if (s.includes('mill')) return 'mill';
  if (s.includes('public house') || s.includes('community house')) return 'public_house';
  return undefined;
}

export type MechanicOptionLike = { label: string; mechanic?: string };

/**
 * Определить механику из варианта бюллетеня:
 * сначала смотрит явное поле `.mechanic`, затем fallback — по label.
 */
export function mechanicForOption(option: MechanicOptionLike): MechanicId | undefined {
  if (option.mechanic && (MECHANIC_IDS as readonly string[]).includes(option.mechanic)) {
    return option.mechanic as MechanicId;
  }
  return inferMechanicFromLabel(option.label);
}

/** Внутренний тип для опций бюллетеня (с id). */
type BallotOption = { id: string; label: string; mechanic?: MechanicId };

/** Извлечь механику из закрытого проектного бюллетеня с победителем. */
export function mechanicsFromBallot(
  ballot: { kind: string; status: string; winnerOptionId?: string; options: readonly BallotOption[] } | undefined | null,
): MechanicId[] {
  if (!ballot || ballot.kind !== 'project' || ballot.status !== 'closed' || !ballot.winnerOptionId) return [];
  const opt = ballot.options.find((o) => o.id === ballot.winnerOptionId);
  if (!opt) return [];
  const m = mechanicForOption(opt);
  return m ? [m] : [];
}

/** Объединить механики из текущего и предыдущего бюллетеней. */
export function mechanicsFromVoting(
  voting: { ballot?: any; previous?: any } | undefined | null,
): MechanicId[] {
  if (!voting) return [];
  const cur = mechanicsFromBallot(voting.ballot);
  const prev = mechanicsFromBallot(voting.previous);
  const set = new Set<MechanicId>();
  for (const id of [...prev, ...cur]) set.add(id);
  return MECHANIC_IDS.filter((id) => set.has(id));
}

/**
 * Слить текущие механики с новыми, дедуплицировав и отфильтровав
 * только валидные идентификаторы.
 */
export function mergeMechanics(
  current: readonly string[] | undefined,
  added: readonly MechanicId[],
): MechanicId[] {
  const existing = new Set(
    (current ?? []).filter((id) => (MECHANIC_IDS as readonly string[]).includes(id)),
  );
  const result: MechanicId[] = [];
  for (const id of MECHANIC_IDS) {
    if (existing.has(id)) result.push(id);
  }
  for (const id of added) {
    if (!existing.has(id)) result.push(id);
  }
  return result;
}

export function isMechanicUnlocked(
  list: readonly string[] | undefined,
  id: MechanicId,
): boolean {
  return (list ?? []).includes(id);
}

/** Публичный alias для lands. */
export function isLandsUnlocked(list: readonly string[] | undefined): boolean {
  return isMechanicUnlocked(list, 'lands');
}
