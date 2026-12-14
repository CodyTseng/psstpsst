import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { StyleSheet, View } from 'react-native';

import { type UseAttachment, useAttachment } from '@/hooks/use-attachment';
import type { FileAttachmentMeta } from '@/lib/nostr/file-tags';
import { useAttachmentTransfer } from '@/stores/attachment-transfer.store';
import { lightPalette } from '@/theme';
import { platform } from '@/platform';
import { IconButton } from '@/components/common/IconButton';
import { InteractivePressable } from '@/components/common/InteractivePressable';

import { ScreenshotAttachmentContext } from '@/components/marketing/screenshot-attachment-context';

import { AttachmentImage } from '../AttachmentImage';

jest.mock('@/platform', () => ({
  platform: { confirmationDialog: { confirm: jest.fn(), notify: jest.fn(async () => undefined) } },
}));
jest.mock(
  '@solar-icons/react-native/category/security/Linear/ShieldWarning',
  () => ({
    ShieldWarning: () => null,
  }),
  { virtual: true },
);
jest.mock(
  '@solar-icons/react-native/category/ui/Linear/DangerTriangle',
  () => ({
    DangerTriangle: () => null,
  }),
  { virtual: true },
);

jest.mock('expo-image', () => ({
  Image: (props: Record<string, unknown>) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const React = require('react') as typeof import('react');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const NativeView = (require('react-native') as typeof import('react-native')).View;
    return React.createElement(NativeView, {
      ...props,
      testID: props.contentFit === 'fill' ? 'attachment-placeholder' : 'attachment-image',
    });
  },
}));

jest.mock(
  'lucide-react-native/icons/download',
  () => ({
    __esModule: true,
    default: () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const React = require('react') as typeof import('react');
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const NativeView = (require('react-native') as typeof import('react-native')).View;
      return React.createElement(NativeView, { testID: 'download-action' });
    },
  }),
  { virtual: true },
);

jest.mock('@/components/chat/AttachmentTransferProgress', () => ({
  AttachmentTransferProgress: (props: Record<string, unknown>) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const React = require('react') as typeof import('react');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const NativeView = (require('react-native') as typeof import('react-native')).View;
    return React.createElement(NativeView, { ...props, testID: 'attachment-progress' });
  },
}));

jest.mock('@/hooks/use-attachment', () => ({
  useAttachment: jest.fn(),
}));

jest.mock('@/stores/active-account.store', () => ({
  useActiveAccount: (selector: (state: { activePubkey: string }) => unknown) =>
    selector({ activePubkey: 'account' }),
}));

jest.mock('@/stores/attachment-transfer.store', () => ({
  useAttachmentTransfer: jest.fn(),
}));

jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (selector: (state: { accent: 'blue'; preference: 'light' }) => unknown) =>
    selector({ accent: 'blue', preference: 'light' }),
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const META: FileAttachmentMeta = {
  url: 'blossom:example',
  cipherSha256Hex: 'a'.repeat(64),
  decryptionKeyHex: 'b'.repeat(64),
  decryptionNonceHex: 'c'.repeat(24),
  thumbhash: 'thumbhash-data',
  dim: '640x480',
};

const controls = {
  load: jest.fn(),
  pause: jest.fn(),
  resume: jest.fn(),
  retry: jest.fn(),
};

function renderWithState(state: UseAttachment['state']): ReactTestRenderer {
  jest.mocked(useAttachment).mockReturnValue({ state, ...controls });
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(<AttachmentImage meta={META} messageId="rumor" />);
  });
  return renderer!;
}

function fullImageScrims(renderer: ReactTestRenderer) {
  return renderer.root.findAllByType(View).filter((node) => {
    const style = StyleSheet.flatten(node.props.style);
    return (
      style?.position === 'absolute' &&
      style?.top === 0 &&
      style?.right === 0 &&
      style?.bottom === 0 &&
      style?.left === 0 &&
      style?.backgroundColor === lightPalette.overlay
    );
  });
}

describe('AttachmentImage transfer states', () => {
  let renderer: ReactTestRenderer | undefined;

  beforeEach(() => {
    jest.mocked(useAttachmentTransfer).mockReturnValue(null);
  });

  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = undefined;
    jest.clearAllMocks();
  });

  it('keeps the ThumbHash visible behind a failed download', () => {
    renderer = renderWithState({ status: 'error', kind: 'download' });

    const image = renderer.root
      .findAllByType(View)
      .find((node) => node.props.testID === 'attachment-placeholder')!;
    expect(image.props.placeholder).toEqual({ thumbhash: 'thumbhash-data' });
    expect(fullImageScrims(renderer)).toHaveLength(1);
    expect(fullImageScrims(renderer)[0].props.children).toBeUndefined();
    expect(
      renderer.root.findByProps({ accessibilityLabel: 'attach.download_failed' }),
    ).toBeTruthy();
  });

  it('keeps the image unobscured while showing download progress', () => {
    jest.mocked(useAttachmentTransfer).mockReturnValue({
      source: 'network',
      receivedBytes: 50,
      totalBytes: 100,
      percent: 50,
    });
    renderer = renderWithState({ status: 'loading' });

    expect(fullImageScrims(renderer)).toHaveLength(0);
    expect(renderer.root.findAllByProps({ testID: 'attachment-progress' })).not.toHaveLength(0);
  });

  it('fills the preview and keeps it until the decoded image is displayed', () => {
    renderer = renderWithState({ status: 'loading' });
    const preview = renderer.root.findByProps({ testID: 'attachment-placeholder' });
    expect(preview.props.contentFit).toBe('fill');
    expect(preview.props.placeholderContentFit).toBe('fill');
    expect(StyleSheet.flatten(preview.props.style)).toEqual({
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
    });

    jest.mocked(useAttachment).mockReturnValue({
      state: { status: 'ready', localUri: 'file:///downloaded-image.jpg' },
      ...controls,
    });
    act(() => {
      renderer!.update(<AttachmentImage meta={META} messageId="rumor" />);
    });

    const readyImage = renderer.root.findByProps({ testID: 'attachment-image' });
    expect(readyImage.props.transition).toBe(0);
    expect(readyImage.props.source).toEqual({ uri: 'file:///downloaded-image.jpg' });
    expect(renderer.root.findByProps({ testID: 'attachment-placeholder' })).toBe(preview);
    expect(readyImage.props.contentFit).toBe('contain');
    expect(readyImage.props.placeholder).toBeUndefined();

    act(() => {
      readyImage.props.onDisplay();
    });
    expect(renderer.root.findAllByProps({ testID: 'attachment-placeholder' })).toHaveLength(0);
  });

  it('skips the placeholder for a cache-warmed image', () => {
    renderer = renderWithState({ status: 'ready', localUri: 'file:///cached-image.jpg' });
    const image = renderer.root.findByProps({ testID: 'attachment-image' });
    expect(image.props.placeholder).toBeUndefined();
    expect(image.props.transition).toBe(0);
    expect(renderer.root.findAllByProps({ testID: 'attachment-placeholder' })).toHaveLength(0);
  });

  it('displays a screenshot fixture without exposing conversation media controls', () => {
    const localUri = 'file:///lakeside.jpg';
    jest
      .mocked(useAttachment)
      .mockReturnValue({ state: { status: 'ready', localUri }, ...controls });
    const image = (
      <AttachmentImage meta={META} conversationKey="preview" messageId="rumor" orderAt={1} />
    );
    act(() => {
      renderer = create(
        <ScreenshotAttachmentContext.Provider value={new Map([[META.url, localUri]])}>
          {image}
        </ScreenshotAttachmentContext.Provider>,
      );
    });

    expect(renderer!.root.findByProps({ testID: 'attachment-image' }).props.source).toEqual({
      uri: localUri,
    });
    const pressable = renderer!.root.findByType(InteractivePressable);
    expect(pressable.props.disabled).toBe(true);
    expect(pressable.props.onPress).toBeUndefined();
    expect(pressable.props.accessibilityRole).toBeUndefined();

    act(() => {
      renderer!.update(image);
    });
    const realPressable = renderer!.root.findByType(InteractivePressable);
    expect(realPressable.props.disabled).toBe(false);
    expect(realPressable.props.onPress).toEqual(expect.any(Function));
    expect(realPressable.props.accessibilityRole).toBe('button');
  });

  it('retries a download failure from the side action', async () => {
    jest.mocked(platform.confirmationDialog.confirm).mockResolvedValueOnce(true);
    renderer = renderWithState({ status: 'error', kind: 'download' });

    await act(async () => {
      renderer!.root.findByType(IconButton).props.onPress();
    });

    expect(platform.confirmationDialog.confirm).toHaveBeenCalledTimes(1);
    expect(controls.retry).toHaveBeenCalledTimes(1);
  });

  it('shows a close-only notice without retrying from either integrity failure control', async () => {
    renderer = renderWithState({ status: 'error', kind: 'integrity' });
    await act(async () => {
      renderer!.root.findByType(IconButton).props.onPress();
    });
    const image = renderer.root
      .findAllByType(InteractivePressable)
      .find((node) => node.props.accessibilityLabel !== 'attach.verify_failed')!;
    await act(async () => {
      image.props.onPress();
    });
    expect(platform.confirmationDialog.notify).toHaveBeenCalledTimes(2);
    expect(platform.confirmationDialog.notify).toHaveBeenLastCalledWith({
      title: 'attach.verify_failed',
      message: 'attach.verify_failed_message',
      okLabel: 'common.close',
    });
    expect(platform.confirmationDialog.confirm).not.toHaveBeenCalled();
    expect(controls.retry).not.toHaveBeenCalled();
    expect(controls.load).not.toHaveBeenCalled();
  });

  it('shows a download action after pausing', () => {
    renderer = renderWithState({ status: 'paused' });

    expect(
      renderer.root.findAllByType(View).filter((node) => node.props.testID === 'download-action'),
    ).toHaveLength(1);
    expect(renderer.root.findByProps({ accessibilityLabel: 'common.resume' })).toBeTruthy();
  });
});
