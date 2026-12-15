import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { StyleSheet, View } from 'react-native';

import { HeaderCorner } from '@/hooks/use-header-top-inset';
import { MediaOverlayRail } from '@/components/common/MediaOverlayRail';
import { IconButton } from '@/components/common/IconButton';
import { spacing, uiDensity } from '@/theme';

import { MediaViewerTopBar } from '../MediaViewerTopBar';

jest.mock('@/components/common/ZoomableImage', () => ({ IMAGE_MAX_SCALE: 4 }));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: {
    View: jest.requireActual('react-native').View,
    createAnimatedComponent: (component: unknown) => component,
  },
  Easing: { bezier: () => (value: number) => value, out: () => (value: number) => value },
  ReduceMotion: { System: 'system' },
  LinearTransition: {
    duration() {
      return this;
    },
    easing() {
      return this;
    },
    reduceMotion() {
      return this;
    },
  },
}));
jest.mock('lucide-react-native/icons/minus', () => ({ __esModule: true, default: () => null }), {
  virtual: true,
});
jest.mock('lucide-react-native/icons/plus', () => ({ __esModule: true, default: () => null }), {
  virtual: true,
});

jest.mock(
  '@solar-icons/react-native/category/arrows-action/Linear/DownloadMinimalistic',
  () => ({ DownloadMinimalistic: () => null }),
  { virtual: true },
);

jest.mock('lucide-react-native/icons/x', () => ({ __esModule: true, default: () => null }), {
  virtual: true,
});

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => ({ 'common.close': 'Close', 'attach.save': 'Save' })[key] ?? key,
  }),
}));

jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (selector: (state: { accent: 'blue' }) => unknown) => selector({ accent: 'blue' }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => mockInsets,
}));
let mockEdge: 'trailing' | 'leading' | null = null;
jest.mock('expo-status-bar', () => ({ useVerticalBarEdgeIOS: () => mockEdge }));
let mockInsets = { top: 12, right: 0, bottom: 0, left: 0 };

describe('MediaViewerTopBar', () => {
  let renderer: ReactTestRenderer | undefined;

  beforeEach(() => {
    mockInsets = { top: 12, right: 0, bottom: 0, left: 0 };
  });

  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = undefined;
    mockEdge = null;
  });

  it('uses the title-bar rail and places close before save', () => {
    act(() => {
      renderer = create(<MediaViewerTopBar onClose={jest.fn()} onSave={jest.fn()} />);
    });

    const bar = renderer!.root.findAllByType(View)[0];
    expect(StyleSheet.flatten(bar.props.style)).toEqual(
      expect.objectContaining({
        top: 12 + spacing.sm,
        start: 0,
        end: 0,
        paddingHorizontal: spacing.lg,
      }),
    );

    const buttons = renderer!.root.findAllByType(IconButton);
    expect(buttons).toHaveLength(2);
    expect(buttons.map((button) => button.props.accessibilityLabel)).toEqual(['Close', 'Save']);
    expect(buttons.every((button) => button.props.variant === 'floating')).toBe(true);
    expect(buttons.every((button) => button.props.size === uiDensity.headerActionSize)).toBe(true);
  });

  it('keeps landscape actions inside symmetric safe gutters', () => {
    mockInsets = { top: 0, bottom: 21, left: 44, right: 0 };
    act(() => {
      renderer = create(<MediaViewerTopBar onClose={jest.fn()} onSave={jest.fn()} />);
    });
    expect(
      StyleSheet.flatten(renderer!.root.findAllByType(View)[0].props.style).paddingHorizontal,
    ).toBe(44 + spacing.lg);
  });

  it('adds one context action between close and save', () => {
    act(() => {
      renderer = create(
        <MediaViewerTopBar
          onClose={jest.fn()}
          onSave={jest.fn()}
          extraAction={{
            symbol: 'GalleryWide',
            accessibilityLabel: 'Show all',
            icon: <View />,
            onPress: jest.fn(),
          }}
        />,
      );
    });

    const buttons = renderer!.root.findAllByType(IconButton);
    expect(buttons.map((button) => button.props.accessibilityLabel)).toEqual([
      'Close',
      'Show all',
      'Save',
    ]);
  });

  it('puts floating modal actions in the rail below the clock', () => {
    mockEdge = 'trailing';
    mockInsets = { top: 0, bottom: 24, left: 0, right: 84 };
    act(() => {
      renderer = create(<MediaViewerTopBar inModal onClose={jest.fn()} onSave={jest.fn()} />);
    });
    const rail = renderer!.root.findByType(MediaOverlayRail);
    expect(rail.props.rail.side).toBe('end');
    const buttons = rail.findAllByType(IconButton);
    expect(buttons.map((button) => button.props.accessibilityLabel)).toEqual(['Close', 'Save']);
    expect(buttons.every((button) => button.props.variant === 'floating')).toBe(true);
  });

  it('keeps the portrait row beside the status corner with equal margins', () => {
    mockInsets = { top: 82, bottom: 24, left: 0, right: 0 };
    act(() => {
      renderer = create(
        <HeaderCorner.Provider value={{ start: 0, end: 144, height: 82 }}>
          <MediaViewerTopBar onClose={jest.fn()} onSave={jest.fn()} />
        </HeaderCorner.Provider>,
      );
    });
    expect(StyleSheet.flatten(renderer!.root.findAllByType(View)[0].props.style)).toMatchObject({
      top: 26,
      paddingHorizontal: 26,
      start: 0,
      end: 144,
    });
  });
});
