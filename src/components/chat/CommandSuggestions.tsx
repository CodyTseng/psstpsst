import ArrowDownLeft from 'lucide-react-native/icons/arrow-down-left';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';

import { IconButton } from '@/components/common/IconButton';
import { ListRow } from '@/components/common/ListRow';
import type { Command } from '@/lib/nostr/commands';
import { spacing, uiDensity, useThemeColors } from '@/theme';
import { iconStrokeWidth } from '@/theme/icons';

const VISIBLE_ROWS = 3;

export function commandSuggestionsHeight(count: number) {
  return Math.min(count, VISIBLE_ROWS) * uiDensity.listRowCompactHeight;
}

/** Single-line completions distinguish the command from its supporting copy. */
export function CommandSuggestions({
  commands,
  selectedIndex,
  onSelect,
  onInsert,
  contentInset,
  surfaceRadius,
  actionSize,
  actionIconSize,
  actionInset,
}: {
  commands: Command[];
  selectedIndex: number;
  onSelect: (command: Command) => void;
  onInsert: (command: Command) => void;
  contentInset: number;
  surfaceRadius: number;
  actionSize: number;
  actionIconSize: number;
  actionInset: number;
}) {
  const { t } = useTranslation();
  const c = useThemeColors();
  const scroll = useRef<ScrollView>(null);
  useEffect(() => {
    scroll.current?.scrollTo({
      y: Math.max(0, selectedIndex - 1) * uiDensity.listRowCompactHeight,
      animated: false,
    });
  }, [selectedIndex, commands]);

  return (
    <ScrollView
      ref={scroll}
      testID="command-suggestions"
      style={{ height: commandSuggestionsHeight(commands.length), flexGrow: 0 }}
      keyboardShouldPersistTaps="always"
    >
      {commands.map((command, index) => {
        const title = `/${command.command}`;
        return (
          <View key={command.event.id}>
            <ListRow
              variant="list"
              compact
              contentInsets={{ start: contentInset, end: actionInset + actionSize + spacing.sm }}
              feedbackSurfaceRadius={surfaceRadius}
              title={title}
              subtitle={command.description}
              subtitlePlacement="inline"
              accessibilityRole="button"
              accessibilityLabel={`${title}. ${command.title}. ${command.description}`}
              active={index === selectedIndex}
              onPress={() => onSelect(command)}
            />
            <View
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                end: actionInset,
                justifyContent: 'center',
                pointerEvents: 'box-none',
              }}
            >
              <IconButton
                size={actionSize}
                hitSlop={{ top: spacing.xs, bottom: spacing.xs }}
                accessibilityLabel={t('composer.insert_command', { command: title })}
                onPress={() => onInsert(command)}
                icon={
                  <ArrowDownLeft
                    size={actionIconSize}
                    strokeWidth={iconStrokeWidth.default}
                    color={c.text}
                  />
                }
              />
            </View>
          </View>
        );
      })}
    </ScrollView>
  );
}
