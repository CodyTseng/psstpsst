import { useThemeColors } from '@/theme';

export function useFloatingSeparatorColor() {
  return useThemeColors().border;
}
