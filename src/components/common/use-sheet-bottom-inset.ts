import { IS_IOS } from '@/lib/platform';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** The native presenter already constrains its children to the sheet's safe area. */
export function useSheetBottomInset() {
  const { bottom } = useSafeAreaInsets();
  return IS_IOS ? 0 : bottom;
}
