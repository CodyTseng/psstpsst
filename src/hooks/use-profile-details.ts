import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

import { dmService } from '@/services/dm/dm.service';
import { useActiveAccount } from '@/stores/active-account.store';
import { refreshProfileMetadata } from '@/services/profile/profile-metadata.service';
import { refreshNip05Verification } from './use-nip05-verification';
import { useLocalProfile } from './use-profile';

export function useProfileDetails(pubkey: string) {
  // The focus refresh owns network reads here. A second TTL-driven lookup
  // could start command discovery on the previous write relays.
  const { profile } = useLocalProfile(pubkey);
  useFocusEffect(
    useCallback(() => {
      const isCurrent = () => useActiveAccount.getState().activePubkey === pubkey;
      void refreshProfileMetadata(
        pubkey,
        isCurrent()
          ? {
              isCurrent,
              onKeyAnnouncement: (event) => dmService.handleEncryptionKeyAnnouncement(event),
              onRoutingChanged: () => dmService.refreshRelayConfiguration(pubkey),
            }
          : undefined,
      );
    }, [pubkey]),
  );
  // A newly fetched profile can replace the identifier while already focused.
  const nip05 = profile?.nip05;
  useFocusEffect(
    useCallback(() => {
      if (nip05) void refreshNip05Verification(nip05, pubkey);
    }, [nip05, pubkey]),
  );
  return profile;
}
