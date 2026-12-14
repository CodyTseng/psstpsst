import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Keyboard, View } from 'react-native';

import { SegmentedControl } from '@/components/common/SegmentedControl';
import { RelaySettingsForm, RelaySettingsLayout } from '@/components/settings/RelaySettingsScreen';
import type { DiscoveryFormat } from '@/services/explore/discovery-relays';
import { useActiveAccount } from '@/stores/active-account.store';

export default function DiscoveryRelaysScreen() {
  const { t } = useTranslation();
  const account = useActiveAccount((s) => s.activePubkey);
  const [format, setFormat] = useState<DiscoveryFormat>('napp');
  const [visitedNapplet, setVisitedNapplet] = useState(false);

  return (
    <RelaySettingsLayout
      title={t('applications.discovery_relays')}
      tabs={
        <SegmentedControl
          value={format}
          options={[
            { value: 'napp', label: 'napps' },
            { value: 'napplet', label: 'napplets' },
          ]}
          onChange={(next) => {
            Keyboard.dismiss();
            if (next === 'napplet') setVisitedNapplet(true);
            setFormat(next);
          }}
        />
      }
    >
      <View
        testID="discovery-panel-napp"
        style={{ flex: 1, display: format === 'napp' ? 'flex' : 'none' }}
      >
        <RelaySettingsForm key={`${account}:napp`} mode="napp" accountPubkey={account} />
      </View>
      {visitedNapplet && (
        <View
          testID="discovery-panel-napplet"
          style={{ flex: 1, display: format === 'napplet' ? 'flex' : 'none' }}
        >
          <RelaySettingsForm key={`${account}:napplet`} mode="napplet" accountPubkey={account} />
        </View>
      )}
    </RelaySettingsLayout>
  );
}
