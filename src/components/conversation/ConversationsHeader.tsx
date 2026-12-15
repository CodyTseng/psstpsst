import { Radar } from '@solar-icons/react-native/category/map/Linear/Radar';
import { Radar2 } from '@solar-icons/react-native/category/map/Linear/Radar2';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { HeaderSearchButton } from '@/components/search/HeaderSearchButton';
import {
  HeaderActionMenuButton,
  type HeaderActionMenuButtonItem,
} from '@/components/common/HeaderActionMenuButton';
import { ScreenHeader } from '@/components/common/ScreenHeader';
import { spacing, uiDensity, useThemeColors } from '@/theme';

type Props = {
  title: string;
  frosted?: boolean;
  proximityEnabled?: boolean;
  onSearch: () => void;
  onNearby: () => void;
  actions: HeaderActionMenuButtonItem[];
  children?: ReactNode;
};

export function ConversationsHeader({
  title,
  frosted,
  proximityEnabled,
  onSearch,
  onNearby,
  actions,
  children,
}: Props) {
  const { t } = useTranslation();
  const c = useThemeColors();
  const nearbySymbol = proximityEnabled ? 'Radar2' : 'Radar';
  const NearbyIcon = { Radar, Radar2 }[nearbySymbol];

  return (
    <>
      <ScreenHeader
        tabRoot
        frosted={frosted}
        title={title}
        railItems={[
          { label: t('search.placeholder'), symbol: 'Search', onPress: onSearch },
          {
            label: t('conversations.nearby_action'),
            symbol: nearbySymbol,
            onPress: onNearby,
          },
          {
            label: t('conversations.actions'),
            symbol: 'Plus',
            menu: actions.map((action) => ({
              label: action.title,
              systemImage: action.systemImage,
              onPress: action.onPress,
            })),
          },
        ]}
        right={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <HeaderSearchButton onPress={onSearch} />
            <HeaderActionMenuButton
              label={t('conversations.actions')}
              items={actions}
              leadingAction={{
                icon: <NearbyIcon size={uiDensity.headerActionIconSize} color={c.text} />,
                label: t('conversations.nearby_action'),
                onPress: onNearby,
              }}
            />
          </View>
        }
      />
      {children}
    </>
  );
}
