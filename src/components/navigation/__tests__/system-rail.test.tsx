import type { NativeStackNavigationOptions } from 'expo-router';
import { Dimensions } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { SearchTransition } from '@/components/search/SearchTransition';
import { DisplayDivision } from '@/platform/display-division';
import { IS_IPHONE } from '@/lib/platform';
import { useHeaderLayout, useHeaderTopInset } from '@/hooks/use-header-top-inset';
import { type RailItem, SystemRail, SystemRailProvider, useSystemRail } from '../SystemRail';

let mockEdge: 'leading' | 'trailing' | null = 'trailing';
let mockFocused = true;
let mockTop = 0;
const mockHost = { setOptions: jest.fn<void, [NativeStackNavigationOptions]>() };
const mockTranslate = (key: string) => key;
jest.mock('@/platform/display-division', () => ({ DisplayDivision: () => null }));
jest.mock('expo-router', () => ({
  useIsFocused: () => mockFocused,
  useNavigation: () => mockHost,
}));
jest.mock('expo-status-bar', () => ({ useVerticalBarEdgeIOS: () => mockEdge }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: mockTop }),
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: mockTranslate }) }));

it('moves only the focused outer-edge toolbar and preserves larger system insets', () => {
  const original = Dimensions.get('window');
  let root: ReactTestRenderer | undefined;
  let layout: unknown;
  function Header() {
    layout = { tabs: useSystemRail(true), detail: useSystemRail(), top: useHeaderTopInset() };
    return null;
  }
  const render = (width: number, height: number) =>
    act(() => {
      Dimensions.set({ window: { ...original, width, height } });
      const element = (
        <SystemRailProvider>
          <Header />
        </SystemRailProvider>
      );
      if (root) root.update(element);
      else root = create(element);
    });
  try {
    render(466, 678);
    expect(layout).toEqual({ tabs: true, detail: true, top: 18 });
    render(951, 669);
    expect(layout).toEqual({ tabs: false, detail: true, top: 18 });
    mockEdge = 'leading';
    mockTop = 32;
    render(469, 669);
    expect(layout).toEqual({ tabs: true, detail: true, top: 32 });
    mockEdge = null;
    mockTop = 12;
    render(669, 951);
    expect(layout).toEqual({ tabs: false, detail: false, top: 12 });
  } finally {
    act(() => root?.unmount());
    Dimensions.set({ window: original });
    mockTop = 0;
    mockEdge = 'trailing';
  }
});

it('keeps the native menu up to date without replacing it on every render and removes it on blur', () => {
  const back = jest.fn();
  const first = jest.fn();
  const next = jest.fn();
  const render = (onPress: () => void) => (
    <SystemRailProvider>
      <SystemRail
        onBack={back}
        unread={5}
        items={[
          {
            label: 'Actions',
            symbol: 'Plus',
            menu: [
              { key: 'scan', title: 'Scan', icon: null, systemImage: 'qrcode.viewfinder', onPress },
            ],
          },
        ]}
      />
    </SystemRailProvider>
  );
  let root!: ReactTestRenderer;
  try {
    act(() => {
      root = create(render(first));
    });
    const options = mockHost.setOptions.mock.calls[0][0];
    const props = { tintColor: 'black', canGoBack: true };
    const button = options.unstable_headerLeftItems?.(props)[0];
    const menu = options.unstable_headerRightItems?.(props)[0];
    if (button?.type !== 'button' || menu?.type !== 'menu')
      throw new Error('Expected native actions');
    expect(button.icon).toMatchObject({ type: 'image', tinted: true });
    expect(menu.icon).toMatchObject({ type: 'image', tinted: true });
    expect(button.badge?.value).toBe('5');
    button.onPress();
    expect(back).toHaveBeenCalledTimes(1);
    act(() => root.update(render(next)));
    expect(mockHost.setOptions).toHaveBeenCalledTimes(1);
    const scan = menu.menu.items[0];
    if (scan.type !== 'action') throw new Error('Expected scan action');
    expect(scan.icon).toEqual({ type: 'sfSymbol', name: 'qrcode.viewfinder' });
    scan.onPress();
    expect(first).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
    mockFocused = false;
    act(() => root.update(render(next)));
    expect(mockHost.setOptions).toHaveBeenLastCalledWith(
      expect.objectContaining({ headerShown: false }),
    );
  } finally {
    act(() => root?.unmount());
    mockFocused = true;
  }
});

it('removes resting actions during search and restores them on cancel', () => {
  const render = (active: boolean) => (
    <SystemRailProvider>
      <SearchTransition
        active={active}
        activeContent={null}
        onActivate={jest.fn()}
        onCancel={jest.fn()}
      >
        <SystemRail items={[{ label: 'Add', symbol: 'Plus', onPress: jest.fn() }]} />
      </SearchTransition>
    </SystemRailProvider>
  );
  let root!: ReactTestRenderer;
  try {
    act(() => {
      root = create(render(false));
    });
    expect(mockHost.setOptions).toHaveBeenLastCalledWith(
      expect.objectContaining({ headerShown: true }),
    );
    act(() => root.update(render(true)));
    expect(mockHost.setOptions).toHaveBeenLastCalledWith(
      expect.objectContaining({
        headerShown: false,
        unstable_headerRightItems: undefined,
      }),
    );
    act(() => root.update(render(false)));
    expect(mockHost.setOptions).toHaveBeenLastCalledWith(
      expect.objectContaining({ headerShown: true }),
    );
  } finally {
    act(() => root?.unmount());
  }
});

it('only shares the portrait header with a measured corner and clears it on rotation', () => {
  const original = Dimensions.get('window');
  let root: ReactTestRenderer | undefined;
  let layout: ReturnType<typeof useHeaderLayout> | undefined;
  function Header() {
    layout = useHeaderLayout();
    return null;
  }
  const resize = (width: number, height: number) =>
    act(() => {
      Dimensions.set({ window: { ...original, width, height } });
      const tree = (
        <SystemRailProvider>
          <Header />
        </SystemRailProvider>
      );
      if (root) root.update(tree);
      else root = create(tree);
    });
  const corner = (right: number, height: number) =>
    act(() => {
      root!.root
        .findByType(DisplayDivision!)
        .props.onCornerChange({ nativeEvent: { left: 0, right, height } });
    });
  try {
    mockEdge = null;
    mockTop = 82;
    resize(669, 951);
    expect(layout).toEqual({ top: 82, bottom: 0, start: 0, end: 0 });
    if (IS_IPHONE) {
      corner(144, 82);
      expect(layout).toEqual({ top: 20, bottom: 6, start: 0, end: 144 });
      corner(144, 48);
      expect(layout).toEqual({ top: 82, bottom: 0, start: 0, end: 0 });
      corner(144, 82);
      resize(951, 669);
      resize(669, 951);
      expect(layout).toEqual({ top: 82, bottom: 0, start: 0, end: 0 });
    } else {
      expect(root!.root.findAllByType(DisplayDivision!)).toHaveLength(0);
    }
    resize(393, 852);
    expect(root!.root.findAllByType(DisplayDivision!)).toHaveLength(0);
  } finally {
    act(() => root?.unmount());
    Dimensions.set({ window: original });
    mockTop = 0;
    mockEdge = 'trailing';
  }
});

it('gives the viewer exclusive ownership of the rail until it closes', () => {
  const back = jest.fn(),
    close = jest.fn(),
    save = jest.fn();
  const render = (viewing: boolean, disabled = false) => (
    <SystemRailProvider
      overlay={
        viewing ? (
          <SystemRail
            onClose={close}
            items={[{ label: 'Save', symbol: 'DownloadMinimalistic', onPress: save, disabled }]}
          />
        ) : null
      }
    >
      <SystemRail onBack={back} unread={5} />
    </SystemRailProvider>
  );
  const read = () => {
    const options = mockHost.setOptions.mock.lastCall![0];
    const props = { tintColor: 'black', canGoBack: true };
    const first = options.unstable_headerLeftItems?.(props)[0];
    const action = options.unstable_headerRightItems?.(props)[0];
    if (first?.type !== 'button' || (action && action.type !== 'button'))
      throw new Error('Missing rail button');
    return { first, action };
  };
  let root!: ReactTestRenderer;
  try {
    act(() => {
      root = create(render(false));
    });
    expect(read().first.badge?.value).toBe('5');
    act(() => root.update(render(true, true)));
    const { first, action } = read();
    expect(first.label).toBe('common.close');
    expect(first.badge).toBeUndefined();
    expect(action?.disabled).toBe(true);
    action?.onPress();
    expect(save).not.toHaveBeenCalled();
    act(() => root.update(render(true)));
    read().action?.onPress();
    expect(save).toHaveBeenCalledTimes(1);
    first.onPress();
    expect(close).toHaveBeenCalledTimes(1);
    expect(back).not.toHaveBeenCalled();
    act(() => root.update(render(false)));
    expect(read().first.badge?.value).toBe('5');
    expect(read().action).toBeUndefined();
  } finally {
    act(() => root?.unmount());
  }
});

it('keeps Share but rejects a stale Add when membership syncs in an open rail menu', () => {
  const share = jest.fn(),
    add = jest.fn(),
    remove = jest.fn();
  const render = (added: boolean, scope = 'current') => (
    <SystemRailProvider>
      <SystemRail
        items={[
          {
            label: 'Actions',
            symbol: 'Ellipsis',
            scope,
            menu: [
              { key: 'share', title: 'Share', icon: <></>, onPress: share },
              {
                key: added ? 'remove' : 'add',
                title: added ? 'Remove' : 'Add',
                icon: <></>,
                onPress: added ? remove : add,
              },
            ],
          },
        ]}
      />
    </SystemRailProvider>
  );
  const actions = () => {
    const menu = mockHost.setOptions.mock.lastCall![0].unstable_headerRightItems?.({
      tintColor: 'black',
      canGoBack: true,
    })[0];
    if (menu?.type !== 'menu') throw new Error('Expected native menu');
    // Screens dispatches a menu event by looking up its ID in the latest menu.
    const { prepareHeaderBarButtonItems } = jest.requireActual(
      'react-native-screens/src/components/helpers/prepareHeaderBarButtonItems',
    );
    const [prepared] = prepareHeaderBarButtonItems([menu], 'right');
    return prepared.menu.items as { menuId: string; onPress(): void }[];
  };
  let tree!: ReactTestRenderer;
  try {
    act(() => {
      tree = create(render(false));
    });
    const [pendingShare, pendingAdd] = actions();
    const dispatch = (id: string) =>
      actions()
        .find((row) => row.menuId === id)
        ?.onPress();
    expect(pendingShare.menuId).toEqual(expect.any(String));
    act(() => tree.update(render(true)));
    dispatch(pendingShare.menuId);
    expect(share).toHaveBeenCalledTimes(1);
    dispatch(pendingAdd.menuId);
    pendingAdd.onPress();
    expect(add).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    actions()[1].onPress();
    expect(remove).toHaveBeenCalledTimes(1);
    act(() => tree.update(render(true, 'other')));
    dispatch(pendingShare.menuId);
    pendingShare.onPress();
    expect(share).toHaveBeenCalledTimes(1);
  } finally {
    act(() => tree?.unmount());
  }
});

it('keeps the menu sections, selections, disabled states and destructive actions on the rail', () => {
  const disabled = jest.fn();
  const remove = jest.fn();
  const item: RailItem = {
    label: 'Options',
    symbol: 'Ellipsis',
    menu: [
      { key: 'view', title: 'View', icon: null, disabled: true, selected: true, onPress: disabled },
      {
        key: 'delete',
        title: 'Remove',
        icon: null,
        tone: 'danger',
        separatorBefore: true,
        onPress: remove,
      },
    ],
  };
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <SystemRailProvider>
        <SystemRail items={[item]} />
      </SystemRailProvider>,
    );
  });
  try {
    const menu = mockHost.setOptions.mock.lastCall![0].unstable_headerRightItems?.({
      tintColor: 'black',
      canGoBack: true,
    })[0];
    if (menu?.type !== 'menu') throw new Error('Expected menu');
    const [first, second] = menu.menu.items;
    if (first.type !== 'submenu' || second.type !== 'submenu')
      throw new Error('Missing menu groups');
    const view = first.items[0],
      del = second.items[0];
    if (view.type !== 'action' || del.type !== 'action') throw new Error('Missing menu actions');
    expect(view).toMatchObject({ disabled: true, state: 'on' });
    expect(del.destructive).toBe(true);
    view.onPress();
    del.onPress();
    expect(disabled).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledTimes(1);
  } finally {
    act(() => tree.unmount());
  }
});

it('adds and clears the unread indicator on a native rail button', () => {
  const render = (unreadDot: boolean) => (
    <SystemRailProvider>
      <SystemRail
        items={[{ label: 'Search user', symbol: 'UserPlus', unreadDot, onPress: jest.fn() }]}
      />
    </SystemRailProvider>
  );
  const button = () =>
    mockHost.setOptions.mock.lastCall![0].unstable_headerRightItems?.({
      tintColor: 'black',
      canGoBack: false,
    })[0];
  let tree!: ReactTestRenderer;
  try {
    act(() => {
      tree = create(render(true));
    });
    expect(button()).toMatchObject({
      type: 'button',
      badge: { value: '' },
      accessibilityLabel: 'Search user, conversations.unread',
    });
    act(() => tree.update(render(false)));
    expect(button()).toMatchObject({
      type: 'button',
      badge: undefined,
      accessibilityLabel: 'Search user',
    });
  } finally {
    act(() => tree?.unmount());
  }
});
