import { androidDensity, density, iosDensity } from '../layout';
import { spacing } from '../spacing';

it.each([
  ['iOS', iosDensity, 44, spacing.sm, 0],
  ['Android', androidDensity, 44, spacing.sm, spacing.md],
  ['Electron', density.desktop, 36, spacing.md / 2, spacing.md],
] as const)(
  'uses a common %s height for framed controls and reserves the full resting composer',
  (_platform, metrics, controlHeight, composerPaddingTop, composerPaddingBottom) => {
    expect(metrics).toMatchObject({
      headerActionSize: controlHeight,
      iconButtonSize: controlHeight,
      searchBarHeight: controlHeight,
      inputHeight: controlHeight,
      segmentedControlHeight: controlHeight,
      composerActionSize: controlHeight,
      button: { sm: { height: controlHeight }, md: { height: controlHeight } },
    });
    expect(metrics.composerPaddingTop).toBe(composerPaddingTop);
    expect(metrics.composerPaddingBottom).toBe(composerPaddingBottom);
    expect(metrics.bottomBarHeight).toBe(
      controlHeight + composerPaddingTop + composerPaddingBottom,
    );
  },
);

it('uses the larger Electron avatar only in conversation rows', () => {
  expect(density.desktop).toMatchObject({
    conversationRowAvatarSize: 36,
    conversationAvatarSize: 32,
  });
  expect(density.mobile).toMatchObject({
    conversationRowAvatarSize: 44,
    conversationAvatarSize: 44,
  });
});
