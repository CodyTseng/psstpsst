import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { StyleSheet, View } from 'react-native';

import { InteractivePressable } from '@/components/common/InteractivePressable';
import { IconButton } from '@/components/common/IconButton';
import { platform } from '@/platform';
import {
  fetchAndDecryptAttachment,
  getSessionCachedUri,
} from '@/services/files/file-attachment.service';
import { mediaViewer } from '@/stores/media-viewer.store';
import { darkPalette, lightPalette } from '@/theme';

import { AttachmentFrame } from '../AttachmentFrame';
import { AttachmentAudio } from '../AttachmentAudio';
import { AttachmentFile } from '../AttachmentFile';
import { AttachmentVideo } from '../AttachmentVideo';
import { useVideoPoster } from '@/hooks/use-video-poster';
import { Image } from 'expo-image';

import { AudioClock } from '../audio-clock';
import {
  attachmentDownloadTaskKey,
  runAttachmentDownload,
} from '@/services/files/attachment-download-task';
import {
  attachmentDownloadKey,
  attachmentTransferStore,
} from '@/services/files/attachment-transfer-state';
import { createAbortError } from '@/lib/async/abort';
import { AttachmentTransferProgress } from '../AttachmentTransferProgress';

import { VoiceWaveform } from '../VoiceWaveform';

jest.mock('@/hooks/use-video-poster', () => ({ useVideoPoster: jest.fn() }));
jest.mock('@/stores/media-viewer.store', () => ({ mediaViewer: { openConversation: jest.fn() } }));
jest.mock('@/platform', () => ({
  platform: { confirmationDialog: { confirm: jest.fn(), notify: jest.fn(async () => undefined) } },
}));
jest.mock('@/services/files/file-attachment.service', () => ({
  fetchAndDecryptAttachment: jest.fn(),
  getCachedAttachmentUri: jest.fn(async () => null),
  getSessionCachedUri: jest.fn(() => null),
  copyForShare: jest.fn(async (uri: string) => uri),
  attachmentErrorKind: (error: { kind?: string }) => error.kind ?? 'download',
}));
jest.mock('@/stores/active-account.store', () => ({
  useActiveAccount: (selector: (state: { activePubkey: string }) => unknown) =>
    selector({ activePubkey: 'account' }),
}));

let mockThemePreference: 'light' | 'dark' = 'light';
jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (selector: (state: { accent: 'blue'; preference: 'light' | 'dark' }) => unknown) =>
    selector({ accent: 'blue', preference: mockThemePreference }),
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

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
jest.mock(
  '@solar-icons/react-native/category/files/Linear/FileText',
  () => ({ FileText: () => null }),
  { virtual: true },
);
jest.mock(
  '@solar-icons/react-native/category/video/Linear/Clapperboard',
  () => ({ Clapperboard: () => null }),
  { virtual: true },
);
jest.mock('@solar-icons/react-native/category/video/Linear/Play', () => ({ Play: () => null }), {
  virtual: true,
});
jest.mock('@solar-icons/react-native/category/video/Linear/Pause', () => ({ Pause: () => null }), {
  virtual: true,
});
jest.mock('lucide-react-native/icons/download', () => ({ __esModule: true, default: () => null }));
jest.mock('../AttachmentTransferProgress', () => ({ AttachmentTransferProgress: () => null }));
jest.mock('../VoiceWaveform', () => ({ VoiceWaveform: () => null }));
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('expo', () => ({ ...jest.requireActual('expo'), useEvent: () => ({ status: 'idle' }) }));
jest.mock('expo-video', () => ({
  useVideoPlayer: () => ({ status: 'idle', play: jest.fn() }),
  VideoView: () => null,
}));
jest.mock('expo-audio', () => ({
  useAudioPlayer: () => ({}),
  useAudioPlayerStatus: () => ({ duration: 0, currentTime: 0, playing: false, isLoaded: false }),
}));
jest.mock('expo-sharing', () => ({ isAvailableAsync: async () => false }));

const META = {
  url: 'https://media.example/file',
  cipherSha256Hex: 'a'.repeat(64),
  decryptionKeyHex: 'b'.repeat(64),
  decryptionNonceHex: 'c'.repeat(24),
  name: 'recording.mp3',
  size: 1024,
  durationSec: 12,
  waveform: [5, 10, 5],
  dim: '1000x10',
  thumbhash: 'placeholder',
};

let renderer: ReactTestRenderer;

afterEach(() => {
  act(() => renderer?.unmount());
  mockThemePreference = 'light';
  attachmentTransferStore.setState({ byKey: {} });
  jest.clearAllMocks();
});

function sideButton() {
  return renderer.root.findByType(IconButton);
}

async function pressSide() {
  await act(async () => {
    sideButton().props.onPress();
  });
}

describe('attachment side failure action', () => {
  const onRetry = jest.fn();

  function render(failure: 'download' | 'integrity' | null, isSelf = false) {
    const element = (
      <AttachmentFrame failure={failure} onRetry={onRetry} isSelf={isSelf}>
        <View style={{ width: 240, height: 2.4, overflow: 'hidden' }} />
      </AttachmentFrame>
    );
    act(() => {
      renderer = create(element);
    });
  }

  it.each(['light', 'dark'] as const)(
    'uses a warning action outside the media clip in %s mode',
    (scheme) => {
      mockThemePreference = scheme;
      render('download');
      const palette = scheme === 'dark' ? darkPalette : lightPalette;
      expect(sideButton().props.icon.props.color).toBe(palette.warning);
      expect(sideButton().props.accessibilityLabel).toBe('attach.download_failed');
      let ancestor = sideButton().parent;
      while (ancestor) {
        const style =
          typeof ancestor.props.style === 'object'
            ? StyleSheet.flatten(ancestor.props.style)
            : undefined;
        expect(style?.overflow).not.toBe('hidden');
        ancestor = ancestor.parent;
      }
    },
  );

  it('waits for the retry decision and ignores repeated presses while the dialog is open', async () => {
    let decide!: (value: boolean) => void;
    jest.mocked(platform.confirmationDialog.confirm).mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          decide = resolve;
        }),
    );
    render('download');
    await pressSide();
    await pressSide();
    expect(platform.confirmationDialog.confirm).toHaveBeenCalledTimes(1);
    expect(onRetry).not.toHaveBeenCalled();
    await act(async () => {
      decide(true);
    });
    expect(onRetry).toHaveBeenCalledWith();
  });

  it('does not retry when the dialog is dismissed', async () => {
    jest.mocked(platform.confirmationDialog.confirm).mockResolvedValueOnce(false);
    render('download');
    await pressSide();
    expect(onRetry).not.toHaveBeenCalled();
  });

  it('shows a single close-only integrity notice and never retries', async () => {
    let close!: () => void;
    jest.mocked(platform.confirmationDialog.notify).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          close = resolve;
        }),
    );
    render('integrity');
    await pressSide();
    await pressSide();
    expect(platform.confirmationDialog.confirm).not.toHaveBeenCalled();
    expect(platform.confirmationDialog.notify).toHaveBeenCalledTimes(1);
    expect(platform.confirmationDialog.notify).toHaveBeenCalledWith({
      title: 'attach.verify_failed',
      message: 'attach.verify_failed_message',
      okLabel: 'common.close',
    });
    await act(async () => {
      close();
    });
    expect(onRetry).not.toHaveBeenCalled();
  });
});

describe.each(['audio', 'file', 'video'] as const)('%s download failure', (medium) => {
  async function renderFailure(kind: 'download' | 'integrity') {
    jest.mocked(fetchAndDecryptAttachment).mockRejectedValueOnce({ kind });
    await act(async () => {
      renderer = create(
        medium === 'audio' ? (
          <AttachmentAudio meta={META} isSelf={false} autoDownload={false} />
        ) : medium === 'file' ? (
          <AttachmentFile meta={META} />
        ) : (
          <AttachmentVideo meta={META} />
        ),
      );
    });
    await act(async () => {
      renderer.root.findByType(InteractivePressable).props.onPress();
    });
  }

  it('pauses before byte progress arrives and ignores late completion after continuing', async () => {
    let finishOld!: (uri: string) => void;
    let finishNew!: (uri: string) => void;
    jest
      .mocked(fetchAndDecryptAttachment)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishOld = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishNew = resolve;
          }),
      );
    await act(async () => {
      renderer = create(
        medium === 'audio' ? (
          <AttachmentAudio meta={META} isSelf={false} messageId="message" autoDownload={false} />
        ) : medium === 'file' ? (
          <AttachmentFile meta={META} messageId="message" />
        ) : (
          <AttachmentVideo meta={META} messageId="message" />
        ),
      );
    });
    const press = () => renderer.root.findByType(InteractivePressable).props.onPress();
    await act(async () => {
      press();
    });
    expect(renderer.root.findByType(InteractivePressable).props.accessibilityLabel).toBe(
      'common.pause',
    );
    const oldSignal = jest.mocked(fetchAndDecryptAttachment).mock.calls[0][1]!.signal!;
    await act(async () => {
      press();
    });
    expect(oldSignal.aborted).toBe(true);
    expect(renderer.root.findByType(InteractivePressable).props.accessibilityLabel).toBe(
      'common.resume',
    );
    await act(async () => {
      press();
    });
    await act(async () => {
      finishOld('file:///old');
    });
    expect(renderer.root.findByType(InteractivePressable).props.accessibilityLabel).toBe(
      'common.pause',
    );
    expect(fetchAndDecryptAttachment).toHaveBeenLastCalledWith(
      META,
      expect.objectContaining({ accountPubkey: 'account' }),
    );
    await act(async () => {
      finishNew('file:///new');
    });
    expect(
      renderer.root
        .findAllByType(InteractivePressable)
        .some((node) => node.props.accessibilityLabel === 'common.pause'),
    ).toBe(false);
  });

  it.each(['light', 'dark'] as const)(
    'lets an idle sibling show progress, pause and continue in %s mode',
    async (scheme) => {
      mockThemePreference = scheme;
      const key = attachmentDownloadKey('account', META.url);
      let finish!: (uri: string) => void;
      jest.mocked(fetchAndDecryptAttachment).mockImplementation((_meta, opts) =>
        runAttachmentDownload(
          attachmentDownloadTaskKey('account', META),
          opts?.signal,
          (signal) => {
            attachmentTransferStore.getState().update(key, 'network', 25, 100);
            return new Promise<string>((resolve, reject) => {
              finish = resolve;
              signal.addEventListener(
                'abort',
                () => {
                  attachmentTransferStore.getState().pause(key);
                  reject(createAbortError());
                },
                { once: true },
              );
            }).finally(() => {
              if (!signal.aborted) attachmentTransferStore.getState().clear(key);
            });
          },
          key,
        ),
      );
      const bubble = () =>
        medium === 'audio' ? (
          <AttachmentAudio meta={META} isSelf={false} autoDownload={false} />
        ) : medium === 'file' ? (
          <AttachmentFile meta={META} />
        ) : (
          <AttachmentVideo meta={META} />
        );
      await act(async () => {
        renderer = create(
          <>
            <View testID="first">{bubble()}</View>
            <View testID="second">{bubble()}</View>
          </>,
        );
      });
      const control = (id: string) =>
        renderer.root.findByProps({ testID: id }).findByType(InteractivePressable);
      await act(async () => {
        control('first').props.onPress();
      });
      expect(fetchAndDecryptAttachment).toHaveBeenCalledTimes(1);
      for (const id of ['first', 'second']) {
        expect(control(id).props.accessibilityLabel).toBe('common.pause');
        expect(
          renderer.root.findByProps({ testID: id }).findByType(AttachmentTransferProgress).props
            .url,
        ).toBe(META.url);
      }
      await act(async () => {
        control('second').props.onPress();
      });
      for (const id of ['first', 'second'])
        expect(control(id).props.accessibilityLabel).toBe('common.resume');
      expect(fetchAndDecryptAttachment).toHaveBeenCalledTimes(1);
      await act(async () => {
        control('second').props.onPress();
      });
      expect(fetchAndDecryptAttachment).toHaveBeenCalledTimes(2);
      for (const id of ['first', 'second'])
        expect(control(id).props.accessibilityLabel).toBe('common.pause');
      await act(async () => {
        finish('file:///shared');
      });
      expect(control('first').props.accessibilityLabel).not.toBe('common.resume');
      expect(control('first').props.accessibilityLabel).not.toBe('common.pause');
      expect(
        renderer.root.findByProps({ testID: 'first' }).findAllByType(AttachmentTransferProgress),
      ).toHaveLength(0);
    },
  );

  it('keeps content visible and retries from the side action', async () => {
    await renderFailure('download');
    expect(sideButton().props.accessibilityLabel).toBe('attach.download_failed');
    expect(
      renderer.root.findAll((node) => node.children.includes('attach.download_failed')),
    ).toHaveLength(0);
    if (medium === 'audio') {
      expect(renderer.root.findByType(VoiceWaveform)).toBeTruthy();
      expect(renderer.root.findByType(AudioClock).props.seconds).toBe(12);
    } else if (medium === 'file') {
      expect(
        renderer.root.findAll((node) => node.children.includes(META.name)).length,
      ).toBeGreaterThan(0);
      expect(
        renderer.root.findAll((node) => node.children.includes('1.0 KB')).length,
      ).toBeGreaterThan(0);
    } else {
      const scrim = renderer.root
        .findAllByType(View)
        .find(
          (node) => StyleSheet.flatten(node.props.style)?.backgroundColor === lightPalette.overlay,
        );
      expect(scrim).toBeTruthy();
      expect(scrim!.props.children).toBeUndefined();
    }
    jest.mocked(platform.confirmationDialog.confirm).mockResolvedValueOnce(true);
    jest.mocked(fetchAndDecryptAttachment).mockResolvedValueOnce('file:///attachment');
    await pressSide();
    expect(fetchAndDecryptAttachment).toHaveBeenCalledTimes(2);
    expect(fetchAndDecryptAttachment).toHaveBeenLastCalledWith(
      META,
      expect.objectContaining({
        accountPubkey: 'account',
      }),
    );
    expect(renderer.root.findAllByType(IconButton)).toHaveLength(0);
  });

  it('never fetches again from either integrity failure control', async () => {
    await renderFailure('integrity');
    await pressSide();
    await act(async () => {
      const key = attachmentDownloadKey('account', META.url);
      attachmentTransferStore.getState().update(key, 'network', 10, 100);
      attachmentTransferStore.getState().pause(key);
    });
    await act(async () => {
      renderer.root.findAllByType(InteractivePressable)[0].props.onPress();
    });
    expect(platform.confirmationDialog.notify).toHaveBeenCalledTimes(2);
    expect(platform.confirmationDialog.notify).toHaveBeenLastCalledWith({
      title: 'attach.verify_failed',
      message: 'attach.verify_failed_message',
      okLabel: 'common.close',
    });
    expect(platform.confirmationDialog.confirm).not.toHaveBeenCalled();
    expect(fetchAndDecryptAttachment).toHaveBeenCalledTimes(1);
  });
});

describe('video message metadata', () => {
  it('opens a cached message video in the conversation viewer with its exact anchor', async () => {
    jest.mocked(getSessionCachedUri).mockReturnValueOnce('file:///cached-video.mp4');
    await act(async () => {
      renderer = create(
        <AttachmentVideo
          meta={META}
          conversationKey="peer"
          messageId="video-message"
          orderAt={123}
        />,
      );
    });
    await act(async () => {
      renderer.root.findByType(InteractivePressable).props.onPress();
    });
    expect(mediaViewer.openConversation).toHaveBeenCalledWith({
      conversationKey: 'peer',
      focusMessageId: 'video-message',
      focusOrderAt: 123,
      focusUrl: META.url,
    });
    expect(fetchAndDecryptAttachment).not.toHaveBeenCalled();
  });

  it('opens the conversation viewer after an uncached message video finishes downloading', async () => {
    let finish!: (uri: string) => void;
    jest.mocked(fetchAndDecryptAttachment).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    await act(async () => {
      renderer = create(
        <AttachmentVideo
          meta={META}
          conversationKey="peer"
          messageId="video-message"
          orderAt={123}
        />,
      );
    });
    act(() => {
      renderer.root.findByType(InteractivePressable).props.onPress();
    });
    expect(mediaViewer.openConversation).not.toHaveBeenCalled();
    await act(async () => {
      finish('file:///downloaded.mp4');
    });
    expect(mediaViewer.openConversation).toHaveBeenCalledWith(
      expect.objectContaining({ focusMessageId: 'video-message' }),
    );
  });

  it('does not open a late download after leaving the message', async () => {
    let finish!: (uri: string) => void;
    jest.mocked(fetchAndDecryptAttachment).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    await act(async () => {
      renderer = create(
        <AttachmentVideo
          meta={META}
          conversationKey="peer"
          messageId="video-message"
          orderAt={123}
        />,
      );
    });
    act(() => {
      renderer.root.findByType(InteractivePressable).props.onPress();
    });
    act(() => renderer.unmount());
    await act(async () => {
      finish('file:///late.mp4');
    });
    expect(mediaViewer.openConversation).not.toHaveBeenCalled();
  });
  it.each(['light', 'dark'] as const)(
    'uses a local poster ahead of ThumbHash in %s mode',
    (scheme) => {
      mockThemePreference = scheme;
      jest.mocked(useVideoPoster).mockReturnValue('file:///poster.jpg');
      act(() => {
        renderer = create(<AttachmentVideo meta={{ ...META, thumbhash: 'preview' }} />);
      });
      expect(renderer.root.findByType(Image).props.source).toEqual({ uri: 'file:///poster.jpg' });
      jest.mocked(useVideoPoster).mockReturnValue(undefined);
    },
  );
  it('hides the timestamp overlay once the inline player starts', async () => {
    jest.mocked(fetchAndDecryptAttachment).mockResolvedValueOnce('file:///attachment');
    const MessageTime = () => null;
    const overlay = <MessageTime />;

    await act(async () => {
      renderer = create(<AttachmentVideo meta={META} overlay={overlay} />);
    });
    expect(renderer.root.findAllByType(MessageTime)).toHaveLength(1);

    await act(async () => {
      renderer.root.findByType(InteractivePressable).props.onPress();
    });

    expect(renderer.root.findAllByType(MessageTime)).toHaveLength(0);
  });
});
