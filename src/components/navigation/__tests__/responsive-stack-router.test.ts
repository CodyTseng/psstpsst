import { createSeededNavigationState } from 'expo-router/build/global-state/createSeededNavigationState';
import { StackActions } from 'expo-router/react-navigation';

import {
  getPrimaryPaneBaseState,
  isDuplicateActivePush,
  isPrimaryPaneResetAction,
  PRIMARY_PANE_RESET_MARKER,
  PRIMARY_ROUTE_NAME,
  responsiveStackRouter,
  shouldKeepDetailFocused,
} from '../responsive-stack-router';

type Router = ReturnType<typeof responsiveStackRouter>;

function applyAction(router: Router, ...args: Parameters<Router['getStateForAction']>) {
  const result = router.getStateForAction(...args);
  if (typeof result === 'string') throw new Error(result);
  return result.state;
}

function seed(routeNames: string[], target?: Parameters<typeof createSeededNavigationState>[0]) {
  const layout = {
    type: 'layout',
    dynamic: null,
    route: '(app)',
    contextKey: './(app)/_layout.tsx',
    loadRoute: () => ({ unstable_settings: { anchor: PRIMARY_ROUTE_NAME } }),
    children: routeNames.map((route) => ({
      route,
      type: 'route',
      children: [],
      dynamic: null,
      contextKey: route,
      loadRoute: () => ({}),
    })),
  } satisfies Parameters<typeof createSeededNavigationState>[1];
  return createSeededNavigationState(target, layout, 'app');
}

describe('responsive stack router', () => {
  const state = {
    index: 1,
    routes: [
      { key: 'tabs', name: '(tabs)' },
      { key: 'chat', name: 'chat/[pubkey]' },
    ],
  };

  it('keeps the current detail when the persistent primary route receives child focus', () => {
    expect(shouldKeepDetailFocused(state, 'tabs')).toBe(true);
  });

  it('allows ordinary detail focus changes', () => {
    expect(shouldKeepDetailFocused(state, 'chat')).toBe(false);
  });

  it('does not intercept primary focus when the primary route is already active', () => {
    expect(shouldKeepDetailFocused({ ...state, index: 0 }, 'tabs')).toBe(false);
  });

  it('returns from message search to the original chat and keeps its parameters', () => {
    const router = responsiveStackRouter({ initialRouteName: PRIMARY_ROUTE_NAME });
    const options = {
      routeNames: [PRIMARY_ROUTE_NAME, 'chat/[key]', 'chat-search/[key]'],
      routeParamList: {},
      routeGetIdList: {},
    };
    type RouterState = Parameters<typeof router.getStateForAction>[0];
    let current = seed(options.routeNames) as RouterState;
    const params = { key: 'peer', transport: 'proximity', from: 'requests' };
    current = applyAction(
      router,
      current,
      StackActions.push('chat/[key]', params),
      options,
    ) as RouterState;
    const chat = current.routes[current.index];
    current = applyAction(
      router,
      current,
      StackActions.push('chat-search/[key]', params),
      options,
    ) as RouterState;
    const focus = { focus: 'message', focusOrderAt: '100' };
    const result = applyAction(
      router,
      current,
      StackActions.popTo(chat.name, focus, { merge: true }),
      options,
    );
    expect(result?.routes).toHaveLength(2);
    expect(result?.routes[1]).toMatchObject({ key: chat.key, params: { ...params, ...focus } });
  });

  it('recognizes only marked pushes as atomic primary-pane resets', () => {
    expect(
      isPrimaryPaneResetAction({
        type: 'PUSH',
        payload: { name: 'appearance', singular: PRIMARY_PANE_RESET_MARKER },
      }),
    ).toBe(true);
    expect(
      isPrimaryPaneResetAction({
        type: 'PUSH',
        payload: { name: 'appearance', singular: () => 'primary-pane-detail' },
      }),
    ).toBe(false);
    expect(isPrimaryPaneResetAction({ type: 'REPLACE', payload: {} })).toBe(false);
  });

  it('recognizes a push to the exact active route as a no-op', () => {
    const activeState = {
      index: 1,
      routes: [
        { key: 'tabs', name: '(tabs)' },
        { key: 'alice', name: 'chat/[key]', params: { key: 'alice' } },
      ],
    };

    expect(
      isDuplicateActivePush(activeState, {
        type: 'PUSH',
        payload: { name: 'chat/[key]', params: { key: 'alice' } },
      }),
    ).toBe(true);
    expect(
      isDuplicateActivePush(activeState, {
        type: 'PUSH',
        payload: { name: 'chat/[key]', params: { key: 'bob' } },
      }),
    ).toBe(false);
  });

  it('keeps only one route when the same destination is pushed twice', () => {
    const router = responsiveStackRouter({ initialRouteName: PRIMARY_ROUTE_NAME });
    const options = {
      routeNames: [PRIMARY_ROUTE_NAME, 'chat/[key]'],
      routeParamList: {},
      routeGetIdList: {},
    };
    type RouterState = Parameters<typeof router.getStateForAction>[0];
    type RouterAction = Parameters<typeof router.getStateForAction>[1];
    let routerState = seed(options.routeNames) as RouterState;
    const push = {
      type: 'PUSH',
      payload: { name: 'chat/[key]', params: { key: 'alice' } },
    } as RouterAction;

    routerState = applyAction(router, routerState, push, options) as RouterState;
    const afterFirstPush = routerState;
    routerState = applyAction(router, routerState, push, options) as RouterState;

    expect(routerState).toBe(afterFirstPush);
    expect(routerState.routes).toHaveLength(2);
  });

  it('restores the persistent primary route when hydrating a detail deep link', () => {
    const options = {
      routeNames: [PRIMARY_ROUTE_NAME, 'chat/[key]'],
      routeParamList: {},
      routeGetIdList: {},
    };
    const routerState = seed(options.routeNames, {
      stale: true,
      routes: [{ name: 'chat/[key]', params: { key: 'alice' } }],
    });

    expect(routerState.routes.map((route) => route.name)).toEqual([
      PRIMARY_ROUTE_NAME,
      'chat/[key]',
    ]);
    expect(routerState.index).toBe(1);
    expect(routerState.routes[1]?.params).toEqual({ key: 'alice' });
  });

  it('removes every detail route while preserving the primary route', () => {
    const deepState = {
      index: 3,
      routes: [
        { key: 'tabs', name: '(tabs)' },
        { key: 'account', name: 'account' },
        { key: 'encryption', name: 'encryption-key' },
        { key: 'appearance', name: 'appearance' },
      ],
    };

    expect(getPrimaryPaneBaseState(deepState)).toEqual({
      index: 0,
      routes: [{ key: 'tabs', name: '(tabs)' }],
    });
  });

  it('atomically reduces a deep detail history to primary plus the pushed destination', () => {
    const router = responsiveStackRouter({ initialRouteName: PRIMARY_ROUTE_NAME });
    const options = {
      routeNames: [PRIMARY_ROUTE_NAME, 'account', 'encryption-key', 'appearance'],
      routeParamList: {},
      routeGetIdList: {},
    };
    type RouterState = Parameters<typeof router.getStateForAction>[0];
    type RouterAction = Parameters<typeof router.getStateForAction>[1];
    const apply = (state: RouterState, action: RouterAction) =>
      applyAction(router, state, action, options) as RouterState;
    let routerState = seed(options.routeNames) as RouterState;
    routerState = apply(routerState, { type: 'PUSH', payload: { name: 'account' } });
    routerState = apply(routerState, { type: 'PUSH', payload: { name: 'encryption-key' } });
    const markedPush = {
      type: 'PUSH',
      payload: { name: 'appearance', singular: PRIMARY_PANE_RESET_MARKER },
    } as RouterAction;
    routerState = apply(routerState, markedPush);

    expect(routerState.routes.map((route) => route.name)).toEqual([
      PRIMARY_ROUTE_NAME,
      'appearance',
    ]);
  });
});

it('clears earlier chats even when the shared destination is already active', () => {
  const router = responsiveStackRouter({ initialRouteName: PRIMARY_ROUTE_NAME });
  const options = {
    routeNames: [PRIMARY_ROUTE_NAME, 'chat/[key]'],
    routeParamList: {},
    routeGetIdList: {},
  };
  type State = Parameters<typeof router.getStateForAction>[0];
  type Action = Parameters<typeof router.getStateForAction>[1];
  let state = seed(options.routeNames) as State;
  state = applyAction(
    router,
    state,
    { type: 'PUSH', payload: { name: 'chat/[key]', params: { key: 'old' } } },
    options,
  ) as State;
  state = applyAction(
    router,
    state,
    { type: 'PUSH', payload: { name: 'chat/[key]', params: { key: 'target' } } },
    options,
  ) as State;
  state = applyAction(
    router,
    state,
    {
      type: 'PUSH',
      payload: {
        name: 'chat/[key]',
        params: { key: 'target' },
        singular: PRIMARY_PANE_RESET_MARKER,
      },
    } as Action,
    options,
  ) as State;
  expect(state.routes.map((route) => route.name)).toEqual([PRIMARY_ROUTE_NAME, 'chat/[key]']);
  expect(state.routes[1].params).toEqual({ key: 'target' });
});
