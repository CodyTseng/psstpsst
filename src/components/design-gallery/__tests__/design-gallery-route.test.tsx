import { Redirect } from 'expo-router';

import DesignGalleryRoute from '@/app/(app)/design-gallery';
import { DesignGallery } from '../DesignGallery';

jest.mock('expo-router', () => ({ Redirect: 'Redirect' }));
jest.mock('../DesignGallery', () => ({ DesignGallery: 'DesignGallery' }));

describe('design gallery route', () => {
  const previousEnvironment = process.env.EXPO_PUBLIC_APP_ENV;

  afterEach(() => {
    if (previousEnvironment === undefined) delete process.env.EXPO_PUBLIC_APP_ENV;
    else process.env.EXPO_PUBLIC_APP_ENV = previousEnvironment;
  });

  it('opens the gallery in a development build', () => {
    process.env.EXPO_PUBLIC_APP_ENV = 'development';

    expect(DesignGalleryRoute().type).toBe(DesignGallery);
  });

  it.each(['production', undefined])('redirects a direct link in %s', (environment) => {
    if (environment === undefined) delete process.env.EXPO_PUBLIC_APP_ENV;
    else process.env.EXPO_PUBLIC_APP_ENV = environment;

    expect(DesignGalleryRoute()).toMatchObject({ type: Redirect, props: { href: '/me' } });
  });
});
