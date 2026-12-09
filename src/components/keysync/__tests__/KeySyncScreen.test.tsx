import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { AppButton } from '@/components/common/AppButton';
import { PairingCodeBlock } from '@/components/keysync/PairingCodeBlock';
import { KeySyncSession } from '@/services/dm/key-sync-session';

import { KeySyncScreen } from '../KeySyncScreen';

const mockRequest = jest.fn();
const mockClose = jest.fn();

jest.mock('@solar-icons/react-native/category/arrows/Linear/Refresh',
  () => ({ Refresh: () => null }), { virtual: true });
jest.mock('@solar-icons/react-native/category/devices/Linear/Smartphone',
  () => ({ Smartphone: () => null }), { virtual: true });
jest.mock('expo-router', () => ({ router: { replace: jest.fn() } }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('@/components/common/ActionRow', () => ({ ActionRow: () => null }));
jest.mock('@/components/common/AppButton', () => ({ AppButton: () => null }));
jest.mock('@/components/common/AppContentColumn', () => ({ AppContentColumn: 'AppContentColumn' }));
jest.mock('@/components/common/AppScreen', () => ({ AppScreen: 'AppScreen' }));
jest.mock('@/components/common/AppText', () => ({ AppText: 'AppText' }));
jest.mock('@/components/keysync/PairingCodeBlock', () => ({ PairingCodeBlock: () => null }));
jest.mock('@/platform', () => ({ platform: {} }));
jest.mock('@/services/account/account.service', () => ({}));
jest.mock('@/services/dm/encryption-key.service', () => ({}));
jest.mock('@/services/relay/relay-list.service', () => ({}));
jest.mock('@/stores/active-account.store', () => ({
  useActiveAccount: (selector: (state: { syncTargetPubkey: string }) => unknown) =>
    selector({ syncTargetPubkey: 'a'.repeat(64) }),
}));
jest.mock('@/theme', () => ({
  spacing: { sm: 8, lg: 16, xl: 24, '2xl': 32 },
  useThemeColors: () => ({}),
}));
jest.mock('@/services/dm/key-sync-session', () => ({
  KeySyncSession: jest.fn(({ onCode }: { onCode: (code: string) => void }) => ({
    request: () => {
      onCode('1234 5678');
      return mockRequest();
    },
    close: mockClose,
  })),
}));

it('waits for an explicit request, then offers the pairing code and a manual retry', async () => {
  jest.useFakeTimers();
  mockRequest.mockResolvedValue(undefined);
  let renderer!: ReactTestRenderer;
  try {
    act(() => {
      renderer = create(<KeySyncScreen />);
    });
    act(() => jest.runOnlyPendingTimers());

    expect(KeySyncSession).not.toHaveBeenCalled();
    expect(mockRequest).not.toHaveBeenCalled();
    expect(renderer.root.findAllByType(PairingCodeBlock)).toHaveLength(0);
    expect(renderer.root.findByType(AppButton).props.label).toBe('key_sync.request_action');

    await act(async () => {
      renderer.root.findByType(AppButton).props.onPress();
    });

    expect(KeySyncSession).toHaveBeenCalledTimes(1);
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(renderer.root.findByType(PairingCodeBlock).props.code).toBe('1234 5678');
    expect(renderer.root.findByType(AppButton).props.label).toBe('key_sync.retry');

    await act(async () => {
      renderer.root.findByType(AppButton).props.onPress();
    });

    expect(KeySyncSession).toHaveBeenCalledTimes(1);
    expect(mockRequest).toHaveBeenCalledTimes(2);
  } finally {
    act(() => renderer?.unmount());
    jest.useRealTimers();
  }
  expect(mockClose).toHaveBeenCalledTimes(1);
});
