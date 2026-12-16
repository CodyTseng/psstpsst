import { ScreenHeader } from '@/components/common/ScreenHeader';
import Copy from 'lucide-react-native/icons/copy';
import Plus from 'lucide-react-native/icons/plus';
import Trash from 'lucide-react-native/icons/trash-2';
import { ShieldCheck } from '@solar-icons/react-native/category/security/Linear/ShieldCheck';
import { router } from 'expo-router';
import { useExplore } from '@/stores/explore.store';
import { useApplicationFavorite } from '@/hooks/use-application-favorite';
import { Share } from '@solar-icons/react-native/category/ui/Linear/Share';
import { useTranslation } from 'react-i18next';
import { HEADER_ACTION_MENU_ICON_SIZE } from '@/components/common/HeaderActionMenu';
import {
  HeaderActionMenuButton,
  type HeaderActionMenuButtonItem,
} from '@/components/common/HeaderActionMenuButton';
import { useApplicationMembership } from '@/hooks/use-application-membership';
import { useClipboard } from '@/hooks/use-clipboard';
import { applicationCopyAddress, type ExploreEntry } from '@/services/explore/model';
import { showToast } from '@/stores/toast.store';
import { iconStrokeWidth, useThemeColors } from '@/theme';

export function ApplicationDetailsActions({
  title,
  entry,
  account,
  onShare,
}: {
  title: string;
  entry: ExploreEntry;
  account?: string | null;
  onShare?: () => void;
}) {
  const { t } = useTranslation();
  const colors = useThemeColors();
  const state = useExplore();
  const owner = account === undefined ? state.account : account;
  const { added } = useApplicationMembership(owner ?? '', entry);
  const saved =
    state.account === owner ? state.entries.find((app) => app.key === entry.key) : undefined;
  const favorite = added === true;
  const MembershipIcon = favorite ? Trash : Plus;
  const setFavorite = useApplicationFavorite(owner, 'detail');
  const { copyText } = useClipboard({ trackCopied: false, toastTarget: 'detail' });
  const size = HEADER_ACTION_MENU_ICON_SIZE;
  const menuLabel = t('applications.more');
  const items: HeaderActionMenuButtonItem[] = [
    {
      key: 'copy',
      systemImage: 'doc.on.doc',
      title: t('common.copy'),
      icon: <Copy size={size} strokeWidth={iconStrokeWidth.default} color={colors.text} />,
      onPress: () => {
        void copyText(applicationCopyAddress(entry)).then((copied) => {
          if (copied) showToast(t('common.copied'), { target: 'detail' });
        });
      },
    },
    {
      key: 'permissions',
      systemImage: 'checkmark.shield',
      title: t('applications.permissions_manage'),
      icon: <ShieldCheck size={size} color={colors.text} />,
      onPress: () =>
        router.push(
          entry.release
            ? {
                pathname: '/napplet-permissions/[id]',
                params: { id: applicationCopyAddress(entry) },
              }
            : {
                pathname: '/explore-details',
                params: { address: entry.address, permissions: '1' },
              },
        ),
    },
    ...(onShare && !entry.local
      ? [
          {
            key: 'share',
            systemImage: 'square.and.arrow.up' as const,
            title: t('share.title'),
            icon: <Share size={size} color={colors.text} />,
            onPress: onShare,
          },
        ]
      : []),
    ...(owner && added !== undefined
      ? [
          {
            key: JSON.stringify(['favorite', owner, entry.key, favorite ? 'remove' : 'add']),
            systemImage: favorite ? ('trash' as const) : ('plus' as const),
            title: t(favorite ? 'applications.remove_app' : 'applications.add_app'),
            tone: favorite ? ('danger' as const) : ('default' as const),
            icon: (
              <MembershipIcon
                size={size}
                strokeWidth={iconStrokeWidth.default}
                color={favorite ? colors.danger : colors.text}
              />
            ),
            onPress: () => {
              void setFavorite(saved ?? entry, !favorite);
            },
          },
        ]
      : []),
  ];
  return (
    <ScreenHeader
      title={title}
      railItems={[
        {
          label: menuLabel,
          symbol: 'Ellipsis',
          scope: JSON.stringify([owner, entry.key]),
          menu: items,
        },
      ]}
      right={<HeaderActionMenuButton symbol="ellipsis" label={menuLabel} items={items} />}
    />
  );
}
