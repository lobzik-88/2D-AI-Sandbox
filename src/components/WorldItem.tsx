import { Container, Text } from '@pixi/react';
import { getItemType } from '../../convex/aiTown/itemTypes';

export const WorldItem = ({
  item,
  tileDim,
  onClick,
}: {
  item: { id: string; type: string; position: { x: number; y: number } };
  tileDim: number;
  onClick?: (item: { id: string; type: string; position: { x: number; y: number } }) => void;
}) => {
  const itemType = getItemType(item.type);
  const emoji = itemType?.emoji ?? '?';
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
      <Text text={emoji} anchor={{ x: 0.5, y: 0.5 }} />
    </Container>
  );
};
