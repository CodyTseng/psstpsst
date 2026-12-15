import { useWindowLayout } from '@/hooks/use-window-layout';
import { router, useCanGoBack } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View } from 'react-native';

import { InteractivePressable as Pressable } from '@/components/common/InteractivePressable';

import { AppBrandMark } from '@/components/common/AppBrandMark';
import { AppButton } from '@/components/common/AppButton';
import { AppContentColumn } from '@/components/common/AppContentColumn';
import { AppScreen, AppScreenHorizontalSafeArea } from '@/components/common/AppScreen';
import { AppText } from '@/components/common/AppText';
import { Avatar } from '@/components/common/Avatar';
import { useImmersiveDesktopTitlebar } from '@/components/common/DesktopWindowFrame';
import { EdgeFade } from '@/components/common/EdgeFade';
import { HeaderBackButton } from '@/components/common/HeaderBackButton';
import { InteractionOverlay } from '@/components/common/InteractionOverlay';
import { LegalLinks } from '@/components/common/LegalLinks';
import { OrDivider } from '@/components/common/OrDivider';
import { ScreenHeader, useScreenHeaderClearance } from '@/components/common/ScreenHeader';
import { SectionLabel } from '@/components/common/SectionLabel';
import { OnboardingArtwork } from '@/components/onboarding/OnboardingArtwork';
import { useAccountList } from '@/hooks/use-account-list';
import { useProfilesMap } from '@/hooks/use-profile';
import { backSafely } from '@/lib/navigation';
import { resolveName } from '@/lib/nostr/display-name';
import { abbreviateNpub } from '@/lib/nostr/format';
import { pubkeyToNpub } from '@/lib/nostr/keys';
import { IS_ELECTRON } from '@/lib/platform';
import { useActiveAccount } from '@/stores/active-account.store';
import { desktopChrome, shadow, spacing, uiDensity, useThemeColors } from '@/theme';

const WELCOME_BRAND_MARK_SIZE = 48;
const WELCOME_ARTWORK_BRAND_MARK_SIZE = 64;

function WelcomeBackButton() {
  return (
    <View
      ref={(node) => {
        // Exclude only this button from the artwork's native window drag region.
        if (IS_ELECTRON) {
          (node as unknown as HTMLElement | null)?.style.setProperty(
            '-webkit-app-region',
            'no-drag',
          );
        }
      }}
    >
      <HeaderBackButton onBack={backSafely} />
    </View>
  );
}

function WelcomeActions() {
  const { t } = useTranslation();
  return (
    <>
      <AppButton
        label={t('welcome.login_nsec')}
        variant="primary"
        tintedGlass
        onPress={() => router.push('/login-nsec')}
      />
      <AppButton
        label={t('welcome.create_new')}
        variant="floating"
        size="md"
        fullWidth
        onPress={() => router.push('/generate')}
      />
      <AppButton
        label={t('welcome.login_remote')}
        variant="floating"
        size="md"
        fullWidth
        onPress={() => router.push('/login-bunker')}
      />
      <LegalLinks />
    </>
  );
}

export default function Welcome() {
  const { t } = useTranslation();
  const c = useThemeColors();
  const accounts = useAccountList();
  const activePubkey = useActiveAccount((s) => s.activePubkey);
  const setActive = useActiveAccount((s) => s.setActive);
  const profiles = useProfilesMap(accounts.map((a) => a.pubkey));
  // Reached as the first-run screen (nothing to go back to) *or* pushed from the
  // account switcher to add another account — only then is there a back target,
  // so only then do we show a way to cancel out.
  const canCancel = useCanGoBack();
  // When signed out (after a log out) with accounts still on the device, offer to
  // re-enter one directly — not just the sign-in options. Hidden while logged in
  // (the add-account push), where the intent is specifically a *new* account.
  const showAccounts = !activePubkey && accounts.length > 0;
  const titleClearance = useScreenHeaderClearance();
  const { wide, underRail } = useWindowLayout();
  const desktopBack = IS_ELECTRON && !wide;
  const immersiveTitlebar = wide || !showAccounts;
  const titlebarClearance = immersiveTitlebar && IS_ELECTRON ? desktopChrome.titlebarHeight : 0;
  useImmersiveDesktopTitlebar(!wide && !showAccounts);

  function enterAccount(pubkey: string) {
    void setActive(pubkey);
    router.replace('/');
  }

  function renderAccountRows() {
    return accounts.map((account) => {
      const profile = profiles[account.pubkey];
      const name = resolveName(profile) ?? t('profile.unnamed');
      const npub = abbreviateNpub(pubkeyToNpub(account.pubkey));
      return (
        <Pressable
          key={account.pubkey}
          pressFeedback="delayed"
          fallbackHoverOpacity={false}
          onPress={() => enterAccount(account.pubkey)}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: uiDensity.listRowIconGap,
            minHeight: uiDensity.listRowTwoLineHeight,
            paddingVertical:
              (uiDensity.listRowTwoLineHeight - uiDensity.conversationAvatarSize) / 2,
            paddingHorizontal: uiDensity.listRowHorizontalPadding,
            borderRadius: 14,
            backgroundColor: c.surfaceElevated,
            marginBottom: 8,
          }}
        >
          {({ pressed }) => (
            <>
              {pressed ? <InteractionOverlay borderRadius={14} /> : null}
              <Avatar
                pubkey={account.pubkey}
                picture={profile?.picture}
                name={name}
                size={uiDensity.conversationAvatarSize}
              />
              <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="body" weight="semibold" numberOfLines={1}>
                  {name}
                </AppText>
                <AppText variant="caption" tone="muted" numberOfLines={1}>
                  {npub}
                </AppText>
              </View>
            </>
          )}
        </Pressable>
      );
    });
  }

  if (showAccounts) {
    const gutter = wide ? spacing['2xl'] : spacing.lg;
    return (
      <AppScreen
        edges={['bottom']}
        floatingHeader={
          <ScreenHeader
            back={wide && canCancel}
            title={t('welcome.choose_title')}
            topOffset={titlebarClearance}
          />
        }
      >
        <AppContentColumn style={wide ? { justifyContent: 'center' } : undefined}>
          <View style={wide ? { flexShrink: 1, minHeight: 0 } : { flex: 1 }}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{
                paddingHorizontal: gutter,
                paddingTop: titleClearance + titlebarClearance + spacing.sm,
                paddingBottom: spacing.xl,
              }}
            >
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'center',
                  alignItems: 'center',
                  gap: spacing.sm,
                  paddingBottom: wide ? spacing['2xl'] : spacing.md,
                }}
              >
                <AppBrandMark size={wide ? WELCOME_BRAND_MARK_SIZE : undefined} />
                {wide ? (
                  <AppText variant="title" weight="semibold">
                    {t('welcome.title')}
                  </AppText>
                ) : null}
              </View>
              <SectionLabel>{t('account.switch_title')}</SectionLabel>
              {renderAccountRows()}
            </ScrollView>
            <EdgeFade edge="bottom" color={c.background} height={spacing.xl} />
          </View>

          <View
            style={{
              paddingHorizontal: gutter,
              paddingBottom: wide ? spacing['3xl'] : spacing.lg,
              paddingTop: wide ? spacing.sm : spacing.xs,
              gap: spacing.md,
            }}
          >
            <OrDivider label={t('common.or')} />
            <WelcomeActions />
          </View>
        </AppContentColumn>
      </AppScreen>
    );
  }

  // Lay out the illustration at window width. Only its foreground and the
  // buttons inherit the rail inset, including when pushed to add an account.
  const foregroundEdges = underRail ? (['left', 'right'] as const) : ([] as const);
  return (
    <AppScreenHorizontalSafeArea edges={underRail ? [] : ['left', 'right']}>
      <AppScreen edges={['bottom']}>
        <View style={{ flex: 1, flexDirection: wide ? 'row' : 'column' }}>
          {/* Artwork blends directly into the page canvas. */}
          {wide ? null : (
            <View style={{ flex: 1 }}>
              <OnboardingArtwork wide={false} fadeColor={c.background} />
              <SafeAreaView
                edges={foregroundEdges}
                style={[
                  StyleSheet.absoluteFill,
                  {
                    // Center the lockup at 38% of the artwork height.
                    bottom: '24%',
                    alignItems: 'center',
                    justifyContent: 'center',
                    paddingHorizontal: spacing.lg,
                  },
                  { pointerEvents: 'none' },
                ]}
              >
                {/* Account for the SVG's built-in whitespace below the visible mark. */}
                <View style={{ marginBottom: -spacing.xs }}>
                  <AppBrandMark size={WELCOME_ARTWORK_BRAND_MARK_SIZE} tone="artwork" />
                </View>
                <AppText
                  variant="title"
                  weight="semibold"
                  align="center"
                  style={[shadow.artworkText, { color: c.brandArtworkForeground }]}
                >
                  {t('welcome.title')}
                </AppText>
              </SafeAreaView>
            </View>
          )}

          <SafeAreaView
            edges={foregroundEdges}
            style={{
              flex: wide ? 1 : undefined,
              width: wide ? undefined : '100%',
              minWidth: 0,
              backgroundColor: c.background,
            }}
          >
            <AppContentColumn
              fill={wide}
              style={
                wide
                  ? {
                      justifyContent: 'center',
                      gap: spacing['3xl'],
                      paddingHorizontal: spacing['2xl'],
                      paddingVertical: spacing['3xl'],
                    }
                  : {
                      gap: spacing.lg,
                      paddingHorizontal: spacing.lg,
                      paddingTop: spacing.lg,
                      paddingBottom: spacing.lg,
                    }
              }
            >
              {wide ? (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: spacing.sm,
                  }}
                >
                  <AppBrandMark size={WELCOME_BRAND_MARK_SIZE} />
                  <AppText variant="title" weight="semibold">
                    {t('welcome.title')}
                  </AppText>
                </View>
              ) : null}

              {/* Actions */}
              <View style={{ gap: spacing.md }}>
                <WelcomeActions />
              </View>
            </AppContentColumn>
          </SafeAreaView>
        </View>
        {canCancel ? (
          <ScreenHeader
            overMedia
            back={!desktopBack}
            left={desktopBack ? <WelcomeBackButton /> : undefined}
            topOffset={IS_ELECTRON ? desktopChrome.titlebarHeight : 0}
          />
        ) : null}
      </AppScreen>
    </AppScreenHorizontalSafeArea>
  );
}
