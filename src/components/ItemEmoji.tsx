import { emojiAssetUrl } from '../emojiAssets.ts';

/** Local Twemoji PNG for an emoji string; falls back to the text emoji if no asset exists. */
export function EmojiIcon({ emoji, className }: { emoji?: string; className?: string }) {
  const url = emojiAssetUrl(emoji);
  if (!url) return <>{emoji ?? ''}</>;
  return (
    <img
      src={url}
      alt=""
      draggable={false}
      className={className ?? 'inline-block h-[1.25em] w-[1.25em] align-[-0.25em] object-contain'}
    />
  );
}
