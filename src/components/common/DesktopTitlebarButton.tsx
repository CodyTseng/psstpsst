import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import Ellipsis from 'lucide-react-native/icons/ellipsis';

import { InteractivePressable } from '@/components/common/InteractivePressable';
import { useDirectionalIconStyle } from '@/i18n/direction';
import { desktopChrome, useThemeColors } from '@/theme';
import { iconSize, iconStrokeWidth } from '@/theme/icons';

export function DesktopTitlebarButton({
  symbol,
  label,
  disabled,
  onPress,
}: {
  symbol: 'back' | 'more';
  label: string;
  disabled?: boolean;
  onPress(): void;
}) {
  const c = useThemeColors();
  const direction = useDirectionalIconStyle();
  const color = disabled ? c.textMuted : c.text;
  const glyph = { color, size: iconSize.compact, strokeWidth: iconStrokeWidth.default };
  return (
    <InteractivePressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        width: desktopChrome.titlebarButtonSize,
        height: desktopChrome.titlebarButtonSize,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: desktopChrome.titlebarButtonSize / 2,
        opacity: disabled ? 0.5 : 1,
        backgroundColor: pressed && !disabled ? c.interactionOverlay : 'transparent',
      })}
    >
      {symbol === 'back' ? (
        <ChevronLeft {...glyph} style={direction} />
      ) : (
        <Ellipsis {...glyph} fill={color} />
      )}
    </InteractivePressable>
  );
}
