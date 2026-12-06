import { BlurView } from 'expo-blur';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { ChromeBlurTarget } from '@/components/common/ChromeBlurTarget';
import { FloatingMaterial } from '@/components/common/FloatingMaterial';
import { IconButton } from '@/components/common/IconButton';
import * as platformFlags from '@/lib/platform';
import { AttachmentPanel } from '../AttachmentPanel';

jest.mock('@solar-icons/react-native/category/video/Linear/Camera', () => ({ Camera: () => null }), { virtual: true });
jest.mock('@solar-icons/react-native/category/video/Linear/Gallery', () => ({ Gallery: () => null }), { virtual: true });
jest.mock('@solar-icons/react-native/category/files/Linear/FileSend', () => ({ FileSend: () => null }), { virtual: true });
jest.mock('@solar-icons/react-native/category/money/Linear/BillList', () => ({ BillList: () => null }), { virtual: true });
jest.mock('@solar-icons/react-native/category/users/Linear/UserId', () => ({ UserId: () => null }), { virtual: true });
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (selector: (state: { accent: 'blue'; preference: 'light' }) => unknown) =>
    selector({ accent: 'blue', preference: 'light' }),
}));

it.each([['ios', 'floating'], ['android', 'floating'], ['web', 'surface']] as const)(
  'keeps the square attachment buttons and their actions on %s',
  (platform, variant) => {
    const ios = jest.replaceProperty(platformFlags, 'IS_IOS', platform === 'ios');
    const android = jest.replaceProperty(platformFlags, 'IS_ANDROID', platform === 'android');
    let renderer: ReactTestRenderer | undefined;
    const onPick = jest.fn();
    try {
      act(() => {
        renderer = create(
          <ChromeBlurTarget.Provider value={{ current: null }}>
            <AttachmentPanel width={360} sources={['camera', 'library', 'file', 'invoice', 'card']} onPick={onPick} />
          </ChromeBlurTarget.Provider>,
        );
      });
      const buttons = renderer!.root.findAllByType(IconButton);
      expect(buttons).toHaveLength(5);
      for (const button of buttons) {
        expect(button.props).toMatchObject({ variant, shape: 'square', size: 73 });
        act(() => { button.props.onPress(); });
      }
      expect(onPick.mock.calls.flat()).toEqual(['camera', 'library', 'file', 'invoice', 'card']);
      expect(renderer!.root.findAllByType(FloatingMaterial)).toHaveLength(variant === 'floating' ? 5 : 0);
      expect(renderer!.root.findAllByType(BlurView)).toHaveLength(0);
    } finally {
      act(() => renderer?.unmount());
      android.restore();
      ios.restore();
    }
  },
);
