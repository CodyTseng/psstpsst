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
  const NearbyIcon = proximityEnabled ? Radar2 : Radar;

  return (
    <>
      <ScreenHeader
        tabRoot
        frosted={frosted}
        title={title}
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
