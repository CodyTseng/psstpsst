import { ExpoRoot, router, Stack, usePathname } from 'expo-router';
import { getMockContext } from 'expo-router/build/testing-library/mock-config';
import { useEffect } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { openDesktopDeepLink } from '../open-desktop-deep-link';

it('returns to the inbox after opening a desktop detail link from Add Account', async () => {
  let pathname = '';
  const RootLayout = () => {
    const path = usePathname();
    useEffect(() => {
      pathname = path;
    }, [path]);
    return <Stack />;
  };
  const context = getMockContext({
    _layout: RootLayout,
    '(onboarding)/_layout': () => <Stack />,
    '(onboarding)/welcome': () => null,
    '(app)/_layout': { default: () => <Stack />, unstable_settings: { anchor: '(tabs)' } },
    '(app)/(tabs)/_layout': () => <Stack />,
    '(app)/(tabs)/index': () => null,
    '(app)/appearance': () => null,
  });
  let root: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      root = create(<ExpoRoot context={context} location="/welcome" />);
    });
    expect(pathname).toBe('/welcome');
    await act(async () => openDesktopDeepLink('psstpsst://appearance'));
    expect(pathname).toBe('/appearance');
    await act(async () => router.back());
    expect(pathname).toBe('/');
  } finally {
    await act(async () => root?.unmount());
  }
});
