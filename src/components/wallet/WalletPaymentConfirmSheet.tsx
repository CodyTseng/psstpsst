import ChevronDown from 'lucide-react-native/icons/chevron-down';
import Check from 'lucide-react-native/icons/check';
import { Wallet } from '@solar-icons/react-native/category/money/Linear/Wallet';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { ActionRow } from '@/components/common/ActionRow';
import { AppText } from '@/components/common/AppText';
import { BottomSheet } from '@/components/common/BottomSheet';
import { ListRow } from '@/components/common/ListRow';
import type { WalletOption } from '@/lib/wallet/approval';
import { iconStrokeWidth } from '@/theme/icons';
import { useFloatingAccentColor } from '@/theme/floating-material';
import { spacing, useThemeColors } from '@/theme';

import { WalletAmountDisplay } from './WalletAmountDisplay';

type Props = {
  visible: boolean;
  amount: string;
  description?: string | null;
  wallets: WalletOption[];
  requester?: ReactNode;
  headerAction?: ReactNode;
  title?: string;
  amountEditor?: ReactNode;
  confirmLabel?: string;
  confirmDisabled?: boolean;
  dismissOnBackdropPress?: boolean;
  selectedWalletId: string | null;
  onClose: () => void;
  onClosed?: () => void;
  onConfirm: () => void;
  onSelectWallet: (walletId: string) => void;
};

export function WalletPaymentConfirmSheet({
  visible,
  amount,
  description,
  wallets,
  selectedWalletId,
  onClose,
  onClosed,
  onConfirm,
  onSelectWallet,
  requester,
  headerAction,
  title,
  amountEditor,
  confirmLabel,
  confirmDisabled,
  dismissOnBackdropPress,
}: Props) {
  const { t } = useTranslation();
  const c = useThemeColors();
  const floatingAccent = useFloatingAccentColor();
  const [step, setStep] = useState<'confirm' | 'wallets' | 'returning'>('confirm');
  if (!visible && step !== 'confirm') setStep('confirm');
  const picking = step === 'wallets';
  useEffect(() => {
    // The last wallet row can overlap Pay. Ignore the second click of a double-click.
    if (step !== 'returning') return;
    const timer = setTimeout(() => setStep('confirm'), 500);
    return () => clearTimeout(timer);
  }, [step]);
  const selectedWallet =
    wallets.find((wallet) => wallet.id === selectedWalletId) ?? wallets[0] ?? null;
  const selectedWalletName = selectedWallet
    ? selectedWallet.customName || selectedWallet.name
    : t('wallet.none');
  const canSelectWallet = wallets.length > 1;
  const canConfirm = visible && step === 'confirm' && !!selectedWallet && !confirmDisabled;

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      onClosed={onClosed}
      stepKey={picking ? 'wallets' : 'confirm'}
      onHeaderBack={picking ? () => setStep('confirm') : undefined}
      title={picking ? t('wallet.select_wallet') : (title ?? t('wallet.confirm_payment'))}
      headerAction={picking ? undefined : headerAction}
      dismissOnBackdropPress={dismissOnBackdropPress}
      contentStyle={{ gap: spacing.lg }}
      fixedFooter={
        picking ? undefined : (
          <ActionRow
            layout="vertical"
            confirm={{
              label: confirmLabel ?? t('wallet.pay'),
              disabled: !canConfirm,
              onPress: () => {
                if (canConfirm) onConfirm();
              },
            }}
          />
        )
      }
    >
      {picking ? (
        <View>
          {wallets.map((wallet) => {
            const selected = wallet.id === selectedWallet?.id;
            return (
              <ListRow
                key={wallet.id}
                variant="plain"
                title={wallet.customName || wallet.name}
                titleTone={selected ? 'accent' : 'default'}
                trailing={
                  selected ? (
                    <Check strokeWidth={iconStrokeWidth.default} size={18} color={floatingAccent} />
                  ) : null
                }
                onPress={() => {
                  onSelectWallet(wallet.id);
                  setStep('returning');
                }}
              />
            );
          })}
        </View>
      ) : (
        <>
          {requester}
          <WalletAmountDisplay amount={amount} />
          {amountEditor}
          {description ? (
            <AppText variant="body" tone="muted" align="center" numberOfLines={2}>
              {description}
            </AppText>
          ) : null}
          <ListRow
            variant="plain"
            title={t('wallet.payment_method')}
            value={selectedWalletName}
            icon={<Wallet size={22} color={c.text} />}
            trailing={
              canSelectWallet ? (
                <ChevronDown strokeWidth={iconStrokeWidth.default} size={18} color={c.textMuted} />
              ) : null
            }
            onPress={canSelectWallet ? () => setStep('wallets') : undefined}
          />
        </>
      )}
    </BottomSheet>
  );
}
