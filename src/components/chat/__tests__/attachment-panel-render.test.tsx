import { Camera } from '@solar-icons/react-native/category/video/Bold/Camera';
import { Gallery } from '@solar-icons/react-native/category/video/Bold/Gallery';
import { FileSend } from '@solar-icons/react-native/category/files/Bold/FileSend';
import { BillList } from '@solar-icons/react-native/category/money/Bold/BillList';
import { UserId } from '@solar-icons/react-native/category/users/Bold/UserId';
import { StyleSheet, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { ChromeBlurTarget } from '@/components/common/ChromeBlurTarget';
import { FloatingMaterial } from '@/components/common/FloatingMaterial';
import { IconButton } from '@/components/common/IconButton';
import * as platformFlags from '@/lib/platform';
import { ComposerPanelMaterial } from '../ComposerPanelMaterial';
import { darkPalette, lightPalette, spacing, typography } from '@/theme';
import { AttachmentPanel, attachmentPanelHeight } from '../AttachmentPanel';

jest.mock('@solar-icons/react-native/category/video/Bold/Camera', () => ({ Camera: () => null }), {
  virtual: true,
});
jest.mock(
  '@solar-icons/react-native/category/video/Bold/Gallery',
  () => ({ Gallery: () => null }),
  { virtual: true },
);
jest.mock(
  '@solar-icons/react-native/category/files/Bold/FileSend',
  () => ({ FileSend: () => null }),
  { virtual: true },
);
jest.mock(
  '@solar-icons/react-native/category/money/Bold/BillList',
  () => ({ BillList: () => null }),
  { virtual: true },
);
jest.mock('@solar-icons/react-native/category/users/Bold/UserId', () => ({ UserId: () => null }), {
  virtual: true,
});
jest.mock(
  '@solar-icons/react-native/category/video/Linear/Camera',
  () => ({ Camera: () => null }),
  { virtual: true },
);
jest.mock(
  '@solar-icons/react-native/category/video/Linear/Gallery',
  () => ({ Gallery: () => null }),
  { virtual: true },
);
jest.mock(
  '@solar-icons/react-native/category/files/Linear/FileSend',
  () => ({ FileSend: () => null }),
  { virtual: true },
);
jest.mock(
  '@solar-icons/react-native/category/money/Linear/BillList',
  () => ({ BillList: () => null }),
  { virtual: true },
);
jest.mock(
  '@solar-icons/react-native/category/users/Linear/UserId',
  () => ({ UserId: () => null }),
  { virtual: true },
);
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
let mockPreference: 'light' | 'dark' = 'light';
jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (selector: (state: { accent: 'blue'; preference: 'light' | 'dark' }) => unknown) =>
    selector({ accent: 'blue', preference: mockPreference }),
}));

it.each([
  ['ios', 'light'],
  ['ios', 'dark'],
  ['android', 'light'],
  ['android', 'dark'],
  ['web', 'light'],
  ['web', 'dark'],
] as const)(
  'keeps the square attachment buttons and their actions on %s in %s mode',
  (platform, scheme) => {
    mockPreference = scheme;
    const palette = scheme === 'dark' ? darkPalette : lightPalette;
    const ios = jest.replaceProperty(platformFlags, 'IS_IOS', platform === 'ios');
    const android = jest.replaceProperty(platformFlags, 'IS_ANDROID', platform === 'android');
    let renderer: ReactTestRenderer | undefined;
    const onPick = jest.fn();
    try {
      act(() => {
        renderer = create(
          <ChromeBlurTarget.Provider value={{ current: null }}>
            <AttachmentPanel
              width={375}
              sources={['camera', 'library', 'file', 'invoice', 'card']}
              onPick={onPick}
            />
          </ChromeBlurTarget.Provider>,
        );
      });
      const tray = renderer!.root.findAllByType(View)[0];
      expect(StyleSheet.flatten(tray.props.style)).toMatchObject({
        paddingTop: spacing.lg,
        paddingHorizontal: spacing.lg,
        paddingBottom: 34,
      });
      const buttons = renderer!.root.findAllByType(IconButton);
      expect(buttons.map((button) => button.props.icon.type)).toEqual([
        Camera,
        Gallery,
        FileSend,
        BillList,
        UserId,
      ]);
      for (const button of buttons) {
        expect(button.props).toMatchObject({ variant: 'inset', shape: 'square', size: 76.75 });
        expect(button.props.icon.props).toMatchObject({ color: palette.text, size: 32 });
        act(() => {
          button.props.onPress();
        });
      }
      expect(onPick.mock.calls.flat()).toEqual(['camera', 'library', 'file', 'invoice', 'card']);
      expect(renderer!.root.findAllByType(FloatingMaterial)).toHaveLength(0);
      expect(renderer!.root.findAllByType(BlurView)).toHaveLength(0);
    } finally {
      act(() => renderer?.unmount());
      mockPreference = 'light';
      android.restore();
      ios.restore();
    }
  },
);

it('reserves the grid padding and safe area for one or two rows', () => {
  const row = 76.75 + spacing.xs + typography.caption.lineHeight;
  expect(attachmentPanelHeight(375, 0, 4)).toBe(2 * spacing.lg + row);
  expect(attachmentPanelHeight(375, 34, 5)).toBe(spacing.lg + 2 * row + spacing.md + 34);
});

it.each([
  ['ios', 28],
  ['android', 28],
  ['web', 0],
] as const)(
  'matches the %s keyboard replacement corners on the tray and its material',
  (platform, radius) => {
    jest.isolateModules(() => {
      const { Platform } = jest.requireActual<typeof import('react-native')>('react-native');
      const os = jest.replaceProperty(Platform, 'OS', platform);
      try {
        const { composerPanelCorners } = jest.requireActual<
          typeof import('../ComposerPanelMaterial')
        >('../ComposerPanelMaterial');
        expect(composerPanelCorners).toEqual({
          borderTopLeftRadius: radius,
          borderTopRightRadius: radius,
        });
      } finally {
        os.restore();
      }
    });
  },
);

it.each(['light', 'dark'] as const)(
  'keeps the Android composer panel borderless in %s mode',
  (scheme) => {
    mockPreference = scheme;
    const android = jest.replaceProperty(platformFlags, 'IS_ANDROID', true);
    const ios = jest.replaceProperty(platformFlags, 'IS_IOS', false);
    let renderer: ReactTestRenderer | undefined;
    try {
      act(() => {
        renderer = create(<ComposerPanelMaterial />);
      });
      const surface = renderer!.root.findByType(FloatingMaterial).findByType(View);
      const style = StyleSheet.flatten(surface.props.style);
      expect(style.borderWidth).toBe(0);
      expect(style.borderTopWidth ?? style.borderWidth).toBe(0);
    } finally {
      act(() => renderer?.unmount());
      android.restore();
      ios.restore();
      mockPreference = 'light';
    }
  },
);

it('uses the floating material alone without a separate tint on iOS', () => {
  const ios = jest.replaceProperty(platformFlags, 'IS_IOS', true);
  const android = jest.replaceProperty(platformFlags, 'IS_ANDROID', false);
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(<ComposerPanelMaterial />);
    });
    const root = renderer!.root;
    expect(root.children).toEqual([root.findByType(FloatingMaterial)]);
  } finally {
    act(() => renderer?.unmount());
    android.restore();
    ios.restore();
  }
});
