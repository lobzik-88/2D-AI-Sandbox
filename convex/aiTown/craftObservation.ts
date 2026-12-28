import { distance } from '../util/geometry';
import { describeExperimentItems, type CraftRecipe } from './crafting';
import { getItemType } from './itemTypes';
import type { Game } from './game';
import { currentLocale } from '../i18n';
import { st } from '../i18n/server';
import { itemTypeName } from './itemTypes';

/** Радиус, в котором соседи видят чужую удачную работу (тайлы). */
export const CRAFT_OBS_RADIUS = 12;

/**
 * Наблюдение соседям о готовой вещи (26–27.12.2026):
 *   «🎉 М. Купер сложил(а) палка 1 + камень 1 — получился каменный молоток.»
 *
 * Вызывается один раз — в момент завершения крафта (Player.tick): и после удачного experiment,
 * и после обычного craft по уже известному рецепту. Видят те, кто рядом (≤ 12 тайлов) и ещё
 * НЕ знает этого рецепта (`knownRecipes`); кто знает — не уведомляется (владелец, 27.12.2026).
 * Рецепт не выдаётся: experiment остаётся способом выучить, а наблюдение — просто текст в памяти
 * (pickPromptMemories держит свежее «🎉» в промпте 2 ч).
 */
export function notifyCraftObservation(
  game: Game,
  player: { id: any; position: { x: number; y: number } },
  recipe: CraftRecipe,
): void {
  try {
    const anyGame = game as any;
    const worldAgents = anyGame.world?.agents;
    if (typeof anyGame.scheduleOperation !== 'function' || !worldAgents) return;
    const who = game.playerDescriptions?.get(player.id)?.name ?? st('Сосед');
    const fullInputs =
      recipe.method === 'upgrade' && recipe.baseItem
        ? [...recipe.inputs, { itemType: recipe.baseItem, count: 1 }]
        : recipe.inputs;
    const mats = describeExperimentItems(fullInputs);
    const outName = itemTypeName(recipe.output, currentLocale()).toLowerCase();
    const desc = st('🎉 {who} сложил(а) {mats} — получился {outName}.', { who, mats, outName });
    for (const ag of worldAgents.values()) {
      if (!ag || ag.playerId === player.id) continue;
      const other = game.world.players.get(ag.playerId);
      if (!other) continue;
      if (distance(player.position, other.position) > CRAFT_OBS_RADIUS) continue;
      if ((other.knownRecipes ?? []).includes(recipe.id)) continue;
      anyGame.scheduleOperation('agentRememberCraft', {
        agentId: ag.id,
        playerId: ag.playerId,
        description: desc,
      });
    }
  } catch {
    /* наблюдение — не критично для крафта */
  }
}
