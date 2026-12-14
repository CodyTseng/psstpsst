import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, StyleSheet, type ViewProps } from 'react-native';

import { useEffectiveColorScheme } from '@/theme';

import type { ChromeEdgeBlurProps } from './chrome-edge-blur';

const NativeEdgeBlur = requireOptionalNativeModule('ExpoChromeEdgeBlur')
  ? requireNativeViewManager<
      ViewProps & {
        edge: ChromeEdgeBlurProps['edge'];
        colorScheme: 'light' | 'dark';
      }
    >('ExpoChromeEdgeBlur')
  : null;

export function useChromeEdgeBlurAvailable() {
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    if (!NativeEdgeBlur) return;
    let subscribed = true;
    let changed = false;
    const listener = AccessibilityInfo.addEventListener('reduceTransparencyChanged', (reduced) => {
      changed = true;
      setAllowed(!reduced);
    });
    void AccessibilityInfo.isReduceTransparencyEnabled().then(
      (reduced) => {
        if (subscribed && !changed) setAllowed(!reduced);
      },
      () => {},
    );
    return () => {
      subscribed = false;
      listener.remove();
    };
  }, []);
  return allowed;
}

export function ChromeEdgeBlur({ edge }: ChromeEdgeBlurProps) {
  const scheme = useEffectiveColorScheme();
  return NativeEdgeBlur ? (
    <NativeEdgeBlur edge={edge} colorScheme={scheme} style={StyleSheet.absoluteFill} />
  ) : null;
}
