import { Infer, v } from 'convex/values';

/**
 * Городской совет и его казна.
 * Доходы: 10% с каждой покупки в лавках/таверне (spread «продажа − покупка»),
 * позже — 100% денег за продажу городских участков.
 * Расходы — только по решению жителей (голосование, позже).
 */
export const councilStateValidator = v.object({
  gold: v.number(),
});
export type CouncilState = Infer<typeof councilStateValidator>;

export function emptyCouncil(): CouncilState {
  return { gold: 0 };
}
