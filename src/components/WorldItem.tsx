import { Container, Sprite, Text } from '@pixi/react';
import { TextStyle } from 'pixi.js';
import { getItemType } from '../../convex/aiTown/itemTypes';
import { emojiAssetUrl } from '../emojiAssets.ts';

const badgeStyle = new TextStyle({ fontSize: 24, fill: 0xffffff });

export const WorldItem = ({
  item,
  tileDim,
  onClick,
}: {
  item: { id: string; type: string; position: { x: number; y: number }; count?: number };
  tileDim: number;
  onClick?: (item: { id: string; type: string; position: { x: number; y: number } }) => void;
}) => {
  const itemType = getItemType(item.type);
  const emoji = itemType?.emoji ?? '?';
  const iconUrl = emojiAssetUrl(emoji);
  const count = item.count ?? 1;
  const showBadge = count > 1;
  const x = item.position.x * tileDim + tileDim / 2;
  const y = item.position.y * tileDim + tileDim / 2;

  return (
    <Container
      x={x}
      y={y}
      anchor={{ x: 0.5, y: 0.5 }}
      interactive={true}
      cursor="pointer"
      pointerdown={(e: any) => {
        e.stopPropagation();
        onClick?.({ id: item.id, type: item.type, position: { x: item.position.x, y: item.position.y } });
      }}
    >
      {iconUrl ? (
        <Sprite image={iconUrl} anchor={{ x: 0.5, y: 0.5 }} width={26} height={26} />
      ) : (
        <Text text={emoji} anchor={{ x: 0.5, y: 0.5 }} />
      )}
      {showBadge && (
        <Text
          text={`${count}`}
          style={badgeStyle}
          anchor={{ x: 0.5, y: 0.5 }}
          x={tileDim * 0.15}
          y={tileDim * 0.15}
        />
      )}
    </Container>
  );
};
