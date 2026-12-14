import type { SharedValue } from 'react-native-reanimated';
import { DangerCircle as CircleAlert } from '@solar-icons/react-native/category/ui/Linear/DangerCircle';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { InteractivePressable as Pressable } from '@/components/common/InteractivePressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChatComposerFeedbackSlot } from '@/components/chat/ChatComposerFeedbackSlot';
import { AppText } from '@/components/common/AppText';
import { ChromeBackdrop } from '@/components/common/ChromeBackdrop';
import { FloatingMaterial } from '@/components/common/FloatingMaterial';
import { InteractionOverlay } from '@/components/common/InteractionOverlay';
import { getComposerBottomInset } from '@/lib/layout/bottom-chrome';
import { bottomBarHeight, spacing, uiDensity, useThemeColors } from '@/theme';

type Props = {
  aboveInput?: ReactNode;
  composerOcclusionExtra?: SharedValue<number>;
  status: 'unsupported' | 'proximity_identity_changed' | 'group_read_only';
  /** Open the reason sheet. Only meaningful for `unsupported`. */
  onPressDetails: () => void;
};

type FrameProps = {
  aboveInput?: ReactNode;
  composerOcclusionExtra?: SharedValue<number>;
  children?: ReactNode;
  onPress?: () => void;
};

/** Stable composer chrome used by every support-gate state. */
function ChatComposerFrame({ children, aboveInput, composerOcclusionExtra, onPress }: FrameProps) {
  const insets = useSafeAreaInsets();
  const [feedbackHeight, setFeedbackHeight] = useState(0);
  const safe = getComposerBottomInset(insets.bottom);
  const cornerRadius = uiDensity.composerActionSize / 2;
  const bar = {
    minHeight: uiDensity.composerActionSize,
    marginHorizontal: spacing.lg,
    marginTop: uiDensity.composerPaddingTop,
    marginBottom: uiDensity.composerPaddingBottom,
    paddingHorizontal: spacing.md,
    borderRadius: cornerRadius,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  } as const;

  return (
    <View
      style={{
        marginTop: -(bottomBarHeight + safe + feedbackHeight),
        zIndex: 1,
        pointerEvents: 'box-none',
      }}
    >
      <View
        style={{
          position: 'absolute',
          top: feedbackHeight,
          bottom: 0,
          start: 0,
          end: 0,
          pointerEvents: 'none',
        }}
      >
        <ChromeBackdrop
          scrollbarOcclusion="bottom"
          floatingFadeHeight={bottomBarHeight + safe - uiDensity.composerPaddingTop}
        />
      </View>
      <ChatComposerFeedbackSlot
        occlusion={composerOcclusionExtra}
        height={feedbackHeight}
        onHeightChange={(height) => setFeedbackHeight((current) => Math.max(current, height))}
      >
        {aboveInput}
      </ChatComposerFeedbackSlot>
      {onPress ? (
        <Pressable onPress={onPress} fallbackHoverOpacity={false} style={bar}>
          {({ pressed }) => (
            <>
              <FloatingMaterial cornerRadius={cornerRadius} />
              {pressed ? <InteractionOverlay /> : null}
              {children}
            </>
          )}
        </Pressable>
      ) : (
        <View style={bar}>
          <FloatingMaterial cornerRadius={cornerRadius} />
          {children}
        </View>
      )}
      <View style={{ height: safe }} />
    </View>
  );
}

/**
 * Stands in for the composer when the conversation cannot accept messages.
 *   - `unsupported`: a muted, tappable notice that opens the reason sheet.
 *   - `proximity_identity_changed`: a read-only history notice.
 * Uses the resting composer's bottom clearance while allowing notices to wrap.
 */
export function ChatComposerGate({
  status,
  aboveInput,
  composerOcclusionExtra,
  onPressDetails,
}: Props) {
  const { t } = useTranslation();
  const c = useThemeColors();

  return (
    <ChatComposerFrame
      aboveInput={aboveInput}
      composerOcclusionExtra={composerOcclusionExtra}
      onPress={status === 'unsupported' ? onPressDetails : undefined}
    >
      <CircleAlert size={18} color={c.warning} />
      <AppText variant="body" tone="muted" style={{ flexShrink: 1 }}>
        {status === 'proximity_identity_changed'
          ? t('nearby.account_changed_history')
          : status === 'group_read_only'
            ? t('group.read_only')
            : t('composer.unavailable')}
      </AppText>
    </ChatComposerFrame>
  );
}
