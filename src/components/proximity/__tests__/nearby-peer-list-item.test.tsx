import { StyleSheet, View } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { AppText } from '@/components/common/AppText';
import { Avatar } from '@/components/common/Avatar';
import { IconButton } from '@/components/common/IconButton';
import { InteractivePressable } from '@/components/common/InteractivePressable';
import { InteractionOverlay } from '@/components/common/InteractionOverlay';
import { darkPalette, lightPalette, uiDensity } from '@/theme';

import { NearbyPeerListItem } from '../NearbyPeerListItem';

let mockPreference = 'light';
jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (select: (state: object) => unknown) => select({ preference: mockPreference }),
}));
jest.mock('@/components/common/Avatar', () => ({ Avatar: () => null }));
jest.mock('@/components/common/AppText', () => ({ AppText: () => null }));
jest.mock('@/components/common/IconButton', () => ({ IconButton: () => null }));

it.each(['light', 'dark'])(
  'uses a divider-free inbox row with separate actions in %s mode',
  (mode) => {
    mockPreference = mode;
    const palette = mode === 'light' ? lightPalette : darkPalette;
    const openChat = jest.fn();
    const openDetails = jest.fn();
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(
        <NearbyPeerListItem
          pubkey="peer"
          displayName="Alex"
          secondaryText="Ready"
          value="Connected"
          valueTone="success"
          infoIcon={<View />}
          infoAccessibilityLabel="Details"
          onInfoPress={openDetails}
          onPress={openChat}
        />,
      );
    });
    const root = renderer.root;
    const views = root.findAllByType(View).map((view) => StyleSheet.flatten(view.props.style));
    expect(views[0]).toMatchObject({
      height: uiDensity.conversationRowHeight,
      backgroundColor: palette.background,
    });
    expect(views.some((style) => style?.height === StyleSheet.hairlineWidth)).toBe(false);
    const pressable = root.findByType(InteractivePressable);
    expect(root.findByType(Avatar).props.size).toBe(uiDensity.conversationRowAvatarSize);
    expect(pressable.props.style).toMatchObject({
      paddingStart: uiDensity.conversationRowHorizontalPadding,
      gap: uiDensity.conversationRowIconGap,
    });
    const [name, description, status] = root.findAllByType(AppText);
    expect(name.props).toMatchObject({ variant: 'body', weight: 'semibold', numberOfLines: 1 });
    expect(description.props).toMatchObject({ variant: 'body', tone: 'muted', numberOfLines: 1 });
    expect(status.props).toMatchObject({ variant: 'caption', tone: 'success' });

    act(() => {
      pressable.props.onHoverIn();
    });
    expect(root.findAllByType(InteractionOverlay)).toHaveLength(1);
    act(() => {
      pressable.props.onHoverOut();
    });
    expect(root.findAllByType(InteractionOverlay)).toHaveLength(0);

    root.findByType(IconButton).props.onPress();
    expect(openDetails).toHaveBeenCalledTimes(1);
    expect(openChat).not.toHaveBeenCalled();
    pressable.props.onPress();
    expect(openChat).toHaveBeenCalledTimes(1);
    act(() => renderer.unmount());
  },
);
