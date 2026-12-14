import { StyleSheet, View } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import { GlassContainer, GlassView } from 'expo-glass-effect';

import { FloatingMaterial } from '@/components/common/FloatingMaterial';
import { IconButton } from '@/components/common/IconButton';
import { PLAYBACK_AUDIO_MODE } from '@/lib/audio/audio-mode';
import { VoiceRecorderBar } from '../VoiceRecorderBar';

const mockRequestPermission = jest.fn();
const mockSetAudioMode = jest.fn();
const mockNotify = jest.fn();
const mockSeekTo = jest.fn();
const mockPlay = jest.fn();
const mockPause = jest.fn();
let mockPlaying = false;
let mockNativeGlass = false;
let mockReducedMotion = false;
const mockWithTiming = jest.fn((value: number) => value);
let mockPlatform: 'ios' | 'android' | 'electron' = 'ios';
const mockRecorder = {
  uri: null as string | null,
  prepareToRecordAsync: jest.fn(),
  record: jest.fn(),
  stop: jest.fn(),
  getStatus: jest.fn(() => ({ metering: -60 })),
};

jest.mock('expo-audio', () => ({
  RecordingPresets: { HIGH_QUALITY: { web: {} } },
  requestRecordingPermissionsAsync: () => mockRequestPermission(),
  setAudioModeAsync: (mode: unknown) => mockSetAudioMode(mode),
  useAudioRecorder: () => mockRecorder,
  useAudioPlayer: () => ({
    pause: mockPause,
    play: mockPlay,
    seekTo: mockSeekTo,
  }),
  useAudioPlayerStatus: () => ({
    currentTime: 0,
    duration: 4,
    playing: mockPlaying,
  }),
}));
jest.mock(
  '@solar-icons/react-native/category/arrows/Linear/ArrowUp',
  () => ({ ArrowUp: () => null }),
  { virtual: true },
);
jest.mock('@solar-icons/react-native/category/video/Linear/Pause', () => ({ Pause: () => null }), {
  virtual: true,
});
jest.mock('@solar-icons/react-native/category/video/Linear/Play', () => ({ Play: () => null }), {
  virtual: true,
});
jest.mock('@solar-icons/react-native/category/video/Linear/Stop', () => ({ Stop: () => null }), {
  virtual: true,
});
jest.mock(
  '@solar-icons/react-native/category/ui/Linear/TrashBinTrash',
  () => ({ TrashBinTrash: () => null }),
  { virtual: true },
);
jest.mock('lucide-react-native/icons/x', () => () => null, { virtual: true });

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock('@/lib/platform', () => ({
  get IS_IOS() {
    return mockPlatform === 'ios';
  },
  get IS_ANDROID() {
    return mockPlatform === 'android';
  },
  get IS_ELECTRON() {
    return mockPlatform === 'electron';
  },
}));
jest.mock('@/platform', () => ({
  platform: {
    fileSystem: { delete: jest.fn().mockResolvedValue(undefined) },
    confirmationDialog: {
      notify: (options: unknown) => mockNotify(options),
    },
  },
}));
jest.mock('@/theme', () => ({
  spacing: jest.requireActual('@/theme/spacing').spacing,
  radius: { xl: 20 },
  get uiDensity() {
    const { androidDensity, density, iosDensity } =
      jest.requireActual<typeof import('@/theme/layout')>('@/theme/layout');
    return mockPlatform === 'ios'
      ? iosDensity
      : mockPlatform === 'electron'
        ? density.desktop
        : androidDensity;
  },
  get bottomBarHeight() {
    return this.uiDensity.bottomBarHeight;
  },
  useEffectiveColorScheme: () => 'dark',
  useThemeColors: () => ({
    background: '#000',
    accent: '#07f',
    accentForeground: '#fff',
    border: '#111',
    danger: '#f00',
    surfaceMuted: '#222',
    surfaceElevated: '#333',
    text: '#fff',
    textMuted: '#aaa',
  }),
}));
jest.mock('@/components/common/AppText', () => ({ AppText: () => null }));
jest.mock('@/components/common/ChromeBackdrop', () => ({ ChromeBackdrop: () => null }));
jest.mock('@/components/common/FloatingMaterial', () => ({ FloatingMaterial: () => null }));
jest.mock('@/components/common/useNativeGlass', () => ({ useNativeGlass: () => mockNativeGlass }));
jest.mock('expo-glass-effect', () => ({
  GlassContainer: ({ children }: { children: React.ReactNode }) => children,
  GlassView: () => null,
}));
jest.mock('@/components/common/IconButton', () => ({ IconButton: () => null }));
jest.mock('../audio-clock', () => ({ AudioClock: () => null }));
jest.mock('react-native-reanimated', () => {
  const React = jest.requireActual('react') as typeof import('react');
  return {
    __esModule: true,
    default: {
      View: jest.requireActual('react-native').View,
      createAnimatedComponent: (component: unknown) => component,
    },
    Easing: { bezier: () => (value: number) => value },
    ReduceMotion: { System: 'system' },
    useAnimatedStyle: (updater: () => unknown) => updater(),
    useReducedMotion: () => mockReducedMotion,
    useSharedValue: (initial: number) =>
      React.useRef({
        value: initial,
        get() {
          return this.value;
        },
        set(value: number) {
          this.value = value;
        },
      }).current,
    withTiming: (value: number) => mockWithTiming(value),
  };
});
jest.mock('react-native-gesture-handler', () => ({
  ...jest.requireActual('react-native-gesture-handler'),
  GestureDetector: ({ children }: { children: React.ReactNode }) => children,
}));

describe('VoiceRecorderBar startup', () => {
  let renderer: ReactTestRenderer | undefined;

  beforeEach(() => {
    jest.clearAllMocks();
    mockPlatform = 'ios';
    mockPlaying = false;
    mockNativeGlass = false;
    mockReducedMotion = false;
    mockRecorder.uri = null;
    mockRecorder.stop.mockResolvedValue(undefined);
    mockSetAudioMode.mockResolvedValue(undefined);
    mockNotify.mockResolvedValue(undefined);
  });

  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = undefined;
  });

  async function startRecording(onSendVoice = jest.fn()) {
    mockRequestPermission.mockResolvedValue({ granted: true });
    await act(async () => {
      renderer = create(<VoiceRecorderBar onSendVoice={onSendVoice} onCancel={jest.fn()} />);
    });
    expect(mockRecorder.record).toHaveBeenCalledTimes(1);
    return renderer!.root;
  }

  function expectWaveformSlot(waveform: ReactTestInstance, height: number) {
    expect(waveform.props).toMatchObject({ centered: true, height });
    expect(StyleSheet.flatten(waveform.parent!.props.style)).toMatchObject({
      flex: 1,
      minWidth: 0,
      height,
      flexDirection: 'row',
      overflow: 'hidden',
    });

    const track = waveform.findAllByType(View).find(({ props }) => props.onLayout)!;
    expect(StyleSheet.flatten(track.props.style)).toMatchObject({ height, alignItems: 'center' });
    act(() => {
      track.props.onLayout({ nativeEvent: { layout: { width: 31 } } });
    });
    const bars = track
      .findAllByType(View)
      .filter(({ props }) => props.style?.marginRight !== undefined);
    expect(bars.length).toBeGreaterThan(0);
    const occupiedWidth = bars.reduce(
      (width, { props }) => width + props.style.width + props.style.marginRight,
      0,
    );
    expect(occupiedWidth).toBeCloseTo(31);
    expect(bars.every(({ props }) => props.style.height <= height)).toBe(true);
  }

  it.each([
    ['ios', 22, 24, 8, 0],
    ['android', 22, 24, 8, 12],
    ['electron', 18, 20, 6, 12],
  ] as const)(
    'uses the composer material and bounds the live meter on %s',
    async (os, radius, height, paddingTop, paddingBottom) => {
      mockPlatform = os;
      const root = await startRecording();
      const material = root.findByType(FloatingMaterial);
      expect(material.props).toMatchObject({ cornerRadius: radius, solid: os === 'ios' });
      const barHeight = radius * 2 + paddingTop + paddingBottom;
      expect(
        root.findAllByType(View).some((view) => {
          const style = StyleSheet.flatten(view.props.style);
          return (
            style?.minHeight === barHeight &&
            style.paddingTop === paddingTop &&
            style.paddingBottom === paddingBottom
          );
        }),
      ).toBe(true);

      const waveform = root.findByProps({ centered: true });
      expectWaveformSlot(waveform, height);
      expect(waveform.props.onSeek).toBeUndefined();
    },
  );

  it('keeps the material, waveform slot, and seek control in the recording preview', async () => {
    mockPlatform = 'android';
    const onSend = jest.fn();
    const root = await startRecording(onSend);
    mockRecorder.uri = 'file:///mock-recording.m4a';

    const action = (label: string) =>
      root.findAllByType(IconButton).find(({ props }) => props.accessibilityLabel === label)!;
    const stop = action('voice.stop');
    expect(stop.props).toMatchObject({ variant: 'accent', tintedGlass: true });
    expect(stop.props.icon('#fff').props).toMatchObject({ color: '#fff', fill: '#fff' });
    await act(async () => {
      stop.props.onPress();
    });

    expect(root.findByType(FloatingMaterial).props.cornerRadius).toBe(22);
    const waveform = root.findByProps({ centered: true });
    expectWaveformSlot(waveform, 24);
    waveform.props.onSeek(0.5);
    expect(mockSeekTo).toHaveBeenCalledWith(2);

    const play = action('voice.play');
    expect(play.props.variant).toBe('floating');
    const playbackSlot = root
      .findAllByType(View)
      .find(
        ({ props }) =>
          StyleSheet.flatten(props.style)?.width === 44 &&
          StyleSheet.flatten(props.style)?.insetInlineStart === 12,
      )!;
    const waveformContent = root
      .findAllByType(View)
      .find(({ props }) => StyleSheet.flatten(props.style)?.marginStart === 52)!;
    expect(playbackSlot.findByType(IconButton)).toBe(play);
    expect(playbackSlot.findAllByProps({ centered: true })).toHaveLength(0);
    expect(waveformContent.findByProps({ centered: true })).toBe(waveform);
    expect(mockWithTiming).toHaveBeenCalledWith(1);
    await act(async () => {
      play.props.onPress();
    });
    expect(mockPlay).toHaveBeenCalledTimes(1);

    mockPlaying = true;
    act(() => renderer!.update(<VoiceRecorderBar onSendVoice={onSend} onCancel={jest.fn()} />));
    const pause = action('voice.pause');
    expect(pause.props.variant).toBe('floating');
    await act(async () => {
      pause.props.onPress();
    });
    expect(mockPause).toHaveBeenCalledTimes(1);

    const send = action('voice.send');
    expect(send.props).toMatchObject({ variant: 'accent', tintedGlass: true });
    expect(send.props.icon.props.color).toBe('#fff');
    send.props.onPress();
    expect(onSend).toHaveBeenCalledWith(expect.objectContaining({ uri: mockRecorder.uri }));
  });

  it.each([false, true])(
    'groups the iOS glass surfaces during separation (reduced motion=%s)',
    async (reduced) => {
      mockNativeGlass = true;
      mockReducedMotion = reduced;
      const root = await startRecording();
      const group = root.findByType(GlassContainer);
      expect(group.findAllByType(GlassView)).toHaveLength(1);

      mockRecorder.uri = 'file:///mock-recording.m4a';
      const stop = root
        .findAllByType(IconButton)
        .find(({ props }) => props.accessibilityLabel === 'voice.stop')!;
      await act(async () => {
        stop.props.onPress();
      });

      const [capsule, playback] = group.findAllByType(GlassView);
      expect(StyleSheet.flatten(capsule.props.style).insetInlineStart).toBe(reduced ? 52 : 0);
      expect(StyleSheet.flatten(playback.props.style).insetInlineStart).toBe(reduced ? 0 : 12);
      const play = root
        .findAllByType(IconButton)
        .find(({ props }) => props.accessibilityLabel === 'voice.play')!;
      expect(play.props.variant).toBe('plain');
      act(() =>
        renderer!.update(<VoiceRecorderBar onSendVoice={jest.fn()} onCancel={jest.fn()} />),
      );
      expect(StyleSheet.flatten(capsule.props.style).insetInlineStart).toBe(52);
      expect(StyleSheet.flatten(playback.props.style).insetInlineStart).toBe(0);
    },
  );

  it('restores playback mode and exits when native recorder setup fails', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const onCancel = jest.fn();
    mockRequestPermission.mockRejectedValue(new Error('native recorder unavailable'));

    await act(async () => {
      renderer = create(<VoiceRecorderBar onSendVoice={jest.fn()} onCancel={onCancel} />);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockRecorder.stop).toHaveBeenCalledTimes(1);
    expect(mockSetAudioMode).toHaveBeenCalledWith(PLAYBACK_AUDIO_MODE);
    expect(mockNotify).toHaveBeenCalledWith({
      title: 'error.unexpected_title',
      okLabel: 'common.ok',
    });
    expect(onCancel).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
