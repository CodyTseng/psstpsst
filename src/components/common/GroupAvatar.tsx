import { View } from 'react-native';

import { MAX_GROUP_AVATAR_MEMBERS, type GroupAvatarMember } from '@/hooks/group-presentation-model';

import { Avatar } from './Avatar';

type Props = {
  members: readonly GroupAvatarMember[];
  size: number;
  /** Align the cluster's visible bounds with adjacent single avatars. */
  centerBounds?: boolean;
};

const COMPACT_CLUSTER_INSET_RATIO = 0.03;

export function GroupAvatar({ members, size, centerBounds = false }: Props) {
  const shown = members.slice(0, MAX_GROUP_AVATAR_MEMBERS);
  if (shown.length <= 1) {
    const member = shown[0];
    return (
      <Avatar
        pubkey={member?.pubkey ?? '0'.repeat(64)}
        picture={member?.picture}
        name={member?.name}
        size={size}
      />
    );
  }
  const compact = shown.length > 4;
  const cell = compact ? compactClusterCellSize(shown.length, size) : Math.ceil(size * 0.58);
  const positions = compact
    ? compactClusterPositions(shown.length, size, cell)
    : shown.length === 2
      ? [
          { start: 0, top: 0 },
          { start: size - cell, top: size - cell },
        ]
      : shown.length === 3
        ? triangleClusterPositions(size, cell)
        : [
            { start: 0, top: 0 },
            { start: size - cell, top: 0 },
            { start: 0, top: size - cell },
            { start: size - cell, top: size - cell },
          ];
  const verticalOffset = centerBounds
    ? (size - positions[0].top - positions[positions.length - 1].top - cell) / 2
    : 0;
  return (
    <View
      style={{
        width: size,
        height: size,
      }}
    >
      {shown.map((member, index) => (
        <View
          key={member.pubkey}
          style={{
            position: 'absolute',
            start: positions[index].start,
            top: positions[index].top + verticalOffset,
          }}
        >
          <Avatar pubkey={member.pubkey} picture={member.picture} name={member.name} size={cell} />
        </View>
      ))}
    </View>
  );
}

function triangleClusterPositions(size: number, cell: number) {
  const [top, bottom] = clusterRowTops([1, 2], size, cell, 0, size - cell);
  return [
    { start: (size - cell) / 2, top },
    { start: 0, top: bottom },
    { start: size - cell, top: bottom },
  ];
}

function clusterRowTops(
  rows: readonly number[],
  size: number,
  cell: number,
  inset: number,
  preferredStep: number,
) {
  // Center the faces as a group. Rows with more faces carry more visual weight.
  const count = rows.reduce((sum, rowCount) => sum + rowCount, 0);
  const centerRow = rows.reduce((sum, rowCount, row) => sum + rowCount * row, 0) / count;
  const maxDistance = Math.max(centerRow, rows.length - 1 - centerRow);
  const step = Math.min(preferredStep, (size - cell - inset * 2) / (2 * maxDistance));
  return rows.map((_, row) => (size - cell) / 2 + (row - centerRow) * step);
}

function compactClusterCellSize(count: number, size: number) {
  const clusterSize = size * (1 - COMPACT_CLUSTER_INSET_RATIO * 2);
  return clusterSize * (count === 5 ? 0.44 : 0.4);
}

function compactClusterPositions(count: number, size: number, cell: number) {
  const rows =
    count === 5
      ? [2, 3]
      : count === 6
        ? [1, 2, 3]
        : count === 7
          ? [2, 3, 2]
          : count === 8
            ? [3, 2, 3]
            : [3, 3, 3];
  const clusterSize = size * (1 - COMPACT_CLUSTER_INSET_RATIO * 2);
  const columnStep = ((clusterSize - cell) / 2) * 0.92;
  const rowTops = clusterRowTops(rows, size, cell, size * COMPACT_CLUSTER_INSET_RATIO, cell * 0.75);
  return rows.flatMap((rowCount, row) => {
    const rowWidth = cell + (rowCount - 1) * columnStep;
    const rowStart = (size - rowWidth) / 2;
    const top = rowTops[row];
    return Array.from({ length: rowCount }, (_, column) => ({
      start: rowStart + column * columnStep,
      top,
    }));
  });
}
