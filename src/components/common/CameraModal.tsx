import type { ReactNode } from 'react';
import { Modal, View, type ModalProps } from 'react-native';

import { IS_ELECTRON } from '@/lib/platform';
import { desktopChrome, useThemeColors } from '@/theme';

import {
  useDesktopWindowDragRegion,
  useVisibleDesktopTitlebarWhileMounted,
} from './DesktopWindowFrame';

function CameraModalContent({ children }: { children: ReactNode }) {
  const c = useThemeColors();
  const noDragRef = useDesktopWindowDragRegion(false);
  useVisibleDesktopTitlebarWhileMounted();

  return (
    <View
      ref={noDragRef}
      style={{
        flex: 1,
        marginTop: IS_ELECTRON ? desktopChrome.titlebarHeight : undefined,
        backgroundColor: c.background,
      }}
    >
      {children}
    </View>
  );
}

/** Keeps the window's own title bar above the camera for the lifetime of the modal content. */
export function CameraModal({
  children,
  ...props
}: Pick<ModalProps, 'animationType' | 'onDismiss' | 'onRequestClose' | 'visible'> & {
  children: ReactNode;
}) {
  return (
    <Modal {...props} transparent={IS_ELECTRON}>
      <CameraModalContent>{children}</CameraModalContent>
    </Modal>
  );
}
