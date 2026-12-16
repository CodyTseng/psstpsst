import { type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { Animated, Platform, StyleSheet, View } from 'react-native';

import { useEmptySearchScroll } from '@/hooks/use-empty-search-scroll';

import {
  isSearchActivationShortcut,
  SearchShortcutPaneContext,
} from '@/components/search/search-shortcut';

import { RestingSurfaceHidden } from './tab-search-chrome';

export const SEARCH_ACTIVATION_TRANSITION_MS = 250;

type Props = {
  active: boolean;
  contentActive?: boolean;
  activeContent: ReactNode;
  activeChrome?: ReactNode;
  persistentChrome?: ReactNode;
  focused?: boolean;
  closeOnBlur?: boolean;
  onActivate: () => void;
  onRefocus?: () => void;
  onCancel: () => void;
  children: ReactNode;
};

/**
 * Shared state-preserving transition between a tab's resting list and its
 * search surface. The resting content stays mounted to retain scroll state.
 * `contentActive` lets the editable search chrome remain visible while an empty
 * query continues to show the resting list beneath it.
 */
export function SearchTransition({
  active,
  contentActive = active,
  activeContent,
  activeChrome,
  persistentChrome,
  focused = true,
  closeOnBlur = true,
  onActivate,
  onRefocus,
  onCancel,
  children,
}: Props) {
  const [progress] = useState(() => new Animated.Value(contentActive ? 1 : 0));
  const [retainedContent, setRetainedContent] = useState<{ node: ReactNode } | null>(() =>
    contentActive ? { node: activeContent } : null,
  );
  const restingSurface = useRef<View>(null);
  const surface = useRef<View>(null);
  const shortcutPane = useContext(SearchShortcutPaneContext);

  // React retries this component before committing its children, so activating
  // the overlay retains its last search props through the exit animation.
  // Otherwise clearing the query replaces fading results with the full list.
  if (contentActive && (!retainedContent || retainedContent.node !== activeContent)) {
    setRetainedContent({ node: activeContent });
  }

  useEffect(() => {
    const animation = Animated.timing(progress, {
      toValue: contentActive ? 1 : 0,
      duration: SEARCH_ACTIVATION_TRANSITION_MS,
      useNativeDriver: Platform.OS !== 'web',
    });
    animation.start(({ finished }) => {
      if (finished && !contentActive) setRetainedContent(null);
    });
    return () => animation.stop();
  }, [contentActive, progress]);

  // A fold can remount a tab behind an open detail. It hasn't lost focus
  // and must not dismiss the detail's keyboard or clear the restored query.
  const wasFocused = useRef(focused);
  useEffect(() => {
    const blurred = wasFocused.current && !focused;
    wasFocused.current = focused;
    if (closeOnBlur && blurred && active) onCancel();
  }, [active, closeOnBlur, focused, onCancel]);

  useEmptySearchScroll(restingSurface, focused && active && !contentActive, onCancel);

  useEffect(() => {
    if (!focused || typeof document === 'undefined') return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (active && event.key === 'Escape') {
        // In split search, Escape belongs to the pane containing DOM focus.
        // If nothing has focus, the detail owns the window shortcut.
        if (shortcutPane !== 'single') {
          const target = event.target;
          const insideSurface =
            target &&
            target instanceof Node &&
            (surface.current as unknown as HTMLElement | null)?.contains(target);
          const noFocus =
            !target || target === document.body || target === document.documentElement;
          if (!insideSurface && !(noFocus && shortcutPane === 'detail')) return;
        }
        event.preventDefault();
        onCancel();
        return;
      }
      if (shortcutPane !== 'primary' && isSearchActivationShortcut(event)) {
        event.preventDefault();
        if (active) onRefocus?.();
        else onActivate();
      }
    };
    // React Native Web's TextInput stops keydown propagation, so listen during
    // capture before the focused field consumes the event.
    document.addEventListener('keydown', handleKeyDown, true);
    return () => document.removeEventListener('keydown', handleKeyDown, true);
  }, [active, focused, onActivate, onCancel, onRefocus, shortcutPane]);

  return (
    <View ref={surface} style={styles.root}>
      <Animated.View
        ref={restingSurface}
        // Fade overlapping children together so Android keeps closed swipe actions covered.
        needsOffscreenAlphaCompositing
        {...(Platform.OS === 'web' ? { inert: contentActive } : {})}
        aria-hidden={contentActive || undefined}
        accessibilityElementsHidden={contentActive}
        importantForAccessibility={contentActive ? 'no-hide-descendants' : 'auto'}
        style={[
          StyleSheet.absoluteFill,
          {
            opacity: progress.interpolate({
              inputRange: [0, 1],
              outputRange: [1, 0],
            }),
          },
          contentActive ? styles.nonInteractive : styles.interactive,
        ]}
      >
        <RestingSurfaceHidden.Provider value={contentActive}>
          {children}
        </RestingSurfaceHidden.Provider>
      </Animated.View>

      {contentActive || retainedContent ? (
        <Animated.View
          {...(Platform.OS === 'web' ? { inert: !contentActive } : {})}
          aria-hidden={!contentActive || undefined}
          style={[
            StyleSheet.absoluteFill,
            styles.active,
            { opacity: progress },
            contentActive ? styles.interactive : styles.nonInteractive,
          ]}
        >
          {contentActive ? activeContent : retainedContent?.node}
        </Animated.View>
      ) : null}

      {activeChrome && (active || retainedContent) ? (
        <View
          {...(Platform.OS === 'web' ? { inert: !active } : {})}
          aria-hidden={!active || undefined}
          style={[
            StyleSheet.absoluteFill,
            styles.activeChrome,
            active ? styles.passThrough : styles.nonInteractive,
          ]}
        >
          {activeChrome}
        </View>
      ) : null}
      {persistentChrome ? (
        <View style={[StyleSheet.absoluteFill, styles.persistentChrome, styles.passThrough]}>
          {persistentChrome}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  active: {
    zIndex: 1,
  },
  // React Native Web compiles box-none into parent/child CSS rules only for
  // registered styles. Inline box-none leaves this full-screen layer opaque to input.
  passThrough: {
    pointerEvents: 'box-none',
  },
  interactive: {
    pointerEvents: 'auto',
  },
  nonInteractive: {
    pointerEvents: 'none',
  },
  activeChrome: {
    zIndex: 2,
  },
  persistentChrome: {
    zIndex: 3,
  },
});
