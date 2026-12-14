import { StyleSheet, View } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { EffectiveColorSchemeContext } from '@/theme/effective-color-scheme';

jest.mock('expo-router', () => ({ Color: { ios: { separator: 'native-separator' } } }));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { resolvedLanguage: 'en' } }),
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('@/components/emoji/CustomEmojiImage', () => ({ CustomEmojiImage: () => null }));
jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (selector: (state: { accent: string; preference: string }) => unknown) =>
    selector({ accent: 'blue', preference: 'system' }),
}));

// The icon package only exports ESM paths, which Jest cannot resolve here.
for (const [category, icon] of [
  ['messages', 'Plain'],
  ['food', 'CupHot'],
  ['ui', 'Flag'],
  ['ui', 'Box'],
  ['ui', 'CupFirst'],
  ['users', 'UserHandUp'],
  ['like', 'Heart'],
  ['nature', 'Leaf'],
  ['devices', 'Lightbulb'],
  ['faces', 'SmileCircle'],
]) {
  jest.doMock(
    `@solar-icons/react-native/category/${category}/Linear/${icon}`,
    () => ({ [icon]: () => null }),
    { virtual: true },
  );
}
const { EmojiPickerTabs } =
  jest.requireActual<typeof import('../emoji-picker-tabs')>('../emoji-picker-tabs');

it.each([
  ['light', 'native-separator'],
  ['dark', 'rgba(84, 84, 88, 0.60)'],
] as const)('uses the iOS menu separator below the %s emoji tabs', (scheme, color) => {
  let renderer: ReactTestRenderer;
  act(() => {
    renderer = create(
      <EffectiveColorSchemeContext.Provider value={scheme}>
        <EmojiPickerTabs
          activePack={null}
          customPacks={[]}
          standaloneCustomEmojis={[]}
          onSelectPack={jest.fn()}
          unicodeGroups={[{ slug: 'smileys_emotion' }]}
        />
      </EffectiveColorSchemeContext.Provider>,
    );
  });
  try {
    const line = renderer!.root
      .findAllByType(View)
      .map((view) => StyleSheet.flatten(view.props.style))
      .find((style) => style?.height === StyleSheet.hairlineWidth);
    expect(line?.backgroundColor).toBe(color);
  } finally {
    act(() => renderer.unmount());
  }
});
