import { useLocalSearchParams } from 'expo-router';
import { lazy, Suspense, useLayoutEffect, useState } from 'react';

import { AppScreen } from '@/components/common/AppScreen';
import {
  getLoadedChatPageRuntime,
  loadChatPageRuntime,
} from '@/components/chat/chat-page-runtime-loader';
import { ScreenshotChat } from '@/components/marketing/ScreenshotChat';
import { InvalidRouteRedirect } from '@/components/navigation/InvalidRouteRedirect';
import { parseConversationRouteParams } from '@/lib/navigation/route-params';
import { markChatRouteCommit } from '@/lib/perf/chat-open';
import { useScreenshotPreviewStore } from '@/stores/screenshot-preview.store';

const LazyChatPageRuntime = lazy(loadChatPageRuntime);

export default function ChatPage() {
  const params = useLocalSearchParams<{
    key: string | string[];
    preview?: string | string[];
    transport?: string | string[];
    name?: string | string[];
  }>();
  const route = parseConversationRouteParams(params);
  const conversationKey = route?.key ?? '';
  const screenshotPreviewEnabled = useScreenshotPreviewStore((state) => state.enabled);
  // Reuse a completed inbox preload without suspending the destination route.
  // Keep the chosen component type stable while this route is mounted.
  const [Runtime] = useState(() => getLoadedChatPageRuntime() ?? LazyChatPageRuntime);

  useLayoutEffect(() => {
    if (conversationKey) markChatRouteCommit(conversationKey);
  }, [conversationKey]);

  if (!route) return <InvalidRouteRedirect />;

  if (screenshotPreviewEnabled && typeof params.preview === 'string') {
    return <ScreenshotChat previewId={params.preview} />;
  }

  return (
    <Suspense fallback={<AppScreen edges={[]}>{null}</AppScreen>}>
      <Runtime />
    </Suspense>
  );
}
