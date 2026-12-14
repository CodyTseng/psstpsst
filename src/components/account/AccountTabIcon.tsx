import { Avatar } from '@/components/common/Avatar';
import { useProfile } from '@/hooks/use-profile';
import { useScreenshotPreviewAvatar } from '@/hooks/use-screenshot-preview-avatar';
import { useActiveAccount } from '@/stores/active-account.store';

/** The active account's avatar, used as the Me tab icon. */
export function AccountTabIcon({ size }: { size: number }) {
  const activePubkey = useActiveAccount((state) => state.activePubkey);
  const profile = useProfile(activePubkey);
  const previewAvatar = useScreenshotPreviewAvatar();

  return (
    <Avatar pubkey={activePubkey ?? ''} picture={previewAvatar ?? profile?.picture} size={size} />
  );
}
