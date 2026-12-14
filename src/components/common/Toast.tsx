import { useEffect, useRef, useState } from 'react';
import Undo2 from 'lucide-react-native/icons/undo-2';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import Reanimated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { AppButton } from '@/components/common/AppButton';
import { AppText } from '@/components/common/AppText';
import { FloatingMaterial } from '@/components/common/FloatingMaterial';
import { useFloatingMaterialBackdropColor } from '@/components/common/FloatingMaterialFallback';
import { DangerCircle } from '@solar-icons/react-native/category/ui/Linear/DangerCircle';
import { useIsRTL } from '@/i18n/direction';
import {
  getFloatingTabBarHorizontalInsets,
  getFloatingTabBarLayout,
} from '@/lib/layout/bottom-chrome';
import { toastKeyboardTranslateY } from '@/lib/layout/toast-keyboard-position';
import { toastPaneInsets } from '@/lib/layout/toast-pane-position';
import { isWideLayoutSize } from '@/lib/layout/wide-layout';
import { IS_ELECTRON } from '@/lib/platform';
import {
  UNDO_WINDOW_MS,
  undoPendingConversationDeletion,
  useConversationDeletionStore,
} from '@/stores/conversation-deletion.store';
import { usePaneLayoutStore } from '@/stores/pane-layout.store';
import { useToastStore } from '@/stores/toast.store';
import {
  iconSize,
  iconStrokeWidth,
  radius,
  spacing,
  uiDensity,
  useSurfaceShadow,
  useThemeColors,
} from '@/theme';
import { accentTextOnSurface } from '@/theme/accents';

const VISIBLE_MS = 1800;
const ERROR_VISIBLE_MS = 4500;
const ENTER_MS = 180;
const EXIT_MS = 220;
const ENTER_OFFSET = spacing.sm;
const COUNTDOWN_SIZE = 24;
const COUNTDOWN_RADIUS = 10;
const COUNTDOWN_CIRCUMFERENCE = 2 * Math.PI * COUNTDOWN_RADIUS;
// Centering the ring in the taller action target already adds vertical space.
const COUNTDOWN_INSET = (uiDensity.headerActionSize - COUNTDOWN_SIZE) / 2;
const CountdownArc = Reanimated.createAnimatedComponent(Circle);

type Props = {
  /** Keep false for a mirror rendered inside a native modal. The root Toast
   * remains responsible for clearing the shared message. */
  managesLifetime?: boolean;
};

function hideToastIfCurrent(id: number) {
  const toast = useToastStore.getState();
  if (toast.id === id) toast.hide();
}

function DeletionAnnouncement({ deadline }: { deadline: number | null }) {
  const { t, i18n } = useTranslation();
  const announcedDeadline = useRef<number | null>(null);
  const seconds = new Intl.NumberFormat(i18n?.language).format(UNDO_WINDOW_MS / 1000);
  const message = `${t('conversations.delete_countdown', { seconds })}. ${t('conversations.undo_delete')}`;
  const isWeb = Platform.OS === 'web';

  useEffect(() => {
    if (isWeb || deadline === null || deadline === announcedDeadline.current) return;
    announcedDeadline.current = deadline;
    AccessibilityInfo.announceForAccessibility(message);
  }, [deadline, isWeb, message]);

  // Keep the live region mounted so web screen readers catch its text changes.
  return isWeb ? (
    <View
      role="status"
      aria-live="polite"
      style={{
        position: 'absolute',
        width: 1,
        height: 1,
        overflow: 'hidden',
        opacity: 0,
        pointerEvents: 'none',
      }}
    >
      {deadline !== null ? <AppText key={deadline}>{message}</AppText> : null}
    </View>
  ) : null;
}

function DeletionCountdown({ deadline, isRTL }: { deadline: number; isRTL: boolean }) {
  const { t, i18n } = useTranslation();
  const c = useThemeColors();
  const backdrop = useFloatingMaterialBackdropColor();
  const undoColor = accentTextOnSurface(c.accent, backdrop);
  const [now, setNow] = useState(Date.now);
  const remaining = Math.max(0, deadline - now);
  const arcRemaining = useSharedValue(Math.min(remaining, UNDO_WINDOW_MS));
  const reducedMotion = useReducedMotion();
  useEffect(() => {
    if (reducedMotion) return;
    const duration = Math.max(0, deadline - Date.now());
    arcRemaining.set(Math.min(duration, UNDO_WINDOW_MS));
    arcRemaining.set(withTiming(0, { duration, easing: Easing.linear }));
    return () => cancelAnimation(arcRemaining);
  }, [arcRemaining, deadline, reducedMotion]);
  const arcProps = useAnimatedProps(() => ({
    strokeDashoffset: COUNTDOWN_CIRCUMFERENCE * (1 - arcRemaining.get() / UNDO_WINDOW_MS),
  }));

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);
  const countdown = Math.ceil(remaining / 1000);
  const seconds = new Intl.NumberFormat(i18n?.language).format(countdown);
  const center = COUNTDOWN_SIZE / 2;
  return (
    <>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{
          width: COUNTDOWN_SIZE,
          height: COUNTDOWN_SIZE,
          flexShrink: 0,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Svg width={COUNTDOWN_SIZE} height={COUNTDOWN_SIZE} style={StyleSheet.absoluteFill}>
          <Circle
            cx={center}
            cy={center}
            r={COUNTDOWN_RADIUS}
            fill="none"
            stroke={c.border}
            strokeWidth={1.5}
          />
          <CountdownArc
            cx={center}
            cy={center}
            r={COUNTDOWN_RADIUS}
            fill="none"
            stroke={c.text}
            strokeWidth={1.5}
            strokeLinecap="round"
            strokeDasharray={[COUNTDOWN_CIRCUMFERENCE, COUNTDOWN_CIRCUMFERENCE]}
            animatedProps={arcProps}
            transform={`rotate(-90 ${center} ${center})`}
          />
        </Svg>
        <AppText
          variant="caption"
          weight="semibold"
          allowFontScaling={false}
          style={{ fontVariant: ['tabular-nums'] }}
        >
          {seconds}
        </AppText>
      </View>
      <AppText
        variant="body"
        accessibilityLabel={t('conversations.delete_countdown', { seconds })}
        style={{ flex: 1, paddingVertical: spacing.xs }}
      >
        {t('conversations.conversation_deleted')}
      </AppText>
      <View style={{ alignSelf: 'center' }}>
        <AppButton
          label={t('conversations.undo_delete')}
          variant="accentText"
          labelWeight="semibold"
          labelColor={undoColor}
          fullWidth={false}
          compact
          compactAxis="none"
          minimumSize={uiDensity.headerActionSize}
          iconLeft={
            <Undo2
              size={iconSize.inline}
              strokeWidth={iconStrokeWidth.default}
              color={undoColor}
              style={{ transform: [{ scaleX: isRTL ? -1 : 1 }] }}
            />
          }
          onPress={undoPendingConversationDeletion}
        />
      </View>
    </>
  );
}

/**
 * The shared toast host. Centers in the window or a requested logical pane,
 * fades + lifts in, holds briefly, then fades out.
 * Timed undo feedback takes priority over ordinary notifications.
 */
export function Toast({ managesLifetime = true }: Props = {}) {
  const c = useThemeColors();
  const surfaceShadow = useSurfaceShadow('notice');
  const insets = useSafeAreaInsets();
  const message = useToastStore((s) => s.message);
  const id = useToastStore((s) => s.id);
  const toastTarget = useToastStore((s) => s.target);
  const variant = useToastStore((s) => s.variant);
  const deadline = useConversationDeletionStore((state) => state.deadline);
  const canUndo = deadline !== null;
  const tabs = getFloatingTabBarLayout(insets.bottom);
  const bottom = tabs.bottom + tabs.surfaceHeight + spacing.sm;
  const passiveMessage = canUndo ? null : message;
  const passiveId = canUndo ? null : id;
  const target = canUndo ? 'primary' : toastTarget;
  const isError = !canUndo && variant === 'error';
  const { width, height } = useWindowDimensions();
  const isRTL = useIsRTL();
  const wide = isWideLayoutSize(width, height);
  // A visible toast uses the tab pane's width even when it is in another pane.
  const primaryWidth = usePaneLayoutStore((s) =>
    (passiveMessage || canUndo) && wide ? s.primaryWidth : null,
  );
  const split = primaryWidth !== null && primaryWidth > 0 && primaryWidth < width;
  const paneInsets = toastPaneInsets(target, width, primaryWidth, isRTL);
  // The reported primary pane width includes the divider on its inner edge.
  const dividerWidth = split ? (IS_ELECTRON ? 1 : StyleSheet.hairlineWidth) : 0;
  const primaryDivider = target === 'primary' ? dividerWidth : 0;
  const tabPaneWidth = split ? primaryWidth - dividerWidth : width;
  const tabInsets = getFloatingTabBarHorizontalInsets(tabPaneWidth, insets, split, isRTL);
  const maxWidth = Math.max(0, tabPaneWidth - tabInsets.left - tabInsets.right);
  const keyboard = useReanimatedKeyboardAnimation();
  const visibility = useSharedValue(0);
  const animatedStyle = useAnimatedStyle(
    () => ({
      opacity: visibility.value,
      transform: [
        {
          translateY:
            toastKeyboardTranslateY(keyboard.height.value, keyboard.progress.value, insets.bottom) +
            (1 - visibility.value) * ENTER_OFFSET,
        },
      ],
    }),
    [insets.bottom],
  );

  useEffect(() => {
    if (!passiveMessage && !canUndo) return;
    cancelAnimation(visibility);
    // eslint-disable-next-line react-hooks/immutability -- Reanimated shared values are mutable.
    visibility.value = 0;
    visibility.value = withTiming(1, {
      duration: ENTER_MS,
      easing: Easing.out(Easing.cubic),
      reduceMotion: ReduceMotion.System,
    });
    if (canUndo) return () => cancelAnimation(visibility);
    const timer = setTimeout(
      () => {
        visibility.value = withTiming(
          0,
          {
            duration: EXIT_MS,
            easing: Easing.out(Easing.cubic),
            reduceMotion: ReduceMotion.System,
          },
          (finished) => {
            if (finished && managesLifetime && passiveId !== null)
              scheduleOnRN(hideToastIfCurrent, passiveId);
          },
        );
      },
      isError ? ERROR_VISIBLE_MS : VISIBLE_MS,
    );
    return () => {
      clearTimeout(timer);
      cancelAnimation(visibility);
    };
  }, [canUndo, isError, managesLifetime, passiveId, passiveMessage, visibility]);

  const toast =
    !passiveMessage && !canUndo ? null : (
      <Reanimated.View
        style={[
          {
            position: 'absolute',
            ...paneInsets,
            bottom,
            zIndex: 1,
            alignItems: 'center',
            paddingLeft: spacing.lg + (paneInsets.left === 0 ? insets.left : primaryDivider),
            paddingRight: spacing.lg + (paneInsets.right === 0 ? insets.right : primaryDivider),
          },
          animatedStyle,
          { pointerEvents: canUndo ? 'box-none' : 'none' },
        ]}
      >
        <View
          accessibilityRole={isError ? 'alert' : undefined}
          accessibilityLiveRegion={canUndo ? 'none' : isError ? 'assertive' : 'polite'}
          style={{
            width: '100%',
            maxWidth,
            minHeight: uiDensity.headerActionSize,
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.sm,
            borderRadius: radius.lg,
            ...surfaceShadow,
            ...(canUndo
              ? {
                  paddingStart: COUNTDOWN_INSET,
                  paddingEnd: COUNTDOWN_INSET + spacing.md / 2,
                }
              : {
                  paddingHorizontal: spacing.lg,
                  paddingVertical: spacing.sm,
                }),
          }}
        >
          <FloatingMaterial cornerRadius={radius.lg} />
          {isError ? (
            <DangerCircle size={spacing.lg} color={c.danger} style={{ flexShrink: 0 }} />
          ) : null}
          {deadline !== null ? (
            <DeletionCountdown key={deadline} deadline={deadline} isRTL={isRTL} />
          ) : (
            <AppText
              variant="body"
              tone={isError ? 'danger' : 'default'}
              style={{ flexShrink: 1, minWidth: 0 }}
            >
              {passiveMessage}
            </AppText>
          )}
        </View>
      </Reanimated.View>
    );
  return (
    <>
      {managesLifetime ? <DeletionAnnouncement deadline={deadline} /> : null}
      {toast}
    </>
  );
}
