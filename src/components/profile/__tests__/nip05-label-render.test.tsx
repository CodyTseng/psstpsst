import { VerifiedCheck as SolidBadge } from '@solar-icons/react-native/category/money/Bold/VerifiedCheck';
import { DangerCircle } from '@solar-icons/react-native/category/ui/Bold/DangerCircle';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/common/AppText';
import { VerificationBadge } from '@/components/common/VerificationBadge';
import { refreshNip05Verification } from '@/hooks/use-nip05-verification';
import { queryNip05Profile } from '@/lib/nostr/nip05';
import { darkPalette, lightPalette, ThemeColorsContext } from '@/theme';

import { Nip05Label } from '../Nip05Label';

jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (selector: (state: { accent: 'blue' }) => unknown) => selector({ accent: 'blue' }),
}));

jest.mock('@/lib/nostr/nip05', () => ({
  queryNip05Profile: jest.fn(),
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ i18n: { resolvedLanguage: 'en' } }),
}));

jest.mock(
  '@solar-icons/react-native/category/money/Bold/VerifiedCheck',
  () => ({ VerifiedCheck: jest.fn(() => null) }),
  { virtual: true },
);
jest.mock(
  '@solar-icons/react-native/category/ui/Bold/DangerCircle',
  () => ({ DangerCircle: () => null }),
  { virtual: true },
);

describe('Nip05Label layout', () => {
  let renderer: ReactTestRenderer | undefined;

  beforeEach(() => {
    jest.useFakeTimers();
    jest
      .mocked(queryNip05Profile)
      .mockReset()
      .mockImplementation(() => new Promise(() => {}));
  });

  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = undefined;
    jest.useRealTimers();
  });

  it('allows a fresh verification after a timeout and ignores late results', async () => {
    const identifier = 'timeout@example.org';
    let resolve!: (value: null) => void;
    jest.mocked(queryNip05Profile).mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    await act(async () => {
      renderer = create(<Nip05Label nip05={identifier} pubkey="pubkey" />);
    });
    await act(async () => {
      jest.advanceTimersByTime(10_000);
    });
    expect(renderer!.root.findAllByType(DangerCircle)).toHaveLength(1);
    jest.mocked(queryNip05Profile).mockResolvedValueOnce({ identifier, pubkey: 'pubkey' });
    await act(async () => refreshNip05Verification(identifier, 'pubkey'));
    await act(async () => resolve(null));
    expect(renderer!.root.findAllByType(SolidBadge)).toHaveLength(1);
  });

  it('shares overlapping lookups and reflects both revocation and recovery without remounting', async () => {
    const identifier = 'return@example.org';
    const match = { identifier, pubkey: 'pubkey' };
    jest
      .mocked(queryNip05Profile)
      .mockResolvedValueOnce(match)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(match);
    await act(async () => {
      renderer = create(<Nip05Label nip05={identifier} pubkey="pubkey" />);
    });
    expect(renderer!.root.findAllByType(SolidBadge)).toHaveLength(1);
    await act(async () => {
      await Promise.all([
        refreshNip05Verification(identifier, 'pubkey'),
        refreshNip05Verification(identifier, 'pubkey'),
      ]);
    });
    expect(renderer!.root.findAllByType(DangerCircle)).toHaveLength(1);
    await act(async () => refreshNip05Verification(identifier, 'pubkey'));
    expect(renderer!.root.findAllByType(SolidBadge)).toHaveLength(1);
    expect(queryNip05Profile).toHaveBeenCalledTimes(3);
  });

  it.each([
    { mode: 'light', colors: lightPalette, weight: 'semibold' },
    { mode: 'dark', colors: darkPalette, weight: undefined },
  ] as const)(
    'shows a solid themed badge after verification in $mode mode',
    async ({ mode, colors, weight }) => {
      const identifier = `${mode}@example.com`;
      jest.mocked(queryNip05Profile).mockResolvedValueOnce({ identifier, pubkey: 'pubkey' });
      await act(async () => {
        renderer = create(
          <ThemeColorsContext.Provider value={colors}>
            <Nip05Label nip05={identifier} pubkey="pubkey" weight={weight} />
          </ThemeColorsContext.Provider>,
        );
      });

      const badge = renderer!.root.findByType(SolidBadge);
      expect(badge.props).toMatchObject({ size: 14, color: colors.accent });
      const [container, backing] = renderer!.root.findByType(VerificationBadge).findAllByType(View);
      expect(StyleSheet.flatten(container.props.style)).toMatchObject({
        width: 14,
        height: 14,
      });
      expect(backing.props.style).toMatchObject({
        backgroundColor: colors.accentForeground,
        width: 7,
        height: 7,
      });
      expect(renderer!.root.findAllByType(AppText)[1].props.style.color).toBe(colors.accent);
    },
  );

  it('never renders the previous account’s solid badge while checking a new key', async () => {
    const identifier = 'switch@example.com';
    jest.mocked(queryNip05Profile).mockResolvedValueOnce({ identifier, pubkey: 'first' });
    await act(async () => {
      renderer = create(<Nip05Label nip05={identifier} pubkey="first" />);
    });
    expect(renderer!.root.findAllByType(SolidBadge)).toHaveLength(1);
    jest.mocked(SolidBadge).mockClear();
    act(() => {
      renderer!.update(<Nip05Label nip05={identifier} pubkey="second" />);
    });
    expect(SolidBadge).not.toHaveBeenCalled();
    expect(renderer!.root.findAllByType(ActivityIndicator)).toHaveLength(1);
  });

  it.each([
    ['alice@example.com', 'Alice@example.com'],
    ['Bob@example.com', 'bob@example.com'],
  ])('checks %s and %s independently for the same key', async (first, second) => {
    for (const identifier of [first, second]) {
      const valid = identifier === identifier.toLowerCase();
      jest
        .mocked(queryNip05Profile)
        .mockResolvedValueOnce(valid ? { identifier, pubkey: 'pubkey' } : null);
      await act(async () => {
        const label = <Nip05Label nip05={identifier} pubkey="pubkey" />;
        if (renderer) renderer.update(label);
        else renderer = create(label);
      });
      expect(renderer!.root.findAllByType(SolidBadge)).toHaveLength(valid ? 1 : 0);
      expect(renderer!.root.findAllByType(DangerCircle)).toHaveLength(valid ? 0 : 1);
    }
  });

  it.each([
    { result: 'verified', colors: lightPalette },
    { result: 'mismatch', colors: lightPalette },
    { result: 'offline', colors: darkPalette },
  ])(
    'keeps the spinner slot fixed when verification resolves to $result',
    async ({ result, colors }) => {
      const identifier = `${result}@example.com`;
      let finish!: () => void;
      const pending = new Promise<void>((resolve) => {
        finish = resolve;
      });
      jest.mocked(queryNip05Profile).mockImplementationOnce(async () => {
        await pending;
        if (result === 'offline') throw new Error('offline');
        return { identifier, pubkey: result === 'verified' ? 'pubkey' : 'other' };
      });
      act(() => {
        renderer = create(
          <ThemeColorsContext.Provider value={colors}>
            <Nip05Label nip05={identifier} pubkey="pubkey" />
          </ThemeColorsContext.Provider>,
        );
      });
      const slot = renderer!.root.findAllByType(View)[1];
      const geometry = {
        width: 14,
        height: 14,
        flexShrink: 0,
        alignItems: 'center',
        justifyContent: 'center',
      };
      expect(slot.props.style).toMatchObject(geometry);
      expect(slot.findByType(ActivityIndicator).props).toMatchObject({
        size: 'small',
        color: colors.textMuted,
        style: { transform: [{ scale: 0.7 }] },
      });
      await act(async () => finish());
      expect(renderer!.root.findAllByType(View)[1]).toBe(slot);
      expect(slot.props.style).toMatchObject(geometry);
      expect(slot.findAllByType(ActivityIndicator)).toHaveLength(0);
      if (result === 'verified') {
        expect(slot.findByType(SolidBadge).props.size).toBe(14);
      } else {
        expect(slot.findByType(DangerCircle).props).toMatchObject({
          size: 14,
          color: colors.warning,
        });
        expect(renderer!.root.findAllByType(AppText)[1].props.style.color).toBe(colors.textMuted);
        expect(slot.findAllByType(SolidBadge)).toHaveLength(0);
      }
    },
  );

  it.each([
    { weight: undefined, nameTone: undefined, expectedNameTone: 'muted' },
    { weight: 'semibold', nameTone: 'default', expectedNameTone: 'default' },
  ] as const)(
    'uses weight $weight and name tone $expectedNameTone',
    ({ weight, nameTone, expectedNameTone }) => {
      act(() => {
        renderer = create(
          <Nip05Label
            nip05="a-very-long-local-name@a-very-long-domain.example"
            pubkey="pubkey"
            weight={weight}
            nameTone={nameTone}
          />,
        );
      });

      const root = renderer!.root.findAllByType(View)[0];
      const [local, domain] = renderer!.root.findAllByType(AppText);
      const badgeContainer = root.findAllByType(View)[1];

      expect(root.props.style).toMatchObject({ flexShrink: 1, minWidth: 0 });
      expect(local.props.tone).toBe(expectedNameTone);
      for (const segment of [local, domain]) {
        expect(segment.props.weight).toBe(weight);
        expect(segment.props).toMatchObject({ numberOfLines: 1, ellipsizeMode: 'tail' });
        expect(segment.props.style).toMatchObject({ flexShrink: 1, minWidth: 0 });
      }
      expect(badgeContainer.props.style).toMatchObject({ flexShrink: 0 });
      expect(badgeContainer.findByType(ActivityIndicator).props.size).toBe('small');
      expect(renderer!.root.findAllByType(SolidBadge)).toHaveLength(0);
    },
  );
});
