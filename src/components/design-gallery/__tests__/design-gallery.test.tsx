import { FlatList, StatusBar } from 'react-native';
import { Circle } from 'react-native-svg';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import DesignGalleryRoute from '@/app/(app)/design-gallery';
import {
  HeaderActionMenuButton,
  type HeaderActionMenuButtonItem,
} from '@/components/common/HeaderActionMenuButton';
import { ColorPickerSheet } from '@/components/common/ColorPickerSheet';
import { IconButton } from '@/components/common/IconButton';
import { IdentityListItem } from '@/components/common/IdentityListItem';
import { RadioIndicator } from '@/components/common/radio-indicator';
import { SelectionDot } from '@/components/common/SelectionDot';
import { ListRow } from '@/components/common/ListRow';
import { TimeOfDayPicker } from '@/components/common/TimeOfDayPicker';
import { OptionGroup } from '@/components/common/OptionGroup';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { Toggle } from '@/components/common/Toggle';
import { SearchBar } from '@/components/search/SearchBar';
import { designGalleryTranslations } from '@/i18n/design-gallery';
import { resolveAccentPair } from '@/theme/accents';
import { componentExamples } from '../examples';
import { tokenExamples } from '../tokens';

jest.mock('@/components/common/SegmentedControl', () => ({ SegmentedControl: () => null }));
jest.mock('@/components/common/Toggle', () => ({ Toggle: () => null }));
jest.mock('@/components/search/SearchBar', () => ({ SearchBar: () => null }));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => {
      const labels: Record<string, string> =
        jest.requireActual<typeof import('@/i18n/design-gallery')>('@/i18n/design-gallery')
          .designGalleryTranslations.zh!;
      return labels[key.replace(/^design_gallery\./, '')] ?? key;
    },
    i18n: { language: 'zh' },
  }),
}));
jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (selector: (state: object) => unknown) =>
    selector({ accent: 'blue', preference: 'light' }),
}));
jest.mock('expo-router', () => ({
  useFocusEffect: jest.fn(),
  Color: { ios: { separator: { semantic: ['separatorColor'] } } },
}));
jest.mock('@/lib/navigation', () => ({ backSafely: jest.fn() }));
jest.mock('@/platform', () => ({ platform: {} }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: jest.requireActual('react-native').View },
  useSharedValue: (value: unknown) => ({ value }),
  useAnimatedStyle: () => ({}),
}));
jest.mock(
  '@solar-icons/react-native/category/security/Linear/Scanner',
  () => ({ Scanner: () => null }),
  { virtual: true },
);
jest.mock('@/components/chat/ChatContactPrompt', () => ({ ChatContactPrompt: () => null }));
jest.mock('@/components/chat/MessageAppearancePreview', () => ({
  MessageAppearancePreview: () => null,
}));
jest.mock('@/components/common/BottomSheet', () => ({ BottomSheet: () => null }));
jest.mock('@/components/common/ColorPickerSheet', () => ({ ColorPickerSheet: () => null }));
jest.mock('@/components/common/InputDialog', () => ({ InputDialog: () => null }));
jest.mock('@/components/common/NearbyBadge', () => ({ NearbyBadge: () => null }));
jest.mock('@/components/common/NoteToSelfAvatar', () => ({ NoteToSelfAvatar: () => null }));
jest.mock('@/components/common/QrCode', () => ({ QrCode: () => null }));
jest.mock('@/components/common/SelfBadge', () => ({ SelfBadge: () => null }));
jest.mock('@/components/common/SortableUrlList', () => ({ SortableUrlList: () => null }));
jest.mock('@/components/common/TimeOfDayPicker', () => ({
  TimeOfDayPicker: () => null,
  formatMinutes: (value: number) => String(value),
}));

describe('design gallery', () => {
  let renderer: ReactTestRenderer;
  const labels = designGalleryTranslations.zh!;
  const previous = process.env.EXPO_PUBLIC_APP_ENV;
  beforeEach(async () => {
    process.env.EXPO_PUBLIC_APP_ENV = 'development';
    await act(async () => {
      renderer = create(<DesignGalleryRoute />);
    });
  });
  afterEach(() => {
    act(() => renderer.unmount());
    if (previous === undefined) delete process.env.EXPO_PUBLIC_APP_ENV;
    else process.env.EXPO_PUBLIC_APP_ENV = previous;
  });

  async function select(key: string) {
    const items: HeaderActionMenuButtonItem[] = renderer.root
      .findAllByType(HeaderActionMenuButton)
      .find((button) => button.props.label === labels.options)!.props.items;
    await act(async () => {
      items.find((item) => item.key === key)!.onPress();
    });
  }

  it.each(['QrScanButton', 'QrShareButton'])(
    'shows the shared floating style once for %s',
    async (query) => {
      const root = renderer.root;
      await act(async () => {
        root.findByType(SearchBar).props.onChangeText(query);
      });
      const floating = root
        .findByType(FlatList)
        .findAllByType(IconButton)
        .filter((button) => button.props.variant === 'floating');
      expect(floating).toHaveLength(1);
      expect(floating[0].props.shape).not.toBe('square');
    },
  );

  it('keeps a single adjustable segment example independent of the other controls', () => {
    const root = renderer.root;
    const names = [...componentExamples, ...tokenExamples].flatMap((example) => example.names);
    expect(new Set(names).size).toBe(names.length);
    expect(root.findAllByType(SegmentedControl)).toHaveLength(1);
    act(() => {
      root.findByType(SegmentedControl).props.onChange('discover');
      root
        .findAllByType(Toggle)
        .find((toggle) => toggle.props.accessibilityLabel === labels.compact)!
        .props.onValueChange(true);
    });
    expect(root.findByType(SegmentedControl).props).toMatchObject({
      compact: true,
      value: 'discover',
    });
    expect(root.findByType(OptionGroup).props.value).toBe('24h');
  });

  it.each(['light', 'dark'])('matches single and multiple selection in %s mode', async (theme) => {
    await select(theme);
    const root = renderer.root;
    const contact = root.findByType(IdentityListItem);
    const options = root.findByType(OptionGroup);
    const circles = (indicator: typeof contact) =>
      indicator.findAllByType(Circle).map((circle) => circle.props);

    for (const selected of [true, false]) {
      const dot = contact.findByType(SelectionDot);
      const radio = options
        .findAllByType(RadioIndicator)
        .find((item) => item.props.selected === selected)!;
      expect(dot.props.selected).toBe(selected);
      expect(circles(dot)).toHaveLength(selected ? 2 : 1);
      expect(circles(dot)).toEqual(circles(radio));
      if (selected) {
        act(() => {
          contact.props.onPress();
        });
      }
    }
    expect(options.props.value).toBe('24h');
  });

  it.each(['Toggle', '禁用'])(
    'keeps the disabled switch visible when filtering by %s',
    async (query) => {
      const root = renderer.root;
      await act(async () => {
        root.findByType(SearchBar).props.onChangeText(query);
      });
      expect(root.findAllByType(Toggle).filter((toggle) => toggle.props.disabled)).toHaveLength(1);
    },
  );

  it('finds localized states and reflects picker changes in the preview rows', async () => {
    const root = renderer.root;
    const filter = async (query: string) => {
      await act(async () => {
        root.findByType(SearchBar).props.onChangeText(query);
      });
    };
    await filter('禁用');
    expect(
      root.findByType(FlatList).props.data.map((entry: { title: string }) => entry.title),
    ).toEqual(['design_gallery.button_examples', 'design_gallery.fields', 'design_gallery.list']);
    await filter('颜色选择器');
    const row = (title: string) =>
      root.findAllByType(ListRow).find((item) => item.props.title === title)!;
    act(() => {
      row(labels.color_picker).props.onPress();
    });
    const colors = resolveAccentPair('blue');
    const custom = { ...colors, light: colors.dark };
    act(() => {
      root.findByType(ColorPickerSheet).props.onApply(custom);
    });
    expect(row(labels.color_picker).props.value).toBe(custom.light.color);
    act(() => {
      row('date_time.title').props.onPress();
    });
    act(() => {
      root.findByType(TimeOfDayPicker).props.onConfirm(640);
    });
    expect(row('date_time.title').props.value).toBe('640');
  });

  it('filters styles and preserves the query while switching preview themes', async () => {
    const root = renderer.root;
    const search = () => root.findByType(SearchBar);
    act(() => {
      search().props.onChangeText('  accentTEXT ');
    });
    expect(
      root.findByType(FlatList).props.data.map((entry: { title: string }) => entry.title),
    ).toEqual(['design_gallery.button_examples']);
    expect(root.findAllByType(SegmentedControl)).toHaveLength(0);
    await select('dark');
    expect(root.findByType(StatusBar).props.barStyle).toBe('light-content');
    expect(search().props.value).toBe('  accentTEXT ');
    await select('tokens');
    expect(search().props.value).toBe('');
    expect(root.findByType(FlatList).props.data).toEqual(tokenExamples);
    expect(root.findAllByProps({ children: 'floatingSeparator' }).length).toBeGreaterThan(0);
    await select('system');
    expect(root.findByType(StatusBar).props.barStyle).toBe('dark-content');
    await select('components');
    expect(root.findByType(FlatList).props.data).toEqual(componentExamples);
  });
});
