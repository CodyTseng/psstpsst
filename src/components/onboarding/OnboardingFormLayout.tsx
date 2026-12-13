import type { ReactNode } from 'react';
import { useWindowDimensions, type ViewStyle } from 'react-native';

import { AppContentColumn } from '@/components/common/AppContentColumn';
import { AppFormScrollView } from '@/components/common/AppFormScrollView';
import { AppScreen } from '@/components/common/AppScreen';
import { ScreenHeader, useScreenHeaderClearance } from '@/components/common/ScreenHeader';
import { isWideLayoutSize } from '@/lib/layout/wide-layout';
import { IS_ELECTRON } from '@/lib/platform';
import { desktopChrome, spacing } from '@/theme';

type Props = {
  children: ReactNode;
  title: string;
  contentContainerStyle?: ViewStyle;
};

/** Keeps pushed onboarding forms visually connected to the wide welcome screen. */
export function OnboardingFormLayout({ children, title, contentContainerStyle }: Props) {
  const { width, height } = useWindowDimensions();
  const wide = isWideLayoutSize(width, height);
  const titleClearance = useScreenHeaderClearance();
  const titlebarClearance = wide && IS_ELECTRON ? desktopChrome.titlebarHeight : 0;

  return (
    <AppScreen
      edges={['bottom']}
      floatingHeader={<ScreenHeader title={title} topOffset={titlebarClearance} />}
    >
      <AppContentColumn>
        <AppFormScrollView
          contentContainerStyle={{
            paddingHorizontal: spacing.lg,
            paddingBottom: spacing.xl,
            gap: spacing.xl,
            ...contentContainerStyle,
            paddingTop: titleClearance + titlebarClearance + spacing.sm,
          }}
        >
          {children}
        </AppFormScrollView>
      </AppContentColumn>
    </AppScreen>
  );
}
