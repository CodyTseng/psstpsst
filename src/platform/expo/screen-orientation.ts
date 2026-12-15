import { StatusBar } from 'expo-status-bar';
import { Dimensions } from 'react-native';

import { hasRoomForTwoPanes } from '@/lib/layout/wide-layout';
import { IS_IOS } from '@/lib/platform';

import type { ScreenOrientationPort } from '../ports/screen-orientation';

let pending = Promise.resolve();

/** Serialize rapid page changes so an old cleanup cannot relock a new video. */
export const screenOrientationAdapter: ScreenOrientationPort = {
  setVideoActive(active) {
    const next = pending.then(async () => {
      // Native capabilities load only when this port is used.
      const orientation =
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        require('expo-screen-orientation') as typeof import('expo-screen-orientation');
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const device = require('expo-device') as typeof import('expo-device');
      const type = await device.getDeviceTypeAsync();
      // Tablets already rotate freely; avoid interfering with iPad multitasking.
      if (type !== device.DeviceType.PHONE) return;
      // A portrait lock acquired on the outer display can survive unfolding.
      // Let the system rotate windows with a rail or room for both panes.
      if (IS_IOS) {
        const { width, height } = Dimensions.get('window');
        if (StatusBar.getVerticalBarEdgeIOS() !== null || hasRoomForTwoPanes(width, height)) return;
      }
      const lock = active
        ? orientation.OrientationLock.DEFAULT
        : orientation.OrientationLock.PORTRAIT_UP;
      await orientation.lockAsync(lock);
    });
    pending = next.catch(() => {});
    return next;
  },
};
