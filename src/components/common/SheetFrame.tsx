import { useMemo, type ReactElement, type ReactNode } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, type Gesture } from 'react-native-gesture-handler';
import Animated, { FadeIn, FadeOut, LayoutAnimationConfig } from 'react-native-reanimated';

import { manipulationTiming } from '@/theme/motion';
import { spacing, ThemeColorsContext, useThemeColors } from '@/theme';
import { useFloatingSeparatorColor } from '@/theme/floating-separator';
import type { BottomSheetProps } from './BottomSheet';
import { useFloatingMaterialBackdropColor } from '@/theme/floating-material';
import { SheetHeader } from './SheetHeader';

type Pan = ReturnType<typeof Gesture.Pan>;
type Props = Pick<
  BottomSheetProps,
  | 'stepKey'
  | 'title'
  | 'onClose'
  | 'onHeaderBack'
  | 'headerAction'
  | 'showHandle'
  | 'fixedSubheader'
  | 'fixedSubheaderStyle'
  | 'fixedFooter'
> & {
  children: ReactNode;
  bottomInset: number;
  gestures?: { header: Pan; subheader: Pan; footer: Pan };
  onTopLayout?: (event: LayoutChangeEvent) => void;
  onFooterLayout?: (event: LayoutChangeEvent) => void;
};

export function sheetBodyStyle(hasTop: boolean, hasFooter: boolean, bottom: number) {
  return {
    paddingHorizontal: spacing.lg,
    gap: spacing.lg,
    paddingTop: hasTop ? 0 : spacing.xl,
    paddingBottom: hasFooter ? 0 : Math.max(bottom, spacing.xl),
  };
}

function dragZone(gesture: Pan | undefined, child: ReactElement) {
  return gesture ? <GestureDetector gesture={gesture}>{child}</GestureDetector> : child;
}

/** The presenter owns the outer material. Rows and groups use a quiet inset
 * fill inside it, without changing media, semantic actions or page palettes. */
export function SheetFrame(props: Props) {
  if (props.stepKey == null) return <FrameContent {...props} />;
  return <SteppedFrame {...props} />;
}

function SteppedFrame(props: Props) {
  const enter = useMemo(
    () =>
      FadeIn.delay(manipulationTiming.duration / 4)
        .duration(manipulationTiming.duration)
        .easing(manipulationTiming.easing)
        .reduceMotion(manipulationTiming.reduceMotion),
    [],
  );
  const exit = useMemo(
    () =>
      FadeOut.duration(manipulationTiming.duration / 2)
        .easing(manipulationTiming.easing)
        .reduceMotion(manipulationTiming.reduceMotion),
    [],
  );
  return (
    <LayoutAnimationConfig skipEntering skipExiting>
      <Animated.View
        key={props.stepKey}
        entering={enter}
        exiting={exit}
        style={{ flexGrow: 1, flexShrink: 1 }}
      >
        <FrameContent {...props} />
      </Animated.View>
    </LayoutAnimationConfig>
  );
}

function FrameContent({
  title,
  onClose,
  onHeaderBack,
  headerAction,
  showHandle = true,
  fixedSubheader,
  fixedSubheaderStyle,
  fixedFooter,
  bottomInset,
  gestures,
  onTopLayout,
  onFooterLayout,
  children,
}: Props) {
  const c = useThemeColors();
  const floatingSeparator = useFloatingSeparatorColor();
  const floatingBackdrop = useFloatingMaterialBackdropColor();
  const colors = useMemo(
    () => ({
      ...c,
      floatingSeparator,
      floatingBackdrop,
      border: c.interactionOverlay,
      surfaceElevated: c.insetFill,
      surfaceMuted: c.insetFill,
    }),
    [c, floatingSeparator, floatingBackdrop],
  );
  return (
    <ThemeColorsContext.Provider value={colors}>
      <View onLayout={onTopLayout}>
        {title != null &&
          dragZone(
            gestures?.header,
            <View>
              <SheetHeader
                title={title}
                onClose={onClose}
                onBack={onHeaderBack}
                action={headerAction}
                showHandle={showHandle}
              />
            </View>,
          )}
        {fixedSubheader != null &&
          dragZone(
            gestures?.subheader,
            <View
              style={[
                {
                  paddingHorizontal: spacing.lg,
                  paddingTop: showHandle || title != null ? 0 : spacing.xl,
                  paddingBottom: spacing.lg,
                },
                fixedSubheaderStyle,
              ]}
            >
              {fixedSubheader}
            </View>,
          )}
      </View>
      {children}
      {fixedFooter != null &&
        dragZone(
          gestures?.footer,
          <View
            onLayout={onFooterLayout}
            style={{
              paddingHorizontal: spacing.lg,
              paddingTop: spacing.lg,
              paddingBottom: Math.max(bottomInset, spacing.lg),
            }}
          >
            {fixedFooter}
          </View>,
        )}
    </ThemeColorsContext.Provider>
  );
}
