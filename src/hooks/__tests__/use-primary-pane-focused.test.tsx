import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { View } from 'react-native';

import { SearchTransition } from '@/components/search/SearchTransition';
import { usePrimaryPaneFocused } from '../use-primary-pane-focused';

let mockWide = true;
let mockFocused = false;
let mockSelected = 'chats';
jest.mock('expo-router/react-navigation', () => ({
  useNavigationState: (select: (state: { index: number; routes: { key: string }[] }) => boolean) =>
    select({
      index: mockSelected === 'chats' ? 0 : 1,
      routes: [{ key: 'chats' }, { key: 'contacts' }],
    }),
}));
jest.mock('expo-router', () => ({
  useIsFocused: () => mockFocused,
  useRoute: () => ({ key: 'chats' }),
}));
jest.mock('@/components/navigation/primary-pane-navigation', () => ({
  usePrimaryPaneNavigation: () => ({ wide: mockWide }),
}));

beforeEach(() => {
  mockWide = true;
  mockFocused = false;
  mockSelected = 'chats';
});

it('keeps primary search active beside a focused detail, then cancels on tab change', () => {
  const onCancel = jest.fn();
  function Search() {
    return (
      <SearchTransition
        active
        focused={usePrimaryPaneFocused()}
        onActivate={() => {}}
        onCancel={onCancel}
        activeContent={<View testID="search-results" />}
      >
        <View />
      </SearchTransition>
    );
  }
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<Search />);
  });
  expect(renderer.root.findByType(SearchTransition).props.focused).toBe(true);
  expect(onCancel).not.toHaveBeenCalled();
  act(() => {
    mockSelected = 'contacts';
    renderer.update(<Search />);
  });
  expect(renderer.root.findByType(SearchTransition).props.focused).toBe(false);
  expect(onCancel).toHaveBeenCalledTimes(1);
  act(() => {
    renderer.unmount();
  });
});

it('uses ordinary route focus in a compact layout and updates when resized', () => {
  let value = false;
  function Probe() {
    value = usePrimaryPaneFocused();
    return null;
  }
  mockWide = false;
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<Probe />);
  });
  expect(value).toBe(false);
  mockFocused = true;
  act(() => {
    renderer.update(<Probe />);
  });
  expect(value).toBe(true);
  mockFocused = false;
  mockWide = true;
  act(() => {
    renderer.update(<Probe />);
  });
  expect(value).toBe(true);
  mockWide = false;
  act(() => {
    renderer.update(<Probe />);
  });
  expect(value).toBe(false);
  act(() => {
    renderer.unmount();
  });
});
