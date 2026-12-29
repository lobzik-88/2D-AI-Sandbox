import { distance } from '../util/geometry';
import { describeExperimentItemsDetailed, describeRecipeRequirement, itemDisplayName, type CraftRecipe } from './crafting';
import type { Game } from './game';
import { currentLocale } from '../i18n';
import { stFor } from '../i18n/server';

/** Радиус, в котором соседи видят чужую удачную работу (тайлы). */
export const CRAFT_OBS_RADIUS = 12;

/**
 * Наблюдение соседям о готовой вещи (26–27.12.2026; уточнено 29.12.2026):
 *   «🎉 Гриша сложил(а) stick×1 (палка 1) + stone×1 (камень 1) — получился hammer_1 (каменный молоток); голыми руками.»
 *
 * Владелец 29.12.2026: наблюдение должно давать ИИ точное понимание, ЧЕМ И КАК сделана вещь —
 * itemType каждого ингредиента (и база для улучшения), itemType и имя результата, требование
 * инструмента/станции («нужен молоток в руке (hammer_1 или hammer_2)», «нужна станция: костёр…»,
 * «голыми руками»). Никаких правил-подсказок в промпт не добавляется: модель сама догадывается.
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
    const lang = currentLocale();
    const who = game.playerDescriptions?.get(player.id)?.name ?? stFor(lang, 'Сосед');
    const fullInputs =
      recipe.method === 'upgrade' && recipe.baseItem
        ? [{ itemType: recipe.baseItem, count: 1 }, ...recipe.inputs]
        : recipe.inputs;
    const mats = describeExperimentItemsDetailed(fullInputs, lang);
    const output = `${recipe.output} (${itemDisplayName(recipe.output, lang)})`;
    const how = describeRecipeRequirement(recipe, lang);
    const desc = recipe.method === 'upgrade'
      ? stFor(lang, '🎉 {who} улучшил(а) {items} — получился {output}; {how}.', {
        who, items: mats, output, how,
      })
      : stFor(lang, '🎉 {who} сложил(а) {items} — получился {output}; {how}.', {
        who, items: mats, output, how,
      });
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
