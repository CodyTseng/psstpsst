import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { useIsFocused } from 'expo-router';
import { Modal, View } from 'react-native';
import * as platformFlags from '@/lib/platform';
import { platform } from '@/platform';
import * as theme from '@/theme';
import { desktopChromeForPlatform } from '@/theme/desktop-chrome';
import { lightPalette } from '@/theme/palette';
import { AppText } from '../AppText';
import { CameraModal } from '../CameraModal';
import {
  DesktopWindowFrame,
  useDesktopWindowTitlebar,
  useImmersiveDesktopTitlebar,
} from '../DesktopWindowFrame';
import { DesktopTitlebarButton } from '../DesktopTitlebarButton';
import { InteractivePressable } from '../InteractivePressable';

jest.mock('react-native', () => {
  const descriptors = Object.getOwnPropertyDescriptors(jest.requireActual('react-native'));
  descriptors.View = { value: 'View', enumerable: true, configurable: true };
  return Object.defineProperties({}, descriptors);
});
jest.mock('expo-router', () => ({ useIsFocused: jest.fn(() => true) }));
jest.mock('@/lib/platform', () => ({ __esModule: true, IS_ELECTRON: true, DESKTOP_OS: 'darwin' }));
jest.mock('@/platform', () => ({
  platform: {
    windowChrome: { setTitle: jest.fn(async () => {}), setTheme: jest.fn(async () => {}) },
  },
}));
jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (selector: (state: object) => unknown) =>
    selector({ preference: 'system', accent: 'blue', loaded: true }),
}));
jest.mock('@/theme', () => ({
  __esModule: true,
  ThemeColorsContext: jest.requireActual('react').createContext(null),
  ...jest.requireActual('@/theme/layout'),
  desktopChrome: jest.requireActual('@/theme/desktop-chrome').desktopChromeForPlatform('darwin'),
  uiDensity: jest.requireActual('@/theme/layout').density.desktop,
  spacing: jest.requireActual('@/theme/spacing').spacing,
  useThemeColors: () => jest.requireActual('@/theme/palette').lightPalette,
}));
jest.mock('../AppText', () => ({ AppText: () => null }));
jest.mock('@/i18n/direction', () => ({ useDirectionalIconStyle: () => undefined }));

const navigation = <View testID="navigation-buttons" />;
function Application({ enabled }: { enabled: boolean }) {
  useDesktopWindowTitlebar(
    enabled ? { title: 'Application', navigation, navigationWidth: 76 } : null,
  );
  return null;
}
const fixture = (enabled: boolean) => (
  <DesktopWindowFrame>
    <Application enabled={enabled} />
  </DesktopWindowFrame>
);

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(useIsFocused).mockReturnValue(true);
});
afterEach(() => {
  jest.restoreAllMocks();
});

it('keeps navigation outside the drag region when an application registers after the titlebar mounts', () => {
  const properties = new Map<string, string>();
  const node = {
    style: {
      setProperty: jest.fn((key: string, value: string) => {
        properties.set(key, value);
      }),
      removeProperty: jest.fn((key: string) => {
        properties.delete(key);
      }),
    },
  };
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(fixture(false), {
      createNodeMock: (element) =>
        (element.props as { testID?: string }).testID === 'desktop-window-navigation'
          ? node
          : { style: { setProperty: jest.fn(), removeProperty: jest.fn() } },
    });
  });
  const wrapper = renderer.root.findByProps({ testID: 'desktop-window-navigation' });
  expect(renderer.root.findAllByProps({ testID: 'navigation-buttons' })).toHaveLength(0);
  expect(properties.get('-webkit-app-region')).toBe('no-drag');

  act(() => renderer.update(fixture(true)));
  expect(renderer.root.findByProps({ testID: 'desktop-window-navigation' })).toBe(wrapper);
  expect(renderer.root.findAllByProps({ testID: 'navigation-buttons' }).length).toBeGreaterThan(0);
  expect(properties.get('-webkit-app-region')).toBe('no-drag');

  act(() => renderer.update(fixture(false)));
  act(() => renderer.update(fixture(true)));
  expect(renderer.root.findByProps({ testID: 'desktop-window-navigation' })).toBe(wrapper);
  expect(properties.get('-webkit-app-region')).toBe('no-drag');
  act(() => renderer.unmount());
  expect(properties.has('-webkit-app-region')).toBe(false);
});

it.each([
  ['darwin', 28],
  ['win32', 40],
  ['linux', 40],
] as const)(
  'keeps application chrome fixed before, during and after content registration on %s',
  (os, height) => {
    jest.replaceProperty(platformFlags, 'DESKTOP_OS', os);
    jest.replaceProperty(theme, 'desktopChrome', desktopChromeForPlatform(os));
    let renderer!: ReactTestRenderer;
    const options = {
      createNodeMock: () => ({ style: { setProperty: jest.fn(), removeProperty: jest.fn() } }),
    };
    act(() => {
      renderer = create(fixture(false), options);
    });
    const titlebar = () => renderer.root.findByProps({ testID: 'desktop-window-titlebar' });
    expect(titlebar().props.style.height).toBe(height);
    expect(platform.windowChrome.setTheme).toHaveBeenCalledWith(
      expect.objectContaining({ titlebarHeight: height }),
    );
    act(() => renderer.update(fixture(true)));
    expect(titlebar().props.style.height).toBe(height);
    expect(renderer.root.findByType(AppText).props.style.top).toBeUndefined();
    expect(
      renderer.root.findByProps({ testID: 'desktop-window-navigation' }).props.style,
    ).toMatchObject({
      top: 0,
      bottom: 0,
      justifyContent: 'center',
    });
    act(() => renderer.update(fixture(false)));
    expect(titlebar().props.style.height).toBe(height);
    expect(
      jest
        .mocked(platform.windowChrome.setTheme)
        .mock.calls.every(([theme]) => theme.titlebarHeight === height),
    ).toBe(true);
    act(() => renderer.unmount());
  },
);

it('keeps onboarding artwork behind the window controls across layout changes and restores the title for the camera', () => {
  function Artwork({ visible }: { visible: boolean }) {
    useImmersiveDesktopTitlebar(visible);
    return null;
  }
  const render = (wide: boolean, welcome: boolean, camera = false) => (
    <DesktopWindowFrame>
      <Artwork visible={wide} />
      <Artwork visible={welcome} />
      {camera ? (
        <CameraModal visible>
          <View testID="camera-preview" />
        </CameraModal>
      ) : null}
    </DesktopWindowFrame>
  );
  const options = {
    createNodeMock: () => ({ style: { setProperty: jest.fn(), removeProperty: jest.fn() } }),
  };
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(render(true, false), options);
  });
  const titlebar = () => renderer.root.findByProps({ testID: 'desktop-window-titlebar' });
  expect(titlebar().findAllByType(AppText)).toHaveLength(0);
  expect(titlebar().props.style).toMatchObject({ position: 'absolute', top: 0 });
  act(() => renderer.update(render(true, true)));
  act(() => renderer.update(render(false, true)));
  expect(titlebar().findAllByType(AppText)).toHaveLength(0);

  act(() => renderer.update(render(false, true, true)));
  expect(titlebar().findByType(AppText).props.children).toBe('PsstPsst');
  expect(titlebar().props.style).toMatchObject({ position: 'absolute', top: 0 });
  expect(platform.windowChrome.setTheme).toHaveBeenLastCalledWith(
    expect.objectContaining({ transparentTitlebar: false }),
  );
  expect(renderer.root.findByType(Modal).props.transparent).toBe(true);
  expect(
    renderer.root
      .findByType(Modal)
      .findAllByType(View)
      .some((view) => view.props.style?.marginTop === 28),
  ).toBe(true);

  act(() => renderer.update(render(false, true)));
  expect(titlebar().findAllByType(AppText)).toHaveLength(0);
  expect(platform.windowChrome.setTheme).toHaveBeenLastCalledWith(
    expect.objectContaining({ transparentTitlebar: true }),
  );
  jest.mocked(useIsFocused).mockReturnValue(false);
  act(() => renderer.update(render(false, true)));
  expect(titlebar().findByType(AppText).props.children).toBe('PsstPsst');
  expect(titlebar().props.style.position).toBeUndefined();
  act(() => renderer.unmount());
});

it('centres the compact titlebar glyph and uses circular feedback', () => {
  const onPress = jest.fn();
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<DesktopTitlebarButton symbol="more" label="App menu" onPress={onPress} />);
  });
  const button = renderer.root.findByType(InteractivePressable);
  const restingStyle = button.props.style({ pressed: false });
  expect(restingStyle).toMatchObject({
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
  });
  expect(restingStyle.top).toBeUndefined();
  expect(button.props.style({ pressed: true })).toMatchObject({
    borderRadius: 12,
    backgroundColor: lightPalette.interactionOverlay,
  });
  expect(button.props.accessibilityLabel).toBe('App menu');
  act(() => {
    button.props.onPress();
  });
  expect(onPress).toHaveBeenCalledTimes(1);
  act(() => renderer.unmount());
});
