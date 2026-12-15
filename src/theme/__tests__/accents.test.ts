import {
  ACCENTS,
  ACCENT_KEYS,
  accentTextOnSurface,
  customAccentTones,
  defaultAccentForeground,
  isCustomAccent,
  normalizeCustomAccent,
  parseAccent,
  presetAccentTones,
  resolveAccentPair,
  selectionMarkerColor,
  serializeAccent,
} from '../accents';
import { defaultThemePalettes, MATERIAL_TONES } from '../palette';

const luminance = (color: string) =>
  [1, 3, 5].reduce((sum, offset, index) => {
    const channel = parseInt(color.slice(offset, offset + 2), 16) / 255;
    const linear = channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    return sum + linear * [0.2126, 0.7152, 0.0722][index];
  }, 0);

function composite(surfaceElevated: string, interactionOverlay: string) {
  const [r, g, b, alpha] = interactionOverlay.slice(5, -1).split(',').map(Number);
  return (
    '#' +
    [r, g, b]
      .map((channel, index) => {
        const start = 1 + index * 2;
        const base = parseInt(surfaceElevated.slice(start, start + 2), 16);
        return Math.round(base * (1 - alpha) + channel * alpha)
          .toString(16)
          .padStart(2, '0');
      })
      .join('')
  );
}

it('keeps grouped radio markers visible through the inset and active row fills', () => {
  for (const mode of ['light', 'dark'] as const) {
    const { surfaceElevated, insetFill, interactionOverlay } = defaultThemePalettes[mode];
    for (const surface of [surfaceElevated, MATERIAL_TONES[mode].fill]) {
      const active = composite(composite(surface, insetFill), interactionOverlay);
      const backdrop = luminance(active) + 0.05;
      for (const accent of [
        ...ACCENT_KEYS.map((key) => ACCENTS[key][mode].accent),
        '#000000',
        '#FFFFFF',
        surface,
      ]) {
        const marker = luminance(selectionMarkerColor(accent, surface, insetFill)) + 0.05;
        expect(Math.max(marker / backdrop, backdrop / marker)).toBeGreaterThanOrEqual(3);
      }
    }
  }
});

it('keeps selection markers visible on the page and highlighted rows', () => {
  for (const mode of ['light', 'dark'] as const) {
    const { background, surfaceElevated, interactionOverlay } = defaultThemePalettes[mode];
    const activeRow = composite(surfaceElevated, interactionOverlay);
    for (const accent of [
      ...ACCENT_KEYS.map((key) => ACCENTS[key][mode].accent),
      background,
      surfaceElevated,
      '#000000',
      '#FFFFFF',
    ]) {
      const marker = luminance(selectionMarkerColor(accent, surfaceElevated)) + 0.05;
      for (const surface of [background, surfaceElevated, activeRow]) {
        const backdrop = luminance(surface) + 0.05;
        expect(Math.max(marker / backdrop, backdrop / marker)).toBeGreaterThanOrEqual(3);
      }
    }
  }
});

it('adjusts low-contrast undo accents on light and dark floating surfaces', () => {
  for (const [mode, surface] of [
    ['light', '#FAFAFB'],
    ['dark', '#202022'],
  ] as const) {
    for (const accent of [...ACCENT_KEYS.map((key) => ACCENTS[key][mode].accent), surface]) {
      const adjusted = luminance(accentTextOnSurface(accent, surface)) + 0.05;
      const background = luminance(surface) + 0.05;
      expect(Math.max(adjusted / background, background / adjusted)).toBeGreaterThanOrEqual(4.5);
    }
  }
  expect(accentTextOnSurface('#336699', '#FAFAFB')).toBe('#336699');
});
it('normalizes short, bare and mixed-case RGB colours', () => {
  expect(normalizeCustomAccent(' #aBc ')).toBe('#AABBCC');
  expect(normalizeCustomAccent('a1b2c3')).toBe('#A1B2C3');
  expect(normalizeCustomAccent('#000000')).toBe('#000000');
});

it.each([
  '',
  '#12',
  '#12345',
  '#12345678',
  'red',
  'rgb(0,0,0)',
  '#GG0000',
  'toString',
  '__proto__',
])('rejects malformed colour %s', (input) => {
  expect(normalizeCustomAccent(input)).toBeNull();
  expect(parseAccent(input)).toBeNull();
});

it('keeps existing preset and single-HEX preferences compatible', () => {
  for (const key of ACCENT_KEYS) expect(parseAccent(key)).toBe(key);
  expect(parseAccent('#abc')).toBe('#AABBCC');
  expect(parseAccent(null)).toBeNull();
  expect(isCustomAccent('blue')).toBe(false);
  expect(isCustomAccent('#123456')).toBe(true);
});

it('normalizes and serializes a sparse per-mode configuration without making the missing mode explicit', () => {
  const normalized = parseAccent({ dark: { color: '#aBc', foreground: 'black' } });
  expect(normalized).toEqual({ dark: { color: '#AABBCC', foreground: 'black' } });
  const serialized = serializeAccent(normalized!);
  expect(parseAccent(serialized)).toEqual(normalized);
  expect(serialized).not.toContain('light');
  expect(serializeAccent('teal')).toBe('teal');
});

it.each([
  {},
  [],
  { light: null },
  { light: '#abc' },
  { light: { color: '#xyz' } },
  { light: { color: '#abcdef', foreground: 'red' } },
  '{broken',
])('rejects malformed paired settings %j', (value) => expect(parseAccent(value)).toBeNull());

it.each(ACCENT_KEYS)(
  'uses brightness-based foregrounds for preset %s without changing its colours',
  (key) => {
    for (const mode of ['light', 'dark'] as const) {
      expect(presetAccentTones(key, mode)).toMatchObject({
        ...ACCENTS[key][mode],
        accentForeground:
          defaultAccentForeground(ACCENTS[key][mode].accent) === 'black' ? '#000000' : '#FFFFFF',
      });
    }
  },
);

it.each([
  ['#FFFFFF', 'white', '#FFFFFF'],
  ['#FFFFFF', 'black', '#000000'],
  ['#000000', 'white', '#FFFFFF'],
  ['#000000', 'black', '#000000'],
  ['#A78BFA', 'white', '#FFFFFF'],
  ['#A78BFA', 'black', '#000000'],
] as const)(
  'honours the explicit foreground for %s/%s even when contrast is low',
  (color, foreground, expected) => {
    for (const background of ['#F2F2F7', '#09090B']) {
      const tones = customAccentTones(color, background, foreground);
      expect(tones.accent).toBe(color);
      expect(tones.accentForeground).toBe(expected);
      expect(tones.accentSoft).toMatch(/^#[0-9A-F]{6}$/);
    }
  },
);

it('defaults old single-colour settings by brightness and copies an unconfigured mode', () => {
  expect(resolveAccentPair('#123456')).toEqual({
    light: { color: '#123456', foreground: 'white' },
    dark: { color: '#123456', foreground: 'white' },
  });
  expect(resolveAccentPair({ light: { color: '#ABCDEF', foreground: 'black' } })).toEqual({
    light: { color: '#ABCDEF', foreground: 'black' },
    dark: { color: '#ABCDEF', foreground: 'black' },
  });
  expect(resolveAccentPair({ dark: { color: '#111111', foreground: 'white' } }).light).toEqual({
    color: '#111111',
    foreground: 'white',
  });
});

it.each([
  ['#FFFFFF', 'black'],
  ['#FFFF00', 'black'],
  ['#00FF00', 'black'],
  ['#000000', 'white'],
  ['#0000FF', 'white'],
  ['#123456', 'white'],
  ['#949494', 'white'],
  ['#959595', 'black'],
  ['#3A76F0', 'white'],
  ['#5B8DF6', 'white'],
] as const)('chooses %s foreground defaults as %s', (color, expected) => {
  expect(defaultAccentForeground(color)).toBe(expected);
  expect(resolveAccentPair(color).light.foreground).toBe(expected);
  expect(parseAccent({ light: { color } })).toEqual({ light: { color, foreground: expected } });
});

it('uses white foregrounds for the default blue in both modes', () => {
  for (const mode of ['light', 'dark'] as const) {
    expect(resolveAccentPair('blue')[mode].foreground).toBe('white');
    expect(presetAccentTones('blue', mode).accentForeground).toBe('#FFFFFF');
  }
});

it('preserves independent colours and foregrounds when both modes are configured', () => {
  const configured = {
    light: { color: '#123456', foreground: 'white' },
    dark: { color: '#FEDCBA', foreground: 'black' },
  } as const;
  expect(resolveAccentPair(configured)).toEqual(configured);
});
