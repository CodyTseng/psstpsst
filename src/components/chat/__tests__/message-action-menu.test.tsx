import type { ComponentProps, ReactNode } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Modal, StyleSheet } from 'react-native';

import { ActionMenuPanel } from '@/components/common/ActionMenuPanel';
import { BottomSheet } from '@/components/common/BottomSheet';
import { IconButton } from '@/components/common/IconButton';
import { ListGroup } from '@/components/common/ListGroup';
import { FloatingMaterial } from '@/components/common/FloatingMaterial';
import { InteractivePressable } from '@/components/common/InteractivePressable';
import { ListRow } from '@/components/common/ListRow';
import type { ReactionAggregate } from '@/lib/nostr/reactions';
import * as platform from '@/lib/platform';
import { darkPalette, lightPalette, ThemeColorsContext } from '@/theme';
import { MessageActionMenu } from '../MessageActionMenu';

jest.mock('@/components/common/BottomSheet', () => ({
  BottomSheet: ({
    visible,
    fixedSubheader,
    children,
  }: {
    visible: boolean;
    fixedSubheader?: ReactNode;
    children: ReactNode;
  }) =>
    visible ? (
      <>
        {fixedSubheader}
        {children}
      </>
    ) : null,
}));
jest.mock('@/components/emoji/CustomEmojiImage', () => ({ CustomEmojiImage: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('expo-router', () => ({
  useFocusEffect: jest.fn(),
  Color: { ios: { separator: 'separator' } },
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { resolvedLanguage: 'en' } }),
}));
const mockTheme = { accent: 'blue', preference: 'light' };
jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (selector: (state: typeof mockTheme) => unknown) => selector(mockTheme),
}));

const custom = { shortcode: 'cat', url: 'https://example.org/cat.png' };
function menuProps() {
  return {
    visible: true,
    quickEmojis: ['👍', custom],
    reactions: [
      { emoji: '👍', customEmoji: null, count: 1, selfReacted: false, selfReactionId: null },
      {
        emoji: ':cat:',
        customEmoji: custom,
        count: 2,
        selfReacted: true,
        selfReactionId: 'my-cat',
      },
    ] as ReactionAggregate[],
    onRetract: jest.fn(),
    onReact: jest.fn(),
    onMore: jest.fn(),
    onClose: jest.fn(),
    onClosed: jest.fn(),
    actions: [
      { key: 'reply', label: 'Reply', icon: null, onPress: jest.fn() },
      { key: 'delete', label: 'Delete', icon: null, destructive: true, onPress: jest.fn() },
    ],
  } satisfies ComponentProps<typeof MessageActionMenu>;
}

let renderer: ReactTestRenderer;
afterEach(() => {
  act(() => renderer?.unmount());
  jest.restoreAllMocks();
});

it.each(['light', 'dark'])(
  'opens a %s sheet without an anchor and keeps reactions above the actions',
  (preference) => {
    mockTheme.preference = preference;
    const props = menuProps();
    act(() => {
      renderer = create(<MessageActionMenu {...props} />);
    });
    const sheet = renderer.root.findByType(BottomSheet);
    expect(sheet.props.fixedSubheader).toBeTruthy();
    expect(sheet.findAllByType(FloatingMaterial)).toHaveLength(0);
    const groups = sheet.findAllByType(ListGroup);
    expect(groups.map((group) => StyleSheet.flatten(group.props.style).borderWidth)).toEqual([
      0, 0,
    ]);
    expect(
      groups.map((group) => group.findAllByType(ListRow).map((row) => row.props.title)),
    ).toEqual([['Reply'], ['Delete']]);
    expect(sheet.props.onClosed).toBe(props.onClosed);
    expect(renderer.root.findAllByType(ActionMenuPanel)).toHaveLength(0);
    const rows = sheet.findAllByType(ListRow);
    expect(rows.map((r) => r.props.title)).toEqual(['Reply', 'Delete']);
    expect(rows[1].props.titleTone).toBe('danger');
    for (const row of rows) {
      expect(row.findByType(InteractivePressable).props.accessibilityRole).toBe('button');
    }
    const rowStyle = StyleSheet.flatten(rows[0].findByType(InteractivePressable).props.style);
    expect(rowStyle.minHeight ?? rowStyle.height).toBe(48);
    const buttons = sheet.findAllByType(IconButton);
    expect(buttons.map((b) => b.props.accessibilityLabel)).toEqual([
      '👍',
      ':cat:',
      'chat.emoji.open',
    ]);
    expect(StyleSheet.flatten(buttons[1].props.style).backgroundColor).toBeUndefined();
    const selected = buttons[1].findByType(InteractivePressable);
    expect(selected.props.accessibilityState.selected).toBe(true);
    expect(buttons[0].findByType(InteractivePressable).props.accessibilityState.selected).toBe(
      false,
    );
    const dot = selected.findByProps({ testID: 'quick-reaction-selected' });
    expect(StyleSheet.flatten(dot.props.style).backgroundColor).toBe(
      (preference === 'dark' ? darkPalette : lightPalette).accent,
    );
    buttons[1].props.onPress();
    buttons[1].props.onPress();
    buttons[0].props.onPress();
    expect(props.onRetract).toHaveBeenCalledWith('my-cat');
    expect(props.onRetract).toHaveBeenCalledTimes(1);
    expect(props.onReact).not.toHaveBeenCalled();
    expect(props.onClosed).not.toHaveBeenCalled();
  },
);

it.each([lightPalette, darkPalette])(
  'uses the exact custom accent for the selected dot on $sheetBackground',
  (palette) => {
    const colors = { ...palette, accent: palette.sheetBackground };
    act(() => {
      renderer = create(
        <ThemeColorsContext.Provider value={colors}>
          <MessageActionMenu {...menuProps()} />
        </ThemeColorsContext.Provider>,
      );
    });
    const dot = renderer.root.findByProps({ testID: 'quick-reaction-selected' });
    expect(StyleSheet.flatten(dot.props.style).backgroundColor).toBe(colors.accent);
  },
);

it('toggles a Unicode reaction and adds it again after withdrawal', () => {
  const props = menuProps();
  const mine = { ...props.reactions[0], selfReacted: true, selfReactionId: 'my-like' };
  act(() => {
    renderer = create(<MessageActionMenu {...props} reactions={[mine]} />);
  });
  const like = () => renderer.root.findAllByType(IconButton)[0];
  like().props.onPress();
  expect(props.onRetract).toHaveBeenCalledWith('my-like');
  expect(props.onReact).not.toHaveBeenCalled();
  act(() => renderer.update(<MessageActionMenu {...props} visible={false} />));
  act(() => renderer.update(<MessageActionMenu {...props} />));
  like().props.onPress();
  expect(props.onReact).toHaveBeenCalledWith('👍');
  expect(props.onRetract).toHaveBeenCalledTimes(1);
});

it('keeps custom reactions with the same name and different URLs separate', () => {
  const props = menuProps();
  const other = { ...custom, url: 'https://example.org/other.png' };
  act(() => {
    renderer = create(<MessageActionMenu {...props} quickEmojis={[other]} />);
  });
  renderer.root.findAllByType(IconButton)[0].props.onPress();
  expect(props.onReact).toHaveBeenCalledWith(other);
  expect(props.onRetract).not.toHaveBeenCalled();
});

it('ignores Back and stale callbacks during the handoff to More and resets on reopen', () => {
  const props = menuProps();
  act(() => {
    renderer = create(<MessageActionMenu {...props} />);
  });
  const sheet = renderer.root.findByType(BottomSheet);
  const [reaction, , more] = sheet.findAllByType(IconButton).map((button) => button.props.onPress);
  const reply = sheet.findAllByType(ListRow)[0].props.onPress;
  more();
  act(() => renderer.update(<MessageActionMenu {...props} visible={false} />));
  sheet.props.onClose();
  reaction();
  reply();
  expect(props.onMore).toHaveBeenCalledWith();
  expect(props.onClose).not.toHaveBeenCalled();
  expect(props.onReact).not.toHaveBeenCalled();
  expect(props.onRetract).not.toHaveBeenCalled();
  expect(props.actions[0].onPress).not.toHaveBeenCalled();
  act(() => renderer.update(<MessageActionMenu {...props} />));
  sheet.findAllByType(ListRow)[0].props.onPress();
  sheet.props.onClose();
  expect(props.actions[0].onPress).toHaveBeenCalledTimes(1);
  expect(props.onClose).not.toHaveBeenCalled();
});

it('accepts a single dismissal and hides empty groups', () => {
  const props = menuProps();
  act(() => {
    renderer = create(<MessageActionMenu {...props} actions={props.actions.slice(0, 1)} />);
  });
  const sheet = renderer.root.findByType(BottomSheet);
  expect(sheet.findAllByType(ListGroup)).toHaveLength(1);
  sheet.props.onClose();
  sheet.props.onClose();
  sheet.findAllByType(IconButton)[0].props.onPress();
  expect(props.onClose).toHaveBeenCalledTimes(1);
  expect(props.onReact).not.toHaveBeenCalled();
});

it('omits the entire reaction header for unavailable reactions', () => {
  act(() => {
    renderer = create(<MessageActionMenu {...menuProps()} hideReactions />);
  });
  expect(renderer.root.findByType(BottomSheet).props.fixedSubheader).toBeUndefined();
  expect(renderer.root.findAllByType(IconButton)).toHaveLength(0);
  expect(renderer.root.findAllByType(ListRow)).toHaveLength(2);
});

it('keeps the Electron pointer menu and completes dismissal once after unmount', () => {
  jest.replaceProperty(platform, 'IS_ELECTRON', true);
  const { addEventListener, removeEventListener } = window;
  window.addEventListener = jest.fn();
  window.removeEventListener = jest.fn();
  try {
    const props = {
      ...menuProps(),
      rect: { x: 40, y: 160, width: 80, height: 50, pointer: { x: 70, y: 180 } },
    };
    act(() => {
      renderer = create(<MessageActionMenu {...props} />);
    });
    expect(renderer.root.findAllByType(BottomSheet)).toHaveLength(0);
    expect(renderer.root.findByType(ActionMenuPanel).props.density).toBe('pointer');
    const buttons = renderer.root.findAllByType(IconButton);
    expect(buttons[0].findByType(InteractivePressable).props['aria-pressed']).toBe(false);
    expect(buttons[1].findByType(InteractivePressable).props['aria-pressed']).toBe(true);
    expect(buttons[2].findByType(InteractivePressable).props['aria-pressed']).toBeUndefined();
    renderer.root.findByType(Modal).props.onRequestClose();
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(props.onClosed).not.toHaveBeenCalled();
    act(() => renderer.update(<MessageActionMenu {...props} visible={false} />));
    act(() => renderer.update(<MessageActionMenu {...props} visible={false} />));
    expect(renderer.root.findAllByType(Modal)).toHaveLength(0);
    expect(props.onClosed).toHaveBeenCalledTimes(1);
    expect(window.removeEventListener).toHaveBeenCalledWith(
      'pointermove',
      expect.any(Function),
      true,
    );
  } finally {
    act(() => renderer?.unmount());
    Object.assign(window, { addEventListener, removeEventListener });
  }
});
