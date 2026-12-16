import { useIsFocused, useRoute } from 'expo-router';
import { useNavigationState } from 'expo-router/react-navigation';

import { usePrimaryPaneNavigation } from '@/components/navigation/primary-pane-navigation';

/** Visible primary tabs remain interactive while the stack focuses a detail. */
export function usePrimaryPaneFocused(): boolean {
  const focused = useIsFocused();
  const route = useRoute();
  const { wide } = usePrimaryPaneNavigation();
  const selected = useNavigationState((state) => state.routes[state.index]?.key === route.key);
  return wide ? selected : focused;
}
