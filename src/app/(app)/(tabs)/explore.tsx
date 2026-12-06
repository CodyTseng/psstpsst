import { usePrimaryPaneNavigation } from '@/components/navigation/primary-pane-navigation';
import { ExplorePage } from '@/components/napplet/ExplorePage';
import { usePrimaryPaneFocused } from '@/hooks/use-primary-pane-focused';

export default function ExploreScreen() {
  const focused = usePrimaryPaneFocused();
  const { open } = usePrimaryPaneNavigation();

  return <ExplorePage focused={focused} openRoute={open} />;
}
