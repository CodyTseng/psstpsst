import { useEffect } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import ChatPage from '@/app/(app)/chat/[key]';
import { getLoadedChatPageRuntime, loadChatPageRuntime } from '../chat-page-runtime-loader';

const mockMount = jest.fn();

jest.mock('expo-router', () => ({ useLocalSearchParams: () => ({ key: 'a'.repeat(64) }) }));
jest.mock('@/components/common/AppScreen', () => {
  const { View } = jest.requireActual('react-native');
  return { AppScreen: () => <View testID="chat-fallback" /> };
});
jest.mock('@/components/marketing/ScreenshotChat', () => ({ ScreenshotChat: () => null }));
jest.mock('@/components/navigation/InvalidRouteRedirect', () => ({
  InvalidRouteRedirect: () => null,
}));
jest.mock('@/stores/screenshot-preview.store', () => ({ useScreenshotPreviewStore: () => false }));
jest.mock('@/lib/perf/chat-open', () => ({ markChatRouteCommit: jest.fn() }));
jest.mock('../chat-page-runtime-loader', () => ({
  getLoadedChatPageRuntime: jest.fn(),
  loadChatPageRuntime: jest.fn(() => new Promise(() => {})),
}));

it('opens an inbox-preloaded chat in its first route commit', () => {
  jest.mocked(getLoadedChatPageRuntime).mockReturnValue(function TestRuntime() {
    useEffect(() => {
      mockMount();
    }, []);
    return <></>;
  });

  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<ChatPage />);
  });
  expect(renderer.root.findAllByProps({ testID: 'chat-fallback' })).toHaveLength(0);
  expect(mockMount).toHaveBeenCalledTimes(1);
  expect(loadChatPageRuntime).not.toHaveBeenCalled();

  jest.mocked(getLoadedChatPageRuntime).mockReturnValue(undefined);
  act(() => {
    renderer.update(<ChatPage />);
  });
  expect(renderer.root.findAllByProps({ testID: 'chat-fallback' })).toHaveLength(0);
  expect(mockMount).toHaveBeenCalledTimes(1);
  act(() => renderer.unmount());
});

it('uses the lazy fallback when the runtime has not loaded', () => {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<ChatPage />);
  });
  expect(renderer.root.findAllByProps({ testID: 'chat-fallback' }).length).toBeGreaterThan(0);
  expect(loadChatPageRuntime).toHaveBeenCalledTimes(1);
  act(() => renderer.unmount());
});
