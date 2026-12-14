import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  type FlatListProps,
  type FlatList,
  Modal,
  Platform,
  type StyleProp,
  StyleSheet,
  type TextInput,
  useWindowDimensions,
  View,
  type ViewStyle,
} from 'react-native';

import { InteractivePressable as Pressable } from '@/components/common/InteractivePressable';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IS_ELECTRON } from '@/lib/platform';
import { isWideLayoutSize } from '@/lib/layout/wide-layout';
import { useOverlayPresentation } from '@/hooks/use-overlay-presentation';
import {
  contentWidth,
  desktopChrome,
  radius,
  sheetCornerRadius,
  spacing,
  useThemeColors,
} from '@/theme';

import { createSheetContentPan, type SheetContentPanState } from './bottom-sheet-content-gesture';
import { scheduleBottomSheetInputFocus } from './bottom-sheet-input-focus';
import { scheduleBottomSheetOpenAnimation } from './bottom-sheet-open-animation';
import { ChromeBlurTarget } from './ChromeBlurTarget';
import { SheetBodyGestureContext, SheetBodyScrollContext } from './sheet-body-gestures';
import { SheetHeader } from './SheetHeader';
import { Toast } from './Toast';

type Props<ItemT = never> = {
  visible: boolean;
  onClose: () => void;
  /** Allow tapping the backdrop to close the sheet. Default true. */
  dismissOnBackdropPress?: boolean;
  /** Input to focus after the native Modal becomes keyboard-ready. */
  inputFocusRef?: RefObject<TextInput | null>;
  /** Refocus `inputFocusRef` when an already-open sheet enters a new input step. */
  inputFocusKey?: string | number | null;
  /** Runs after the entrance animation completes. */
  onOpened?: () => void;
  /** Fired once the exit animation finishes and the sheet has unmounted. Use
   * this to launch another modal (e.g. the image picker) so two native modals
   * don't fight during the transition. */
  onClosed?: () => void;
  /** Show the drag grabber handle. Default true. */
  showHandle?: boolean;
  /** Width cap in two-pane layouts. Single-pane sheets always fill the window. */
  maxWidth?: number;
  /** Fixed viewport height for a picker. Capped to the available sheet height. */
  cardHeight?: number;
  /** Task/detail title. When present, BottomSheet renders the standard fixed
   * close/title/action header below the grabber. Omit only for a short,
   * self-explanatory action sheet. */
  title?: string;
  /** Show a back button in the header when a step can return inside the sheet. */
  onHeaderBack?: () => void;
  /** One optional title-bar action or passive account identity indicator. */
  headerAction?: ReactNode;
  /** Optional non-scrolling business content below the standard header. It
   * receives the same ungated pull-to-dismiss gesture as the grabber. */
  fixedSubheader?: ReactNode;
  fixedSubheaderStyle?: StyleProp<ViewStyle>;
  /** Optional non-scrolling content below the body. BottomSheet owns its
   * horizontal padding and bottom safe-area inset. */
  fixedFooter?: ReactNode;
  /** Merged onto the body ScrollView viewport. Use this to give a bounded
   * scrolling preview a fixed height. */
  scrollStyle?: StyleProp<ViewStyle>;
  /** Fixed decoration painted above the body ScrollView, such as EdgeFade. */
  scrollOverlay?: ReactNode;
  /** Reset the shared body offset when one mounted sheet replaces its body with
   * another step (for example recipient picker -> confirmation preview). */
  scrollResetKey?: string | number;
  /** Full-screen content painted above this sheet inside the same native Modal.
   * Use for an immersive child surface that must close back to this sheet. */
  modalOverlay?: ReactNode;
  /** Merged onto the scrollable content container. Body blocks default to
   * spacing.lg; list rows retain their own spacing. Do not add header clearance. */
  contentStyle?: StyleProp<ViewStyle>;
  /** Fills the body viewport when its content owns its own scrolling. */
  fixedBody?: ReactNode;
  /** Let a static fixed body dismiss the sheet from anywhere in its viewport. */
  fixedBodyDragToDismiss?: boolean;
  /** Make the sheet pull-down gesture available to a fixed body's own list. */
  fixedBodyScrolls?: boolean;
  /** Preserve Android's default fling dispatch for picker lists. */
  preserveAndroidListMomentum?: boolean;
  listRef?: RefObject<FlatList<ItemT> | null>;
  /** Render the body as a virtualized list while retaining the sheet's shared
   * UI-thread scroll/pull-down coordination. Use this for unbounded pickers;
   * ordinary short or preview bodies should keep using `children`. */
  listProps?: Omit<
    FlatListProps<ItemT>,
    | 'CellRendererComponent'
    | 'bounces'
    | 'contentContainerStyle'
    | 'onContentSizeChange'
    | 'onLayout'
    | 'onScroll'
    | 'scrollEnabled'
    | 'scrollEventThrottle'
    | 'showsVerticalScrollIndicator'
  > & {
    contentContainerStyle?: FlatListProps<ItemT>['contentContainerStyle'];
  };
  children?: ReactNode;
};

const DISMISS_DISTANCE = 120;
const DISMISS_VELOCITY = 800;
const OPEN_MS = 280;
const CLOSE_MS = 280;
// When the keyboard rises under the sheet, tuck the card this far *behind* the
// keyboard's top edge so its flat bottom slides under the keyboard's rounded top
// corners (the keyboard is rounded, the card is square) — keeps the visible
// bottom-padding strip tight while leaving the content above the keyboard.
const KEYBOARD_TUCK = 16;
// A same-colour panel hanging just below the card that fills the area behind the
// keyboard once the card lifts, so the rounded corners are always backed by the
// sheet colour no matter their radius (the tuck alone can fall a hair short).
const KEYBOARD_SKIRT = 48;

// On the Electron (web) renderer a sheet that opens while a pointer is still
// held — summoned by a long-press or a right-click — receives the release's
// synthesized click on whatever row now sits under the pointer, reading as a
// spurious activation (the account switcher's Add row "clicked" itself when the
// long-press on the Me tab was released). Track held pointers globally so the
// open effect can swallow that one release click (see below).
const heldPointers = new Set<number>();
if (IS_ELECTRON) {
  const release = (e: PointerEvent) => heldPointers.delete(e.pointerId);
  window.addEventListener('pointerdown', (e) => heldPointers.add(e.pointerId), true);
  window.addEventListener('pointerup', release, true);
  window.addEventListener('pointercancel', release, true);
}

/**
 * Bottom sheet built on RN Modal. The backdrop fades in place while the card
 * slides up from the bottom; it dismisses by dragging the **grabber** down,
 * tapping the backdrop, or (when at the content's top) pulling the content down.
 *
 * **Capped at the screen height** — content lives in a `ScrollView` whose scroll
 * is enabled only when it actually overflows (measured), so short sheets behave
 * like a plain card. The drag and the scroll are coordinated on the **UI thread**
 * via reanimated worklets + a shared scroll offset: the *content* pan follows the
 * finger (and dismisses past a threshold) only for a downward gesture begun at
 * the top; a gesture begun in scrolled content remains a scroll until release.
 * Running this on the UI thread (not JS callbacks)
 * is what keeps the two gestures from wedging the touch system.
 *
 * **The grabber and fixed chrome regions have their own *ungated* dismiss
 * pans** — a downward drag there always closes the sheet, no matter the body
 * scroll offset. This is the reliable "pull fixed chrome down to close"
 * affordance for a sheet whose body scrolls or is wall-to-wall `Pressable` rows.
 * The body remains the sheet's single coordinated vertical ScrollView, so fixed
 * chrome never creates a nested-scroll gesture race.
 */
export function BottomSheet<ItemT = never>(props: Props<ItemT>) {
  const [snapshot, setSnapshot] = useState<Props<ItemT> | null>(props.visible ? props : null);
  // Retain the last presented content while the native Modal animates out.
  // Conditional render-time state adjustment avoids an empty committed frame.
  if (props.visible && snapshot !== props) setSnapshot(props);
  const notifyClosed = props.onClosed;
  const onClosed = useCallback(() => {
    setSnapshot(null);
    notifyClosed?.();
  }, [notifyClosed]);
  return (
    <BottomSheetSurface
      {...(props.visible ? props : (snapshot ?? props))}
      visible={props.visible}
      onClose={props.onClose}
      onClosed={onClosed}
      modalOverlay={props.modalOverlay}
    />
  );
}

function BottomSheetSurface<ItemT = never>({
  visible,
  onClose,
  dismissOnBackdropPress = true,
  inputFocusRef,
  inputFocusKey,
  onOpened,
  onClosed,
  showHandle = true,
  maxWidth = contentWidth.sheet,
  cardHeight,
  title,
  onHeaderBack,
  headerAction,
  fixedSubheader,
  fixedSubheaderStyle,
  fixedFooter,
  scrollStyle,
  scrollOverlay,
  scrollResetKey,
  modalOverlay,
  contentStyle,
  fixedBody,
  fixedBodyDragToDismiss = false,
  fixedBodyScrolls = false,
  preserveAndroidListMomentum = false,
  listRef,
  listProps,
  children,
}: Props<ItemT>) {
  const { width, height } = useWindowDimensions();
  const wide = isWideLayoutSize(width, height);
  const insets = useSafeAreaInsets();
  const c = useThemeColors();
  const [mounted, setMounted] = useState(visible);
  useOverlayPresentation(visible || mounted);
  const [dragClosing, setDragClosing] = useState(false);
  const [opened, setOpened] = useState(false);
  const presentationRef = useRef(0);
  const presentation = useSharedValue(0);
  const modalPresentedRef = useRef(false);
  const cancelInputFocusRef = useRef<(() => void) | null>(null);
  const cancelOpenAnimationRef = useRef<(() => void) | null>(null);
  const translateY = useSharedValue(height);
  const dragY = useSharedValue(0);
  const backdrop = useSharedValue(0);
  const scrollY = useSharedValue(0);
  const contentPanState = useSharedValue<SheetContentPanState>({ phase: 'pending', x: 0, y: 0 });
  // Keyboard movement on the reanimated timeline (`height` 0 → -keyboardHeight,
  // `progress` 0 → 1) so the card rides above a keyboard raised by a field inside
  // it — on the UI thread (smoother than RN's `KeyboardAvoidingView`), and so we
  // can also tuck it behind the keyboard's rounded top (see KEYBOARD_TUCK).
  const kb = useReanimatedKeyboardAnimation();
  useLayoutEffect(() => {
    // Invalidate queued close completions at commit, before a reopened sheet
    // schedules its next entrance frame.
    if (visible) {
      presentationRef.current += 1;
      presentation.set(presentationRef.current);
    }
  }, [presentation, visible]);
  const finishOpen = useCallback(() => {
    setOpened(true);
    onOpened?.();
  }, [onOpened]);

  const cancelInputFocus = useCallback(() => {
    cancelInputFocusRef.current?.();
    cancelInputFocusRef.current = null;
  }, []);
  const scheduleInputFocus = useCallback(() => {
    cancelInputFocus();
    if (inputFocusRef) {
      cancelInputFocusRef.current = scheduleBottomSheetInputFocus(inputFocusRef);
    }
  }, [cancelInputFocus, inputFocusRef]);

  const cancelOpenAnimation = useCallback(() => {
    cancelOpenAnimationRef.current?.();
    cancelOpenAnimationRef.current = null;
  }, []);
  const scheduleOpenAnimation = useCallback(() => {
    cancelOpenAnimation();
    cancelOpenAnimationRef.current = scheduleBottomSheetOpenAnimation(() => {
      cancelOpenAnimationRef.current = null;
      const config = { duration: OPEN_MS, easing: Easing.out(Easing.cubic) };
      dragY.set(withTiming(0, config));
      translateY.set(
        withTiming(0, config, (finished) => {
          if (finished) runOnJS(finishOpen)();
        }),
      );
      backdrop.value = withTiming(1, {
        duration: OPEN_MS,
        easing: Easing.out(Easing.cubic),
      });
    });
  }, [backdrop, cancelOpenAnimation, dragY, finishOpen, translateY]);
  const handleModalShow = useCallback(() => {
    modalPresentedRef.current = true;
    if (!visible) return;
    scheduleOpenAnimation();
    scheduleInputFocus();
  }, [scheduleInputFocus, scheduleOpenAnimation, visible]);

  useEffect(() => {
    if (visible) return;
    cancelOpenAnimation();
    cancelInputFocus();
  }, [cancelInputFocus, cancelOpenAnimation, visible]);

  useEffect(() => {
    if (!visible || !modalPresentedRef.current || inputFocusRef == null) return;
    scheduleInputFocus();
    return cancelInputFocus;
  }, [cancelInputFocus, inputFocusKey, inputFocusRef, scheduleInputFocus, visible]);

  useEffect(
    () => () => {
      cancelInputFocus();
      cancelOpenAnimation();
    },
    [cancelInputFocus, cancelOpenAnimation],
  );
  // A drag-committed close owns its UI-thread animation. The parent still flips
  // `visible` immediately, but that state change must not replace the in-flight
  // animation with a fresh timing after a JS round trip.
  const finishClose = useCallback(
    (closingPresentation: number) => {
      if (presentationRef.current !== closingPresentation) return;
      setMounted(false);
      setDragClosing(false);
      onClosed?.();
    },
    [onClosed],
  );
  const beginDragClose = useCallback(() => {
    setDragClosing(true);
    onClose();
  }, [onClose]);

  // Enable inner scrolling only when the content overflows the capped card.
  const [scrollEnabled, setScrollEnabled] = useState(false);
  const viewportH = useRef(0);
  const contentH = useRef(0);
  const recomputeScroll = () => {
    const next = contentH.current > viewportH.current + 1;
    setScrollEnabled((prev) => (prev === next ? prev : next));
  };

  const scrollHandler = useAnimatedScrollHandler((e) => {
    scrollY.value = e.contentOffset.y;
  });

  const resetScroll = useCallback(() => {
    // eslint-disable-next-line react-hooks/immutability -- Reanimated shared values are mutable.
    scrollY.value = 0;
  }, [scrollY]);
  useEffect(() => {
    resetScroll();
  }, [resetScroll, scrollResetKey]);

  // Drag-to-dismiss in two flavours so a downward pull always closes the sheet —
  // even when the body scrolls or is wall-to-wall Pressables with no bare drag zone:
  //   • fixed-region pans — *ungated* pans on the grabber, sheet header,
  //     subheader, and footer. A downward drag there always follows the finger
  //     and dismisses past the threshold, regardless of the body scroll offset.
  //   • the content pan — coordinated with the ScrollView's native gesture (both run
  //     *simultaneously*): only a downward gesture begun at the top can move
  //     the card. Reaching the top during a scroll never transfers ownership.
  // Coordinating on the UI thread (not JS callbacks) is what stops the two from
  // wedging the touch system.
  const canDrag = visible && opened;
  const usePlainListPan = preserveAndroidListMomentum && Platform.OS === 'android';
  const {
    grabberPan,
    sheetHeaderPan,
    fixedSubheaderPan,
    fixedFooterPan,
    fixedBodyPan,
    listGesture,
    bodyGestures,
  } = useMemo(() => {
    const settleBack = () => {
      'worklet';
      dragY.set(withTiming(0, { duration: 180, easing: Easing.out(Easing.cubic) }));
    };
    const dismissFromDrag = () => {
      'worklet';
      const closingPresentation = presentation.value;
      // Keep moving on the UI thread from the finger's release position. The
      // ease-out starts immediately; the parent state update only changes the
      // declarative visibility and does not re-drive this visual close.
      // eslint-disable-next-line react-hooks/immutability -- Reanimated values are mutable in worklets.
      backdrop.value = withTiming(0, {
        duration: CLOSE_MS,
        easing: Easing.out(Easing.cubic),
      });
      // eslint-disable-next-line react-hooks/immutability -- Reanimated values are mutable in worklets.
      translateY.value = withTiming(
        height,
        { duration: CLOSE_MS, easing: Easing.out(Easing.cubic) },
        (finished) => {
          if (finished) runOnJS(finishClose)(closingPresentation);
        },
      );
      runOnJS(beginDragClose)();
    };
    // Ungated: a downward drag always follows the finger and dismisses past the
    // threshold, regardless of scroll offset. Each detector needs its own gesture
    // instance because one gesture object can only attach to one GestureDetector.
    const makeUngated = () =>
      Gesture.Pan()
        .enabled(canDrag)
        .activeOffsetY(10)
        .onUpdate((e) => {
          'worklet';
          dragY.set(Math.max(0, e.translationY));
        })
        .onEnd((e, success) => {
          'worklet';
          if (success && (e.translationY > DISMISS_DISTANCE || e.velocityY > DISMISS_VELOCITY))
            dismissFromDrag();
          else settleBack();
        });
    const native = Gesture.Native();
    const content = createSheetContentPan({
      // A Native handler changes Android's fling dispatch. Recognize only a
      // fresh downward pull before the native scroller claims its drag slop.
      native: usePlainListPan ? undefined : native,
      activationDistance: usePlainListPan ? 4 : undefined,
      scrollY,
      translateY: dragY,
      state: contentPanState,
      enabled: canDrag,
      settle: settleBack,
      dismiss: dismissFromDrag,
      dismissDistance: DISMISS_DISTANCE,
      dismissVelocity: DISMISS_VELOCITY,
    });
    if (!usePlainListPan) native.simultaneousWithExternalGesture(content);
    return {
      grabberPan: makeUngated(),
      sheetHeaderPan: makeUngated(),
      fixedSubheaderPan: makeUngated(),
      fixedFooterPan: makeUngated(),
      fixedBodyPan: makeUngated(),
      listGesture: usePlainListPan ? content : Gesture.Simultaneous(content, native),
      bodyGestures: [content, native] as const,
    };
  }, [
    backdrop,
    beginDragClose,
    canDrag,
    contentPanState,
    dragY,
    finishClose,
    height,
    presentation,
    scrollY,
    translateY,
    usePlainListPan,
  ]);
  const fixedBodyScroll = useMemo(
    () =>
      fixedBodyScrolls
        ? {
            renderList: <ItemT,>(props: Omit<FlatListProps<ItemT>, 'CellRendererComponent'>) => (
              <GestureDetector gesture={listGesture}>
                <Animated.FlatList
                  {...props}
                  onScroll={scrollHandler}
                  scrollEventThrottle={16}
                  bounces={false}
                  overScrollMode="never"
                />
              </GestureDetector>
            ),
            resetScroll,
          }
        : null,
    [fixedBodyScrolls, listGesture, resetScroll, scrollHandler],
  );

  useEffect(() => {
    if (visible) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Presentation state outlives visible during the exit animation.
      setMounted(true);
      if (dragClosing) setDragClosing(false);
      // A newly mounted body starts at offset zero; keep the UI-thread gate in
      // sync even when the previous instance closed while scrolled.
      // eslint-disable-next-line react-hooks/immutability -- Reanimated shared values are mutable.
      scrollY.value = 0;
      if (modalPresentedRef.current) {
        // Reopening during an interrupted close keeps the existing native Modal;
        // reverse smoothly from its current position because onShow will not fire.
        scheduleOpenAnimation();
      } else {
        // A fresh Modal mounts fully off-screen. Its onShow callback starts the
        // transition on the following frame, after native presentation + layout.
        // eslint-disable-next-line react-hooks/immutability -- Reanimated shared values are mutable.
        translateY.value = height;
        dragY.set(0);
        // eslint-disable-next-line react-hooks/immutability -- Reanimated shared values are mutable.
        backdrop.value = 0;
      }
    } else {
      cancelOpenAnimation();
      setOpened(false);
      // The drag worklet already scheduled a continuous close before notifying
      // React. Let that animation finish instead of restarting it here.
      if (!mounted || dragClosing) return;
      const closingPresentation = presentationRef.current;
      backdrop.value = withTiming(0, { duration: CLOSE_MS, easing: Easing.out(Easing.cubic) });
      translateY.value = withTiming(
        height,
        { duration: CLOSE_MS, easing: Easing.out(Easing.cubic) },
        (finished) => {
          if (finished) runOnJS(finishClose)(closingPresentation);
        },
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  useEffect(() => {
    if (!mounted) modalPresentedRef.current = false;
  }, [mounted]);

  // Electron only: when the sheet opens while a pointer is still held (it was
  // summoned by a long-press or right-click), swallow the release's click /
  // auxclick / contextmenu so it can't activate whatever row now sits under the
  // pointer. Window-capture listeners fire before React's root-container
  // delegation, so the swallowed event never reaches any handler. Sheets opened
  // by an ordinary tap (pointer already released) arm nothing.
  useEffect(() => {
    if (!IS_ELECTRON || !visible || heldPointers.size === 0) return;

    function swallow(e: Event) {
      e.preventDefault();
      e.stopPropagation();
    }
    function disarm() {
      window.removeEventListener('click', swallow, true);
      window.removeEventListener('auxclick', swallow, true);
      window.removeEventListener('contextmenu', swallow, true);
      window.removeEventListener('pointerup', onRelease, true);
      window.removeEventListener('pointercancel', onRelease, true);
      window.removeEventListener('blur', onRelease, true);
    }
    function onRelease() {
      // The release's click/auxclick is dispatched right after pointerup, so
      // keep swallowing through this task before disarming.
      setTimeout(disarm, 0);
    }

    window.addEventListener('click', swallow, true);
    window.addEventListener('auxclick', swallow, true);
    window.addEventListener('contextmenu', swallow, true);
    window.addEventListener('pointerup', onRelease, true);
    window.addEventListener('pointercancel', onRelease, true);
    window.addEventListener('blur', onRelease, true);

    return disarm;
  }, [visible]);

  const cardStyle = useAnimatedStyle(() => {
    // Keep a newly mounted card off-screen even with a keyboard still open.
    // Apply the keyboard lift to the entrance/exit only, leaving drag travel 1:1.
    const shown = 1 - Math.min(Math.max(translateY.value, 0) / Math.max(1, height), 1);
    const keyboardOffset = kb.height.value + kb.progress.value * KEYBOARD_TUCK;
    return { transform: [{ translateY: translateY.value + dragY.value + keyboardOffset * shown }] };
  });
  const backdropStyle = useAnimatedStyle(() => ({ opacity: backdrop.value }));

  if (!mounted) return null;

  // Reserve desktop chrome even when the modal covers the full window.
  const topClearance = IS_ELECTRON
    ? Math.max(insets.top, desktopChrome.titlebarHeight) + spacing.lg
    : insets.top + spacing.md;
  const maxCardHeight = Math.max(0, height - topClearance);
  const grabberPaddingTop = title != null ? spacing.sm : spacing.md;
  const grabberPaddingBottom = title != null ? 0 : spacing.lg;
  const grabberHeight = grabberPaddingTop + spacing.xs + grabberPaddingBottom;
  const maxScrollHeight = maxCardHeight - (showHandle ? grabberHeight : 0);

  const sharedScrollProps = {
    scrollEnabled,
    onLayout: (e: Parameters<NonNullable<FlatListProps<ItemT>['onLayout']>>[0]) => {
      viewportH.current = e.nativeEvent.layout.height;
      recomputeScroll();
    },
    onContentSizeChange: (_w: number, h: number) => {
      contentH.current = h;
      recomputeScroll();
    },
    onScroll: scrollHandler,
    scrollEventThrottle: 16,
    bounces: false,
    showsVerticalScrollIndicator: false,
  } as const;

  const bodyList = listProps ? (
    <Animated.FlatList
      key={scrollResetKey}
      ref={listRef}
      {...listProps}
      style={[{ flexShrink: 1, maxHeight: maxScrollHeight }, scrollStyle, listProps.style]}
      contentContainerStyle={[contentStyle, listProps.contentContainerStyle]}
      keyboardShouldPersistTaps={listProps.keyboardShouldPersistTaps ?? 'handled'}
      overScrollMode={usePlainListPan ? 'never' : listProps.overScrollMode}
      {...sharedScrollProps}
    />
  ) : null;
  const bodyScrollView = bodyList ? (
    <GestureDetector gesture={listGesture}>{bodyList}</GestureDetector>
  ) : fixedBody != null ? (
    fixedBodyDragToDismiss ? (
      <GestureDetector gesture={fixedBodyPan}>
        <View style={{ flex: 1 }}>{fixedBody}</View>
      </GestureDetector>
    ) : (
      fixedBody
    )
  ) : (
    <GestureDetector gesture={listGesture}>
      <Animated.ScrollView
        key={scrollResetKey}
        // Wrap short content and cap overflowing content even when an overlay
        // wrapper owns the viewport. `flex: 1` would collapse when that wrapper
        // has only a max height and no fixed height.
        style={[{ flexShrink: 1, maxHeight: maxScrollHeight }, scrollStyle]}
        contentContainerStyle={[
          {
            paddingHorizontal: spacing.lg,
            gap: spacing.lg,
            paddingTop: showHandle || title != null || fixedSubheader != null ? 0 : spacing.xl,
            paddingBottom: fixedFooter == null ? Math.max(insets.bottom, spacing.xl) : 0,
          },
          contentStyle,
        ]}
        {...sharedScrollProps}
        // No rubber-band: the pan drives the pull-down-to-dismiss (card follows
        // the finger) when at the top, so the content must not also bounce.
        keyboardShouldPersistTaps="handled"
      >
        {children}
      </Animated.ScrollView>
    </GestureDetector>
  );

  const body = scrollOverlay ? (
    <View
      style={[{ position: 'relative', flexShrink: 1, maxHeight: maxScrollHeight }, scrollStyle]}
    >
      {bodyScrollView}
      {scrollOverlay}
    </View>
  ) : (
    bodyScrollView
  );

  const card = (
    <View
      style={{
        backgroundColor: c.sheetBackground,
        borderTopLeftRadius: sheetCornerRadius,
        borderTopRightRadius: sheetCornerRadius,
        maxHeight: maxCardHeight,
        height: cardHeight,
        overflow: 'hidden',
      }}
    >
      {showHandle ? (
        // A task header provides its own drag zone, so its grabber needs only a
        // compact top inset. Handle-only sheets retain the larger drag target.
        <GestureDetector gesture={grabberPan}>
          <View
            style={{
              paddingTop: grabberPaddingTop,
              paddingBottom: grabberPaddingBottom,
              alignItems: 'center',
            }}
          >
            <View
              style={{
                width: 36,
                height: spacing.xs,
                borderRadius: radius.sm,
                backgroundColor: c.border,
              }}
            />
          </View>
        </GestureDetector>
      ) : null}
      {title != null ? (
        <GestureDetector gesture={sheetHeaderPan}>
          <View>
            <SheetHeader
              title={title}
              onClose={onClose}
              onBack={onHeaderBack}
              action={headerAction}
              showHandle={showHandle}
            />
          </View>
        </GestureDetector>
      ) : null}
      {fixedSubheader != null ? (
        <GestureDetector gesture={fixedSubheaderPan}>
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
          </View>
        </GestureDetector>
      ) : null}
      <SheetBodyGestureContext.Provider value={bodyGestures}>
        <SheetBodyScrollContext.Provider value={fixedBodyScroll}>
          {body}
        </SheetBodyScrollContext.Provider>
      </SheetBodyGestureContext.Provider>
      {fixedFooter != null ? (
        <GestureDetector gesture={fixedFooterPan}>
          <View
            style={{
              paddingHorizontal: spacing.lg,
              paddingTop: spacing.lg,
              paddingBottom: Math.max(insets.bottom, spacing.lg),
            }}
          >
            {fixedFooter}
          </View>
        </GestureDetector>
      ) : null}
    </View>
  );

  const modal = (
    <Modal
      visible
      transparent
      animationType="none"
      hardwareAccelerated
      statusBarTranslucent
      onRequestClose={onClose}
      onShow={handleModalShow}
    >
      <GestureHandlerRootView style={{ flex: 1 }}>
        {/* The keyboard lift is handled on the reanimated timeline (cardStyle),
            not RN's KeyboardAvoidingView, so it can also tuck behind the keyboard. */}
        <View style={{ flex: 1, justifyContent: 'flex-end' }}>
          <Animated.View
            style={[StyleSheet.absoluteFill, { backgroundColor: c.sheetBackdrop }, backdropStyle]}
          >
            <Pressable
              hoverFeedback={false}
              style={{ flex: 1 }}
              onPress={dismissOnBackdropPress ? onClose : undefined}
            />
          </Animated.View>
          {/* No card-wide pan: drag-to-dismiss lives on the fixed regions and the
              body (listGesture), so a body full
              of Pressables can't swallow the pull-down. */}
          <Animated.View
            style={[
              {
                width: '100%',
                maxWidth: wide ? maxWidth : undefined,
                alignSelf: 'center',
              },
              cardStyle,
            ]}
          >
            {card}
            {/* Same-colour "skirt" hanging below the card. Off-screen at rest;
                once the card lifts for the keyboard it fills the area *behind*
                the keyboard — guaranteeing the rounded top corners are backed by
                the sheet colour whatever their radius, so no seam shows. */}
            <View
              style={{
                position: 'absolute',
                top: '100%',
                left: 0,
                right: 0,
                height: KEYBOARD_SKIRT,
                backgroundColor: c.sheetBackground,
                pointerEvents: 'none',
              }}
            />
          </Animated.View>
        </View>
        {modalOverlay}
        <Toast managesLifetime={false} />
      </GestureHandlerRootView>
    </Modal>
  );
  return <ChromeBlurTarget.Provider value={undefined}>{modal}</ChromeBlurTarget.Provider>;
}
