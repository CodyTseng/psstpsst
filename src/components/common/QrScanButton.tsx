import { CameraView, useCameraPermissions } from 'expo-camera';
import { scanQrFromLibrary } from '@/components/common/scan-qr-from-library';
import { Gallery as Image } from '@solar-icons/react-native/category/video/Linear/Gallery';
import { forwardRef, useCallback, useImperativeHandle, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useMediaOverlayLayout } from './MediaOverlayRail';

import { CameraModal } from './CameraModal';
import { QrScanTrigger } from './QrScanTrigger';
import { RoundOverlayAction } from './RoundOverlayAction';
import { ScannerCloseButton } from './scanner-close-button';
import { platform } from '@/platform';
import { spacing, useThemeColors } from '@/theme';

type Props = {
  /** Called with the raw scanned string (e.g. `npub1…` or `nostr:npub1…`). */
  onScanned: (data: string) => void;
  variant?: 'plain' | 'floating';
  showTrigger?: boolean;
};

export type QrScanButtonHandle = {
  open: () => Promise<void>;
};

/**
 * A floating input accessory that opens a full-screen QR scanner. Shared by the
 * new-chat and search-user flows; the caller parses the scanned string — this
 * component only returns raw text.
 */
export const QrScanButton = forwardRef<QrScanButtonHandle, Props>(function QrScanButton(
  { onScanned, variant, showTrigger = true },
  ref,
) {
  const { t } = useTranslation();
  const c = useThemeColors();
  const camera = useMediaOverlayLayout();
  const reducedMotion = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const handledRef = useRef(false);

  const handleOpen = useCallback(async () => {
    if (!permission?.granted) {
      const res = await requestPermission();
      if (!res.granted) {
        void platform.confirmationDialog.notify({
          title: t('scan.permission'),
          okLabel: t('common.ok'),
        });
        return;
      }
    }
    handledRef.current = false;
    setOpen(true);
  }, [permission?.granted, requestPermission, t]);

  useImperativeHandle(ref, () => ({ open: handleOpen }), [handleOpen]);

  function handleBarcode(data: string) {
    if (handledRef.current) return;
    handledRef.current = true;
    setOpen(false);
    onScanned(data);
  }

  function scanImageFromLibrary() {
    return scanQrFromLibrary(handleBarcode, {
      title: t('scan.no_qr_found'),
      okLabel: t('common.ok'),
    });
  }

  return (
    <>
      {showTrigger && <QrScanTrigger variant={variant} onPress={handleOpen} />}

      <CameraModal
        visible={open}
        animationType={reducedMotion ? 'fade' : 'slide'}
        onRequestClose={() => setOpen(false)}
      >
        {open ? (
          <CameraView
            style={{ flex: 1 }}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={(r) => handleBarcode(r.data)}
          />
        ) : null}

        <ScannerCloseButton onClose={() => setOpen(false)} />

        <View
          style={{
            position: 'absolute',
            ...(camera.rail ? { [camera.rail.side]: 0 } : { end: spacing.lg + camera.side }),
            bottom: camera.bottom,
          }}
        >
          <RoundOverlayAction
            label={t('scan.from_photos')}
            size={camera.rail ? spacing['3xl'] : 64}
            width={camera.rail?.width ?? 112}
            onPress={() => void scanImageFromLibrary()}
            icon={<Image size={24} color={c.text} />}
          />
        </View>
      </CameraModal>
    </>
  );
});
