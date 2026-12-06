import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Keyboard, View } from 'react-native';

import { AppScreen } from '@/components/common/AppScreen';
import { ScreenHeader, useScreenHeaderClearance } from '@/components/common/ScreenHeader';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { RelaySettingsForm } from '@/components/settings/RelaySettingsScreen';
import type { DiscoveryFormat } from '@/services/explore/discovery-relays';
import { useActiveAccount } from '@/stores/active-account.store';
import { spacing } from '@/theme';

export default function DiscoveryRelaysScreen() {
  const { t } = useTranslation();
  const account = useActiveAccount(s => s.activePubkey);
  const [format, setFormat] = useState<DiscoveryFormat>('napp');
  const [visitedNapplet, setVisitedNapplet] = useState(false);
  const clearance = useScreenHeaderClearance();

  return <AppScreen edges={['bottom']}
    floatingHeader={
      <ScreenHeader title={t('applications.discovery_relays')} />
    }
  >
    <View style={{ paddingTop: clearance + spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.sm }}>
      <SegmentedControl value={format} options={[
        { value: 'napp', label: 'napps' },
        { value: 'napplet', label: 'napplets' },
      ]} onChange={next => {
        Keyboard.dismiss();
        if (next === 'napplet') setVisitedNapplet(true);
        setFormat(next);
      }} />
    </View>
    <View testID="discovery-panel-napp" style={{ flex: 1, display: format === 'napp' ? 'flex' : 'none' }}>
      <RelaySettingsForm key={`${account}:napp`} mode="napp" accountPubkey={account} />
    </View>
    {visitedNapplet && <View testID="discovery-panel-napplet" style={{ flex: 1, display: format === 'napplet' ? 'flex' : 'none' }}>
      <RelaySettingsForm key={`${account}:napplet`} mode="napplet" accountPubkey={account} />
    </View>}
  </AppScreen>;
}
