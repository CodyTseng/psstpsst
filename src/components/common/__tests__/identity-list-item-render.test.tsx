import { VerifiedCheck as SolidBadgeCheck } from '@solar-icons/react-native/category/money/Bold/VerifiedCheck';
import { Notebook } from '@solar-icons/react-native/category/notes/Linear/Notebook';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { StyleSheet, View } from 'react-native';

import { darkPalette, spacing, uiDensity } from '@/theme';

import { IdentityListItem } from '../IdentityListItem';
import { InteractivePressable } from '../InteractivePressable';
import { NoteToSelfAvatar } from '../NoteToSelfAvatar';
import { SelfBadge } from '../SelfBadge';

jest.mock(
  '@solar-icons/react-native/category/notes/Linear/Notebook',
  () => ({ Notebook: () => null }),
  { virtual: true },
);
jest.mock(
  '@solar-icons/react-native/category/money/Bold/VerifiedCheck',
  () => ({ VerifiedCheck: () => null }),
  { virtual: true },
);
jest.mock(
  '@solar-icons/react-native/category/money/Linear/VerifiedCheck',
  () => ({ VerifiedCheck: () => null }),
  { virtual: true },
);

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: {
    View: jest.requireActual<typeof import('react-native')>('react-native').View,
  },
  useAnimatedStyle: (resolve: () => object) => resolve(),
}));

jest.mock('@/i18n/direction', () => ({
  ...jest.requireActual('@/i18n/direction'),
  useIsRTL: () => false,
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { resolvedLanguage: 'en', language: 'en' },
  }),
}));

jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (selector: (state: { accent: 'blue'; preference: 'dark' }) => unknown) =>
    selector({ accent: 'blue', preference: 'dark' }),
}));

jest.mock('@/lib/platform', () => ({
  ...jest.requireActual('@/lib/platform'),
  IS_ELECTRON: true,
}));

describe('IdentityListItem layout', () => {
  let renderer: ReactTestRenderer | undefined;

  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = undefined;
  });

  it('uses the shared contact row and leading-visual geometry', () => {
    act(() => {
      renderer = create(
        <IdentityListItem
          leading={
            <View
              testID="leading"
              style={{
                width: uiDensity.contactAvatarSize,
                height: uiDensity.contactAvatarSize,
              }}
            />
          }
          title="Group chats"
          onPress={jest.fn()}
        />,
      );
    });

    const row = renderer!.root.findByType(InteractivePressable);
    const rowStyle = StyleSheet.flatten(row.props.style({ pressed: false }));
    const leading = renderer!.root.findByProps({ testID: 'leading' });
    const content = leading.parent;

    expect(rowStyle).toMatchObject({
      height: uiDensity.contactRowHeight,
      paddingStart: spacing.lg,
      paddingEnd: spacing.lg,
    });
    expect(leading.props.style).toMatchObject({
      width: uiDensity.contactAvatarSize,
      height: uiDensity.contactAvatarSize,
    });
    expect(StyleSheet.flatten(content?.props.style)).toMatchObject({
      flexDirection: 'row',
      gap: spacing.md,
    });
  });

  it('draws the Solar Bold verification badge over the accent foreground backing', () => {
    act(() => {
      renderer = create(
        <IdentityListItem
          leading={<NoteToSelfAvatar size={36} />}
          title="Note to Self"
          titleSuffix={<SelfBadge iconOnly />}
          onPress={jest.fn()}
        />,
      );
    });

    const notebook = renderer!.root.findByType(Notebook);
    expect(notebook.props).toMatchObject({ color: darkPalette.accentForeground, size: 21 });
    const avatar = StyleSheet.flatten(notebook.parent?.props.style);
    expect(avatar).toMatchObject({
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: darkPalette.accent,
    });
    expect(avatar).not.toHaveProperty('borderWidth');
    const badge = renderer!.root.findByType(SolidBadgeCheck);
    expect(badge.props).toMatchObject({ size: 16, color: darkPalette.accent });
    expect(StyleSheet.flatten(badge.props.style)).toMatchObject({ position: 'absolute' });
    const backing = badge.parent!.findByType(View);
    expect(StyleSheet.flatten(backing.props.style)).toMatchObject({
      width: 8,
      height: 8,
      backgroundColor: darkPalette.accentForeground,
    });
    const titleRow = renderer!.root.findByType(SelfBadge).parent;
    expect(StyleSheet.flatten(titleRow?.props.style)).toMatchObject({ gap: spacing.xs });
  });

  it('keeps a trailing action outside the shrinking identity column', () => {
    act(() => {
      renderer = create(
        <IdentityListItem
          leading={<View />}
          title="Alice"
          trailing={<View testID="trailing" />}
          onPress={jest.fn()}
        />,
      );
    });

    const trailing = renderer!.root.findByProps({ testID: 'trailing' });
    expect(StyleSheet.flatten(trailing.parent?.props.style)).toMatchObject({ flexShrink: 0 });
  });
});
