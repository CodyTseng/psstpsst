import { BlurTargetView, BlurView } from 'expo-blur';
import { FlatList, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import ImportNostrContacts from '@/app/(app)/import-nostr-contacts';
import { AppButton } from '@/components/common/AppButton';
import { AppScreenHorizontalSafeArea } from '@/components/common/AppScreen';
import { ChromeBackdrop } from '@/components/common/ChromeBackdrop';
import { InteractivePressable } from '@/components/common/InteractivePressable';
import { SelectionDot } from '@/components/common/SelectionDot';
import { spacing, uiDensity } from '@/theme';

let mockPreference: 'light' | 'dark' = 'light';
let mockBottom = 0;

jest.mock('expo-router', () => ({ router: {} }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
  useSafeAreaInsets: () => ({ bottom: mockBottom }),
}));
jest.mock('expo-blur', () => ({
  BlurTargetView: ({ children }: { children: React.ReactNode }) => children,
  BlurView: () => null,
}));
jest.mock('@/components/common/ChromeBlurTarget', () => ({
  ...jest.requireActual('@/components/common/ChromeBlurTarget'),
  supportsChromeBlurTarget: true,
}));
jest.mock('@/components/common/ChromeEdgeBlur', () =>
  jest.requireActual('@/components/common/ChromeEdgeBlur.android'),
);
jest.mock('@/components/common/ScreenHeader', () => ({
  ScreenHeader: () => null,
  useScreenHeaderClearance: () => 64,
}));
jest.mock('@/components/common/AppButton', () => ({ AppButton: () => null }));
jest.mock('@/components/common/Avatar', () => ({ Avatar: () => null }));
jest.mock('@/components/common/AppText', () => ({ AppText: () => null }));
jest.mock(
  '@solar-icons/react-native/category/users/Linear/UsersGroupTwoRounded',
  () => ({ UsersGroupTwoRounded: () => null }),
  { virtual: true },
);
jest.mock('@/hooks/use-profile', () => ({ useProfilesMap: () => ({}) }));
jest.mock('@/i18n/direction', () => ({ useIsRTL: () => false }));
jest.mock('@/lib/nostr/keys', () => ({}));
jest.mock('@/services/contact/contact.service', () => ({
  fetchNostrFollowContactCandidates: async () => [
    { pubkey: 'alice', petname: 'Alice', alreadyContact: false },
  ],
}));
jest.mock('@/stores/toast.store', () => ({}));
jest.mock('@/stores/active-account.store', () => ({ useActiveAccount: () => 'account' }));
jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (selector: (state: { accent: string; preference: string }) => unknown) =>
    selector({ accent: 'blue', preference: mockPreference }),
}));

it.each([
  { preference: 'light', bottom: 34, gap: 34, edges: ['left', 'right'] },
  { preference: 'dark', bottom: 0, gap: spacing.lg, edges: ['right'] },
  { preference: 'dark', bottom: 8, gap: spacing.lg, edges: ['left'] },
] as const)(
  'blurs behind the import action in $preference with bottom inset $bottom',
  async ({ preference, bottom, gap, edges }) => {
    mockBottom = bottom;
    mockPreference = preference;
    jest.useFakeTimers();
    let renderer!: ReactTestRenderer;
    try {
      act(() => {
        renderer = create(
          <AppScreenHorizontalSafeArea edges={edges}>
            <ImportNostrContacts />
          </AppScreenHorizontalSafeArea>,
        );
      });
      const root = renderer.root;
      expect(root.findAllByType(AppButton)).toHaveLength(0);
      await act(async () => {
        jest.advanceTimersByTime(0);
      });

      const list = root.findByType(BlurTargetView).findByType(FlatList);
      const backdrop = root.findByType(ChromeBackdrop);
      const button = root.findByType(AppButton);
      const [screen, footer] = root.findAllByType(SafeAreaView);
      expect(screen.props.edges).toEqual(edges);
      expect(footer?.props.edges).toEqual(edges);
      expect(footer.findByType(AppButton)).toBe(button);
      expect(root.findByType(BlurTargetView).findAllByType(AppButton)).toHaveLength(0);
      const blur = backdrop.findByType(BlurView);
      expect(blur.props.blurTarget).toBeDefined();
      expect(blur.props.tint).toBe(preference === 'dark' ? 'systemChromeMaterialDark' : 'default');
      expect(StyleSheet.flatten(footer.props.style)).toMatchObject({
        position: 'absolute',
        bottom: 0,
        paddingBottom: gap,
        paddingHorizontal: spacing.lg,
      });
      const height = uiDensity.button.md.height + spacing.lg + gap;
      expect(backdrop.props).toMatchObject({
        scrollbarOcclusion: 'bottom',
        floatingFadeHeight: height,
      });
      expect(list.props.contentContainerStyle.paddingBottom).toBe(height);
      expect(button.props).toMatchObject({ variant: 'primary', tintedGlass: true, disabled: true });
      expect(list.findByType(SelectionDot).props.selected).toBe(false);
      act(() => {
        list.findByType(InteractivePressable).props.onPress();
      });
      expect(list.findByType(SelectionDot).props.selected).toBe(true);
      expect(button.props).toMatchObject({
        variant: 'primary',
        tintedGlass: true,
        disabled: false,
      });
      act(() => {
        button.props.onLayout({
          nativeEvent: { layout: { height: uiDensity.button.md.height + 20 } },
        });
      });
      expect(backdrop.props.floatingFadeHeight).toBe(height + 20);
      expect(list.props.contentContainerStyle.paddingBottom).toBe(height + 20);
    } finally {
      act(() => renderer?.unmount());
      jest.useRealTimers();
    }
  },
);
