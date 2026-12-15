import { androidDensity, density } from '@/theme/layout';

import {
  getBottomChromeInset,
  getComposerBottomInset,
  getFloatingTabBarHorizontalInsets,
  getFloatingTabBarLayout,
  getTabHighlightLayout,
  tabSlotInset,
} from '../bottom-chrome';

it.each([288, 319, 384])('matches the outer and inner tab gaps on a %d-unit bar', (width) => {
  const { slotWidth, highlightWidth } = getTabHighlightLayout(width, 4);
  expect(slotWidth - highlightWidth).toBe(4);
  expect((width - 3 * slotWidth - highlightWidth) / 2).toBe(4);
  expect(slotWidth - 2 * tabSlotInset).toBe(highlightWidth);
});

describe('bottom chrome inset', () => {
  it('does not add a bottom spacer on Electron', () => {
    expect(getBottomChromeInset(0, true)).toBe(0);
    expect(getBottomChromeInset(12, true)).toBe(0);
  });

  it('preserves the mobile fallback and larger safe areas', () => {
    expect(getBottomChromeInset(0, false)).toBe(12);
    expect(getBottomChromeInset(8, false)).toBe(12);
    expect(getBottomChromeInset(34, false)).toBe(34);
  });
});

describe('composer bottom inset', () => {
  it('lowers the iOS composer when the home indicator has a larger inset', () => {
    expect(getComposerBottomInset(34, true)).toBe(28);
    expect(getComposerBottomInset(21, true)).toBe(15);
  });

  it('aligns the detail composer with vertical tabs only in a wide iOS layout', () => {
    expect(getComposerBottomInset(34, true, true)).toBe(24);
    expect(getComposerBottomInset(0, true, true)).toBe(12);
    expect(getComposerBottomInset(34, false, true)).toBe(34);
  });

  it('keeps the fallback and other platforms’ composer insets', () => {
    expect(getComposerBottomInset(0, true)).toBe(12);
    expect(getComposerBottomInset(12, true)).toBe(12);
    expect(getComposerBottomInset(34, false)).toBe(getBottomChromeInset(34));
  });
});

describe('floating tab bar layout', () => {
  it('preserves the gutters when the pane is narrower than the surface cap', () => {
    expect(getFloatingTabBarHorizontalInsets(390, { left: 0, right: 0 })).toEqual({
      left: 16,
      right: 16,
    });
  });

  it('centres the capped surface between asymmetric safe edges', () => {
    expect(getFloatingTabBarHorizontalInsets(860, { left: 44, right: 0 })).toEqual({
      left: 260,
      right: 216,
    });
    expect(getFloatingTabBarHorizontalInsets(860, { left: 0, right: 44 })).toEqual({
      left: 216,
      right: 260,
    });
  });

  it('uses only the primary pane’s outside safe edge in a split window', () => {
    const safeArea = { left: 12, right: 26 };
    expect(getFloatingTabBarHorizontalInsets(319, safeArea, true)).toEqual({ left: 28, right: 16 });
    expect(getFloatingTabBarHorizontalInsets(319, safeArea, true, true)).toEqual({
      left: 16,
      right: 42,
    });
  });

  it('keeps the desktop tab surface six units above the window edge', () => {
    expect(getFloatingTabBarLayout(34, true)).toEqual({
      surfaceHeight: 48,
      top: 4,
      bottom: 6,
      height: 58,
    });
  });

  it.each([
    ['Android without a safe area', 0, false, androidDensity],
    ['Android with a safe area', 34, false, androidDensity],
    ['Electron', 0, true, density.desktop],
  ] as const)(
    'aligns composer and tab centres on %s',
    (_platform, safeAreaBottom, isElectron, metrics) => {
      const tabs = getFloatingTabBarLayout(safeAreaBottom, isElectron);
      const composerBottom =
        getBottomChromeInset(safeAreaBottom, isElectron) + metrics.composerPaddingBottom;
      expect(composerBottom + metrics.inputHeight / 2).toBe(tabs.bottom + tabs.surfaceHeight / 2);
    },
  );

  it('uses the same surface height above fallback and device-reported mobile insets', () => {
    expect(getFloatingTabBarLayout(0, false)).toEqual({
      surfaceHeight: 60,
      top: 4,
      bottom: 16,
      height: 80,
    });
    expect(getFloatingTabBarLayout(34, false)).toEqual({
      surfaceHeight: 60,
      top: 4,
      bottom: 38,
      height: 102,
    });
  });
});
