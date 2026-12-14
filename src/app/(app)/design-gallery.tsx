import { Redirect } from 'expo-router';

export default function DesignGalleryRoute() {
  if (process.env.EXPO_PUBLIC_APP_ENV !== 'development') return <Redirect href="/me" />;

  // Keep examples and their documentation out of production bundles.
  const { DesignGallery } =
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/components/design-gallery/DesignGallery') as typeof import('@/components/design-gallery/DesignGallery');
  return <DesignGallery />;
}
