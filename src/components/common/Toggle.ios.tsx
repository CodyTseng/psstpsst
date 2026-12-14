import { Host } from '@expo/ui';
import { Toggle as NativeToggle } from '@expo/ui/swift-ui';
import {
  accessibilityHidden,
  disabled as disableToggle,
  fixedSize,
  labelsHidden,
  toggleStyle,
} from '@expo/ui/swift-ui/modifiers';

import { useIsRTL } from '@/i18n/direction';
import { useEffectiveColorScheme, useThemeColors } from '@/theme';

import type { ToggleProps } from './Toggle';

export function Toggle({
  value,
  onValueChange,
  disabled = false,
  accessibilityLabel,
}: ToggleProps) {
  const colorScheme = useEffectiveColorScheme();
  const c = useThemeColors();
  const isRTL = useIsRTL();
  const rowOwnsInteraction = onValueChange == null;

  return (
    <Host
      matchContents
      ignoreSafeArea="all"
      colorScheme={colorScheme}
      seedColor={c.accent}
      layoutDirection={isRTL ? 'rightToLeft' : 'leftToRight'}
      pointerEvents={rowOwnsInteraction ? 'none' : undefined}
    >
      <NativeToggle
        label={accessibilityLabel ?? ''}
        isOn={value}
        onIsOnChange={onValueChange}
        modifiers={[
          toggleStyle('switch'),
          labelsHidden(),
          fixedSize(),
          disableToggle(disabled),
          accessibilityHidden(rowOwnsInteraction),
        ]}
      />
    </Host>
  );
}
