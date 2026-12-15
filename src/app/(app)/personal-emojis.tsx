import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppButton } from '@/components/common/AppButton';
import { AppScreen } from '@/components/common/AppScreen';
import { ScreenHeader, useScreenHeaderClearance } from '@/components/common/ScreenHeader';
import { StandaloneEmojiGrid } from '@/components/emoji/standalone-emoji-grid';
import { useAddCustomEmoji } from '@/hooks/use-add-custom-emoji';
import { useCustomEmojis } from '@/hooks/use-custom-emojis';
import { showCustomEmojiDetail } from '@/stores/custom-emoji-detail.store';
import { useActiveAccount } from '@/stores/active-account.store';
import { spacing, useThemeColors } from '@/theme';

export default function PersonalEmojisScreen() {
  const { t } = useTranslation();
  const c = useThemeColors();
  const insets = useSafeAreaInsets();
  const titleClearance = useScreenHeaderClearance();
  const accountPubkey = useActiveAccount((state) => state.activePubkey);
  const collection = useCustomEmojis(accountPubkey);
  const addStandaloneEmoji = useAddCustomEmoji();
  const [editing, setEditing] = useState(false);

  const editAction = {
    label: editing ? t('common.done') : t('common.edit'),
    disabled: !editing && collection.standalone.length === 0,
    onPress: () => setEditing((current) => !current),
  };
  return (
    <AppScreen
      edges={[]}
      floatingHeader={
        <ScreenHeader
          title={t('emoji.personal_collection')}
          railItems={
            collection.loaded
              ? [{ ...editAction, symbol: editing ? 'Check' : 'PenNewSquare' }]
              : undefined
          }
          right={
            collection.loaded ? (
              <AppButton
                {...editAction}
                variant="floating"
                labelNumberOfLines={1}
                fullWidth={false}
              />
            ) : undefined
          }
        />
      }
    >
      {collection.loaded ? (
        <StandaloneEmojiGrid
          active
          emojis={collection.standalone}
          editing={editing}
          onEditingChange={setEditing}
          doneActionInGrid={false}
          onAdd={() => void addStandaloneEmoji()}
          onSelect={showCustomEmojiDetail}
          safeBottom={insets.bottom}
          contentTopInset={titleClearance}
        />
      ) : (
        <View
          style={{
            flex: 1,
            alignItems: 'center',
            justifyContent: 'center',
            padding: spacing.lg,
            paddingTop: titleClearance + spacing.lg,
          }}
        >
          <ActivityIndicator color={c.accent} />
        </View>
      )}
    </AppScreen>
  );
}
