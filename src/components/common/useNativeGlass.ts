import { isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

export function useNativeGlass() {
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    if (!isGlassEffectAPIAvailable() || !isLiquidGlassAvailable()) return;

    let current = true;
    let receivedChange = false;
    const subscription = AccessibilityInfo.addEventListener(
      'reduceTransparencyChanged',
      (reduced) => {
        receivedChange = true;
        setAvailable(!reduced);
      },
    );
    void AccessibilityInfo.isReduceTransparencyEnabled().then(
      (reduced) => {
        if (current && !receivedChange) setAvailable(!reduced);
      },
      () => {
        // The opaque surface remains available when the system preference cannot be read.
      },
    );
    return () => {
      current = false;
      subscription.remove();
    };
  }, []);

  return available;
}
