import { NappletOverlays } from '@/components/napplet/NappletOverlays';
import { Redirect } from 'expo-router';

import { MediaViewer } from '@/components/common/MediaViewer';
import { TabSearchProvider } from '@/components/search/tab-search-state';
import { SystemRailProvider } from '@/components/navigation/SystemRail';
import { ResponsiveAppNavigator } from '@/components/navigation/ResponsiveAppNavigator';
import { KeySyncRequestSheet } from '@/components/keysync/KeySyncRequestSheet';
import { CustomEmojiSync } from '@/components/emoji/CustomEmojiSync';
import { CustomEmojiDetailSheet } from '@/components/emoji/CustomEmojiDetailSheet';
import { NearbyChatRequestSheet } from '@/components/proximity/nearby-chat-request-sheet';
import { useActiveAccount } from '@/stores/active-account.store';
import { useThemeColors } from '@/theme';

// Seed the persistent pane even when a deep link opens a detail directly.
export const unstable_settings = { anchor: '(tabs)' };

export default function AppLayout() {
  const activePubkey = useActiveAccount((s) => s.activePubkey);
  const c = useThemeColors();

  if (!activePubkey) return <Redirect href="/welcome" />;

  return (
    <>
      <SystemRailProvider>
        <TabSearchProvider account={activePubkey}>
          <ResponsiveAppNavigator backgroundColor={c.background} />
        </TabSearchProvider>
      </SystemRailProvider>
      <KeySyncRequestSheet />
      <NearbyChatRequestSheet />
      <CustomEmojiSync />
      <CustomEmojiDetailSheet />
      <MediaViewer />
      <NappletOverlays />
    </>
  );
}
