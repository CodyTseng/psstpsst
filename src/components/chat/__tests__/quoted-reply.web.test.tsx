/** @jest-environment jsdom */
import { act, type ReactNode } from 'react';

import { QuotedReply } from '../QuotedReply';

jest.mock('react-native', () => jest.requireActual('react-native-web/dist/cjs'));
jest.mock(
  'lucide-react-native/icons/x',
  () =>
    function MockCloseIcon({ size, viewBox }: { size: number; viewBox?: string }) {
      return <svg width={size} height={size} viewBox={viewBox} />;
    },
);
jest.mock('@/components/common/AppText', () => ({
  AppText: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}));
jest.mock('@/components/common/IconButton', () => ({
  IconButton: ({ size, icon }: { size: number; icon: ReactNode }) => (
    <button style={{ width: size }}>{icon}</button>
  ),
}));
jest.mock('@/theme', () => ({
  radius: { sm: 8 },
  spacing: { xs: 4, '2xl': 32 },
  useThemeColors: () => ({
    accent: '#2867c7',
    accentForeground: '#fff',
    insetFill: '#ddd',
    text: '#131313',
    textMuted: '#555',
  }),
}));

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

it('keeps the composer cancel button outside the quote action and caps bubble quotes', () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const quote = {
    senderName: 'You',
    contentPreview: 'A long quote '.repeat(20),
    onPress: jest.fn(),
  };

  try {
    act(() =>
      root.render(
        <QuotedReply
          {...quote}
          bare
          onCancel={jest.fn()}
          cancelSize={28}
          cancelIconSize={18}
          cancelInset={4}
          style={{ paddingStart: 14 }}
        />,
      ),
    );
    expect(getComputedStyle(container.firstElementChild!).maxWidth).toBe('');
    expect(container.querySelector('button')?.style.width).toBe('28px');
    expect(container.querySelector('[tabindex]')?.contains(container.querySelector('button'))).toBe(
      false,
    );
    const glyph = container.querySelector('svg');
    expect(glyph?.getAttribute('width')).toBe('18');
    expect(glyph?.getAttribute('height')).toBe('18');
    expect(glyph?.hasAttribute('viewBox')).toBe(false);

    act(() => root.render(<QuotedReply {...quote} />));
    expect(getComputedStyle(container.firstElementChild!).maxWidth).toBe('100%');
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});
