import { SystemRail } from '@/components/navigation/SystemRail';
import { router } from 'expo-router';
import * as platformFlags from '@/lib/platform';
import { HeaderCorner } from '@/hooks/use-header-top-inset';
import { Dimensions, Platform, StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { HeaderSearchButton } from '@/components/search/HeaderSearchButton';
import {
  ConversationsHeader,
  useConversationsHeaderClearance,
} from '@/components/conversation/ConversationsHeader';
import { AppButton } from '../AppButton';
import { AppText } from '../AppText';
import { CenteredHeaderTitle } from '../CenteredHeaderTitle';
import { ChromeBackdrop } from '../ChromeBackdrop';
import { ChromeDivider } from '../ChromeDivider';
import { CountBadge } from '../CountBadge';
import { FloatingMaterial } from '../FloatingMaterial';
import { HeaderActionMenuButton } from '../HeaderActionMenuButton';
import { HeaderBackButton } from '../HeaderBackButton';
import { ScreenHeader } from '../ScreenHeader';
import { headerHeight, spacing, uiDensity } from '@/theme';

let mockOnRail = false;
jest.mock('@/components/navigation/SystemRail', () => ({
  useSystemRail: () => mockOnRail,
  SystemRail: () => null,
}));
jest.mock('expo-router', () => ({
  router: { canGoBack: jest.fn(), back: jest.fn() },
}));
jest.mock('lucide-react-native/icons/chevron-left', () => () => null, { virtual: true });
jest.mock('@solar-icons/react-native/category/map/Linear/Radar', () => ({ Radar: () => null }), {
  virtual: true,
});
jest.mock('@solar-icons/react-native/category/map/Linear/Radar2', () => ({ Radar2: () => null }), {
  virtual: true,
});
jest.mock('@/components/common/ChromeBackdrop', () => ({ ChromeBackdrop: () => null }));
jest.mock('../FloatingMaterial', () => ({ FloatingMaterial: () => null }));
jest.mock('../HeaderActionMenuButton', () => ({ HeaderActionMenuButton: () => null }));
jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (selector: (state: { accent: 'blue'; preference: 'light' }) => unknown) =>
    selector({ accent: 'blue', preference: 'light' }),
}));
jest.mock('@/i18n/direction', () => ({
  getLanguageDirection: () => 'ltr',
  useDirectionalIconStyle: () => undefined,
}));

describe('ScreenHeader back navigation', () => {
  let renderer: ReactTestRenderer | undefined;

  beforeEach(() => {
    mockOnRail = false;
    jest.resetAllMocks();
    jest.mocked(router.canGoBack).mockReturnValue(true);
  });

  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = undefined;
    jest.restoreAllMocks();
  });

  function render(onBack?: () => void): () => void {
    act(() => {
      renderer = create(
        <SafeAreaInsetsContext.Provider value={{ top: 0, bottom: 0, left: 0, right: 0 }}>
          <ScreenHeader onBack={onBack} />
        </SafeAreaInsetsContext.Provider>,
      );
    });
    return renderer!.root.findByType(AppButton).props.onPress;
  }

  it('moves in-flow navigation and deep page actions to the rail only when available', () => {
    const onBack = jest.fn(),
      onPress = jest.fn();
    const page = () => (
      <SafeAreaInsetsContext.Provider value={{ top: 0, bottom: 0, left: 0, right: 84 }}>
        <ScreenHeader
          inFlow
          title="Wallet"
          onBack={onBack}
          right={<View testID="inline-action" />}
          railItems={[{ symbol: 'Refresh', label: 'Refresh', onPress }]}
        />
      </SafeAreaInsetsContext.Provider>
    );
    mockOnRail = true;
    act(() => {
      renderer = create(page());
    });
    expect(renderer!.root.findAllByProps({ testID: 'inline-action' })).toHaveLength(0);
    const rail = renderer!.root.findByType(SystemRail);
    expect(rail.props.onBack).toBe(onBack);
    expect(rail.props.items[0].onPress).toBe(onPress);
    mockOnRail = false;
    void act(() => renderer!.update(page()));
    expect(renderer!.root.findAllByType(SystemRail)).toHaveLength(0);
    expect(renderer!.root.findByProps({ testID: 'inline-action' })).toBeTruthy();
  });

  it.each([
    { electron: false, height: 0, gap: 6, rail: true },
    { electron: false, height: 0, gap: 12 },
    { electron: false, height: 82, gap: 12 },
    { electron: true, height: 0, gap: 6 },
  ])(
    'leaves $gap units below Chats actions (desktop=$electron, corner=$height)',
    ({ electron, height, gap, rail = false }) => {
      mockOnRail = rail;
      jest.replaceProperty(platformFlags, 'IS_ELECTRON', electron);
      let clearance = 0;
      function Inbox() {
        clearance = useConversationsHeaderClearance();
        return (
          <ConversationsHeader
            title="Chats"
            actions={[]}
            onSearch={jest.fn()}
            onNearby={jest.fn()}
          />
        );
      }
      act(() => {
        renderer = create(
          <SafeAreaInsetsContext.Provider value={{ top: 24, bottom: 0, left: 0, right: 0 }}>
            <HeaderCorner.Provider value={{ start: 0, end: height ? 144 : 0, height }}>
              <Inbox />
            </HeaderCorner.Provider>
          </SafeAreaInsetsContext.Provider>,
        );
      });
      const row = renderer!.root
        .findAllByType(View)
        .map((v) => StyleSheet.flatten(v.props.style))
        .find((style) => style?.height === headerHeight && style.position === 'absolute');
      expect(row.justifyContent).toBe('center');
      expect(clearance - row.top - (headerHeight + uiDensity.headerActionSize) / 2).toBe(gap);
    },
  );

  it('keeps the Chats gradient behind the title whenever the inbox has rows', () => {
    const renderHeader = (hasRows: boolean) => (
      <SafeAreaInsetsContext.Provider value={{ top: 24, bottom: 0, left: 0, right: 0 }}>
        <ConversationsHeader
          title="Chats"
          frosted={hasRows}
          onSearch={jest.fn()}
          onNearby={jest.fn()}
          actions={[]}
        />
      </SafeAreaInsetsContext.Provider>
    );
    act(() => {
      renderer = create(renderHeader(true));
    });
    expect(renderer!.root.findByType(ChromeBackdrop).props).toMatchObject({
      scrollbarOcclusion: 'top',
      floatingFadeHeight: headerHeight + 24,
      frosted: true,
    });
    act(() => {
      renderer!.update(renderHeader(false));
    });
    expect(renderer!.root.findByType(ChromeBackdrop).props.frosted).toBe(false);
    act(() => {
      renderer!.update(renderHeader(true));
    });
    expect(renderer!.root.findByType(ChromeBackdrop).props.frosted).toBe(true);
  });

  it('extends the backdrop above the title row when the window controls overlay the page', () => {
    act(() => {
      renderer = create(
        <SafeAreaInsetsContext.Provider value={{ top: 0, bottom: 0, left: 0, right: 0 }}>
          <ScreenHeader title="Sign in" topOffset={28} />
        </SafeAreaInsetsContext.Provider>,
      );
    });
    const backdrop = renderer!.root.findByType(ChromeBackdrop);
    expect(StyleSheet.flatten(backdrop.parent?.props.style)).toMatchObject({
      top: 0,
      height: headerHeight + 28,
    });
    expect(backdrop.props.floatingFadeHeight).toBe(headerHeight + 28);
    const row = renderer!.root
      .findAllByType(View)
      .find((view) => StyleSheet.flatten(view.props.style)?.height === headerHeight);
    expect(StyleSheet.flatten(row?.props.style).top).toBe(28);
  });

  it('reserves the safe-area height and paints an opaque backdrop for an in-flow header', () => {
    act(() => {
      renderer = create(
        <SafeAreaInsetsContext.Provider value={{ top: 24, bottom: 0, left: 0, right: 0 }}>
          <ScreenHeader inFlow title="Relays" />
        </SafeAreaInsetsContext.Provider>,
      );
    });
    const backdrop = renderer!.root.findByType(ChromeBackdrop);
    expect(backdrop.props).toEqual({
      frosted: false,
      scrollbarOcclusion: undefined,
      floatingFadeHeight: undefined,
    });
    const container = StyleSheet.flatten(backdrop.parent?.props.style);
    expect(container.height).toBe(headerHeight + 24);
    expect(container.position).toBeUndefined();
  });

  it('returns normally when a back destination exists', () => {
    const press = render();
    act(press);
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  it('ignores a queued press after the session gate unmounts navigation', () => {
    const queuedPress = render();
    act(() => renderer!.unmount());
    renderer = undefined;
    jest.mocked(router.canGoBack).mockReturnValue(false);
    jest.mocked(router.back).mockImplementationOnce(() => {
      throw new Error('Attempted to navigate before mounting the Root Layout component.');
    });

    expect(() => act(queuedPress)).not.toThrow();
    expect(router.back).not.toHaveBeenCalled();
  });

  it('checks again when another press has already returned to the root', () => {
    const press = render();
    act(press);
    jest.mocked(router.canGoBack).mockReturnValue(false);
    act(press);
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  it('keeps custom back actions available without a navigation stack', () => {
    jest.mocked(router.canGoBack).mockReturnValue(false);
    const onBack = jest.fn();
    const press = render(onBack);
    act(press);
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(router.canGoBack).not.toHaveBeenCalled();
    expect(router.back).not.toHaveBeenCalled();
  });

  it('uses the outlined back control and gutter on pushed pages', () => {
    act(() => {
      renderer = create(
        <SafeAreaInsetsContext.Provider value={{ top: 0, bottom: 0, left: 0, right: 0 }}>
          <ScreenHeader title="Settings" />
        </SafeAreaInsetsContext.Provider>,
      );
    });
    const back = renderer!.root.findByType(HeaderBackButton);
    expect(back.findByType(AppButton).props).toMatchObject({
      minimumSize: uiDensity.headerActionSize,
      corner: 'full',
    });
    expect(back.findAllByType(FloatingMaterial)).toHaveLength(1);
    const paddedRow = renderer!.root
      .findAllByType(View)
      .find((view) => StyleSheet.flatten(view.props.style)?.paddingStart === spacing.lg);
    expect(paddedRow?.findAllByType(HeaderBackButton)).toHaveLength(1);
  });

  it.each(['ios', 'android', 'web'] as const)(
    'displays the %s count as plain text and announces the full count',
    (platform) => {
      jest.replaceProperty(Platform, 'OS', platform);
      const onBack = jest.fn();
      act(() => {
        renderer = create(<HeaderBackButton onBack={onBack} unreadCount={102} />);
      });
      const button = renderer!.root.findByType(AppButton);
      const count = button.findByType(AppText);
      expect(button.props).toMatchObject({
        minimumSize: uiDensity.headerActionSize,
        corner: 'full',
        accessibilityValue: { text: expect.stringContaining('102') },
      });
      expect(renderer!.root.findAllByType(CountBadge)).toHaveLength(0);
      expect(count.props).toMatchObject({ children: '99+', 'aria-hidden': true });
      expect(StyleSheet.flatten(count.parent?.props.style)).toMatchObject({
        flexDirection: 'row',
        alignItems: 'center',
        paddingStart: 3,
        paddingEnd: spacing.sm,
      });
      expect(StyleSheet.flatten(count.props.style)).not.toHaveProperty('backgroundColor');
      act(() => {
        button.props.onPress();
      });
      expect(onBack).toHaveBeenCalledTimes(1);

      act(() => {
        renderer!.update(<HeaderBackButton onBack={onBack} unreadCount={0} />);
      });
      expect(renderer!.root.findAllByType(AppText)).toHaveLength(0);
      expect(renderer!.root.findByType(AppButton).props.accessibilityValue).toBeUndefined();
      expect(
        StyleSheet.flatten(renderer!.root.findByType(AppButton).props.iconLeft.props.style),
      ).toMatchObject({ paddingStart: 0, paddingEnd: 0 });
    },
  );

  it('reserves symmetric title space for the larger action group on either side', () => {
    act(() => {
      renderer = create(
        <SafeAreaInsetsContext.Provider value={{ top: 0, bottom: 0, left: 0, right: 0 }}>
          <ScreenHeader
            title="Contacts"
            titleSideInset={72}
            left={<View testID="leading-action" />}
            right={<View testID="wide-action" />}
          />
        </SafeAreaInsetsContext.Provider>,
      );
    });
    const action = renderer!.root.findByProps({ testID: 'wide-action' });
    act(() => {
      action.parent!.props.onLayout({ nativeEvent: { layout: { width: 105 } } });
    });
    expect(renderer!.root.findByType(CenteredHeaderTitle).props.sideInset).toBe(
      105 + spacing.lg + spacing.xs,
    );

    const leading = renderer!.root.findByProps({ testID: 'leading-action' });
    act(() => {
      leading.parent!.props.onLayout({ nativeEvent: { layout: { width: 125 } } });
    });
    expect(renderer!.root.findByType(CenteredHeaderTitle).props.sideInset).toBe(
      125 + spacing.lg + spacing.xs,
    );
  });

  it('passes the remeasured title slot width to embedded controls', () => {
    const renderTitleControl = jest.fn(() => <View testID="embedded-title" />);
    act(() => {
      renderer = create(
        <SafeAreaInsetsContext.Provider value={{ top: 0, bottom: 0, left: 0, right: 0 }}>
          <ScreenHeader
            tabRoot
            renderTitleControl={renderTitleControl}
            right={<View testID="toolbar" />}
          />
        </SafeAreaInsetsContext.Provider>,
      );
    });
    expect(renderTitleControl).not.toHaveBeenCalled();
    expect(renderer!.root.findAllByType(CenteredHeaderTitle)).toHaveLength(0);
    const title = renderer!.root.findAllByType(View).find((node) => node.props.onLayout)!;
    expect(StyleSheet.flatten(title.props.style)).toMatchObject({
      flex: 1,
      minWidth: 0,
      alignItems: 'flex-start',
    });
    expect(title.parent?.findAllByProps({ testID: 'toolbar' }).length).toBeGreaterThan(0);
    for (const width of [272, 196]) {
      act(() => {
        title.props.onLayout({ nativeEvent: { layout: { width } } });
      });
      expect(renderTitleControl).toHaveBeenLastCalledWith(width);
    }
    expect(renderer!.root.findAllByProps({ testID: 'embedded-title' }).length).toBeGreaterThan(0);
  });

  it('uses the same divider-free fade for primary tabs and pushed pages', () => {
    const topInset = 24;
    const header = (tabRoot: boolean) => (
      <SafeAreaInsetsContext.Provider value={{ top: topInset, bottom: 0, left: 0, right: 0 }}>
        <ScreenHeader tabRoot={tabRoot} back={false} title="Chats" />
      </SafeAreaInsetsContext.Provider>
    );
    act(() => {
      renderer = create(header(true));
    });
    const rootPointerEvents = () =>
      StyleSheet.flatten(renderer!.root.findByType(ScreenHeader).findAllByType(View)[0].props.style)
        .pointerEvents;
    expect(rootPointerEvents()).toBe('box-none');
    const backdrop = () => renderer!.root.findByType(ChromeBackdrop).props;
    expect(backdrop()).toMatchObject({
      scrollbarOcclusion: 'top',
      floatingFadeHeight: headerHeight + topInset,
    });
    const tabBackdrop = backdrop();
    expect(renderer!.root.findAllByType(ChromeDivider)).toHaveLength(0);
    expect(renderer!.root.findByType(AppText).props).toMatchObject({
      align: 'start',
      variant: 'title',
      numberOfLines: 1,
    });

    act(() => renderer!.update(header(false)));
    expect(backdrop()).toEqual(tabBackdrop);
    expect(renderer!.root.findAllByType(ChromeDivider)).toHaveLength(0);
    expect(rootPointerEvents()).toBeUndefined();
    expect(renderer!.root.findByType(AppText).props).toMatchObject({
      align: 'center',
      variant: 'subtitle',
    });
    const titleFrame = renderer!.root.findByType(CenteredHeaderTitle).findAllByType(View)[0];
    expect(StyleSheet.flatten(titleFrame.props.style).pointerEvents).toBe('none');
  });

  it('leaves the full gap between translated actions and a reserved status corner', () => {
    const original = Dimensions.get('window');
    try {
      act(() => {
        Dimensions.set({ window: { ...original, width: 669, height: 951 } });
        renderer = create(
          <SafeAreaInsetsContext.Provider value={{ top: 82, bottom: 0, left: 0, right: 0 }}>
            <HeaderCorner.Provider value={{ start: 0, end: 144, height: 82 }}>
              <ScreenHeader title="Import" right={<View testID="clear-all" />} />
            </HeaderCorner.Provider>
          </SafeAreaInsetsContext.Provider>,
        );
      });
      act(() => {
        renderer!.root
          .findByProps({ testID: 'clear-all' })
          .parent!.props.onLayout({ nativeEvent: { layout: { width: 172 } } });
      });
      const { start, end } = renderer!.root.findByType(CenteredHeaderTitle).props.sideInset;
      expect(end).toBe(144 + 26 + 172 + 4);
      expect(669 - start - end).toBeGreaterThan(240);
    } finally {
      act(() => Dimensions.set({ window: original }));
    }
  });

  it('groups Chats Nearby and Add while keeping search independent', () => {
    const onNearby = jest.fn();
    const onSearch = jest.fn();
    const actions = [{ key: 'new-chat', title: 'New chat', icon: null, onPress: jest.fn() }];
    act(() => {
      renderer = create(
        <SafeAreaInsetsContext.Provider value={{ top: 0, bottom: 0, left: 0, right: 0 }}>
          <ConversationsHeader
            title="Chats"
            onSearch={onSearch}
            onNearby={onNearby}
            actions={actions}
          />
        </SafeAreaInsetsContext.Provider>,
      );
    });
    const header = renderer!.root.findByType(ScreenHeader);
    expect(header.props.left).toBeUndefined();
    const menu = header.findByType(HeaderActionMenuButton);
    expect(menu.props).toMatchObject({ items: actions, leadingAction: { onPress: onNearby } });
    act(() => {
      menu.props.leadingAction.onPress();
    });
    expect(onNearby).toHaveBeenCalledTimes(1);
    act(() => {
      header.findByType(HeaderSearchButton).props.onPress();
    });
    expect(onSearch).toHaveBeenCalledTimes(1);
  });

  it('leaves the artwork visible behind the media header', () => {
    act(() => {
      renderer = create(
        <SafeAreaInsetsContext.Provider value={{ top: 0, bottom: 0, left: 0, right: 0 }}>
          <ScreenHeader overMedia title="Preview" />
        </SafeAreaInsetsContext.Provider>,
      );
    });
    expect(renderer!.root.findAllByType(ChromeBackdrop)).toHaveLength(0);
    expect(renderer!.root.findAllByType(ChromeDivider)).toHaveLength(0);
    expect(renderer!.root.findByType(AppButton).props.variant).toBe('floating');
    expect(renderer!.root.findAllByType(FloatingMaterial)).toHaveLength(1);
  });
});
