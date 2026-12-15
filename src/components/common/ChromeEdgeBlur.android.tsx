import MaskedView from '@react-native-masked-view/masked-view';
import { BlurView } from 'expo-blur';
import { useContext } from 'react';
import { StyleSheet, View } from 'react-native';

import { useEffectiveColorScheme } from '@/theme';

import type { ChromeEdgeBlurProps } from './chrome-edge-blur';
import { EdgeFade } from './EdgeFade';
import { ChromeBlurTarget } from './ChromeBlurTarget';

export function useChromeEdgeBlurAvailable() {
  return !!useContext(ChromeBlurTarget);
}

export function ChromeEdgeBlur({ edge, height }: ChromeEdgeBlurProps) {
  const target = useContext(ChromeBlurTarget);
  const scheme = useEffectiveColorScheme();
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
        intensity={24}
        // Increase the radius without changing Expo's intensity-based tint.
        blurReductionFactor={3}
        // Expo's dark tint adds gray to content darker than RGB 25.
        tint={scheme === 'dark' ? 'systemChromeMaterialDark' : 'default'}
        style={StyleSheet.absoluteFill}
      />
    </MaskedView>
  );
}
