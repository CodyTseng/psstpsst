import X from 'lucide-react-native/icons/x';
import { View, type ViewStyle } from 'react-native';

import { InteractivePressable as Pressable } from '@/components/common/InteractivePressable';

import { AppText } from '@/components/common/AppText';
import { IconButton } from '@/components/common/IconButton';
import { InteractionOverlay } from '@/components/common/InteractionOverlay';
import { iconSize, iconStrokeWidth } from '@/theme/icons';
import { radius, spacing, useThemeColors } from '@/theme';

type QuoteTone = 'neutral' | 'onAccent';

type Props = {
  senderName: string;
  contentPreview: string;
  /** Contextual colour treatment; neutral is the app-wide default. */
  tone?: QuoteTone;
  /** Tap target (e.g. jump to the quoted message). A plain card when omitted. */
  onPress?: () => void;
  /** Renders a cancel button inside the card (composer); omitted in bubbles. */
  onCancel?: () => void;
  cancelSize?: number;
  cancelIconSize?: number;
  cancelInset?: number;
  cancelAccessibilityLabel?: string;
  /** Bare look (composer): no fill, radius, or padding — just the accent
   * strip next to the text. The default is the filled rounded card. */
  bare?: boolean;
  /** Inset interaction feedback when the quote sits inside a shared surface. */
  feedbackSurfaceRadius?: number;
  /** Extra layout (e.g. `flex: 1` next to a sibling). */
  style?: ViewStyle;
};

/**
 * The quoted-reply card — one shared look for every place a reply is shown: in
 * a bubble (tap to jump to the source), inside the composer while replying, and
 * over a media/file attachment. A left accent bar + soft fill + rounded
 * corners, the sender's name then a one-line preview. Its two closed colour
 * tones keep every caller consistent: neutral for page/surface contexts and
 * onAccent for an own-message bubble. The composer uses the `bare` variant
 * instead: no card at all, just the neutral accent strip and text on the input
 * box's own surface. When `onCancel` is set, a dismiss button sits inside the
 * card on the right.
 */
export function QuotedReply({
  senderName,
  contentPreview,
  tone = 'neutral',
  onPress,
  onCancel,
  cancelSize = spacing['2xl'],
  cancelIconSize = iconSize.control,
  cancelInset = 0,
  cancelAccessibilityLabel,
  bare,
  feedbackSurfaceRadius,
  style,
}: Props) {
  const c = useThemeColors();
  const onAccent = tone === 'onAccent';
  const accentColor = onAccent ? c.accentForeground : c.accent;
  const fillColor = onAccent ? c.accentForegroundSoft : c.insetFill;
  const contentColor = onAccent ? c.accentForegroundMuted : c.textMuted;

  const bounds: ViewStyle = bare ? { minWidth: 0 } : { minWidth: 0, maxWidth: '100%' };
  const card: ViewStyle = bare
    ? {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
      }
    : {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        backgroundColor: fillColor,
        borderLeftWidth: 2,
        borderLeftColor: accentColor,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: radius.sm,
        overflow: 'hidden',
      };
  // Keep bubble quotes content-sized and reserve the accessory's height in the composer.
  const textCol: ViewStyle = onCancel
    ? { flex: 1, minWidth: 0, minHeight: cancelSize, justifyContent: 'center', gap: 1 }
    : { flexShrink: 1, minWidth: 0, gap: 1 };
  const body = (
    <>
      {/* Bare mode has no border to lean on, so the accent strip is an
          explicit bar (rounded ends). The filled card uses border-left. */}
      {bare ? (
        <View
          style={{
            width: 2,
            alignSelf: 'stretch',
            borderRadius: 1,
            backgroundColor: accentColor,
          }}
        />
      ) : null}
      <View style={textCol}>
        <AppText
          variant="caption"
          weight="semibold"
          numberOfLines={1}
          style={{ color: accentColor }}
        >
          {senderName}
        </AppText>
        <AppText variant="caption" numberOfLines={1} style={{ color: contentColor }}>
          {contentPreview}
        </AppText>
      </View>
    </>
  );
  const contentStyle = [
    card,
    bounds,
    style,
    onCancel && { paddingEnd: cancelInset + cancelSize + spacing.sm },
  ];
  const quote = onPress ? (
    <Pressable onPress={onPress} fallbackHoverOpacity={false} style={contentStyle}>
      {({ pressed }) => (
        <>
          {pressed ? (
            <InteractionOverlay
              inset={feedbackSurfaceRadius === undefined ? 0 : spacing.xs}
              borderRadius={feedbackSurfaceRadius}
            />
          ) : null}
          {body}
        </>
      )}
    </Pressable>
  ) : (
    <View style={contentStyle}>{body}</View>
  );

  if (!onCancel) return quote;

  return (
    <View>
      {quote}
      <View
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          end: cancelInset,
          justifyContent: 'center',
          pointerEvents: 'box-none',
        }}
      >
        <IconButton
          variant="plain"
          size={cancelSize}
          hitSlop={10}
          onPress={onCancel}
          accessibilityLabel={cancelAccessibilityLabel}
          icon={
            <X
              strokeWidth={iconStrokeWidth.default}
              size={cancelIconSize}
              color={onAccent ? c.accentForeground : c.text}
            />
          }
        />
      </View>
    </View>
  );
}
