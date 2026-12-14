import { GlassContainer, GlassView } from 'expo-glass-effect';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
} from 'expo-audio';
import { ArrowUp } from '@solar-icons/react-native/category/arrows/Linear/ArrowUp';
import { Pause } from '@solar-icons/react-native/category/video/Linear/Pause';
import { Play } from '@solar-icons/react-native/category/video/Linear/Play';
import { Stop as Square } from '@solar-icons/react-native/category/video/Linear/Stop';
import { TrashBinTrash as Trash2 } from '@solar-icons/react-native/category/ui/Linear/TrashBinTrash';
import X from 'lucide-react-native/icons/x';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChatComposerFeedbackSlot } from '@/components/chat/ChatComposerFeedbackSlot';
import { AppText } from '@/components/common/AppText';
import { ChromeBackdrop } from '@/components/common/ChromeBackdrop';
import { IconButton } from '@/components/common/IconButton';
import { FloatingIconButton } from '@/components/common/FloatingIconButton';
import { FloatingMaterial } from '@/components/common/FloatingMaterial';
import { useNativeGlass } from '@/components/common/useNativeGlass';
import { PLAYBACK_AUDIO_MODE, RECORDING_AUDIO_MODE } from '@/lib/audio/audio-mode';
import {
  buildLiveStrip,
  downsampleWaveform,
  meteringToAmplitude,
  type VoiceMime,
} from '@/lib/audio/voice';
import { getComposerBottomInset } from '@/lib/layout/bottom-chrome';
import { platform } from '@/platform';
import { IS_ANDROID, IS_ELECTRON, IS_IOS } from '@/lib/platform';
import { iconStrokeWidth } from '@/theme/icons';
import { manipulationTiming } from '@/theme/motion';
import {
  bottomBarHeight,
  spacing,
  uiDensity,
  useEffectiveColorScheme,
  useThemeColors,
} from '@/theme';

import { VoiceWaveform } from './VoiceWaveform';
import { AudioClock } from './audio-clock';

export type VoicePayload = {
  uri: string;
  durationSec: number;
  waveform: number[];
  mime: VoiceMime;
};

const AnimatedGlass = Animated.createAnimatedComponent(GlassView);
const TICK_MS = 80;
// Fixed number of bars in the live strip — constant width, the unrecorded tail
// is short grey placeholders (see buildLiveStrip).
const LIVE_BARS = 40;
const MAX_SECONDS = 5 * 60;
const NATIVE_VOICE_MIME: VoiceMime = 'audio/mp4';
const WEB_VOICE_MIME: VoiceMime = 'audio/webm';

type Props = {
  aboveInput?: ReactNode;
  composerOcclusionExtra?: SharedValue<number>;
  /** Hand off the finished recording to the send pipeline. */
  onSendVoice: (payload: VoicePayload) => void;
  /** Discard and return to the text composer. */
  onCancel: () => void;
};

/**
 * The voice composer (Telegram-style): replaces the input row while recording.
 * Tap the mic → this mounts and starts recording immediately; it shows a live
 * meter and a timer with cancel/stop. Stop moves to a preview where the clip can
 * be auditioned and scrubbed, then sent or deleted. Owns the recorder/player and
 * cleans up the temp file unless it's handed off on send. (DESIGN §8)
 */
export function VoiceRecorderBar({
  onSendVoice,
  onCancel,
  aboveInput,
  composerOcclusionExtra,
}: Props) {
  const c = useThemeColors();
  const scheme = useEffectiveColorScheme();
  const nativeGlassAvailable = useNativeGlass();
  const nativeGlass = IS_IOS && nativeGlassAvailable;
  const reducedMotion = useReducedMotion();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [feedbackHeight, setFeedbackHeight] = useState(0);

  const recorder = useAudioRecorder({
    ...RecordingPresets.HIGH_QUALITY,
    web: {
      ...RecordingPresets.HIGH_QUALITY.web,
      mimeType: WEB_VOICE_MIME,
    },
    isMeteringEnabled: true,
  });

  const [phase, setPhase] = useState<'recording' | 'preview'>('recording');
  // False during the native setup chain (permission → audio-session activation →
  // prepareToRecordAsync), which can take up to ~2s — notably right after
  // playing a clip, when iOS must tear down the playback route. The bar shows a
  // "preparing" state until capture truly begins, so the user doesn't start
  // talking before the mic is live (and lose the first second).
  const [ready, setReady] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  // The live strip is a fixed-length array from the start (all placeholders),
  // so bar width never reflows; `liveProgress` splits recorded vs placeholder.
  const [liveBars, setLiveBars] = useState<number[]>(() => new Array(LIVE_BARS).fill(0));
  const [liveProgress, setLiveProgress] = useState(0);
  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const [previewMime, setPreviewMime] = useState(NATIVE_VOICE_MIME);
  const [waveform, setWaveform] = useState<number[]>([]);

  const samplesRef = useRef<number[]>([]);
  const startRef = useRef(0);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const sentRef = useRef(false);
  // Mirror for the unmount cleanup so it deletes the latest temp file.
  const previewUriRef = useRef<string | null>(null);
  previewUriRef.current = previewUri;

  const player = useAudioPlayer(previewUri, { updateInterval: 50 });
  const status = useAudioPlayerStatus(player);
  const previewDuration = status.duration > 0 ? status.duration : elapsed;
  const previewProgress =
    previewDuration > 0 ? Math.min(1, status.currentTime / previewDuration) : 0;

  function stopTick() {
    if (tickRef.current) {
      clearInterval(tickRef.current);
      tickRef.current = null;
    }
  }

  async function finishRecording() {
    if (tickRef.current === null) return; // already stopped
    stopTick();
    try {
      await recorder.stop();
    } catch {
      // fall through — use whatever uri exists
    }
    // Back to playback — crucially still `playsInSilentMode: true`, so the
    // preview plays on a silenced phone (a bare `{ allowsRecording: false }`
    // would reset that to false and mute it — see audio-mode.ts).
    await setAudioModeAsync(PLAYBACK_AUDIO_MODE).catch(() => {});
    let uri = recorder.uri;
    if (!uri) {
      onCancel();
      return;
    }
    if (IS_ELECTRON) {
      const response = await fetch(uri);
      const blob = await response.blob();
      const managedUri = `${await platform.fileSystem.cacheDirectoryUri()}voice-${await platform.deviceCrypto.randomUUID()}.weba`;
      await platform.fileSystem.writeBytes(managedUri, new Uint8Array(await blob.arrayBuffer()));
      URL.revokeObjectURL(uri);
      uri = managedUri;
      // Chromium may label an audio-only WebM Blob as `video/webm`; the
      // recorder only requested an audio stream, so publish its semantic type.
      setPreviewMime(WEB_VOICE_MIME);
    }
    setPreviewUri(uri);
    setWaveform(downsampleWaveform(samplesRef.current));
    setPhase('preview');
  }

  // Mount → request permission and start recording.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const perm = await requestRecordingPermissionsAsync();
        if (cancelled) return;
        if (!perm.granted) {
          void platform.confirmationDialog.notify({
            title: t('voice.permission'),
            okLabel: t('common.ok'),
          });
          onCancel();
          return;
        }
        await setAudioModeAsync(RECORDING_AUDIO_MODE);
        if (cancelled) return;
        await recorder.prepareToRecordAsync();
        if (cancelled) return;
        recorder.record();
        startRef.current = Date.now();
        setReady(true);
        tickRef.current = setInterval(() => {
          const secs = (Date.now() - startRef.current) / 1000;
          setElapsed(secs);
          const m = recorder.getStatus().metering;
          samplesRef.current.push(meteringToAmplitude(typeof m === 'number' ? m : -60));
          const strip = buildLiveStrip(samplesRef.current, LIVE_BARS);
          setLiveBars(strip.bars);
          setLiveProgress(strip.progress);
          if (secs >= MAX_SECONDS) void finishRecording();
        }, TICK_MS);
      } catch (error) {
        stopTick();
        await recorder.stop().catch(() => {});
        await setAudioModeAsync(PLAYBACK_AUDIO_MODE).catch(() => {});
        if (cancelled) return;
        console.warn('[voice] Failed to start recording.', error);
        void platform.confirmationDialog.notify({
          title: t('error.unexpected_title'),
          okLabel: t('common.ok'),
        });
        onCancel();
      }
    })();
    return () => {
      cancelled = true;
      stopTick();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Unmount → delete the temp recording unless it was handed off on send.
  useEffect(() => {
    return () => {
      const u = previewUriRef.current;
      if (!sentRef.current && u) {
        platform.fileSystem.delete(u, { idempotent: true }).catch(() => {});
      }
    };
  }, []);

  function handleCancel() {
    stopTick();
    if (phase === 'recording') {
      recorder
        .stop()
        .then(() => {
          if (recorder.uri && IS_ELECTRON) {
            URL.revokeObjectURL(recorder.uri);
          } else if (recorder.uri) {
            platform.fileSystem.delete(recorder.uri, { idempotent: true }).catch(() => {});
          }
        })
        .catch(() => {});
    }
    // Hand the session back to the playback default — otherwise a cancel from
    // the recording phase leaves it in `playAndRecord`, routing later voice
    // playback to the earpiece.
    void setAudioModeAsync(PLAYBACK_AUDIO_MODE).catch(() => {});
    onCancel();
  }

  async function togglePreview() {
    if (status.playing) {
      player.pause();
    } else {
      // Await the rewind before play() — see AttachmentAudio.onToggle.
      if (previewProgress >= 0.999) await player.seekTo(0);
      player.play();
    }
  }

  function handleSend() {
    if (!previewUri) return;
    sentRef.current = true; // hand off — keep the file for the upload pipeline
    onSendVoice({
      uri: previewUri,
      durationSec: Math.max(1, Math.round(elapsed)),
      waveform,
      mime: previewMime,
    });
  }

  const isRecording = phase === 'recording';
  const actionSize = uiDensity.composerActionSize;
  const cornerRadius = actionSize / 2;
  const playbackClearance = actionSize + spacing.sm;
  const separation = useSharedValue(0);
  useEffect(() => {
    if (!isRecording) separation.set(reducedMotion ? 1 : withTiming(1, manipulationTiming));
  }, [isRecording, reducedMotion, separation]);

  // Only the decorative capsule and the playback control move. The waveform
  // measures its final scrub area once, independently of the transition.
  const capsulePosition = useAnimatedStyle(() => ({
    insetInlineStart: playbackClearance * (reducedMotion ? Number(!isRecording) : separation.get()),
  }));
  const playbackPosition = useAnimatedStyle(() => ({
    insetInlineStart: spacing.md * (1 - (reducedMotion ? Number(!isRecording) : separation.get())),
  }));
  const playbackFrame = {
    position: 'absolute',
    top: '50%',
    transform: [{ translateY: -cornerRadius }],
    width: actionSize,
    height: actionSize,
    borderRadius: cornerRadius,
  } as const;
  const waveformHeight = Math.min(spacing.xl, uiDensity.composerActionSize - 2 * spacing.sm);
  const safe = getComposerBottomInset(insets.bottom);

  return (
    <View
      style={{
        marginTop: -(bottomBarHeight + safe + feedbackHeight),
        zIndex: 1,
        pointerEvents: 'box-none',
      }}
    >
      <View
        style={{
          position: 'absolute',
          top: feedbackHeight,
          bottom: 0,
          start: 0,
          end: 0,
          pointerEvents: 'none',
        }}
      >
        <ChromeBackdrop
          scrollbarOcclusion="bottom"
          floatingFadeHeight={bottomBarHeight + safe - uiDensity.composerPaddingTop}
        />
      </View>
      <ChatComposerFeedbackSlot
        occlusion={composerOcclusionExtra}
        height={feedbackHeight}
        onHeightChange={(height) => setFeedbackHeight((current) => Math.max(current, height))}
      >
        {aboveInput}
      </ChatComposerFeedbackSlot>
      <View
        style={{
          minHeight: bottomBarHeight,
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
          paddingHorizontal: spacing.lg,
          paddingTop: uiDensity.composerPaddingTop,
          paddingBottom: uiDensity.composerPaddingBottom,
        }}
      >
        <FloatingIconButton
          size={uiDensity.composerActionSize}
          onPress={handleCancel}
          icon={
            isRecording ? (
              <X strokeWidth={iconStrokeWidth.default} size={22} color={c.text} />
            ) : (
              <Trash2 size={20} color={c.danger} />
            )
          }
          accessibilityLabel={isRecording ? t('voice.cancel') : t('voice.delete')}
        />
        <View style={{ flex: 1, minWidth: 0, minHeight: actionSize }}>
          {nativeGlass ? (
            <GlassContainer spacing={spacing.xs} style={styles.glassGroup}>
              <AnimatedGlass
                colorScheme={c.materialColorScheme ?? scheme}
                style={[styles.capsule, { borderRadius: cornerRadius }, capsulePosition]}
              />
              {!isRecording ? (
                <AnimatedGlass
                  colorScheme={c.materialColorScheme ?? scheme}
                  style={[playbackFrame, playbackPosition]}
                />
              ) : null}
            </GlassContainer>
          ) : (
            <Animated.View style={[styles.capsule, { pointerEvents: 'none' }, capsulePosition]}>
              <FloatingMaterial cornerRadius={cornerRadius} solid={!IS_ANDROID && !IS_ELECTRON} />
            </Animated.View>
          )}
          {!isRecording ? (
            <Animated.View style={[playbackFrame, playbackPosition]}>
              <FloatingIconButton
                variant={nativeGlass ? 'plain' : 'floating'}
                size={actionSize}
                onPress={() => void togglePreview()}
                icon={
                  status.playing ? (
                    <Pause size={18} color={c.text} fill={c.text} />
                  ) : (
                    <Play size={18} color={c.text} fill={c.text} />
                  )
                }
                accessibilityLabel={status.playing ? t('voice.pause') : t('voice.play')}
              />
            </Animated.View>
          ) : null}
          <View
            style={{
              minHeight: actionSize,
              minWidth: 0,
              marginStart: isRecording ? 0 : playbackClearance,
              flexDirection: 'row',
              alignItems: 'center',
              gap: spacing.sm,
              paddingHorizontal: spacing.md,
            }}
          >
            {!ready ? (
              <>
                <ActivityIndicator size="small" color={c.textMuted} />
                <AppText variant="caption" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
                  {t('voice.preparing')}
                </AppText>
              </>
            ) : (
              <>
                {isRecording ? (
                  <>
                    <View
                      style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.danger }}
                    />
                    <AudioClock seconds={elapsed} color={c.textMuted} />
                  </>
                ) : null}
                <View
                  style={{
                    flex: 1,
                    minWidth: 0,
                    height: waveformHeight,
                    flexDirection: 'row',
                    overflow: 'hidden',
                  }}
                >
                  <VoiceWaveform
                    bars={isRecording ? liveBars : waveform.length > 0 ? waveform : [0]}
                    progress={isRecording ? liveProgress : previewProgress}
                    playedColor={c.accent}
                    trackColor={c.surfaceMuted}
                    height={waveformHeight}
                    centered
                    onSeek={
                      isRecording
                        ? undefined
                        : (fraction) => {
                            void player.seekTo(fraction * previewDuration);
                          }
                    }
                  />
                </View>
                {!isRecording ? (
                  <AudioClock
                    seconds={
                      status.playing || status.currentTime > 0 ? status.currentTime : elapsed
                    }
                    totalSeconds={elapsed}
                    color={c.textMuted}
                    align="end"
                  />
                ) : null}
              </>
            )}
          </View>
        </View>
        {isRecording ? (
          <IconButton
            variant="accent"
            tintedGlass
            size={uiDensity.composerActionSize}
            disabled={!ready}
            onPress={() => void finishRecording()}
            icon={(color) => <Square size={16} color={color} fill={color} />}
            accessibilityLabel={t('voice.stop')}
          />
        ) : (
          <IconButton
            variant="accent"
            tintedGlass
            size={uiDensity.composerActionSize}
            onPress={handleSend}
            icon={<ArrowUp size={18} color={c.accentForeground} />}
            accessibilityLabel={t('voice.send')}
          />
        )}
      </View>
      <View style={{ height: safe }} />
    </View>
  );
}

const styles = StyleSheet.create({
  glassGroup: { ...StyleSheet.absoluteFill, pointerEvents: 'none' },
  capsule: { position: 'absolute', top: 0, bottom: 0, insetInlineEnd: 0 },
});
