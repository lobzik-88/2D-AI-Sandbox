// Twemoji 72x72 PNGs (graphics CC-BY 4.0, see NOTICE.md) — fixed icons for Win7 / no emoji font.
export const EMOJI_ASSETS: Record<string, string> = {
  '🧢': '/ai-town/assets/emoji/1f9e2.png',
  '👕': '/ai-town/assets/emoji/1f455.png',
  '🩴': '/ai-town/assets/emoji/1fa74.png',
  '🤚': '/ai-town/assets/emoji/1f91a.png',
  '✋': '/ai-town/assets/emoji/270b.png',
  '🧤': '/ai-town/assets/emoji/1f9e4.png',
  '🍞': '/ai-town/assets/emoji/1f35e.png',
  '🍎': '/ai-town/assets/emoji/1f34e.png',
  '🥧': '/ai-town/assets/emoji/1f967.png',
  '🐟': '/ai-town/assets/emoji/1f41f.png',
  '🌾': '/ai-town/assets/emoji/1f33e.png',
  '🌱': '/ai-town/assets/emoji/1f331.png',
  '🌿': '/ai-town/assets/emoji/1f33f.png',
  '🥣': '/ai-town/assets/emoji/1f963.png',
  '💧': '/ai-town/assets/emoji/1f4a7.png',
  '🗡️': '/ai-town/assets/emoji/1f5e1.png',
  '🌸': '/ai-town/assets/emoji/1f338.png',
  '📖': '/ai-town/assets/emoji/1f4d6.png',
  '🧭': '/ai-town/assets/emoji/1f9ed.png',
  '💎': '/ai-town/assets/emoji/1f48e.png',
  '🪢': '/ai-town/assets/emoji/1faa2.png',
  '🪙': '/ai-town/assets/emoji/1fa99.png',
  '🔨': '/ai-town/assets/emoji/1f528.png',
  '🪨': '/ai-town/assets/emoji/1faa8.png',
  '🎣': '/ai-town/assets/emoji/1f3a3.png',
  '⛏️': '/ai-town/assets/emoji/26cf.png',
  '🔪': '/ai-town/assets/emoji/1f52a.png',
  '🛠️': '/ai-town/assets/emoji/1f6e0.png',
  '🌳': '/ai-town/assets/emoji/1f333.png',
};

export function emojiAssetUrl(emoji?: string): string | undefined {
  return emoji ? EMOJI_ASSETS[emoji] : undefined;
}
