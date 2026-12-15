import { lazy, memo, Suspense, useEffect, useState } from 'react';
import { View } from 'react-native';

import type { CustomEmoji, EmojiPack } from '@/lib/nostr/custom-emoji';
import {
  emojiGridBottomInset,
  EmojiPickerModeSwitch,
  type PickerMode,
} from './emoji-picker-mode-switch';
import { EmojiPickerPanel } from './EmojiPickerPanel';

const LazyUnicodeEmojiPickerPanel = lazy(() =>
  import('./UnicodeEmojiPickerPanel').then((module) => ({
    default: module.UnicodeEmojiPickerPanel,
  })),
);

type Props = {
  active: boolean;
  customPacks: EmojiPack[];
  onSelect: (emoji: string | CustomEmoji) => void;
  safeBottom: number;
  standaloneCustomEmojis: CustomEmoji[];
  width: number;
};

/** Inline composer picker. It opens on stickers and keeps Unicode one tab away. */
export const ComposerEmojiPickerPanel = memo(function ComposerEmojiPickerPanel({
  active,
  customPacks,
  onSelect,
  safeBottom,
  standaloneCustomEmojis,
  width,
}: Props) {
  const [mode, setMode] = useState<PickerMode>('custom');
  const contentBottomInset = emojiGridBottomInset(safeBottom);

  useEffect(() => {
    if (active) setMode('custom');
  }, [active]);

  return (
    <View style={{ flex: 1 }}>
      {mode === 'custom' ? (
        <EmojiPickerPanel
          active={active}
          onSelect={onSelect}
          customPacks={customPacks}
          standaloneCustomEmojis={standaloneCustomEmojis}
          safeBottom={contentBottomInset}
        />
      ) : (
        <Suspense fallback={<View style={{ flex: 1 }} />}>
          <LazyUnicodeEmojiPickerPanel
            bottomInset={contentBottomInset}
            onSelect={onSelect}
            width={width}
          />
        </Suspense>
      )}

      <EmojiPickerModeSwitch mode={mode} onChange={setMode} bottom={safeBottom} />
    </View>
  );
});
