import { placeDesktopMessageActionMenu } from '../message-action-menu-placement';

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
