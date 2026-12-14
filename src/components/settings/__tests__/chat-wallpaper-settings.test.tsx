import { GalleryRemove } from '@solar-icons/react-native/category/video/Linear/GalleryRemove';
import { GalleryWide } from '@solar-icons/react-native/category/video/Linear/GalleryWide';
import * as ImagePicker from 'expo-image-picker';
import Moon from 'lucide-react-native/icons/moon';
import Sun from 'lucide-react-native/icons/sun';
import { createStore } from 'zustand/vanilla';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { ActivityIndicator, FlatList, StyleSheet, View } from 'react-native';

import { WallpaperCanvas } from '@/components/chat/chat-wallpaper';
import { WallpaperEditor } from '@/components/settings/WallpaperEditor';
import { AppButton } from '@/components/common/AppButton';
import { IconButton } from '@/components/common/IconButton';
import { AppText } from '@/components/common/AppText';
import { ChatWallpaperSettings } from '@/components/settings/chat-wallpaper-settings';
import {
  addWallpaperImage,
  deleteWallpaperImage,
  saveWallpaper,
  wallpaperLibraryStore,
  type WallpaperState,
} from '@/services/preferences/chat-wallpaper.service';
import { platform } from '@/platform';
import * as platformFlags from '@/lib/platform';
import { darkPalette, lightPalette } from '@/theme';

const mockTranslate = (key: string) => key;
let mockScheme: 'light' | 'dark' = 'light';
let mockLocal: WallpaperState;
const mockLocalStore = createStore<WallpaperState>(() => ({
  value: null,
  uri: null,
  loaded: true,
  error: false,
  saving: false,
}));
const mockGlobal: WallpaperState = {
  value: { kind: 'image', fileName: 'global.jpg', brightness: 32, blurred: true },
  uri: 'file:///global.jpg',
  loaded: true,
  error: false,
  saving: false,
};
const scope = { accountPubkey: 'account', conversationKey: 'peer' };

jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (select: (state: object) => unknown) =>
    select({ accent: 'blue', preference: mockScheme }),
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: mockTranslate }) }));
jest.mock('@/hooks/use-chat-wallpaper', () => ({
  useWallpaperPreference: (target?: object) => {
    const local = jest.requireActual('zustand').useStore(mockLocalStore);
    return target ? local : mockGlobal;
  },
  useChatWallpaper: () => null,
}));
jest.mock('@/hooks/use-scrolled', () => ({
  useScrolled: () => ({ scrolled: false, scrollProps: {} }),
}));
jest.mock('@/components/common/ScreenHeader', () => ({
  ScreenHeader: ({ right }: { right?: React.ReactNode }) => right ?? null,
  useScreenHeaderClearance: () => 48,
}));
jest.mock('@/services/preferences/chat-wallpaper.service', () => ({
  saveWallpaper: jest.fn(async () => {}),
  loadWallpaper: jest.fn(async () => {}),
  addWallpaperImage: jest.fn(async () => {}),
  deleteWallpaperImage: jest.fn(async () => {}),
  loadWallpaperLibrary: jest.fn(async () => {}),
  wallpaperLibraryStore: jest.requireActual('zustand/vanilla').createStore(() => ({
    images: [],
    loaded: true,
    error: false,
    adding: false,
    deleting: null,
  })),
}));
jest.mock('@/components/chat/MessageAppearancePreview', () => ({
  MessageAppearancePreview: () => null,
}));
jest.mock('@/components/common/CameraModal', () => ({
  CameraModal: jest.requireActual('react-native').View,
}));
jest.mock('react-native-gesture-handler', () => ({
  ...jest.requireActual('react-native-gesture-handler'),
  GestureHandlerRootView: jest.requireActual('react-native').View,
  GestureDetector: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (callback: (value: number) => void, value: number) => callback(value),
}));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('@/lib/platform', () => ({
  __esModule: true,
  ...jest.requireActual('@/lib/platform'),
  IS_ELECTRON: false,
}));
jest.mock(
  '@solar-icons/react-native/category/video/Linear/GalleryRemove',
  () => ({ GalleryRemove: () => null }),
  { virtual: true },
);
jest.mock(
  '@solar-icons/react-native/category/video/Linear/GalleryWide',
  () => ({ GalleryWide: () => null }),
  { virtual: true },
);
jest.mock('lucide-react-native/icons/check', () => () => null, { virtual: true });
jest.mock('lucide-react-native/icons/trash-2', () => () => null, { virtual: true });
jest.mock('lucide-react-native/icons/plus', () => () => null, { virtual: true });
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: {
    View: jest.requireActual('react-native').View,
    createAnimatedComponent: (component: unknown) => component,
  },
  useSharedValue: (initial: unknown) =>
    jest.requireActual('react').useRef({
      value: initial,
      get() {
        return this.value;
      },
      set(value: unknown) {
        this.value = value;
      },
    }).current,
  useAnimatedStyle: (factory: () => unknown) => factory(),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@/platform', () => ({
  platform: {
    confirmationDialog: { confirm: jest.fn(async () => true) },
    documentPicker: { pickDocument: jest.fn(async () => null) },
    fileSystem: { delete: jest.fn(async () => {}) },
  },
}));

const imported = { fileName: 'added.jpg', uri: 'file:///added.jpg' };
let renderer: ReactTestRenderer;
function action(label: string) {
  return renderer.root.findAllByType(AppButton).find((node) => node.props.label === label)!;
}
async function applyPhoto(label = 'wallpaper.apply') {
  await act(async () => {
    action(label).props.onPress();
  });
}
function tile(label: string) {
  return renderer.root
    .findAllByType(AppButton)
    .find((node) => node.props.accessibilityLabel === label)!;
}
function addButton() {
  return tile('wallpaper.choose_photo');
}
async function render() {
  await act(async () => {
    renderer = create(<ChatWallpaperSettings scope={scope} />);
  });
  act(() => {
    const layout = renderer.root.findAllByType(View).find((node) => node.props.onLayout)!;
    layout.props.onLayout({ nativeEvent: { layout: { width: 400 } } });
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.replaceProperty(platformFlags, 'IS_ELECTRON', false);
  jest.mocked(platform.fileSystem.delete).mockResolvedValue();
  jest.mocked(platform.documentPicker.pickDocument).mockResolvedValue(null);
  mockLocal = { value: null, uri: null, loaded: true, error: false, saving: false };
  mockLocalStore.setState(mockLocal, true);
  wallpaperLibraryStore.setState({
    images: [
      { fileName: 'first.jpg', uri: 'file:///first.jpg' },
      { fileName: 'second.jpg', uri: 'file:///second.jpg' },
    ],
    loaded: true,
    error: false,
    adding: false,
    deleting: null,
  });
  jest.mocked(saveWallpaper).mockImplementation(async (_scope, choice) => {
    mockLocalStore.setState({
      value:
        choice === 'none'
          ? { kind: 'none' }
          : choice === 'inherit' || 'global' in choice
            ? null
            : { kind: 'image', ...choice, library: true },
    });
  });
  jest.mocked(addWallpaperImage).mockResolvedValue(imported);
  jest.mocked(deleteWallpaperImage).mockResolvedValue();
  jest.mocked(platform.confirmationDialog.confirm).mockResolvedValue(true);
});
afterEach(() => {
  act(() => renderer?.unmount());
});

it('keeps the preview and add buttons rounded like their rectangular artwork', async () => {
  await render();
  for (const button of [
    tile('wallpaper.inherit'),
    tile('wallpaper.none'),
    tile('wallpaper.custom_photo 1'),
    addButton(),
  ]) {
    expect(button.props.corner).toBe('lg');
  }
});

it('distinguishes inheritance from no wallpaper even without a global photo', async () => {
  const original = mockGlobal.uri;
  try {
    mockGlobal.uri = null;
    await render();
    expect(tile('wallpaper.inherit').findAllByType(GalleryWide)).toHaveLength(1);
    expect(tile('wallpaper.none').findAllByType(GalleryRemove)).toHaveLength(1);
    await act(async () => {
      tile('wallpaper.none').props.onPress();
    });
    await act(async () => {
      tile('wallpaper.inherit').props.onPress();
    });
    expect(saveWallpaper).toHaveBeenLastCalledWith(scope, 'inherit');
    expect(renderer.root.findAllByType(WallpaperEditor)).toHaveLength(0);
  } finally {
    mockGlobal.uri = original;
  }
});

it.each(['light', 'dark'] as const)(
  'applies a tile immediately without a save button in %s mode',
  async (scheme) => {
    mockScheme = scheme;
    await render();
    const palette = scheme === 'dark' ? darkPalette : lightPalette;
    expect(
      renderer.root
        .findAllByType(View)
        .map((node) => StyleSheet.flatten(node.props.style)?.backgroundColor),
    ).toContain(palette.background);
    expect(tile('wallpaper.inherit').props.accessibilityState.checked).toBe(true);
    await act(async () => {
      tile('wallpaper.none').props.onPress();
    });
    expect(saveWallpaper).toHaveBeenCalledWith(scope, 'none');
    expect(tile('wallpaper.none').props.accessibilityState.checked).toBe(true);
    expect(
      renderer.root.findAllByType(AppButton).some((node) => node.props.label === 'common.save'),
    ).toBe(false);
  },
);

it('previews effects locally, retains a failed draft, and reopens the selected photo', async () => {
  mockScheme = 'dark';
  await render();
  const photo = () => tile('wallpaper.custom_photo 1');
  const slider = () =>
    renderer.root
      .findAllByType(View)
      .find((node) => node.props.accessibilityRole === 'adjustable')!;
  act(() => {
    photo().props.onPress();
  });
  act(() => {
    slider().props.onAccessibilityAction({ nativeEvent: { actionName: 'decrement' } });
    action('wallpaper.blur').props.onPress();
  });
  const themeButton = () =>
    renderer.root
      .findAllByType(IconButton)
      .find((node) => node.props.accessibilityLabel.startsWith('appearance.'))!;
  const theme = themeButton().props.accessibilityLabel;
  expect(theme).toBe('appearance.dark');
  expect(themeButton().props.icon.type).toBe(Moon);
  const sliderStyle = StyleSheet.flatten(slider().props.style);
  expect(sliderStyle.width).toBe('100%');
  expect(sliderStyle.maxWidth).toBeUndefined();
  act(() => {
    themeButton().props.onPress();
  });
  expect(themeButton().props.accessibilityLabel).toBe('appearance.light');
  expect(themeButton().props.icon.type).toBe(Sun);
  const effects = { brightness: 45, blurred: true };
  expect(
    renderer.root.findByType(WallpaperEditor).findByType(WallpaperCanvas).props.effects,
  ).toEqual(effects);
  expect(saveWallpaper).not.toHaveBeenCalled();
  jest.mocked(saveWallpaper).mockRejectedValueOnce(new Error('disk full'));
  await applyPhoto();
  expect(renderer.root.findByType(WallpaperEditor).props.error).toBe('wallpaper.save_failed');
  await applyPhoto();
  expect(saveWallpaper).toHaveBeenLastCalledWith(scope, { fileName: 'first.jpg', ...effects });
  expect(renderer.root.findAllByType(WallpaperEditor)).toHaveLength(0);
  expect(photo().findByType(WallpaperCanvas).props.effects).toMatchObject(effects);
  expect(
    photo()
      .findAllByType(View)
      .some((node) => StyleSheet.flatten(node.props.style)?.borderWidth === 2),
  ).toBe(true);
  act(() => {
    photo().props.onPress();
  });
  expect(slider().props.accessibilityValue.now).toBe(45);
  expect(themeButton().props.accessibilityLabel).toBe(theme);
  expect(action('wallpaper.blur').props.accessibilityState.checked).toBe(true);
});

it('puts none first and edits the inherited photo globally even when already selected', async () => {
  await render();
  expect(renderer.root.findByType(FlatList).props.data.slice(0, 2)).toMatchObject([
    { id: 'none' },
    { id: 'inherit' },
  ]);
  act(() => {
    tile('wallpaper.inherit').props.onPress();
  });
  const editor = renderer.root.findByType(WallpaperEditor);
  expect(editor.props.image.uri).toBe(mockGlobal.uri);
  expect(editor.findByType(WallpaperCanvas).props.effects).toEqual({
    brightness: 32,
    blurred: true,
  });
  act(() => {
    action('wallpaper.blur').props.onPress();
  });
  expect(saveWallpaper).not.toHaveBeenCalled();
  await applyPhoto('wallpaper.apply_global');
  expect(saveWallpaper).toHaveBeenCalledWith(scope, {
    global: { fileName: 'global.jpg', brightness: 32, blurred: false },
  });
  expect(saveWallpaper).toHaveBeenCalledTimes(1);
  expect(tile('wallpaper.inherit').props.accessibilityState.checked).toBe(true);
});

it.each(['light', 'dark'] as const)(
  'restores automatic global brightness after moving back to the %s default',
  async (scheme) => {
    const original = mockGlobal.value;
    mockScheme = scheme;
    mockGlobal.value = { kind: 'image', fileName: 'global.jpg' };
    try {
      await render();
      act(() => {
        tile('wallpaper.inherit').props.onPress();
      });
      const slider = () =>
        renderer.root
          .findAllByType(View)
          .find((node) => node.props.accessibilityRole === 'adjustable')!;
      const adjust = (actionName: string) =>
        act(() => {
          slider().props.onAccessibilityAction({ nativeEvent: { actionName } });
        });
      expect(slider().props.accessibilityValue.now).toBe(scheme === 'light' ? 94 : 6);
      adjust('decrement');
      expect(action('wallpaper.apply_global')).toBeDefined();
      adjust('increment');
      expect(
        renderer.root.findByType(WallpaperEditor).findByType(WallpaperCanvas).props.effects
          .brightness,
      ).toBeUndefined();
      act(() => {
        renderer.root
          .findAllByType(IconButton)
          .find((node) => node.props.accessibilityLabel === 'appearance.' + scheme)!
          .props.onPress();
      });
      expect(slider().props.accessibilityValue.now).toBe(scheme === 'light' ? 6 : 94);
      await applyPhoto('wallpaper.inherit');
      expect(saveWallpaper).toHaveBeenCalledWith(scope, 'inherit');
    } finally {
      mockGlobal.value = original;
    }
  },
);

it('keeps all thumbnails available when switching photos and returning to inheritance', async () => {
  await render();
  await act(async () => {
    tile('wallpaper.custom_photo 1').props.onPress();
  });
  await applyPhoto();
  await act(async () => {
    tile('wallpaper.custom_photo 2').props.onPress();
  });
  await applyPhoto();
  await act(async () => {
    tile('wallpaper.inherit').props.onPress();
  });
  await applyPhoto('wallpaper.inherit');
  expect(saveWallpaper).toHaveBeenLastCalledWith(scope, 'inherit');
  expect(tile('wallpaper.custom_photo 1')).toBeDefined();
  expect(tile('wallpaper.custom_photo 2')).toBeDefined();
  expect(ImagePicker.launchImageLibraryAsync).not.toHaveBeenCalled();
});

it('adds a photo to the library without changing the selected wallpaper', async () => {
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({
    canceled: false,
    assets: [{ uri: 'file:///picked.jpg', width: 100, height: 100 }],
  });
  await render();
  expect(renderer.root.findByType(FlatList).props.data.at(-1).id).toBe('add');
  expect(addButton().props.accessibilityRole).toBe('button');
  await act(async () => {
    addButton().props.onPress();
  });
  expect(addWallpaperImage).toHaveBeenCalledWith('file:///picked.jpg');
  expect(renderer.root.findByType(WallpaperEditor).props.image).toEqual(imported);
  act(() => {
    renderer.root.findByType(WallpaperEditor).props.onClose();
  });
  expect(platform.fileSystem.delete).not.toHaveBeenCalled();
  expect(saveWallpaper).not.toHaveBeenCalled();
  expect(tile('wallpaper.inherit').props.accessibilityState.checked).toBe(true);
});

it('leaves the selection and library unchanged when the picker is cancelled', async () => {
  jest
    .mocked(ImagePicker.launchImageLibraryAsync)
    .mockResolvedValue({ canceled: true, assets: null });
  await render();
  await act(async () => {
    addButton().props.onPress();
  });
  expect(addWallpaperImage).not.toHaveBeenCalled();
  expect(saveWallpaper).not.toHaveBeenCalled();
});

it('shows a failed selection without leaving the gallery and allows retry', async () => {
  jest.mocked(saveWallpaper).mockRejectedValueOnce(new Error('disk full'));
  await render();
  await act(async () => {
    tile('wallpaper.none').props.onPress();
  });
  expect(tile('wallpaper.inherit').props.accessibilityState.checked).toBe(true);
  expect(
    renderer.root
      .findAllByType(AppText)
      .some((node) => node.props.children === 'wallpaper.save_failed'),
  ).toBe(true);
  await act(async () => {
    tile('wallpaper.none').props.onPress();
  });
  expect(tile('wallpaper.none').props.accessibilityState.checked).toBe(true);
});

it('ignores a second selection while the first write is pending', async () => {
  let finish!: () => void;
  jest.mocked(saveWallpaper).mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  await render();
  await act(async () => {
    tile('wallpaper.none').props.onPress();
    tile('wallpaper.custom_photo 1').props.onPress();
  });
  expect(saveWallpaper).toHaveBeenCalledTimes(1);
  await act(async () => {
    finish();
  });
});

it('keeps other artwork at full opacity and mounted during a pending selection', async () => {
  let finish!: () => void;
  jest.mocked(saveWallpaper).mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  await render();
  const artwork = tile('wallpaper.custom_photo 2').props.iconLeft;
  await act(async () => {
    tile('wallpaper.custom_photo 1').props.onPress();
  });
  await applyPhoto();
  expect(tile('wallpaper.custom_photo 1').props.accessibilityState.checked).toBe(true);
  expect(tile('wallpaper.custom_photo 2').findAllByType(ActivityIndicator)).toHaveLength(0);
  expect(tile('wallpaper.custom_photo 2').props.disabled).not.toBe(true);
  expect(tile('wallpaper.custom_photo 2').props.iconLeft).toBe(artwork);
  expect(addButton().props.disabled).toBe(false);
  await act(async () => {
    finish();
  });
});

it('exposes deletion only for library images in Edit mode and confirms before deleting', async () => {
  await render();
  expect(renderer.root.findAllByType(IconButton)).toHaveLength(0);
  act(() => {
    renderer.root
      .findAllByType(AppButton)
      .find((node) => node.props.label === 'common.edit')!
      .props.onPress();
  });
  expect(renderer.root.findAllByType(IconButton)).toHaveLength(2);
  expect(
    renderer.root
      .findAllByType(AppButton)
      .some((node) => node.props.accessibilityLabel === 'wallpaper.choose_photo'),
  ).toBe(false);
  await act(async () => {
    tile('wallpaper.custom_photo 1').props.onPress();
  });
  expect(saveWallpaper).not.toHaveBeenCalled();
  expect(renderer.root.findByType(WallpaperEditor).props.image.fileName).toBe('first.jpg');
  act(() => {
    renderer.root.findByType(WallpaperEditor).props.onClose();
  });
  await act(async () => {
    renderer.root.findAllByType(IconButton)[0].props.onPress();
  });
  expect(platform.confirmationDialog.confirm).toHaveBeenCalledWith(
    expect.objectContaining({ destructive: true }),
  );
  expect(deleteWallpaperImage).toHaveBeenCalledWith('first.jpg');
  act(() => {
    renderer.root
      .findAllByType(AppButton)
      .find((node) => node.props.label === 'common.done')!
      .props.onPress();
  });
  expect(renderer.root.findAllByType(IconButton)).toHaveLength(0);
  expect(addButton()).toBeDefined();
});

it('preserves the library when deleting is cancelled or fails', async () => {
  await render();
  act(() => {
    renderer.root
      .findAllByType(AppButton)
      .find((node) => node.props.label === 'common.edit')!
      .props.onPress();
  });
  jest.mocked(platform.confirmationDialog.confirm).mockResolvedValueOnce(false);
  await act(async () => {
    renderer.root.findAllByType(IconButton)[0].props.onPress();
  });
  expect(deleteWallpaperImage).not.toHaveBeenCalled();
  jest.mocked(deleteWallpaperImage).mockRejectedValueOnce(new Error('database unavailable'));
  await act(async () => {
    renderer.root.findAllByType(IconButton)[0].props.onPress();
  });
  expect(tile('wallpaper.custom_photo 1')).toBeDefined();
  expect(
    renderer.root
      .findAllByType(AppText)
      .some((node) => node.props.children === 'wallpaper.delete_failed'),
  ).toBe(true);
});

it.each([false, true])(
  'cleans up the desktop staged source after importing, including failure=%s',
  async (fails) => {
    jest.replaceProperty(platformFlags, 'IS_ELECTRON', true);
    const uri = 'psstpsst-file://cache/imports/original.heic';
    jest
      .mocked(platform.documentPicker.pickDocument)
      .mockResolvedValue({ uri, name: 'original.heic' });
    if (fails) jest.mocked(addWallpaperImage).mockRejectedValueOnce(new Error('conversion failed'));
    await render();
    await act(async () => {
      addButton().props.onPress();
    });
    expect(addWallpaperImage).toHaveBeenCalledWith(uri);
    expect(platform.fileSystem.delete).toHaveBeenCalledWith(uri, { idempotent: true });
    expect(ImagePicker.launchImageLibraryAsync).not.toHaveBeenCalled();
    expect(addButton().props.disabled).toBe(false);
  },
);

it('keeps the staged source readable until the import has finished', async () => {
  jest.replaceProperty(platformFlags, 'IS_ELECTRON', true);
  const uri = 'psstpsst-file://cache/imports/original.jpg';
  jest
    .mocked(platform.documentPicker.pickDocument)
    .mockResolvedValue({ uri, name: 'original.jpg' });
  let finish!: () => void;
  jest.mocked(addWallpaperImage).mockImplementationOnce(
    () =>
      new Promise<typeof imported>((resolve) => {
        finish = () => resolve(imported);
      }),
  );
  await render();
  await act(async () => {
    addButton().props.onPress();
  });
  expect(platform.fileSystem.delete).not.toHaveBeenCalled();
  await act(async () => {
    finish();
  });
  expect(platform.fileSystem.delete).toHaveBeenCalledWith(uri, { idempotent: true });
});

it('does not import or delete any file when the desktop picker is cancelled', async () => {
  jest.replaceProperty(platformFlags, 'IS_ELECTRON', true);
  await render();
  await act(async () => {
    addButton().props.onPress();
  });
  expect(addWallpaperImage).not.toHaveBeenCalled();
  expect(platform.fileSystem.delete).not.toHaveBeenCalled();
});

it('releases the import control even when staged-source cleanup fails', async () => {
  jest.replaceProperty(platformFlags, 'IS_ELECTRON', true);
  jest
    .mocked(platform.documentPicker.pickDocument)
    .mockResolvedValue({ uri: 'psstpsst-file://cache/imports/original.jpg', name: 'original.jpg' });
  jest.mocked(platform.fileSystem.delete).mockRejectedValueOnce(new Error('file busy'));
  const warning = jest.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    await render();
    await act(async () => {
      addButton().props.onPress();
    });
    expect(warning).toHaveBeenCalled();
    expect(addButton().props.disabled).toBe(false);
    expect(
      renderer.root
        .findAllByType(AppText)
        .some((node) => node.props.children === 'wallpaper.save_failed'),
    ).toBe(false);
  } finally {
    warning.mockRestore();
  }
});
