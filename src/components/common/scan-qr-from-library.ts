import { scanFromURLAsync } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';

import { platform } from '@/platform';

/** The caller owns duplicate-scan protection and parsing of the original payload. */
export async function scanQrFromLibrary(
  onScanned: (data: string) => void,
  noCode: { title: string; okLabel: string },
) {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: false,
    quality: 1,
  });
  if (result.canceled) return;
  const barcodes = await scanFromURLAsync(result.assets[0].uri, ['qr']).catch(() => []);
  // iOS can detect a binary QR code without returning a text payload.
  const data = barcodes.find((barcode) => barcode.data?.trim())?.data;
  if (data) onScanned(data);
  else await platform.confirmationDialog.notify(noCode);
}
