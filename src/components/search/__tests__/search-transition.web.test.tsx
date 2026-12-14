/** @jest-environment jsdom */
import { act, type ReactNode } from 'react';

import { SearchTransition } from '../SearchTransition';

jest.mock('react-native', () => {
  const web = jest.requireActual('react-native-web/dist/cjs');
  return {
    ...web,
    Platform: { OS: 'web' },
    // Hold the fade in progress while checking the actual DOM attributes.
    Animated: { ...web.Animated, timing: () => ({ start: jest.fn(), stop: jest.fn() }) },
  };
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(globalThis, 'fetch', {
  configurable: true,
  writable: true,
  value: jest.fn(),
});
type DomRoot = { render(node: ReactNode): void; unmount(): void };
const { createRoot } = jest.requireActual<{ createRoot(container: Element): DomRoot }>(
  'react-dom/client',
);

it('excludes hidden layers from keyboard navigation through the real RN Web views', () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  function render(active: boolean, contentActive: boolean) {
    act(() =>
      root.render(
        <SearchTransition
          active={active}
          contentActive={contentActive}
          activeContent={
            <button type="button" id="result">
              Open result
            </button>
          }
          activeChrome={
            <button type="button" id="close">
              Close search
            </button>
          }
          onActivate={jest.fn()}
          onCancel={jest.fn()}
        >
          <button type="button" id="nearby">
            Nearby
          </button>
        </SearchTransition>,
      ),
    );
  }

  try {
    render(false, false);
    const nearby = container.querySelector('#nearby')!;
    expect(nearby.closest('[inert]')).toBeNull();

    render(true, true);
    expect(nearby.closest('[inert]')?.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector('#result')?.closest('[inert]')).toBeNull();
    expect(container.querySelector('#close')?.closest('[inert]')).toBeNull();

    render(false, false);
    expect(nearby.closest('[inert]')).toBeNull();
    expect(container.querySelector('#nearby')).toBe(nearby);
    expect(
      container.querySelector('#result')?.closest('[inert]')?.getAttribute('aria-hidden'),
    ).toBe('true');
    expect(container.querySelector('#close')?.closest('[inert]')?.getAttribute('aria-hidden')).toBe(
      'true',
    );
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});
