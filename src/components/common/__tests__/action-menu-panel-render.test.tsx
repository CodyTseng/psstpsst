import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Dimensions, Modal, Platform, StyleSheet, View } from 'react-native';

import { MATERIAL_TONES } from '@/theme/palette';
import * as platformFlags from '@/lib/platform';
import { darkPalette, lightPalette, spacing, useSurfaceShadow } from '@/theme';

import { AppText } from '../AppText';
import {
  ACTION_MENU_METRICS,
  ActionMenuPanel,
  actionMenuChromeHeight,
  actionMenuHeight,
} from '../ActionMenuPanel';
import { InteractivePressable } from '../InteractivePressable';
import { ContextMenu, ContextMenuOverlay } from '../ContextMenu';
import { FloatingIconButton } from '../FloatingIconButton';
import { FloatingMaterial } from '../FloatingMaterial';
import { HeaderActionMenuButton } from '../HeaderActionMenuButtonFallback';
import { HeaderActionMenuButton as IOSHeaderActionMenuButton } from '../HeaderActionMenuButton.ios';
import { HeaderMenuGlyph } from '../HeaderMenuGlyph';

let mockLanguage = 'en';
let mockInsets = { top: 0, right: 0, bottom: 0, left: 0 };
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => mockInsets }));
jest.mock('expo-router', () => ({
  Color: { ios: { separator: 'native-separator' } },
  useFocusEffect: jest.fn(),
}));
jest.mock('../FloatingIconButton', () => ({ FloatingIconButton: 'FloatingIconButton' }));
jest.mock('expo-modules-core', () => ({
  ...jest.requireActual('expo-modules-core'),
  requireOptionalNativeModule: () => null,
}));

const mockThemeState: {
  accent: 'blue';
  preference: 'light' | 'dark';
} = { accent: 'blue', preference: 'light' };

jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (selector: (state: typeof mockThemeState) => unknown) => selector(mockThemeState),
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ i18n: { resolvedLanguage: mockLanguage } }),
}));

describe('ActionMenuPanel interaction feedback', () => {
  let renderer: ReactTestRenderer | undefined;

  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = undefined;
  });

  it.each([
    ['android', 'touch', 15],
    ['electron', 'pointer', 9],
  ] as const)(
    'balances the inner row padding and keeps a four-unit panel inset on %s',
    (platform, density, rowPadding) => {
      const android = jest.replaceProperty(platformFlags, 'IS_ANDROID', platform === 'android');
      const electron = jest.replaceProperty(platformFlags, 'IS_ELECTRON', platform === 'electron');
      const ios = jest.replaceProperty(platformFlags, 'IS_IOS', false);
      try {
        const items = [{ key: 'first', title: 'First', icon: null, onPress: jest.fn() }];
        act(() => {
          renderer = create(<ActionMenuPanel density={density} items={items} />);
        });
        const material = renderer!.root.findByType(FloatingMaterial);
        expect(material.props.fillColor).toBeUndefined();
        const views = renderer!.root.findAllByType(View);
        const container = views.find(
          (view) => StyleSheet.flatten(view.props.style)?.paddingVertical === 4,
        );
        expect(StyleSheet.flatten(container?.props.style)).toMatchObject({
          paddingHorizontal: 4,
          paddingVertical: 4,
        });
        const row = renderer!.root.findByType(InteractivePressable);
        expect(row.props.style).toMatchObject({
          height: ACTION_MENU_METRICS[density].rowHeight,
          marginHorizontal: 0,
          paddingHorizontal: rowPadding,
        });
        expect(row.props.children({ pressed: true }).props.children[0].props.style).toMatchObject({
          top: 0,
          bottom: 0,
          left: 0,
          right: 0,
        });
        expect(actionMenuHeight(items, density)).toBe(ACTION_MENU_METRICS[density].rowHeight + 8);
      } finally {
        act(() => renderer?.unmount());
        renderer = undefined;
        ios.restore();
        electron.restore();
        android.restore();
      }
    },
  );

  it.each([
    ['pointer', 'light', lightPalette],
    ['touch', 'dark', darkPalette],
  ] as const)(
    'uses the same inset capsule for press and hover in %s %s menus',
    (density, scheme, palette) => {
      mockThemeState.preference = scheme;
      const onPress = jest.fn();
      act(() => {
        renderer = create(
          <ActionMenuPanel
            density={density}
            items={[{ key: 'first', title: 'First', icon: null, onPress }]}
          />,
        );
      });

      const row = () =>
        renderer!.root.find(
          (node) =>
            typeof node.props.onPointerEnter === 'function' &&
            typeof node.props.children === 'function',
        );
      const highlight = (pressed: boolean) => row().props.children({ pressed }).props.children[0];
      const metrics = ACTION_MENU_METRICS[density];
      const inset =
        platformFlags.IS_ANDROID || platformFlags.IS_ELECTRON ? 0 : metrics.highlightInset;
      expect(highlight(false)).toBeNull();
      expect(row().props.style({ pressed: false })[1].height).toBe(metrics.rowHeight);

      const pressed = highlight(true).props.style;
      expect(pressed).toMatchObject({
        top: inset,
        bottom: inset,
        left: inset,
        right: inset,
        borderRadius: (metrics.rowHeight - 2 * inset) / 2,
        backgroundColor: palette.interactionOverlay,
        pointerEvents: 'none',
      });
      act(() => {
        row().props.onPointerEnter({ nativeEvent: { pointerType: 'mouse' } });
      });
      expect(highlight(false).props.style).toEqual(pressed);
      act(() => {
        row().props.onPointerLeave({ nativeEvent: { pointerType: 'mouse' } });
      });
      expect(highlight(false)).toBeNull();
      act(() => {
        row().props.onPress();
      });
      expect(onPress).toHaveBeenCalledTimes(1);
    },
  );
  it.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('uses the danger palette for application removal in %s mode', (scheme, palette) => {
    mockThemeState.preference = scheme;
    act(() => {
      renderer = create(
        <ActionMenuPanel
          items={[
            {
              key: 'remove-app',
              title: 'Remove app',
              tone: 'danger',
              icon: null,
              onPress: jest.fn(),
            },
          ]}
        />,
      );
    });
    expect(renderer!.root.findByType(AppText).props.style.color).toBe(palette.danger);
  });

  it('shares a gentle shadow with notices in light mode and updates when appearance changes', () => {
    function ShadowExample() {
      const noticeShadow = useSurfaceShadow('notice');
      return (
        <View testID="notice-shadow" style={noticeShadow}>
          <ActionMenuPanel items={[]} />
        </View>
      );
    }
    const menu = () =>
      renderer!.root.findAllByType(View).find((node) => node.props.accessibilityViewIsModal)!;
    const notice = () =>
      renderer!.root.findAllByType(View).find((node) => node.props.testID === 'notice-shadow')!;

    mockThemeState.preference = 'light';
    act(() => {
      renderer = create(<ShadowExample />);
    });
    expect(StyleSheet.flatten(menu().props.style).boxShadow).toBe(
      '0px 2px 8px rgba(0, 0, 0, 0.07)',
    );
    expect(StyleSheet.flatten(menu().props.style).boxShadow).toBe(notice().props.style.boxShadow);
    expect(StyleSheet.flatten(menu().props.style).elevation).toBeUndefined();

    mockThemeState.preference = 'dark';
    act(() => {
      renderer!.update(<ShadowExample />);
    });
    expect(StyleSheet.flatten(menu().props.style).boxShadow).toBe(
      '0px 6px 16px rgba(0, 0, 0, 0.12)',
    );
    expect(notice().props.style.boxShadow).toBe('0px 8px 24px rgba(0, 0, 0, 0.18)');
  });

  it.each([
    [27, { boxShadow: undefined, elevation: 2 }],
    [28, { boxShadow: '0px 2px 8px rgba(0, 0, 0, 0.07)', elevation: undefined }],
  ])('draws one light shadow on Android API %s', (api, expected) => {
    const platform = jest.replaceProperty(Platform, 'OS', 'android');
    const version = jest.spyOn(Platform, 'Version', 'get').mockReturnValue(api);
    try {
      mockThemeState.preference = 'light';
      act(() => {
        renderer = create(<ActionMenuPanel items={[]} />);
      });
      const menu = renderer!.root
        .findAllByType(View)
        .find((node) => node.props.accessibilityViewIsModal)!;
      const { boxShadow, elevation } = StyleSheet.flatten(menu.props.style);
      expect({ boxShadow, elevation }).toEqual(expected);
    } finally {
      version.mockRestore();
      platform.restore();
    }
  });

  it('does not offer pointer feedback for a disabled command', () => {
    act(() => {
      renderer = create(
        <ActionMenuPanel
          items={[{ key: 'mute', title: 'Mute', icon: null, onPress: jest.fn(), disabled: true }]}
        />,
      );
    });
    const row = renderer!.root.findByType(InteractivePressable);
    expect(row.props.disabled).toBe(true);
    expect(row.props.accessibilityState.disabled).toBe(true);
    expect(row.props.style.opacity).toBe(0.5);
    expect(row.props.children({ pressed: true }).props.children[0]).toBeNull();
  });

  it.each(['touch', 'pointer'] as const)(
    'renders and measures equal space around %s group separators',
    (density) => {
      const items = [
        { key: 'a', title: 'Copy', icon: null, onPress: jest.fn(), separatorBefore: true },
        { key: 'b', title: 'Share', icon: null, onPress: jest.fn() },
        { key: 'c', title: 'Delete', icon: null, onPress: jest.fn(), separatorBefore: true },
      ];
      act(() => {
        renderer = create(<ActionMenuPanel density={density} items={items} />);
      });
      const separators = renderer!.root
        .findAllByType(View)
        .map((view) => StyleSheet.flatten(view.props.style))
        .filter(
          (style) =>
            style?.height === StyleSheet.hairlineWidth && style.marginHorizontal === spacing.sm,
        );
      expect(separators).toHaveLength(1);
      expect(separators[0].marginVertical).toBe(4);
      expect(actionMenuHeight(items, density)).toBe(
        actionMenuChromeHeight() +
          3 * ACTION_MENU_METRICS[density].rowHeight +
          StyleSheet.hairlineWidth +
          8,
      );
    },
  );

  it('uses the platform separator in both system and overridden appearances', () => {
    const items = [
      { key: 'copy', title: 'Copy', icon: null, onPress: jest.fn() },
      { key: 'delete', title: 'Delete', icon: null, onPress: jest.fn(), separatorBefore: true },
    ];
    const separatorColor = () =>
      renderer!.root
        .findAllByType(View)
        .map((view) => StyleSheet.flatten(view.props.style))
        .find(
          (style) =>
            style?.height === StyleSheet.hairlineWidth && style.marginHorizontal === spacing.sm,
        )?.backgroundColor;
    try {
      act(() => {
        renderer = create(<ActionMenuPanel items={items} />);
      });
      expect(separatorColor()).toBe(
        Platform.OS === 'ios' ? 'native-separator' : MATERIAL_TONES.light.separator,
      );
      mockThemeState.preference = 'dark';
      act(() => {
        renderer!.update(<ActionMenuPanel items={items} />);
      });
      expect(separatorColor()).toBe(
        Platform.OS === 'ios' ? MATERIAL_TONES.dark.glassSeparator : MATERIAL_TONES.dark.separator,
      );
    } finally {
      mockThemeState.preference = 'light';
    }
  });
});

describe('anchored action menu placement', () => {
  const items = [{ key: 'copy', title: 'Copy', icon: null, onPress: jest.fn() }];
  const margin = ACTION_MENU_METRICS.touch.edgeMargin;
  const { width, height } = Dimensions.get('window');
  let renderer: ReactTestRenderer;

  afterEach(() => {
    act(() => renderer?.unmount());
    mockLanguage = 'en';
    mockInsets = { top: 0, right: 0, bottom: 0, left: 0 };
    jest.mocked(View.prototype.measureInWindow).mockReset();
    jest.restoreAllMocks();
  });

  it.each([
    [0, 'floating'],
    [24, 'floating'],
    [24, 'plain'],
  ] as const)(
    'opens below the measured Android header button with top inset %i and %s material',
    (inset, variant) => {
      jest.replaceProperty(Platform, 'OS', 'android');
      mockInsets.top = inset;
      const y = inset + 8;
      jest
        .mocked(View.prototype.measureInWindow)
        .mockImplementation((callback) => callback(width - 56, y, 40, 40));
      act(() => {
        renderer = create(
          <HeaderActionMenuButton
            label="Chat actions"
            items={items}
            symbol="ellipsis"
            variant={variant}
          />,
        );
      });
      const trigger = renderer.root.findByType(FloatingIconButton);
      expect(trigger.props.variant).toBe(variant);
      expect(trigger.props.icon.type).toBe(HeaderMenuGlyph);
      expect(trigger.props.icon.props.symbol).toBe('ellipsis');
      act(() => {
        trigger.props.onPress();
      });
      expect(renderer.root.findByType(ContextMenu).props.anchor.y).toBe(y + 40 + spacing.xs);
    },
  );

  it.each(['plus', 'ellipsis'] as const)(
    'dismisses the iOS %s menu on a backdrop tap without running a command',
    (symbol) => {
      jest.replaceProperty(Platform, 'OS', 'ios');
      const command = jest.fn();
      jest
        .mocked(View.prototype.measureInWindow)
        .mockImplementation((callback) => callback(width - 56, 70, 40, 40));
      act(() => {
        renderer = create(
          <IOSHeaderActionMenuButton
            label="Header actions"
            symbol={symbol}
            variant="plain"
            items={[{ key: 'scan', title: 'Scan', icon: null, onPress: command }]}
          />,
        );
      });
      act(() => {
        renderer.root.findByType(FloatingIconButton).props.onPress();
      });
      const overlay = renderer.root.findByType(Modal).findByType(ContextMenuOverlay);
      const backdrop = overlay
        .findAllByType(InteractivePressable)
        .find((pressable) => pressable.props.accessible === false);
      act(() => {
        backdrop!.props.onPress();
      });
      expect(renderer.root.findAllByType(Modal)).toHaveLength(0);
      expect(command).not.toHaveBeenCalled();
    },
  );

  it('runs an iOS menu command once the modal has finished dismissing', () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const calls: string[] = [];
    const scan = { key: 'scan', title: 'Scan', icon: null, onPress: () => calls.push('scan') };
    act(() => {
      renderer = create(
        <ContextMenu
          anchor={{ x: width - 16, y: 110 }}
          density="touch"
          items={[scan]}
          onClose={() => calls.push('close')}
        />,
      );
    });
    act(() => {
      renderer.root.findByType(ActionMenuPanel).props.onSelect(scan);
    });
    const modal = renderer.root.findByType(Modal);
    expect(modal.props.visible).toBe(false);
    expect(calls).toEqual([]);
    act(() => {
      modal.props.onDismiss();
      modal.props.onDismiss();
    });
    expect(calls).toEqual(['close', 'scan']);
  });

  it('dismisses a header menu on a secondary click without forwarding the click', () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    jest
      .mocked(View.prototype.measureInWindow)
      .mockImplementation((callback) => callback(width - 56, 20, 40, 40));
    act(() => {
      renderer = create(<HeaderActionMenuButton label="Actions" items={items} />);
    });
    act(() => {
      renderer.root.findByType(FloatingIconButton).props.onPress();
    });
    const backdrop = renderer.root
      .findByType(ContextMenuOverlay)
      .findAllByType(InteractivePressable)
      .find((pressable) => pressable.props.accessible === false)!;
    const timeout = jest.spyOn(globalThis, 'setTimeout');
    const event = {
      clientX: 40,
      clientY: 45,
      preventDefault: jest.fn(),
      stopPropagation: jest.fn(),
    };
    act(() => {
      backdrop.props.onContextMenu(event);
    });
    expect(event.preventDefault).toHaveBeenCalled();
    expect(event.stopPropagation).toHaveBeenCalled();
    expect(renderer.root.findAllByType(ContextMenu)).toHaveLength(0);
    expect(timeout).not.toHaveBeenCalled();
  });

  it('supports iPad landscape and remeasures the header anchor after rotation', () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const window = Dimensions.get('window');
    const screen = Dimensions.get('screen');
    const measure = jest.mocked(View.prototype.measureInWindow);
    measure.mockImplementation((callback) => callback(768 - 56, 68, 40, 40));
    try {
      act(() => Dimensions.set({ window: { ...window, width: 768, height: 1024 }, screen }));
      act(() => {
        renderer = create(
          <HeaderActionMenuButton label="New chat or scan" items={items} variant="plain" />,
        );
      });
      const tap = () =>
        act(() => {
          renderer.root.findByType(FloatingIconButton).props.onPress();
        });
      tap();
      expect(renderer.root.findByType(Modal).props.supportedOrientations).toEqual([
        'portrait',
        'portrait-upside-down',
        'landscape',
      ]);
      act(() => Dimensions.set({ window: { ...window, width: 1024, height: 768 }, screen }));
      expect(renderer.root.findAllByType(Modal)).toHaveLength(0);
      measure.mockImplementation((callback) => callback(1024 - 56, 28, 40, 40));
      tap();
      expect(renderer.root.findByType(ContextMenu).props.anchor).toEqual({
        x: 1024 - 16,
        y: 68 + spacing.xs,
      });
    } finally {
      act(() => Dimensions.set({ window, screen }));
    }
  });

  it.each(['en', 'ar'])(
    'anchors a window-edge menu below the trailing control in %s',
    (language) => {
      jest.replaceProperty(Platform, 'OS', 'android');
      mockLanguage = language;
      mockInsets = { top: 24, right: 24, bottom: 0, left: 44 };
      jest
        .mocked(View.prototype.measureInWindow)
        .mockImplementation((callback) => callback(width / 2, 32, 40, 40));
      act(() => {
        renderer = create(
          <HeaderActionMenuButton
            label="Chat actions"
            items={items}
            symbol="ellipsis"
            windowEdgeInset={spacing.lg}
          />,
        );
      });
      act(() => {
        renderer.root.findByType(FloatingIconButton).props.onPress();
      });
      const { style } = renderer.root.findByType(ActionMenuPanel).props;
      const edge = language === 'ar' ? style.end : style.start + style.width;
      expect(edge).toBe(language === 'ar' ? 44 + spacing.lg : width - 24 - spacing.lg);
      expect(style.top).toBe(32 + 40 + spacing.xs);
    },
  );

  it('moves an open Android window-edge menu with the window gutter when resized', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const original = Dimensions.get('window');
    const screen = Dimensions.get('screen');
    const resize = (width: number) => Dimensions.set({ window: { ...original, width }, screen });
    jest
      .mocked(View.prototype.measureInWindow)
      .mockImplementation((callback) => callback(width - 56, 32, 40, 40));
    try {
      act(() => {
        renderer = create(
          <HeaderActionMenuButton
            label="Chat actions"
            items={items}
            symbol="ellipsis"
            windowEdgeInset={spacing.lg}
          />,
        );
      });
      act(() => {
        renderer.root.findByType(FloatingIconButton).props.onPress();
      });
      const anchorX = () => renderer.root.findByType(ContextMenu).props.anchor.x;
      expect(anchorX()).toBe(original.width - spacing.lg);
      act(() => resize(original.width + 200));
      expect(anchorX()).toBe(original.width + 200 - spacing.lg);
    } finally {
      act(() => resize(original.width));
    }
  });

  it.each(['en', 'ar'])('clamps to the physical left safe edge in %s', (language) => {
    mockLanguage = language;
    mockInsets.left = 44;
    act(() => {
      renderer = create(
        <ContextMenuOverlay
          anchor={{ x: 0, y: 80 }}
          density="touch"
          items={items}
          onClose={jest.fn()}
        />,
      );
    });
    expect(
      renderer.root.findByType(ActionMenuPanel).props.style[language === 'ar' ? 'end' : 'start'],
    ).toBe(44 + margin);
  });

  it('fits a narrow pane that overlaps the right cutout and already clears the left cutout', () => {
    mockInsets = { ...mockInsets, left: 44, right: 44 };
    const paneWidth = 180;
    act(() => {
      renderer = create(
        <ContextMenuOverlay
          anchor={{ x: paneWidth, y: 80 }}
          density="touch"
          items={items}
          onClose={jest.fn()}
          viewportSize={{ width: paneWidth, height, x: width - paneWidth }}
        />,
      );
    });
    expect(renderer.root.findByType(ActionMenuPanel).props.style).toMatchObject({
      start: margin,
      width: paneWidth - 44 - 2 * margin,
    });
  });
});
