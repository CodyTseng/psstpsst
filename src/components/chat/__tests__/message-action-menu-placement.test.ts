import {
  placeDesktopMessageActionMenu,
  placeTouchMessageActionMenu,
  resolveMessageContentViewport,
  resolveMessageOverlayWindowGeometry,
} from '../message-action-menu-placement';

describe('resolveMessageOverlayWindowGeometry', () => {
  it('preserves the measured body frame within a wider visual cluster', () => {
    const rect = {
      x: 24,
      y: 92,
      width: 180,
      height: 72,
      body: {
        offsetX: 24,
        offsetY: 4,
        width: 156,
        height: 52,
      },
    };
    const geometry = resolveMessageOverlayWindowGeometry({
      rect,
      contentTop: 59,
      contentBottom: 754,
    });

    expect(geometry.rect).toBe(rect);
    expect(geometry).toEqual({
      rect,
      bodyRect: { x: 48, y: 96, width: 156, height: 52 },
      contentTop: 59,
      contentBottom: 754,
    });
  });
});

describe('resolveMessageContentViewport', () => {
  it('applies the header inset when the list container starts at the screen top', () => {
    expect(
      resolveMessageContentViewport({
        containerTop: 0,
        containerHeight: 844,
        topInset: 103,
        bottomInset: 90,
      }),
    ).toEqual({ contentTop: 103, contentBottom: 754 });
  });

  it('does not add the header twice when a top notice already offsets the container', () => {
    expect(
      resolveMessageContentViewport({
        containerTop: 151,
        containerHeight: 693,
        topInset: 0,
        bottomInset: 90,
      }),
    ).toEqual({ contentTop: 151, contentBottom: 754 });
  });

  it('uses the measured top-notice bottom as the top occlusion boundary', () => {
    expect(
      resolveMessageContentViewport({
        containerTop: 151,
        containerHeight: 693,
        topInset: 0,
        bottomInset: 90,
        occlusionBottom: 158,
      }),
    ).toEqual({ contentTop: 158, contentBottom: 754 });
  });
});

const touchBase = {
  bubbleTop: 170,
  bubbleBottom: 200,
  contentTop: 158,
  contentBottom: 754,
  safeTop: 59,
  safeBottom: 805,
  pillHeight: 49,
  menuHeight: 250,
  showPill: true,
  gap: 10,
};

describe('placeTouchMessageActionMenu', () => {
  it('places reactions above and the menu below a top message when both gutters fit', () => {
    expect(placeTouchMessageActionMenu(touchBase)).toEqual({
      visibleTop: 170,
      visibleBottom: 200,
      pillTop: 111,
      menuTop: 210,
    });
  });

  it('swaps the menu and reactions when stacking them would clip the message', () => {
    expect(
      placeTouchMessageActionMenu({
        ...touchBase,
        bubbleTop: 420,
        bubbleBottom: 455,
        safeBottom: 710,
        menuHeight: 300,
      }),
    ).toEqual({
      visibleTop: 420,
      visibleBottom: 455,
      pillTop: 465,
      menuTop: 110,
    });
  });

  it('keeps reactions next to a bottom message when both surfaces fit above it', () => {
    expect(
      placeTouchMessageActionMenu({
        ...touchBase,
        bubbleTop: 690,
        bubbleBottom: 725,
      }),
    ).toEqual({
      visibleTop: 690,
      visibleBottom: 725,
      pillTop: 631,
      menuTop: 371,
    });
  });

  it('anchors surfaces to a stale source rect without painting the copy over chrome', () => {
    expect(
      placeTouchMessageActionMenu({
        ...touchBase,
        contentTop: 263,
      }),
    ).toEqual({
      visibleTop: 263,
      visibleBottom: 263,
      pillTop: 111,
      menuTop: 210,
    });
  });

  it('keeps the full menu and reactions separate when the source viewport is stale', () => {
    const input = {
      ...touchBase,
      bubbleTop: 410,
      bubbleBottom: 442,
      contentTop: 500,
      safeBottom: 710,
      menuHeight: 350,
    };
    const placement = placeTouchMessageActionMenu(input);
    expect(placement).toEqual({
      visibleTop: 500,
      visibleBottom: 500,
      pillTop: 301,
      menuTop: 360,
    });
  });

  it('uses the top gutter for the full menu before clipping the bubble', () => {
    const placement = placeTouchMessageActionMenu({
      ...touchBase,
      bubbleTop: 397.33,
      bubbleBottom: 432.38,
      safeTop: 53.9,
      safeBottom: 724.38,
      menuHeight: 353.05,
      menuTopInset: 41.9,
      compactGap: 2,
    });
    expect(placement.visibleTop).toBe(397.33);
    expect(placement.visibleBottom).toBe(432.38);
    expect(placement.menuTop).toBeCloseTo(41.9);
    expect(placement.menuTop + 353.05).toBeLessThan(placement.visibleTop);
    expect(placement.pillTop).toBeCloseTo(442.38);
  });

  it('clips the stationary bubble when neither gutter fits the full menu', () => {
    expect(
      placeTouchMessageActionMenu({
        ...touchBase,
        bubbleTop: 335,
        bubbleBottom: 385,
        safeBottom: 710,
        menuHeight: 350,
      }),
    ).toEqual({
      visibleTop: 335,
      visibleBottom: 350,
      pillTop: 276,
      menuTop: 360,
    });
  });

  it('keeps both controls apart when no preview fits in a short viewport', () => {
    const input = {
      ...touchBase,
      bubbleTop: 175,
      bubbleBottom: 205,
      safeBottom: 368,
    };
    const placement = placeTouchMessageActionMenu(input);
    expect(placement.visibleBottom).toBe(placement.visibleTop);
    expect(placement.pillTop + input.pillHeight + input.gap).toBe(placement.menuTop);
    expect(placement.menuTop + input.menuHeight).toBe(input.safeBottom);
  });

  it('clips a message at the top notice and keeps the surfaces outside it', () => {
    expect(
      placeTouchMessageActionMenu({
        ...touchBase,
        bubbleTop: 140,
      }),
    ).toEqual({
      visibleTop: 158,
      visibleBottom: 200,
      pillTop: 99,
      menuTop: 210,
    });
  });

  it('keeps the pill and menu apart when the source must be clipped', () => {
    expect(
      placeTouchMessageActionMenu({
        ...touchBase,
        bubbleTop: touchBase.safeTop,
        bubbleBottom: touchBase.safeBottom,
        contentTop: touchBase.safeTop,
        contentBottom: touchBase.safeBottom,
      }),
    ).toEqual({
      visibleTop: 118,
      visibleBottom: 545,
      pillTop: 59,
      menuTop: 555,
    });
  });
});

const base = {
  safeLeft: 12,
  safeRight: 988,
  safeTop: 12,
  safeBottom: 708,
  menuWidth: 200,
  menuHeight: 250,
  pillWidth: 190,
  pillHeight: 40,
  showPill: true,
  gap: 10,
  stackedGap: 4,
};

describe('placeDesktopMessageActionMenu', () => {
  it('places the menu below-right of the pointer when room is available', () => {
    expect(
      placeDesktopMessageActionMenu({
        ...base,
        anchor: { x: 400, y: 300 },
      }),
    ).toEqual({
      menuLeft: 410,
      menuTop: 310,
      menuHeight: 250,
      pillLeft: 410,
      pillTop: 266,
    });
  });

  it('flips the cluster above-left with reactions nearest the source', () => {
    expect(
      placeDesktopMessageActionMenu({
        ...base,
        anchor: { x: 980, y: 700 },
      }),
    ).toEqual({
      menuLeft: 770,
      menuTop: 396,
      menuHeight: 250,
      pillLeft: 770,
      pillTop: 650,
    });
  });

  it('moves the reaction pill below the menu near the top edge', () => {
    expect(
      placeDesktopMessageActionMenu({
        ...base,
        anchor: { x: 20, y: 20 },
      }),
    ).toEqual({
      menuLeft: 30,
      menuTop: 30,
      menuHeight: 250,
      pillLeft: 30,
      pillTop: 284,
    });
  });

  it('keeps the menu next to a wide reaction pill that has moved above the pointer', () => {
    const result = placeDesktopMessageActionMenu({
      ...base,
      safeRight: 368,
      anchor: { x: 286, y: 110 },
      menuWidth: 184,
      pillWidth: 308,
      pillHeight: 44,
    });
    expect(result).toEqual({
      menuLeft: 92,
      menuTop: 104,
      menuHeight: 250,
      pillLeft: 60,
      pillTop: 56,
    });
  });

  it('stacks below the pointer when neither surface clears it horizontally', () => {
    expect(
      placeDesktopMessageActionMenu({
        ...base,
        safeRight: 368,
        anchor: { x: 190, y: 110 },
        menuWidth: 184,
        pillWidth: 308,
        pillHeight: 44,
      }),
    ).toEqual({
      menuLeft: 12,
      menuTop: 120,
      menuHeight: 250,
      pillLeft: 12,
      pillTop: 374,
    });
  });

  it('flips both surfaces above the pointer when only the menu fits below it', () => {
    expect(
      placeDesktopMessageActionMenu({
        ...base,
        safeRight: 368,
        anchor: { x: 190, y: 440 },
        menuWidth: 184,
        menuHeight: 247,
        pillWidth: 296,
        pillHeight: 44,
      }),
    ).toEqual({
      menuLeft: 12,
      menuTop: 135,
      menuHeight: 247,
      pillLeft: 12,
      pillTop: 386,
    });
  });

  it.each([true, false])(
    'keeps narrow-window controls within the viewport for reaction pill=%s',
    (showPill) => {
      const input = {
        ...base,
        safeRight: 368,
        safeBottom: 468,
        menuWidth: 184,
        menuHeight: 280,
        pillWidth: 308,
        pillHeight: 44,
        showPill,
      };
      for (const x of [1, 75, 150, 190, 230, 286, 350, 379]) {
        for (const y of [1, 30, 60, 130, 230, 300, 450, 479]) {
          const result = placeDesktopMessageActionMenu({ ...input, anchor: { x, y } });
          const menu = {
            left: result.menuLeft,
            top: result.menuTop,
            width: input.menuWidth,
            height: result.menuHeight,
          };
          const pill = {
            left: result.pillLeft,
            top: result.pillTop,
            width: input.pillWidth,
            height: input.pillHeight,
          };
          for (const rect of showPill ? [menu, pill] : [menu]) {
            expect(rect.left).toBeGreaterThanOrEqual(input.safeLeft);
            expect(rect.left + rect.width).toBeLessThanOrEqual(input.safeRight);
            expect(rect.top).toBeGreaterThanOrEqual(input.safeTop);
            expect(rect.top + rect.height).toBeLessThanOrEqual(input.safeBottom);
            expect(
              rect.left >= x + input.gap ||
                rect.left + rect.width <= x - input.gap ||
                rect.top >= y + input.gap ||
                rect.top + rect.height <= y - input.gap,
            ).toBe(true);
          }
          if (showPill) {
            expect(pill.top + pill.height <= menu.top || menu.top + menu.height <= pill.top).toBe(
              true,
            );
          }
        }
      }
    },
  );

  it('lets the action menu scroll on the roomier side of a centered click', () => {
    expect(
      placeDesktopMessageActionMenu({
        ...base,
        safeRight: 368,
        safeBottom: 468,
        anchor: { x: 190, y: 230 },
        menuWidth: 184,
        menuHeight: 280,
        pillWidth: 308,
        pillHeight: 44,
      }),
    ).toEqual({
      menuLeft: 12,
      menuTop: 240,
      menuHeight: 228,
      pillLeft: 12,
      pillTop: 176,
    });
  });
});
