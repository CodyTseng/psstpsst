import Circle from 'lucide-react-native/icons/circle';
import CircleCheck from 'lucide-react-native/icons/circle-check';
import Moon from 'lucide-react-native/icons/moon';
import Sun from 'lucide-react-native/icons/sun';
import SunDim from 'lucide-react-native/icons/sun-dim';
import X from 'lucide-react-native/icons/x';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { WallpaperCanvas } from '@/components/chat/chat-wallpaper';
import { MessageAppearancePreview } from '@/components/chat/MessageAppearancePreview';
import { AppButton } from '@/components/common/AppButton';
import { AppText } from '@/components/common/AppText';
import { MediaOverlayRail, useMediaOverlayLayout } from '@/components/common/MediaOverlayRail';
import { CameraModal } from '@/components/common/CameraModal';
import { IconButton } from '@/components/common/IconButton';
import { IS_ELECTRON } from '@/lib/platform';
import type {
  WallpaperSelection,
  WallpaperEffects,
  WallpaperImage,
} from '@/services/preferences/chat-wallpaper.service';
import { EffectiveColorSchemeContext } from '@/theme/effective-color-scheme';
import {
  contentWidth,
  ThemeColorsContext,
  iconSize,
  iconStrokeWidth,
  radius,
  spacing,
  uiDensity,
  useEffectiveColorScheme,
  useThemeColors,
} from '@/theme';

type Props = {
  image: WallpaperImage;
  initial: WallpaperEffects;
  inherited: boolean;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onApply: (choice: WallpaperSelection) => void;
};

const PreviewMessages = memo(function PreviewMessages() {
  const c = useThemeColors();
  const { t } = useTranslation();
  return (
    <View style={{ gap: spacing.sm }}>
      <MessageAppearancePreview
        incoming
        message={t('wallpaper.preview_question')}
        colors={{ accentForeground: c.text, accentForegroundMuted: c.textMuted }}
        backgroundStyle={{ backgroundColor: c.surface }}
      />
      <MessageAppearancePreview
        message={t('wallpaper.preview_reply')}
        colors={c}
        backgroundStyle={{ backgroundColor: c.accent }}
      />
    </View>
  );
});

export function WallpaperEditor(props: Props) {
  const current = useEffectiveColorScheme();
  const [scheme, setScheme] = useState(current);
  return (
    <EffectiveColorSchemeContext.Provider value={scheme}>
      <ThemeColorsContext.Provider value={null}>
        <EditorContent
          {...props}
          toggleScheme={() => setScheme(scheme === 'light' ? 'dark' : 'light')}
        />
      </ThemeColorsContext.Provider>
    </EffectiveColorSchemeContext.Provider>
  );
}

function EditorContent({
  image,
  initial,
  inherited,
  busy,
  error,
  onClose,
  onApply,
  toggleScheme,
}: Props & { toggleScheme: () => void }) {
  const c = useThemeColors();
  const scheme = useEffectiveColorScheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [brightness, setBrightness] = useState(initial.brightness);
  const [blurred, setBlurred] = useState(!!initial.blurred);
  const automaticBrightness = scheme === 'dark' ? 6 : 94;
  const changeBrightness = useCallback(
    (next: number) => {
      // Returning to a legacy wallpaper's starting point must preserve its automatic theme tint.
      setBrightness(
        initial.brightness === undefined && next === automaticBrightness ? undefined : next,
      );
    },
    [initial.brightness, automaticBrightness],
  );
  const modified = brightness !== initial.brightness || blurred !== !!initial.blurred;
  const applyLabel = inherited
    ? modified
      ? 'wallpaper.apply_global'
      : 'wallpaper.inherit'
    : 'wallpaper.apply';
  const ThemeIcon = scheme === 'light' ? Sun : Moon;
  const Toggle = blurred ? CircleCheck : Circle;
  const icon = { size: iconSize.control, color: c.onOverlay, strokeWidth: iconStrokeWidth.default };
  const { rail } = useMediaOverlayLayout();
  const gutter = spacing.lg + Math.max(insets.left, insets.right);
  const tools = (
    <>
      {' '}
      <IconButton
        variant="floating"
        size={uiDensity.headerActionSize}
        icon={<X {...icon} color={c.text} size={uiDensity.headerActionIconSize} />}
        accessibilityLabel={t('common.close')}
        disabled={busy}
        onPress={onClose}
      />
      <IconButton
        variant="floating"
        size={uiDensity.headerActionSize}
        icon={<ThemeIcon {...icon} color={c.text} size={uiDensity.headerActionIconSize} />}
        accessibilityLabel={t(scheme === 'light' ? 'appearance.light' : 'appearance.dark')}
        onPress={toggleScheme}
      />
    </>
  );

  return (
    <CameraModal
      visible
      animationType="fade"
      onRequestClose={() => {
        if (!busy) onClose();
      }}
    >
      <GestureHandlerRootView style={{ flex: 1 }}>
        <WallpaperCanvas uri={image.uri} effects={{ brightness, blurred }} />
        {rail ? null : (
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              paddingHorizontal: gutter,
              paddingTop: insets.top + spacing.sm,
            }}
          >
            {tools}
          </View>
        )}
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: 'flex-end',
            paddingTop: spacing.lg,
            paddingHorizontal: gutter,
            paddingBottom: spacing.lg + insets.bottom,
          }}
        >
          <View
            style={{
              width: '100%',
              maxWidth: contentWidth.focused,
              alignSelf: 'center',
              gap: spacing.xl,
            }}
          >
            <PreviewMessages />
            <View style={{ alignSelf: 'center' }}>
              <AppButton
                variant="overlay"
                size="sm"
                fullWidth={false}
                label={t('wallpaper.blur')}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: blurred }}
                disabled={busy}
                iconLeft={
                  <View style={{ marginStart: -spacing.xs }}>
                    <Toggle {...icon} size={IS_ELECTRON ? iconSize.inline : iconSize.row} />
                  </View>
                }
                onPress={() => setBlurred((current) => !current)}
              />
            </View>
            <BrightnessControl
              value={brightness ?? automaticBrightness}
              disabled={busy}
              onChange={changeBrightness}
            />
            {error ? (
              <AppText
                align="center"
                accessibilityRole="alert"
                style={{
                  color: c.onOverlay,
                  backgroundColor: c.overlayControl,
                  padding: spacing.sm,
                  borderRadius: radius.lg,
                }}
              >
                {t(error)}
              </AppText>
            ) : null}
            <AppButton
              label={t(applyLabel)}
              variant="primary"
              loading={busy}
              onPress={() => {
                const choice = { fileName: image.fileName, brightness, blurred };
                onApply(inherited ? (modified ? { global: choice } : 'inherit') : choice);
              }}
            />
          </View>
        </ScrollView>
        {rail ? <MediaOverlayRail rail={rail}>{tools}</MediaOverlayRail> : null}
      </GestureHandlerRootView>
    </CameraModal>
  );
}

function BrightnessControl({
  value,
  disabled,
  onChange,
}: {
  value: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  const c = useThemeColors();
  const { t } = useTranslation();
  const width = useSharedValue(0);
  const progress = useSharedValue(value);
  const dragging = useSharedValue(false);
  useEffect(() => {
    if (!dragging.get()) progress.set(value);
  }, [dragging, progress, value]);
  const gesture = useMemo(() => {
    function move({ x }: { x: number }) {
      'worklet';
      if (!width.get()) return;
      const next = Math.round(Math.min(1, Math.max(0, x / width.get())) * 100);
      if (next === progress.get()) return;
      progress.set(next);
      scheduleOnRN(onChange, next);
    }
    const pan = Gesture.Pan()
      .enabled(!disabled)
      .minDistance(0)
      .maxPointers(1)
      .shouldCancelWhenOutside(false)
      .onStart((event) => {
        dragging.set(true);
        move(event);
      })
      .onUpdate(move)
      .onFinalize(() => dragging.set(false));
    const tap = Gesture.Tap()
      .enabled(!disabled)
      .onEnd((event, success) => {
        if (success) move(event);
      });
    return Gesture.Race(pan, tap);
  }, [disabled, dragging, onChange, progress, width]);
  const fill = useAnimatedStyle(() => ({ width: `${progress.get()}%` as const }));
  const adjust = (delta: number) => {
    if (!disabled) onChange(Math.min(100, Math.max(0, value + delta)));
  };
  const keyboard = IS_ELECTRON
    ? {
        tabIndex: 0 as const,
        onKeyDown(event: { key: string; preventDefault: () => void }) {
          const delta = {
            ArrowLeft: -5,
            ArrowDown: -5,
            ArrowRight: 5,
            ArrowUp: 5,
            Home: -100,
            End: 100,
          }[event.key];
          if (delta) {
            event.preventDefault();
            adjust(delta);
          }
        },
      }
    : {};
  const icon = { size: iconSize.inline, strokeWidth: iconStrokeWidth.default };
  return (
    <GestureDetector gesture={gesture} touchAction="none">
      <View
        {...keyboard}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={t('appearance.brightness')}
        accessibilityState={{ disabled }}
        accessibilityValue={{ min: 0, max: 100, now: value }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={({ nativeEvent }) =>
          adjust(nativeEvent.actionName === 'increment' ? 5 : -5)
        }
        onLayout={(event) => width.set(event.nativeEvent.layout.width)}
        style={{
          width: '100%',
          height: uiDensity.inputHeight,
          justifyContent: 'center',
          direction: 'ltr',
        }}
      >
        <View
          style={{
            height: spacing['2xl'],
            borderRadius: radius.full,
            overflow: 'hidden',
            backgroundColor: c.overlayControl,
            pointerEvents: 'none',
          }}
        >
          <Animated.View
            style={[
              {
                height: '100%',
                backgroundColor: c.onOverlay,
                opacity: 0.8,
                borderRadius: radius.xs,
              },
              fill,
            ]}
          />
          <View
            style={{
              position: 'absolute',
              inset: 0,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingHorizontal: spacing.sm,
            }}
          >
            <SunDim {...icon} color={value > 7 ? c.lightboxBackdrop : c.onOverlay} />
            <Sun {...icon} color={value > 93 ? c.lightboxBackdrop : c.onOverlay} />
          </View>
        </View>
      </View>
    </GestureDetector>
  );
}
