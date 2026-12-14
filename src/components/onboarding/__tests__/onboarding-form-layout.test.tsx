import { View } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { AppFormScrollView } from '@/components/common/AppFormScrollView';
import { AppScreen } from '@/components/common/AppScreen';
import { ScreenHeader } from '@/components/common/ScreenHeader';
import { isWideLayoutSize } from '@/lib/layout/wide-layout';
import { desktopChrome, spacing } from '@/theme';
import { OnboardingFormLayout } from '../OnboardingFormLayout';

jest.mock('@/components/common/AppScreen', () => ({ AppScreen: 'AppScreen' }));
jest.mock('@/components/common/AppFormScrollView', () => ({
  AppFormScrollView: 'AppFormScrollView',
}));
jest.mock('@/components/common/ScreenHeader', () => ({
  ScreenHeader: 'ScreenHeader',
  useScreenHeaderClearance: () => 74,
}));
jest.mock('@/lib/layout/wide-layout', () => ({ isWideLayoutSize: jest.fn() }));
jest.mock('@/lib/platform', () => ({ IS_ELECTRON: true }));
jest.mock('@/theme', () => ({
  contentWidth: { focused: 480 },
  desktopChrome: { titlebarHeight: 28 },
  spacing: { sm: 8, lg: 16, xl: 24 },
}));

it.each([false, true])('keeps form clearance inside the scrolling content (wide: %s)', (wide) => {
  jest.mocked(isWideLayoutSize).mockReturnValue(wide);
  const offset = wide ? desktopChrome.titlebarHeight : 0;
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      <OnboardingFormLayout title="Sign in" contentContainerStyle={{ alignItems: 'center' }}>
        <View testID="field" />
      </OnboardingFormLayout>,
    );
  });
  try {
    const screen = renderer.root.findByType(AppScreen);
    expect(screen.props.floatingHeader).toMatchObject({
      type: ScreenHeader,
      props: { title: 'Sign in', topOffset: offset },
    });
    const form = screen.findByType(AppFormScrollView);
    expect(form.props.contentContainerStyle).toMatchObject({
      paddingTop: 74 + offset + spacing.sm,
      alignItems: 'center',
    });
    expect(form.findByProps({ testID: 'field' })).toBeTruthy();
  } finally {
    act(() => renderer.unmount());
  }
});
