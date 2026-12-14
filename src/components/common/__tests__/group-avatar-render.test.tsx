import React from 'react';
import { View } from 'react-native';
import renderer, { act } from 'react-test-renderer';

import type { GroupAvatarMember } from '@/hooks/group-presentation-model';

import { Avatar } from '../Avatar';
import { GroupAvatar } from '../GroupAvatar';

jest.mock('../Avatar', () => ({ Avatar: () => null }));

const members: GroupAvatarMember[] = Array.from({ length: 10 }, (_, index) => ({
  pubkey: String(index).padStart(64, '0'),
  name: `Member ${index}`,
}));

describe('GroupAvatar', () => {
  it('renders an overlapping cluster for five through nine members', () => {
    for (let count = 5; count <= 9; count += 1) {
      let tree!: renderer.ReactTestRenderer;
      act(() => {
        tree = renderer.create(<GroupAvatar members={members.slice(0, count)} size={45} />);
      });

      const avatars = tree.root.findAllByType(Avatar);
      expect(avatars).toHaveLength(count);
      expect(avatars.every((avatar) => avatar.props.size > 15)).toBe(true);

      const cells = tree.root.findAll((node) => node.props.style?.position === 'absolute');
      for (const cell of cells) {
        const { start, top } = cell.props.style;
        expect(start).toBeGreaterThan(0);
        expect(top).toBeGreaterThan(0);
        expect(start + avatars[0].props.size).toBeLessThan(45);
        expect(top + avatars[0].props.size).toBeLessThan(45);
      }
      expect(
        cells.some((cell, index) =>
          cells.slice(index + 1).some((other) => {
            const a = cell.props.style;
            const b = other.props.style;
            const avatarSize = avatars[0].props.size;
            return (
              a.start < b.start + avatarSize &&
              a.start + avatarSize > b.start &&
              a.top < b.top + avatarSize &&
              a.top + avatarSize > b.top
            );
          }),
        ),
      ).toBe(true);
      if (count === 6) {
        expect(cells[0].props.style.start + avatars[0].props.size / 2).toBe(22.5);
      }

      act(() => tree.unmount());
    }
  });

  it.each([2, 3, 4, 5, 6, 7, 8, 9])(
    'centers the %i-member cluster inside its header capsule',
    (count) => {
      const size = 32;
      let tree!: renderer.ReactTestRenderer;
      act(() => {
        tree = renderer.create(<GroupAvatar members={members.slice(0, count)} size={size} />);
      });
      const avatars = tree.root.findAllByType(Avatar);
      const cellSize = avatars[0].props.size;
      const cells = tree.root
        .findAllByType(View)
        .filter((node) => node.props.style?.position === 'absolute');
      const centerY =
        cells.reduce((total, node) => total + node.props.style.top + cellSize / 2, 0) / count;
      expect(centerY).toBeCloseTo(size / 2);
      const starts = cells.map((node) => node.props.style.start);
      expect(Math.min(...starts) + Math.max(...starts) + cellSize).toBeCloseTo(size);
      if (count === 9) {
        for (const rowTop of new Set(cells.map((node) => node.props.style.top))) {
          const rowStarts = cells
            .filter((node) => node.props.style.top === rowTop)
            .map((node) => node.props.style.start);
          expect(Math.min(...rowStarts) + Math.max(...rowStarts) + cellSize).toBeCloseTo(size);
        }
      }
      for (const node of cells) {
        const { start, top } = node.props.style;
        expect(top).toBeGreaterThanOrEqual(0);
        expect(top + cellSize).toBeLessThanOrEqual(size);
        const radius =
          Math.hypot(start + cellSize / 2 - size / 2, top + cellSize / 2 - size / 2) + cellSize / 2;
        expect(radius).toBeLessThan(22);
      }
      act(() => tree.unmount());
    },
  );

  it('caps large groups at nine rendered avatars', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<GroupAvatar members={members} size={45} />);
    });

    expect(tree.root.findAllByType(Avatar)).toHaveLength(9);
  });

  it.each([3, 5, 6])('centers the visible bounds of a %i-member desktop row avatar', (count) => {
    const size = 36;
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <GroupAvatar members={members.slice(0, count)} size={size} centerBounds />,
      );
    });
    const cells = tree.root
      .findAllByType(View)
      .filter((node) => node.props.style?.position === 'absolute');
    const cellSize = tree.root.findAllByType(Avatar)[0].props.size;
    const tops = cells.map((node) => node.props.style.top);
    expect(Math.min(...tops)).toBeCloseTo(size - Math.max(...tops) - cellSize);
    act(() => tree.unmount());
  });
});
