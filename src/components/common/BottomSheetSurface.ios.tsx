import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';
import { useEffect, useState } from 'react';
import {
  FlatList,
  Modal,
  ScrollView,
  StyleSheet,
  View,
  type NativeSyntheticEvent,
  type ViewProps,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { useOverlayPresentation } from '@/hooks/use-overlay-presentation';
import { spacing, useEffectiveColorScheme } from '@/theme';

import type { BottomSheetProps } from './BottomSheet';
import { scheduleBottomSheetInputFocus } from './bottom-sheet-input-focus';
import { ChromeBlurTarget } from './ChromeBlurTarget';
import { SheetFrame, sheetBodyStyle } from './SheetFrame';
import { Toast } from './Toast';

type SheetInsets = { keyboard: number; bottom: number; clearRail: boolean };

const Presentation = requireOptionalNativeModule('ExpoSheetPresentation')
  ? requireNativeViewManager<
      ViewProps & {
        contentHeight: number;
        grabber: boolean;
        dark: boolean;
        onInsetsChange: (event: NativeSyntheticEvent<SheetInsets>) => void;
      }
    >('ExpoSheetPresentation')
  : null;

const orientations = ['portrait', 'portrait-upside-down', 'landscape'] as const;

/** One UIKit detent. No competing JS pan or nested scroll container: the
 * system tracks the nearest vertical scroll view, including custom grids. */
export function BottomSheetSurface<ItemT = never>(props: BottomSheetProps<ItemT>) {
  const {
    visible,
    onClose,
    onClosed,
    onOpened,
    inputFocusRef,
    stepKey,
    cardHeight,
    title,
    fixedFooter,
    fixedSubheader,
    showHandle = true,
    dismissOnBackdropPress = true,
    listProps,
    listRef,
    fixedBody,
    scrollOverlay,
    scrollStyle,
    scrollResetKey = stepKey,
    contentStyle,
    children,
    modalOverlay,
    onSheetWidthChange,
  } = props;
  const dark = useEffectiveColorScheme() === 'dark';
  const [shown, setShown] = useState(false);
  const [top, setTop] = useState(0);
  const [footer, setFooter] = useState(0);
  const [body, setBody] = useState<{ height: number; hasFooter: boolean }>();
  const [{ keyboard, clearRail }, setInsets] = useState<SheetInsets>({
    keyboard: 0,
    bottom: 0,
    clearRail: false,
  });
  useOverlayPresentation(true);
  useEffect(() => {
    if (visible && shown && inputFocusRef) return scheduleBottomSheetInputFocus(inputFocusRef);
  }, [visible, shown, inputFocusRef, stepKey]);

  const grabberSpace = showHandle ? (title != null ? spacing.lg : spacing.xl) : 0;
  const maxHeight = StyleSheet.flatten(scrollStyle)?.maxHeight;
  // Keep the previous detent until the new scroll view reports its own body.
  // Removing the old footer first would briefly request a third, shorter height.
  const hasFooter = stepKey != null && body ? body.hasFooter : fixedFooter != null;
  const measured = body !== undefined && (!hasFooter || footer > 0);
  const contentHeight =
    cardHeight ??
    (listProps || fixedBody
      ? 0
      : measured
        ? grabberSpace +
          top +
          (hasFooter ? footer : 0) +
          Math.min(body.height, typeof maxHeight === 'number' ? maxHeight : Infinity)
        : 320);
  // Ordinary lists let UIKit inset the vertical scroll range. Floating
  // pickers include the local bottom inset in their own switch clearance.
  const overlay = scrollOverlay != null;
  const scrollToEdge = !keyboard && fixedFooter == null && (fixedBody == null || overlay);
  const edges: ('top' | 'left' | 'right' | 'bottom')[] = ['top'];
  if (!clearRail) edges.push('left', 'right');
  if (!keyboard && !scrollToEdge) edges.push('bottom');
  const scrollProps = {
    contentInsetAdjustmentBehavior: scrollToEdge && !overlay ? 'scrollableAxes' : 'never',
    keyboardShouldPersistTaps: 'handled',
    showsVerticalScrollIndicator: false,
    alwaysBounceVertical: true,
  } as const;
  const canDismiss = dismissOnBackdropPress && !modalOverlay;
  return (
    <ChromeBlurTarget.Provider value={undefined}>
      <Modal
        visible={visible}
        presentationStyle="pageSheet"
        animationType="slide"
        backdropColor="transparent"
        supportedOrientations={[...orientations]}
        allowSwipeDismissal={canDismiss}
        onRequestClose={() => {
          if (visible && canDismiss) onClose();
        }}
        onShow={() => {
          if (!visible) return;
          setShown(true);
          onOpened?.();
        }}
        onDismiss={() => {
          if (!visible) onClosed?.();
        }}
      >
        <GestureHandlerRootView style={{ flex: 1 }}>
          {Presentation && (
            <Presentation
              pointerEvents="none"
              style={StyleSheet.absoluteFill}
              dark={dark}
              contentHeight={Math.ceil(contentHeight)}
              grabber={showHandle && canDismiss}
              onInsetsChange={({ nativeEvent }) => {
                const { keyboard, bottom, clearRail } = nativeEvent;
                setInsets({ keyboard, bottom, clearRail });
                props.onScrollOverlayInsetChange?.(bottom);
              }}
            />
          )}
          <SafeAreaProvider>
            <SafeAreaView edges={edges} style={{ flex: 1, paddingBottom: keyboard }}>
              <View
                style={{ flex: 1, paddingTop: grabberSpace }}
                onLayout={(event) => onSheetWidthChange?.(event.nativeEvent.layout.width)}
              >
                <SheetFrame
                  {...props}
                  bottomInset={0}
                  onTopLayout={(event) => setTop(event.nativeEvent.layout.height)}
                  onFooterLayout={(event) => setFooter(event.nativeEvent.layout.height)}
                >
                  <View style={{ flex: 1 }}>
                    {listProps ? (
                      <FlatList
                        key={scrollResetKey}
                        ref={listRef}
                        {...scrollProps}
                        {...listProps}
                        style={[{ flex: 1 }, scrollStyle, listProps.style]}
                        contentContainerStyle={[contentStyle, listProps.contentContainerStyle]}
                      />
                    ) : (
                      (fixedBody ?? (
                        <ScrollView
                          key={scrollResetKey}
                          {...scrollProps}
                          style={[{ flex: 1 }, scrollStyle]}
                          onContentSizeChange={(_, height) =>
                            setBody({ height, hasFooter: fixedFooter != null })
                          }
                          contentContainerStyle={[
                            sheetBodyStyle(
                              showHandle || title != null || fixedSubheader != null,
                              fixedFooter != null,
                              0,
                            ),
                            contentStyle,
                          ]}
                        >
                          {children}
                        </ScrollView>
                      ))
                    )}
                    {scrollOverlay}
                  </View>
                </SheetFrame>
              </View>
            </SafeAreaView>
            <Toast managesLifetime={false} />
          </SafeAreaProvider>
          {modalOverlay ? (
            <Modal transparent supportedOrientations={[...orientations]}>
              <GestureHandlerRootView style={{ flex: 1 }}>{modalOverlay}</GestureHandlerRootView>
            </Modal>
          ) : null}
        </GestureHandlerRootView>
      </Modal>
    </ChromeBlurTarget.Provider>
  );
}
