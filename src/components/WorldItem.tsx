import { Container, Text } from '@pixi/react';
import { getItemType } from '../../convex/aiTown/itemTypes';

export const WorldItem = ({
  item,
  tileDim,
}: {
  item: { id: string; type: string; position: { x: number; y: number } };
  tileDim: number;
}) => {
  const itemType = getItemType(item.type);
  const emoji = itemType?.emoji ?? '?';
  const x = item.position.x * tileDim + tileDim / 2;
  const y = item.position.y * tileDim + tileDim / 2;

  return (
    <Container x={x} y={y} anchor={{ x: 0.5, y: 0.5 }}>
      <Text text={emoji} anchor={{ x: 0.5, y: 0.5 }} />
    </Container>
  );
};
