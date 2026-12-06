import { Avatar } from '@/components/common/Avatar';
import { useProfile } from '@/hooks/use-profile';
import { useActiveAccount } from '@/stores/active-account.store';

/** The active account's avatar, used as the Me tab icon. */
export function AccountTabIcon({ size }: { size: number }) {
  const activePubkey = useActiveAccount((state) => state.activePubkey);
  const profile = useProfile(activePubkey);

  return <Avatar pubkey={activePubkey ?? ''} picture={profile?.picture} size={size} />;
}
