import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import Check from 'lucide-react-native/icons/check';
import { AppButton } from '../AppButton';
import { AppText } from '../AppText';
import { IconButton } from '../IconButton';
import { FloatingIconButton } from '../FloatingIconButton';
import { HeaderBackButton } from '../HeaderBackButton';
import { SheetHeader, SheetHeaderButton } from '../SheetHeader';
import { darkPalette, lightPalette, uiDensity } from '@/theme';

let mockPreference: 'light' | 'dark' = 'light';

jest.mock('lucide-react-native/icons/x', () => 'XIcon');
jest.mock('lucide-react-native/icons/check', () => 'CheckIcon');
jest.mock('lucide-react-native/icons/chevron-left', () => 'ChevronLeftIcon');
jest.mock('../FloatingIconButton', () => ({ FloatingIconButton: () => null }));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => (key === 'common.close' ? 'Close' : key),
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
}));

jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (selector: (state: { accent: 'blue'; preference: 'light' | 'dark' }) => unknown) =>
    selector({ accent: 'blue', preference: mockPreference }),
}));

describe('SheetHeader', () => {
  let renderer: ReactTestRenderer | undefined;

  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = undefined;
    mockPreference = 'light';
  });

  it('renders a centered single-line title and a close action', () => {
    const onClose = jest.fn();

    act(() => {
      renderer = create(<SheetHeader title="Message info" onClose={onClose} />);
    });

    const title = renderer!.root.findByType(AppText);
    expect(title.props).toMatchObject({
      align: 'center',
      numberOfLines: 1,
      variant: 'subtitle',
      weight: 'semibold',
      accessibilityRole: 'header',
    });

    const close = renderer!.root.findByType(FloatingIconButton);
    expect(close.props).toMatchObject({
      accessibilityLabel: 'Close',
      size: uiDensity.headerActionSize,
    });
    act(() => {
      void close.props.onPress();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('renders one optional trailing action', () => {
    act(() => {
      renderer = create(
        <SheetHeader
          title="Accounts"
          onClose={() => {}}
          action={
            <SheetHeaderButton
              accent
              accessibilityLabel="Done"
              onPress={() => {}}
              icon={<Check size={uiDensity.headerActionIconSize} />}
            />
          }
        />,
      );
    });

    expect(renderer!.root.findByType(IconButton).props).toMatchObject({
      accessibilityLabel: 'Done',
      variant: 'accent',
      size: uiDensity.headerActionSize,
    });
  });

  it('uses the back action in place of close for a sheet step', () => {
    const onBack = jest.fn();
    const onClose = jest.fn();
    act(() => {
      renderer = create(<SheetHeader title="Custom duration" onClose={onClose} onBack={onBack} />);
    });
    const button = renderer!.root.findByType(AppButton);
    expect(button.props).toMatchObject({
      accessibilityLabel: 'common.back',
      minimumSize: uiDensity.headerActionSize,
    });
    expect(renderer!.root.findByType(HeaderBackButton).props.onBack).toBe(onBack);
    act(() => {
      button.props.onPress();
    });
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each([
    ['light', lightPalette.text],
    ['dark', darkPalette.text],
  ] as const)('uses the %s theme for header chrome', (preference, textColor) => {
    mockPreference = preference;

    act(() => {
      renderer = create(<SheetHeader title="Accounts" onClose={() => {}} />);
    });

    expect(renderer!.root.findByType(FloatingIconButton).props.icon.props.color).toBe(textColor);
  });
});
