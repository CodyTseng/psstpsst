import MaskedView from '@react-native-masked-view/masked-view';
import { BlurView } from 'expo-blur';
import { useContext } from 'react';
import { StyleSheet, View } from 'react-native';

import type { ChromeEdgeBlurProps } from './chrome-edge-blur';
import { EdgeFade } from './EdgeFade';
import { ChromeBlurTarget } from './ChromeBlurTarget';

// Expo 58 truncates the default tint alpha to an integer between 0 and 255.
// Keep 255 * intensity / 100 * 0.44 below 1 without disabling the blur.
// The native blur radius is intensity / blurReductionFactor.
const intensity = 0.5;
const blurRadius = 8;

export function useChromeEdgeBlurAvailable() {
  return !!useContext(ChromeBlurTarget);
}

export function ChromeEdgeBlur({ edge, height }: ChromeEdgeBlurProps) {
  const target = useContext(ChromeBlurTarget);
  if (!target) return null;

  return (
    <MaskedView
      style={{ position: 'absolute', left: 0, right: 0, [edge]: 0, height }}
      maskElement={
        <View style={StyleSheet.absoluteFill}>
          <EdgeFade edge={edge} color="#000" height={height} profile="androidBlurMask" />
        </View>
      }
    >
      <BlurView
        blurTarget={target}
        blurMethod="dimezisBlurViewSdk31Plus"
        intensity={intensity}
        blurReductionFactor={intensity / blurRadius}
        tint="default"
        style={StyleSheet.absoluteFill}
      />
    </MaskedView>
  );
}
