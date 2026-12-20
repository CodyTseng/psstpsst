import { useState } from 'react';
import { View } from 'react-native';

import { AppText } from '@/components/common/AppText';
import { Avatar } from '@/components/common/Avatar';
import { IconButton } from '@/components/common/IconButton';
import { InteractionOverlay } from '@/components/common/InteractionOverlay';
import { InteractivePressable as Pressable } from '@/components/common/InteractivePressable';
import { usePageGutter } from '@/hooks/use-header-top-inset';
import { spacing, uiDensity, useThemeColors } from '@/theme';

type Props = {
  pubkey: string;
  picture?: number;
  displayName: string;
  secondaryText: string;
  value?: string;
  valueTone?: 'muted' | 'success' | 'warning';
  onPress: () => void;
  infoIcon?: React.ReactNode;
  infoAccessibilityLabel?: string;
  onInfoPress?: () => void;
};

const ROW_HEIGHT = uiDensity.conversationRowHeight;

/** Nearby row with secondary metadata and a separate detail action. */
export function NearbyPeerListItem({
  pubkey,
  picture,
  displayName,
  secondaryText,
  value,
  valueTone = 'muted',
  onPress,
  infoIcon,
  infoAccessibilityLabel,
  onInfoPress,
}: Props) {
  const c = useThemeColors();
  const gutter = usePageGutter(uiDensity.conversationRowHorizontalPadding);
  const [rowHovered, setRowHovered] = useState(false);
  const [rowPressed, setRowPressed] = useState(false);

  return (
    <View
      style={{
        height: ROW_HEIGHT,
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: c.background,
      }}
    >
      {rowHovered || rowPressed ? <InteractionOverlay /> : null}
      <Pressable
        accessibilityRole="button"
        pressFeedback="delayed"
        fallbackHoverOpacity={false}
        onPress={onPress}
        onPressIn={() => setRowPressed(true)}
        onPressOut={() => setRowPressed(false)}
        onHoverIn={() => setRowHovered(true)}
        onHoverOut={() => setRowHovered(false)}
        style={{
          height: ROW_HEIGHT,
          paddingStart: gutter,
          paddingEnd: onInfoPress ? spacing.sm : gutter,
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          gap: uiDensity.conversationRowIconGap,
        }}
      >
        <Avatar
          pubkey={pubkey}
          picture={picture}
          name={displayName}
          size={uiDensity.conversationRowAvatarSize}
        />
        <View style={{ flex: 1, minWidth: 0, gap: spacing.xs / 2 }}>
          <AppText variant="body" weight="semibold" numberOfLines={1}>
            {displayName}
          </AppText>
          <AppText variant="body" tone="muted" numberOfLines={1}>
            {secondaryText}
          </AppText>
        </View>
        {value ? (
          <AppText variant="caption" weight="semibold" tone={valueTone} numberOfLines={1}>
            {value}
          </AppText>
        ) : null}
      </Pressable>
      {onInfoPress && infoIcon ? (
        <IconButton
          icon={infoIcon}
          size={uiDensity.iconButtonSize}
          variant="plain"
          accessibilityLabel={infoAccessibilityLabel}
          onPress={onInfoPress}
          style={{ marginEnd: gutter }}
        />
      ) : null}
    </View>
  );
}
