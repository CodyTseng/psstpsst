import { ExpoRoot, router, Stack, useLocalSearchParams } from 'expo-router';
import { getMockContext } from 'expo-router/build/testing-library/mock-config';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { queryNip05Profile } from '@/lib/nostr/nip05';
import { refreshProfileMetadata } from '@/services/profile/profile-metadata.service';
import { useProfileDetails } from '../use-profile-details';

jest.mock('@/services/dm/dm.service', () => ({ dmService: {} }));
jest.mock('@/stores/active-account.store', () => ({
  useActiveAccount: { getState: () => ({ activePubkey: 'b'.repeat(64) }) },
}));
let mockIdentifier = 'alice@example.org';
jest.mock('@/lib/nostr/nip05', () => ({ queryNip05Profile: jest.fn(async () => null) }));
jest.mock('../use-profile', () => ({
  useLocalProfile: (pubkey: string) => ({
    profile: { name: 'Cached', nip05: pubkey.startsWith('a') ? mockIdentifier : null },
  }),
}));
jest.mock('@/services/profile/profile-metadata.service', () => ({
  refreshProfileMetadata: jest.fn(() => new Promise(() => {})),
}));

it('shows the cached profile immediately and refreshes on focus, including back navigation', async () => {
  function Detail() {
    const { pubkey } = useLocalSearchParams<{ pubkey: string }>();
    const profile = useProfileDetails(pubkey);
    return <Text>{profile?.name}</Text>;
  }
  const context = getMockContext({
    _layout: () => <Stack />,
    index: () => null,
    'profile/[pubkey]': Detail,
  });
  const alice = 'a'.repeat(64);
  const bob = 'b'.repeat(64);
  let root: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      root = create(<ExpoRoot context={context} location="/" />);
    });
    await act(async () => router.push(`/profile/${alice}`));
    expect(root!.root.findAllByProps({ children: 'Cached' }).length).toBeGreaterThan(0);
    await act(async () => router.setParams({ chat: '1' }));
    expect(queryNip05Profile).toHaveBeenCalledTimes(1);
    mockIdentifier = 'updated@example.org';
    await act(async () => router.setParams({ updated: '1' }));
    await act(async () => router.push(`/profile/${bob}`));
    await act(async () => router.back());
    expect(jest.mocked(queryNip05Profile).mock.calls).toEqual([
      ['alice@example.org'],
      ['updated@example.org'],
      ['updated@example.org'],
    ]);
    expect(jest.mocked(refreshProfileMetadata).mock.calls).toEqual([
      [alice, undefined],
      [bob, expect.objectContaining({ isCurrent: expect.any(Function) })],
      [alice, undefined],
    ]);
  } finally {
    await act(async () => root?.unmount());
  }
});
