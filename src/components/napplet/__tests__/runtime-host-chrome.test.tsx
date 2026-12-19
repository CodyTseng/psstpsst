import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import * as platformFlags from '@/lib/platform';
import { ApplicationRuntimePage } from '../ApplicationRuntimePage';
import { ApplicationNavigation } from '../ApplicationNavigation';
import { DesktopTitlebarButton } from '@/components/common/DesktopTitlebarButton';
import { useDesktopWindowTitlebar } from '@/components/common/DesktopWindowFrame';
import { useApplicationNavigation } from '@/hooks/use-application-navigation';
import { ApplicationTaskContext } from '../ApplicationTaskContext';
import { IconButton } from '@/components/common/IconButton';
import { HeaderActionGroup } from '@/components/common/HeaderActionGroup';
import { ScreenHeader } from '@/components/common/ScreenHeader';
import { websiteEntry, type ExploreKind } from '@/services/explore/model';
import { exploreService } from '@/services/explore/service';
import ExploreRunScreen from '@/app/(app)/explore-run';
import { AppScreen } from '@/components/common/AppScreen';
import { BackHandler, View } from 'react-native';
import { ApplicationTaskControls } from '../ApplicationTaskControls';
import { ExploreApplicationSheet } from '../ExploreApplicationSheet';

const mockWebsite = websiteEntry('example.com', 'Article');
let mockKind: ExploreKind = 'website';
let mockAndroidTaskSupported = false;

jest.mock('@/lib/platform', () => ({ __esModule: true, IS_ANDROID: true, IS_ELECTRON: false }));
jest.mock('expo-router', () => ({
  router: { back: jest.fn() },
  useFocusEffect: jest.fn(),
  useLocalSearchParams: () => ({ runId: '1' }),
  useNavigation: () => ({}),
}));
jest.mock('expo-router/react-navigation', () => ({
  useIsFocused: () => true,
  usePreventRemove: jest.fn(),
}));
jest.mock('@/components/common/use-focused-overlay-dismiss', () => ({
  useFocusedOverlayDismiss: jest.fn(),
}));
jest.mock('@/stores/explore.store', () => ({
  useExplore: () => ({
    runId: 1,
    entry: { ...mockWebsite, kind: mockKind },
    account: 'account',
    containerId: 'page',
    surfaces: ['page'],
  }),
}));
jest.mock('@/stores/napplet.store', () => ({ useNapplets: () => ({}) }));
jest.mock('@/services/explore/service', () => ({
  exploreService: { openInWindow: jest.fn(async () => {}) },
}));
jest.mock('@/platform/napplet-surface', () => ({ NappletSurface: () => null }));
jest.mock('../ExploreApplicationSheet', () => ({ ExploreApplicationSheet: () => null }));
jest.mock('lucide-react-native/icons/chevron-left', () => () => null);
jest.mock('lucide-react-native/icons/x', () => () => null);
jest.mock('lucide-react-native/icons/ellipsis', () => () => null);
jest.mock('@/hooks/use-application-navigation', () => ({
  useApplicationNavigation: jest.fn(() => ({ canGoBack: false, canGoForward: false })),
}));
jest.mock('@/platform', () => ({
  platform: {
    napplet: {
      get tasks() {
        return mockAndroidTaskSupported ? {} : undefined;
      },
    },
  },
}));
jest.mock('@/platform/napplet-appearance', () => ({ useNappletAppearance: () => undefined }));
jest.mock('@/components/common/DesktopWindowFrame', () => ({
  useDesktopWindowTitlebar: jest.fn(),
}));
jest.mock('@/components/common/AppScreen', () => ({
  AppScreen: ({
    children,
    windowOverlay,
  }: {
    children: React.ReactNode;
    windowOverlay?: React.ReactNode;
  }) => (
    <>
      {children}
      {windowOverlay}
    </>
  ),
}));
jest.mock('@/components/common/ScreenHeader', () => ({ ScreenHeader: () => null }));
jest.mock('@/components/common/IconButton', () => ({ IconButton: () => null }));
jest.mock('@/components/common/HeaderActionGroup', () => ({ HeaderActionGroup: () => null }));
jest.mock('@/components/common/AppText', () => ({ AppText: () => null }));
jest.mock('@/components/common/AppButton', () => ({ AppButton: () => null }));
jest.mock('../ApplicationIcon', () => ({ APPLICATION_ICON_SIZE: 64, ApplicationIcon: () => null }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('@/theme', () => ({
  ThemeColorsContext: jest.requireActual('react').createContext(null),
  desktopChrome: { titlebarButtonSize: 24 },
  radius: { lg: 16 },
  shadow: { float: {} },
  spacing: { xs: 4, sm: 8, lg: 16, xl: 24 },
  uiDensity: { headerActionSize: 36, headerActionIconSize: 20 },
  useThemeColors: () => ({ text: 'text' }),
}));

beforeEach(() => {
  jest.mocked(useApplicationNavigation).mockReturnValue({ canGoBack: false, canGoForward: false });
});

it.each<[string | null, ExploreKind, boolean]>([
  [null, 'website', true],
  [null, 'napp', true],
  ['task', 'website', false],
  ['task', 'nsite', false],
  ['task', 'napp', false],
  ['task', 'napplet', false],
])('shows navigation/menu chrome for host=%s, kind=%s: %s', (task, kind, header) => {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      <ApplicationTaskContext.Provider value={task}>
        <ApplicationRuntimePage
          application={{ title: 'Page', description: '', required: [], servers: [], kind }}
          menuEnabled
          onClose={() => {}}
          onMore={() => {}}
          onRetry={() => {}}
        >
          <View testID="document" />
        </ApplicationRuntimePage>
      </ApplicationTaskContext.Provider>,
    );
  });
  expect(renderer.root.findAllByType(ScreenHeader)).toHaveLength(header ? 1 : 0);
  expect(renderer.root.findByType(AppScreen).props.edges).toEqual(
    task ? ['top', 'bottom'] : ['bottom'],
  );
  if (header) expect(renderer.root.findByType(ScreenHeader).props.inFlow).toBe(true);
  const viewport = renderer.root.findByProps({ testID: 'document' }).parent!;
  expect(viewport.props.style.marginTop ?? 0).toBe(0);
  act(() => renderer.unmount());
});

it('keeps More as the single trailing action and disables it while opening a window', () => {
  let renderer!: ReactTestRenderer;
  const onMore = jest.fn();
  const render = (openingWindow = false) => (
    <ApplicationRuntimePage
      title="Website"
      menuEnabled
      openingWindow={openingWindow}
      onClose={() => {}}
      onMore={onMore}
      onRetry={() => {}}
    />
  );
  act(() => {
    renderer = create(render());
  });
  const action = () => renderer.root.findByType(ScreenHeader).props.right;
  expect(action().type).toBe(IconButton);
  expect(action().props.accessibilityLabel).toBe('applications.runtime_more');
  act(() => {
    action().props.onPress();
  });
  expect(onMore).toHaveBeenCalledTimes(1);
  act(() => renderer.update(render(true)));
  expect(action().props.disabled).toBe(true);
  act(() => renderer.unmount());
});

it.each(['android', 'electron'] as const)(
  'keeps %s Back and Open in New Window in place as availability changes',
  async (platform) => {
    const android = jest.replaceProperty(platformFlags, 'IS_ANDROID', platform === 'android');
    const electron = jest.replaceProperty(platformFlags, 'IS_ELECTRON', platform === 'electron');
    const onBack = jest.fn(async () => {}),
      onOpenWindow = jest.fn(),
      onMore = jest.fn();
    const render = (openingWindow = false, navigationBlocked = false) => (
      <ApplicationRuntimePage
        title="Website"
        containerId="page"
        menuEnabled
        application={{
          title: 'Website',
          description: '',
          required: [],
          servers: [],
          kind: 'website',
        }}
        openingWindow={openingWindow}
        navigationBlocked={navigationBlocked}
        onOpenWindow={onOpenWindow}
        onBack={onBack}
        onClose={() => {}}
        onMore={onMore}
        onRetry={() => {}}
      />
    );
    let renderer: ReactTestRenderer | undefined;
    try {
      await act(async () => {
        renderer = create(render());
      });
      const header = () => renderer!.root.findByType(ScreenHeader).props;
      const left = () => header().left.props.children;
      const right = () => header().right.props.children;
      expect(header().left.type).toBe(HeaderActionGroup);
      expect(header().right.type).toBe(HeaderActionGroup);
      expect(left()[1].props.enabled).toBe(false);
      expect(header().titleSideInset).toBe(88);
      await act(async () => {
        left()[1].props.onBack();
      });
      expect(onBack).not.toHaveBeenCalled();

      const [open, more] = right();
      expect([open.props.accessibilityLabel, more.props.accessibilityLabel]).toEqual([
        'applications.open_in_new_window',
        'applications.runtime_more',
      ]);
      expect(open.props.disabled).toBe(false);
      act(() => {
        open.props.onPress();
        more.props.onPress();
      });
      expect(onOpenWindow).toHaveBeenCalledTimes(1);
      expect(onMore).toHaveBeenCalledTimes(1);

      jest
        .mocked(useApplicationNavigation)
        .mockReturnValue({ canGoBack: true, canGoForward: false });
      await act(async () => {
        renderer!.update(render());
      });
      expect(header().titleSideInset).toBe(88);
      expect(left()[1].props.enabled).toBe(true);
      await act(async () => {
        left()[1].props.onBack();
      });
      expect(onBack).toHaveBeenCalledTimes(1);

      await act(async () => {
        renderer!.update(render(true));
      });
      expect(left()[1].props.enabled).toBe(false);
      expect(
        right().map((button: { props: { disabled: boolean } }) => button.props.disabled),
      ).toEqual([true, true]);
      await act(async () => {
        renderer!.update(render(false, true));
      });
      expect(right()[0].props.disabled).toBe(true);
    } finally {
      act(() => renderer?.unmount());
      electron.restore();
      android.restore();
    }
  },
);

it.each([false, true])(
  'keeps only host controls in independent runtimes: windowed=%s',
  (windowed) => {
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(
        <ApplicationTaskContext.Provider value={windowed ? null : 'task'}>
          <ApplicationRuntimePage
            title="Website"
            windowed={windowed}
            menuEnabled
            onClose={() => {}}
            onMore={() => {}}
            onRetry={() => {}}
          />
        </ApplicationTaskContext.Provider>,
      );
    });
    expect(renderer.root.findAllByType(IconButton)).toHaveLength(windowed ? 0 : 3);
    expect(renderer.root.findAllByType(ApplicationTaskControls)).toHaveLength(windowed ? 0 : 1);
    expect(renderer.root.findAllByType(ScreenHeader)).toHaveLength(0);
    act(() => renderer.unmount());
  },
);

it.each([true, false])(
  'shows the Android website window action only when supported: %s',
  async (supported) => {
    mockAndroidTaskSupported = supported;
    jest.mocked(exploreService.openInWindow).mockClear();
    let renderer: ReactTestRenderer | undefined;
    try {
      await act(async () => {
        renderer = create(<ExploreRunScreen />);
      });
      const { left, right } = renderer!.root.findByType(ScreenHeader).props;
      expect(left.props.children[1].props.enabled).toBe(false);
      expect(renderer!.root.findByType(ScreenHeader).props.title).toBe('Article');
      expect(renderer!.root.findByType(ExploreApplicationSheet).props.entry.title).toBe('Article');
      expect(renderer!.root.findByType(ExploreApplicationSheet).props.onOpenWindow).toBeUndefined();
      if (supported) {
        const open = right.props.children[0];
        expect(open.props.accessibilityLabel).toBe('applications.open_in_new_window');
        await act(async () => {
          await open.props.onPress();
        });
        expect(exploreService.openInWindow).toHaveBeenCalledWith(1, 'page');
      } else {
        expect(right.props.accessibilityLabel).toBe('applications.runtime_more');
        expect(exploreService.openInWindow).not.toHaveBeenCalled();
      }
    } finally {
      act(() => renderer?.unmount());
      mockAndroidTaskSupported = false;
    }
  },
);

describe.each(['napp', 'website', 'nsite'] as const)('%s runtime', (kind) => {
  it.each([true, false])(
    'keeps controls on the rail until the mounted sheet opens (history %s)',
    (canGoBack) => {
      mockKind = kind;
      const android = jest.replaceProperty(platformFlags, 'IS_ANDROID', false);
      jest.mocked(useApplicationNavigation).mockReturnValue({ canGoBack, canGoForward: false });
      let renderer!: ReactTestRenderer;
      const header = () => renderer.root.findByType(ScreenHeader).props;
      const sheet = () => renderer.root.findByType(ExploreApplicationSheet).props;
      try {
        act(() => {
          renderer = create(<ExploreRunScreen />);
        });
        expect(sheet().page).toBeNull();
        expect(header().railClose).toEqual(expect.any(Function));
        const expected = [...(canGoBack ? ['common.back'] : []), 'applications.runtime_more'];
        const labels = () => header().railItems.map((item: { label: string }) => item.label);
        expect(labels()).toEqual(expected);
        act(() => {
          header().railItems.at(-1).onPress();
        });
        expect(sheet().page).toBe('about');
        expect(header().railClose).toBeUndefined();
        expect(header().railItems).toBeUndefined();
        act(() => {
          sheet().onPageChange(null);
        });
        expect(labels()).toEqual(expected);
        expect(header().railClose).toEqual(expect.any(Function));
      } finally {
        act(() => renderer?.unmount());
        android.restore();
        mockKind = 'website';
      }
    },
  );
});

it('expands Android task controls, navigates once, and collapses before opening More', async () => {
  jest.mocked(useApplicationNavigation).mockReturnValue({ canGoBack: true, canGoForward: false });
  const onBack = jest.fn(async () => {}),
    onMore = jest.fn();
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(
      <ApplicationTaskContext.Provider value="task">
        <ApplicationRuntimePage
          containerId="page"
          menuEnabled
          onBack={onBack}
          onClose={() => {}}
          onMore={onMore}
          onRetry={() => {}}
        />
      </ApplicationTaskContext.Provider>,
    );
  });
  const controls = () => renderer.root.findByType(ApplicationTaskControls);
  const open = () => {
    act(() => {
      controls().findAllByType(IconButton)[0].props.onPress();
    });
  };
  open();
  expect(controls().findAllByType(IconButton)).toHaveLength(3);
  expect(controls().findByType(ApplicationNavigation).props.enabled).toBe(true);
  await act(async () => {
    controls().findByType(ApplicationNavigation).props.onBack();
  });
  expect(onBack).toHaveBeenCalledTimes(1);
  expect(controls().findByProps({ importantForAccessibility: 'no-hide-descendants' })).toBeTruthy();
  open();
  act(() => {
    controls().findAllByType(IconButton).at(-1)!.props.onPress();
  });
  expect(onMore).toHaveBeenCalledTimes(1);
  expect(controls().findByProps({ importantForAccessibility: 'no-hide-descendants' })).toBeTruthy();
  act(() => renderer.unmount());
});

it('consumes system Back while expanded and hides task controls behind host overlays', () => {
  const remove = jest.fn();
  const listener = jest.spyOn(BackHandler, 'addEventListener').mockReturnValue({ remove });
  let renderer!: ReactTestRenderer;
  const render = (navigationBlocked = false, active = true) => (
    <ApplicationTaskContext.Provider value="task">
      <ApplicationRuntimePage
        containerId="page"
        active={active}
        navigationBlocked={navigationBlocked}
        menuEnabled
        onClose={() => {}}
        onMore={() => {}}
        onRetry={() => {}}
      />
    </ApplicationTaskContext.Provider>
  );
  act(() => {
    renderer = create(render());
  });
  act(() => {
    renderer.root.findAllByType(IconButton)[0].props.onPress();
  });
  const back = listener.mock.calls.at(-1)![1];
  act(() => {
    expect(back({ type: 'hardwareBackPress', timeStamp: 0 })).toBe(true);
  });
  expect(remove).toHaveBeenCalled();
  expect(
    renderer.root.findByProps({ importantForAccessibility: 'no-hide-descendants' }),
  ).toBeTruthy();
  act(() => renderer.update(render(true)));
  expect(renderer.root.findByType(ApplicationTaskControls).props.active).toBe(false);
  act(() => renderer.update(render(false, false)));
  expect(renderer.root.findByType(ApplicationTaskControls).props.active).toBe(false);
  act(() => renderer.unmount());
  listener.mockRestore();
});

it('shows Close at the root and groups Close with Back while there is history', async () => {
  let renderer!: ReactTestRenderer;
  const onBack = jest.fn(async () => {}),
    onClose = jest.fn();
  const render = () => (
    <ApplicationRuntimePage
      containerId="page"
      title="A very long page title"
      menuEnabled
      onBack={onBack}
      onClose={onClose}
      onMore={() => {}}
      onRetry={() => {}}
    />
  );
  await act(async () => {
    renderer = create(render());
  });
  const header = () => renderer.root.findByType(ScreenHeader).props;
  expect(header().left.type).toBe(IconButton);
  expect(header().left.props.accessibilityLabel).toBe('common.close');
  expect(header().titleSideInset).toBe(36 + 16);

  jest.mocked(useApplicationNavigation).mockReturnValue({ canGoBack: true, canGoForward: true });
  await act(async () => {
    renderer.update(render());
  });
  expect(header().left.type).toBe(HeaderActionGroup);
  const [close, back] = header().left.props.children;
  expect([close.type, back.type]).toEqual([IconButton, ApplicationNavigation]);
  expect(back.props.enabled).toBe(true);
  await act(async () => {
    back.props.onBack();
  });
  expect(onBack).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
  act(() => {
    close.props.onPress();
  });
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(header().titleSideInset).toBe(36 * 2 + 16);
  act(() => renderer.unmount());
});

it('allows Back at a child root and blocks it while a host overlay is open', async () => {
  let renderer!: ReactTestRenderer;
  const onBack = jest.fn(async () => {});
  const render = (navigationBlocked = false) => (
    <ApplicationRuntimePage
      containerId="child"
      menuEnabled
      canReturnToParent
      navigationBlocked={navigationBlocked}
      onBack={onBack}
      onClose={() => {}}
      onMore={() => {}}
      onRetry={() => {}}
    />
  );
  await act(async () => {
    renderer = create(render());
  });
  const navigation = () => renderer.root.findByType(ScreenHeader).props.left.props.children[1];
  expect(navigation().props.enabled).toBe(true);
  await act(async () => {
    navigation().props.onBack();
  });
  expect(onBack).toHaveBeenCalledTimes(1);
  await act(async () => {
    renderer.update(render(true));
  });
  expect(navigation().props.enabled).toBe(false);
  await act(async () => {
    navigation().props.onBack();
  });
  expect(onBack).toHaveBeenCalledTimes(1);
  act(() => renderer.unmount());
});

it('publishes window navigation with its measured width to the single native titlebar', () => {
  jest.mocked(useApplicationNavigation).mockReturnValue({ canGoBack: true, canGoForward: true });
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      <ApplicationRuntimePage
        windowed
        containerId="page"
        title="Long window title"
        menuEnabled
        onBack={() => {}}
        onClose={() => {}}
        onMore={() => {}}
        onRetry={() => {}}
      />,
    );
  });
  expect(useDesktopWindowTitlebar).toHaveBeenLastCalledWith(
    expect.objectContaining({
      title: 'Long window title',
      navigationWidth: 24,
      navigation: expect.objectContaining({
        type: DesktopTitlebarButton,
        props: expect.objectContaining({ symbol: 'back' }),
      }),
      actions: expect.objectContaining({
        type: DesktopTitlebarButton,
        props: expect.objectContaining({ symbol: 'more' }),
      }),
    }),
  );
  act(() => renderer.unmount());
});
