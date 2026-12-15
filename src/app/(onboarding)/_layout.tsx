import { useWindowLayout } from '@/hooks/use-window-layout';
import { Stack } from 'expo-router';
import { View } from 'react-native';

import { useImmersiveDesktopTitlebar } from '@/components/common/DesktopWindowFrame';
import { NATIVE_SWIPE_BACK_SCREEN_OPTIONS } from '@/components/navigation/native-stack-options';
import { SystemRailProvider } from '@/components/navigation/SystemRail';
import { OnboardingArtwork } from '@/components/onboarding/OnboardingArtwork';
import { useThemeColors } from '@/theme';

/**
 * The sign-in flow. Deliberately *not* guarded against an already-active account:
 * the same screens are reused to **add a second account** while logged in (the
 * account switcher routes here). On launch a signed-in user is sent straight to
 * the app by the `(app)` group's own guard, so they never land here unless they
 * explicitly chose to add an account — at which point each screen's
 * `addAccount* → setActive` switches the session over to the new identity.
 */
export default function OnboardingLayout() {
  const c = useThemeColors();
  const { wide } = useWindowLayout();
  useImmersiveDesktopTitlebar(wide);

  return (
    <SystemRailProvider>
      <View style={{ flex: 1, flexDirection: wide ? 'row' : 'column' }}>
        {wide ? <OnboardingArtwork wide fadeColor={c.background} /> : null}
        <View style={{ flex: 1, minWidth: 0, backgroundColor: c.background }}>
          <Stack
            screenOptions={{
              ...NATIVE_SWIPE_BACK_SCREEN_OPTIONS,
              headerShown: false,
              contentStyle: { backgroundColor: c.background },
            }}
          />
        </View>
      </View>
    </SystemRailProvider>
  );
}
