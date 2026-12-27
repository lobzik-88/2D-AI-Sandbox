import { useQuery } from 'convex/react';
import { api } from '../convex/_generated/api';
import { LEGACY_LOCALE, type Locale } from '../convex/i18n';

/**
 * The language of the current world.
 *
 * Worlds store their own locale (`world.locale`); worlds created before the
 * field existed are treated as Russian (`LEGACY_LOCALE`). The value is
 * reactive, so every open tab switches together when the world language is
 * changed.
 */
export function useLocale(): Locale {
  const worldId = useQuery(api.world.defaultWorldStatus)?.worldId;
  const worldState = useQuery(api.world.worldState, worldId ? { worldId } : 'skip');
  const locale = (worldState?.world as { locale?: string } | undefined)?.locale;
  return locale === 'en' || locale === 'ru' ? locale : LEGACY_LOCALE;
}
