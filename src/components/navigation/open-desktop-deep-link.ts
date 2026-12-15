import { router, type Href } from 'expo-router';

import { normalizeDesktopDeepLink } from '@/lib/navigation/desktop-deep-link';

export function openDesktopDeepLink(value: string) {
  const route = normalizeDesktopDeepLink(value);
  // A link from Add Account creates a new app stack. Keep its primary pane beneath the detail.
  if (route) router.navigate(route as Href, { withAnchor: true });
}
