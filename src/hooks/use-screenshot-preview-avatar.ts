import { useScreenshotPreviewStore } from '@/stores/screenshot-preview.store';

const SCREENSHOT_ACCOUNT_AVATAR: number = require('../../assets/images/marketing/avatars/capture-self.png');

export function useScreenshotPreviewAvatar() {
  return useScreenshotPreviewStore((state) =>
    state.enabled ? SCREENSHOT_ACCOUNT_AVATAR : undefined,
  );
}
