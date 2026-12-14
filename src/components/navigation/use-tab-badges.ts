import { SCREENSHOT_UNREAD_COUNT } from '@/components/marketing/screenshot-preview-data';
import { useTotalUnread, useUnreadRequestCount } from '@/hooks/use-conversations';
import { useQuietMessageRequests } from '@/hooks/use-quiet-message-requests';
import { useActiveAccount } from '@/stores/active-account.store';
import { useScreenshotPreviewStore } from '@/stores/screenshot-preview.store';

export function useTabBadges() {
  const account = useActiveAccount((state) => state.activePubkey) ?? '';
  const preview = useScreenshotPreviewStore((state) => state.enabled);
  const previewRead = useScreenshotPreviewStore((state) => state.readUnreadCount);
  const totalUnread = useTotalUnread(account);
  const { quiet: quietRequests } = useQuietMessageRequests();
  const unreadRequests = useUnreadRequestCount(account, quietRequests);
  return {
    displayedTotalUnread: preview
      ? Math.max(0, SCREENSHOT_UNREAD_COUNT - previewRead)
      : totalUnread,
    quietRequests,
    unreadRequests,
  };
}
