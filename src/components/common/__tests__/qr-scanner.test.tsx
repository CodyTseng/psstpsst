import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { ReactNode } from 'react';
import { QrScanButton } from '../QrScanButton';
import { IconButton } from '../IconButton';
import { ScannerCloseButton } from '../scanner-close-button';
import * as platformFlags from '@/lib/platform';

jest.mock('react-native', () => {
  const descriptors = Object.getOwnPropertyDescriptors(jest.requireActual('react-native'));
  descriptors.View = { value: 'View', enumerable: true, configurable: true };
  descriptors.Modal = {
    value: ({ children, visible }: { children: ReactNode; visible: boolean }) =>
      visible ? children : null,
    enumerable: true,
    configurable: true,
  };
  return Object.defineProperties({}, descriptors);
});
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => false }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
jest.mock('expo-camera', () => ({
  CameraView: () => null,
  useCameraPermissions: () => [{ granted: true }],
}));
jest.mock('expo-image-picker', () => ({}));
jest.mock('expo-router', () => ({}));
jest.mock(
  '@solar-icons/react-native/category/security/Linear/Scanner',
  () => ({ Scanner: () => null }),
  { virtual: true },
);
jest.mock(
  '@solar-icons/react-native/category/video/Linear/Gallery',
  () => ({ Gallery: () => null }),
  { virtual: true },
);
jest.mock('@/lib/platform', () => ({ __esModule: true, IS_ELECTRON: true }));
jest.mock('@/platform', () => ({}));
jest.mock('@/stores/theme.store', () => ({}));
jest.mock('@/theme', () => ({
  desktopChrome: { titlebarHeight: 28 },
  spacing: { lg: 16, xl: 24 },
  uiDensity: { inputHeight: 36 },
  useThemeColors: () => ({ background: '#fff' }),
}));
jest.mock('../AppText', () => ({ AppText: () => null }));
jest.mock('../CenteredHeaderTitle', () => ({ CenteredHeaderTitle: () => null }));
jest.mock('../IconButton', () => ({ IconButton: () => null }));
jest.mock('../FloatingIconButton', () => ({ FloatingIconButton: () => null }));
jest.mock('../RoundOverlayAction', () => ({ RoundOverlayAction: () => null }));
jest.mock('../scanner-close-button', () => ({ ScannerCloseButton: () => null }));

afterEach(() => jest.restoreAllMocks());

it('excludes the scanner surface from window dragging every time it opens', async () => {
  const style = { setProperty: jest.fn(), removeProperty: jest.fn() };
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<QrScanButton onScanned={jest.fn()} />, {
      createNodeMock: () => ({ style }),
    });
  });
  const open = async () => {
    await act(async () => {
      await renderer.root.findByType(IconButton).props.onPress();
    });
  };

  expect(style.setProperty).not.toHaveBeenCalled();
  await open();
  expect(style.setProperty).toHaveBeenCalledWith('-webkit-app-region', 'no-drag');
  act(() => {
    renderer.root.findByType(ScannerCloseButton).props.onClose();
  });
  expect(renderer.root.findAllByType(ScannerCloseButton)).toHaveLength(0);
  expect(style.removeProperty).toHaveBeenCalledWith('-webkit-app-region');
  await open();
  expect(style.setProperty).toHaveBeenCalledTimes(2);
  act(() => renderer.unmount());
});

it('opens and closes on native without touching DOM styles', async () => {
  jest.replaceProperty(platformFlags, 'IS_ELECTRON', false);
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<QrScanButton onScanned={jest.fn()} />, { createNodeMock: () => ({}) });
  });
  await act(async () => {
    await renderer.root.findByType(IconButton).props.onPress();
  });
  act(() => {
    renderer.root.findByType(ScannerCloseButton).props.onClose();
  });
  expect(renderer.root.findAllByType(ScannerCloseButton)).toHaveLength(0);
  act(() => renderer.unmount());
});
