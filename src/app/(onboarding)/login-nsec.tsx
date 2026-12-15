import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { AppButton } from '@/components/common/AppButton';
import { AppInput } from '@/components/common/AppInput';
import { useFocusAfterTransition } from '@/hooks/use-focus-after-transition';
import { AppText } from '@/components/common/AppText';
import { OnboardingFormLayout } from '@/components/onboarding/OnboardingFormLayout';
import { importAccountIdentity } from '@/services/account/account.service';
import { useActiveAccount } from '@/stores/active-account.store';

export default function LoginNsec() {
  const { t } = useTranslation();
  const [nsec, setNsec] = useState('');
  const inputRef = useFocusAfterTransition();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const setActive = useActiveAccount((s) => s.setActive);

  async function submit() {
    if (loading || !nsec.trim()) return;
    setError(null);
    setLoading(true);
    try {
      const work = importAccountIdentity(nsec);
      setNsec('');
      const imported = await work;
      const { pubkey } = imported;
      await setActive(pubkey);
      router.replace('/');
    } catch {
      setError(t('login.nsec.invalid'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <OnboardingFormLayout title={t('login.nsec.title')} contentContainerStyle={{ flexGrow: 1 }}>
      <AppText variant="body" tone="muted">
        {t('login.nsec.subtitle')}
      </AppText>

      <AppInput
        ref={inputRef}
        placeholder={t('login.nsec.placeholder')}
        value={nsec}
        onChangeText={setNsec}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry
        editable={!loading}
        error={error ?? undefined}
      />

      <AppButton
        label={t('login.nsec.submit')}
        variant="primary"
        tintedGlass
        loading={loading}
        disabled={!nsec.trim()}
        onPress={submit}
      />
    </OnboardingFormLayout>
  );
}
