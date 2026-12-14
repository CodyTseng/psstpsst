import Check from 'lucide-react-native/icons/check';
import Plus from 'lucide-react-native/icons/plus';
import { Scanner } from '@solar-icons/react-native/category/security/Linear/Scanner';
import { type ComponentType, type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';

import {
  ATTACHMENT_SIDE_ACTION_SIZE,
  ATTACHMENT_FAILURE_TARGET_SIZE,
  ATTACHMENT_SIDE_ACTION_HIT_SLOP,
} from '@/components/chat/attachment-layout';
import { ChatContactPrompt } from '@/components/chat/ChatContactPrompt';
import { MessageAppearancePreview } from '@/components/chat/MessageAppearancePreview';
import { ActionRow } from '@/components/common/ActionRow';
import { AppBrandMark } from '@/components/common/AppBrandMark';
import { AppButton } from '@/components/common/AppButton';
import { AppCard } from '@/components/common/AppCard';
import { AppInput } from '@/components/common/AppInput';
import { AppProgressBar } from '@/components/common/AppProgressBar';
import { AppText } from '@/components/common/AppText';
import { Avatar } from '@/components/common/Avatar';
import { BottomSheet } from '@/components/common/BottomSheet';
import { CloseIcon } from '@/components/common/CloseIcon';
import { ColorPickerSheet } from '@/components/common/ColorPickerSheet';
import { CountBadge } from '@/components/common/CountBadge';
import { DirectionalChevron } from '@/components/common/DirectionalChevron';
import { ExclamationIcon } from '@/components/common/ExclamationIcon';
import { FloatingIconButton } from '@/components/common/FloatingIconButton';
import { GroupAvatar } from '@/components/common/GroupAvatar';
import { HeaderActionGroup } from '@/components/common/HeaderActionGroup';
import { HeaderActionMenuButton } from '@/components/common/HeaderActionMenuButton';
import { HeaderBackButton } from '@/components/common/HeaderBackButton';
import { IconButton } from '@/components/common/IconButton';
import { IdentityListItem } from '@/components/common/IdentityListItem';
import { InputClearButton } from '@/components/common/InputClearButton';
import { InputDialog } from '@/components/common/InputDialog';
import { ListGroup } from '@/components/common/ListGroup';
import { ListRow } from '@/components/common/ListRow';
import { MiddleEllipsizedText } from '@/components/common/MiddleEllipsizedText';
import { NearbyBadge } from '@/components/common/NearbyBadge';
import { NoteToSelfAvatar } from '@/components/common/NoteToSelfAvatar';
import { NotificationDot } from '@/components/common/NotificationDot';
import { OptionGroup } from '@/components/common/OptionGroup';
import { OrDivider } from '@/components/common/OrDivider';
import { QrCode } from '@/components/common/QrCode';
import { RoundOverlayAction } from '@/components/common/RoundOverlayAction';
import { SectionLabel } from '@/components/common/SectionLabel';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { SelfBadge } from '@/components/common/SelfBadge';
import { SortableUrlList } from '@/components/common/SortableUrlList';
import { formatMinutes, TimeOfDayPicker } from '@/components/common/TimeOfDayPicker';
import { Toggle } from '@/components/common/Toggle';
import { HeaderSearchButton } from '@/components/search/HeaderSearchButton';
import { SearchBar } from '@/components/search/SearchBar';
import { platform } from '@/platform';
import { useDateTimePreferences } from '@/stores/date-time.store';
import { showToast } from '@/stores/toast.store';
import { iconSize, iconStrokeWidth, radius, spacing, uiDensity, useThemeColors } from '@/theme';
import { resolveAccentPair } from '@/theme/accents';
import { useEffectiveColorScheme } from '@/theme/effective-color-scheme';

export type GalleryExample = {
  title: string;
  names: readonly string[];
  keywords?: readonly string[];
  labelKeys?: readonly string[];
  Example: ComponentType;
};

const demoKey = '18bcef730dae4926'.repeat(4);
const members = ['Avery', 'Maya', 'Jamie'].map((name, index) => ({
  name,
  pubkey: demoKey.slice(index * 4) + demoKey.slice(0, index * 4),
}));

function Row({ children }: { children: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm }}>
      {children}
    </View>
  );
}

const buttonVariants = [
  'primary',
  'secondary',
  'floating',
  'danger',
  'ghost',
  'text',
  'accentText',
] as const;

function ButtonExamples() {
  const { t } = useTranslation();
  const showFeedback = () => showToast(t('design_gallery.local_feedback'));
  return (
    <>
      <Row>
        {buttonVariants.map((variant) => (
          <AppButton
            key={variant}
            label={variant}
            variant={variant}
            tintedGlass={variant === 'primary' || variant === 'danger'}
            fullWidth={false}
            onPress={showFeedback}
          />
        ))}
      </Row>
      <Row>
        <AppButton
          label={t('design_gallery.disabled')}
          variant="floating"
          disabled
          fullWidth={false}
        />
        <AppButton label={t('design_gallery.busy')} variant="floating" loading fullWidth={false} />
      </Row>
      <ActionRow
        layout="horizontal"
        dismiss={{ label: t('common.cancel'), onPress: showFeedback }}
        confirm={{ label: t('common.save'), onPress: showFeedback }}
      />
    </>
  );
}

function IconButtonExamples() {
  const { t } = useTranslation();
  const c = useThemeColors();
  const feedback = () => showToast(t('design_gallery.local_feedback'));
  return (
    <Row>
      <FloatingIconButton
        size={uiDensity.headerActionSize}
        icon={<Check size={iconSize.row} strokeWidth={iconStrokeWidth.default} color={c.text} />}
        accessibilityLabel={t('common.ok')}
        onPress={feedback}
      />
      <IconButton
        variant="secondary"
        shape="square"
        size={uiDensity.profileActionSize}
        icon={<Scanner size={iconSize.row} color={c.text} />}
        accessibilityLabel={t('scan.title')}
        onPress={feedback}
      />
      <IconButton
        variant="accent"
        tintedGlass
        icon={(color) => (
          <Plus size={iconSize.row} strokeWidth={iconStrokeWidth.default} color={color} />
        )}
        accessibilityLabel={t('design_gallery.icon_buttons')}
        onPress={feedback}
      />
      {(['warningSoft', 'dangerSoft'] as const).map((variant) => (
        <View
          key={variant}
          style={{
            width: ATTACHMENT_FAILURE_TARGET_SIZE,
            height: ATTACHMENT_FAILURE_TARGET_SIZE,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <IconButton
            variant={variant}
            size={ATTACHMENT_SIDE_ACTION_SIZE}
            hitSlop={ATTACHMENT_SIDE_ACTION_HIT_SLOP}
            icon={(color) =>
              variant === 'warningSoft' ? (
                <ExclamationIcon size={spacing.lg} color={color} />
              ) : (
                <CloseIcon size={spacing.md} color={color} />
              )
            }
            accessibilityLabel={t(
              variant === 'warningSoft' ? 'attach.upload_failure_title' : 'attach.discard_upload',
            )}
            onPress={feedback}
          />
        </View>
      ))}
    </Row>
  );
}

function FieldExamples() {
  const { t } = useTranslation();
  const [value, setValue] = useState('Avery Chen');
  return (
    <>
      <AppInput
        label={t('profile.petname_placeholder')}
        placeholder={t('design_gallery.enter_text')}
        value={value}
        onChangeText={setValue}
        inputTrailingAccessory={value ? <InputClearButton onPress={() => setValue('')} /> : null}
      />
      <AppInput
        placeholder={t('design_gallery.enter_text')}
        error={t('design_gallery.invalid_value')}
      />
      <AppInput
        accessibilityLabel={t('design_gallery.disabled')}
        value={t('design_gallery.disabled')}
        editable={false}
      />
      <AppInput
        accessibilityLabel={t('design_gallery.multiline')}
        placeholder={t('design_gallery.multiline')}
        multiline
      />
    </>
  );
}

function SelectionExamples() {
  const { t } = useTranslation();
  const [compact, setCompact] = useState(false);
  const [section, setSection] = useState<'my-apps' | 'discover'>('my-apps');
  const [format, setFormat] = useState<'12h' | '24h'>('24h');
  return (
    <>
      <SegmentedControl
        compact={compact}
        value={section}
        options={[
          { value: 'my-apps', label: t('applications.my_apps') },
          { value: 'discover', label: t('applications.discover') },
        ]}
        onChange={setSection}
      />
      <Row>
        <Toggle
          value={compact}
          onValueChange={setCompact}
          accessibilityLabel={t('design_gallery.compact')}
        />
        <AppText variant="caption" tone="muted">
          {t('design_gallery.compact')}
        </AppText>
      </Row>
      <OptionGroup
        label={t('date_time.time_format')}
        value={format}
        onChange={setFormat}
        options={[
          { value: '12h', label: t('date_time.12h'), detail: '1:05 PM' },
          { value: '24h', label: t('date_time.24h'), detail: '13:05' },
        ]}
      />
    </>
  );
}

function ToolbarExamples() {
  const { t } = useTranslation();
  const c = useThemeColors();
  const [active, setActive] = useState(false);
  const toggle = () => setActive((previous) => !previous);
  const [search, setSearch] = useState<string | null>(null);
  return (
    <>
      <Row>
        <HeaderBackButton onBack={toggle} unreadCount={active ? 0 : 18} />
        <HeaderActionGroup>
          <HeaderSearchButton
            variant="plain"
            onPress={() => setSearch(search === null ? '' : null)}
          />
          <FloatingIconButton
            variant="plain"
            size={uiDensity.headerActionSize}
            icon={<Scanner size={uiDensity.headerActionIconSize} color={c.text} />}
            accessibilityLabel={t('scan.title')}
            onPress={() => showToast(t('design_gallery.local_feedback'))}
          />
        </HeaderActionGroup>
        <HeaderActionMenuButton
          symbol="ellipsis"
          label={t('applications.more')}
          items={[
            {
              key: 'toggle',
              title: t('design_gallery.toggle'),
              systemImage: 'checkmark',
              icon: <Check size={iconSize.row} color={c.text} />,
              onPress: toggle,
            },
          ]}
        />
      </Row>
      {search !== null ? <SearchBar value={search} onChangeText={setSearch} /> : null}
    </>
  );
}

function ListExamples() {
  const { t } = useTranslation();
  const c = useThemeColors();
  const [active, setActive] = useState(false);
  const toggle = () => setActive((value) => !value);
  const [selected, setSelected] = useState(true);
  const selectProgress = useSharedValue(1);
  return (
    <>
      <ListGroup separatorInset={uiDensity.listRowHorizontalPadding}>
        <ListRow
          title={t('settings.appearance')}
          value={t('appearance.dark')}
          active={active}
          trailing={<DirectionalChevron size={iconSize.compact} color={c.textMuted} />}
          onPress={toggle}
        />
        <ListRow
          title={t('settings.notifications')}
          value={t('design_gallery.disabled')}
          disabled
          trailing={<Toggle value={false} disabled />}
        />
      </ListGroup>
      <SectionLabel>A</SectionLabel>
      <IdentityListItem
        title="Avery Chen"
        leading={<Avatar pubkey={demoKey} size={uiDensity.contactAvatarSize} />}
        selected={selected}
        selectProgress={selectProgress}
        onPress={() => setSelected(!selected)}
      />
    </>
  );
}

function SurfaceExamples() {
  const { t } = useTranslation();
  return (
    <>
      <Row>
        {(['plain', 'muted'] as const).map((variant) => (
          <AppCard
            key={variant}
            variant={variant}
            style={{ flexGrow: 1, flexBasis: uiDensity.headerActionSize * 3 }}
          >
            <AppText variant="body">{variant}</AppText>
            <AppText variant="caption" tone="muted">
              {t(
                variant === 'plain'
                  ? 'design_gallery.surface_plain'
                  : 'design_gallery.surface_muted',
              )}
            </AppText>
          </AppCard>
        ))}
      </Row>
      <OrDivider label={t('common.or')} />
    </>
  );
}

function IdentityExamples() {
  const c = useThemeColors();
  return (
    <>
      <Row>
        <Avatar pubkey={demoKey} size={uiDensity.headerActionSize} />
        <GroupAvatar members={members} size={uiDensity.headerActionSize} />
        <NoteToSelfAvatar size={uiDensity.headerActionSize} />
        <AppBrandMark size={uiDensity.headerActionSize} />
      </Row>
      <Row>
        <SelfBadge />
        <CountBadge count={1} />
        <CountBadge count={102} tone="neutral" size="sm" />
        <NotificationDot />
      </Row>
      <MiddleEllipsizedText
        color={c.textMuted}
        variant="caption"
        value={'0123456789abcdef'.repeat(4)}
      />
    </>
  );
}

function StatusExamples() {
  const { t } = useTranslation();
  return (
    <>
      <Row>
        <NearbyBadge status="connected" />
        <NearbyBadge status="connecting" />
        <NearbyBadge status="disconnected" />
      </Row>
      <AppProgressBar value={0.62} label={t('design_gallery.progress')} />
      <AppButton
        label={t('design_gallery.toast')}
        variant="floating"
        fullWidth={false}
        onPress={() => showToast(t('design_gallery.local_feedback'))}
      />
    </>
  );
}

function OverlayExamples() {
  const { t } = useTranslation();
  const mode = useEffectiveColorScheme();
  const preferences = useDateTimePreferences();
  const [overlay, setOverlay] = useState<'sheet' | 'dialog' | 'time' | null>(null);
  const [text, setText] = useState('');
  const [minutes, setMinutes] = useState(540);
  const [colors, setColors] = useState(() => resolveAccentPair('blue'));
  const [colorOpen, setColorOpen] = useState(false);
  const [colorMounted, setColorMounted] = useState(false);
  const close = () => setOverlay(null);
  const title = t('design_gallery.dialog');
  const field = (inSheet: boolean) => (
    <AppInput
      label={t('design_gallery.fields')}
      value={text}
      onChangeText={setText}
      onSubmitEditing={close}
      placeholder={t('design_gallery.enter_text')}
      accessibilityLabel={t(inSheet ? 'design_gallery.sheet' : 'design_gallery.dialog')}
    />
  );
  return (
    <>
      <ListGroup separatorInset={uiDensity.listRowHorizontalPadding}>
        <ListRow title={t('design_gallery.sheet')} onPress={() => setOverlay('sheet')} />
        <ListRow title={title} onPress={() => setOverlay('dialog')} />
        <ListRow
          title={t('date_time.title')}
          value={formatMinutes(minutes, preferences)}
          onPress={() => setOverlay('time')}
        />
        <ListRow
          title={t('design_gallery.color_picker')}
          value={colors[mode].color}
          valueLeading={
            <View
              style={{
                width: iconSize.compact,
                height: iconSize.compact,
                borderRadius: radius.full,
                backgroundColor: colors[mode].color,
              }}
            />
          }
          onPress={() => {
            setColorMounted(true);
            setColorOpen(true);
          }}
        />
        <ListRow
          title={t('design_gallery.confirmation')}
          onPress={() => {
            void platform.confirmationDialog.confirm({
              title: t('design_gallery.confirmation'),
              message: t('design_gallery.local_feedback'),
              cancelLabel: t('common.cancel'),
              confirmLabel: t('common.delete'),
              destructive: true,
            });
          }}
        />
      </ListGroup>
      <BottomSheet
        visible={overlay === 'sheet'}
        title={t('design_gallery.sheet')}
        onClose={close}
        fixedFooter={
          <ActionRow layout="horizontal" confirm={{ label: t('common.done'), onPress: close }} />
        }
      >
        {field(true)}
      </BottomSheet>
      <InputDialog
        visible={overlay === 'dialog'}
        title={title}
        actionLayout="horizontal"
        confirmLabel={t('common.done')}
        cancelLabel={t('common.cancel')}
        onConfirm={close}
        onClose={close}
      >
        {field(false)}
      </InputDialog>
      <TimeOfDayPicker
        visible={overlay === 'time'}
        initialMinutes={minutes}
        title={t('date_time.title')}
        onClose={close}
        onConfirm={(value) => {
          setMinutes(value);
          close();
        }}
      />
      {colorMounted ? (
        <ColorPickerSheet
          visible={colorOpen}
          initialColors={colors}
          initialMode={mode}
          onApply={(value) => {
            setColors(resolveAccentPair(value));
            setColorOpen(false);
          }}
          onClose={() => setColorOpen(false)}
          onClosed={() => setColorMounted(false)}
        />
      ) : null}
    </>
  );
}

function ChatExamples() {
  const { t } = useTranslation();
  const c = useThemeColors();
  const feedback = () => showToast(t('design_gallery.local_feedback'));
  return (
    <>
      <MessageAppearancePreview colors={c} backgroundStyle={{ backgroundColor: c.accent }} />
      <ChatContactPrompt onAdd={feedback} onBlock={feedback} />
    </>
  );
}

const demoUrls = ['wss://relay.example', 'wss://relay.example.net'];

function SortableExamples() {
  const { t } = useTranslation();
  const [urls, setUrls] = useState(demoUrls);
  return (
    <>
      <SortableUrlList
        value={urls}
        onChange={setUrls}
        onRemove={(url) => setUrls(urls.filter((item) => item !== url))}
        removeAccessibilityLabel={t('common.remove')}
      />
      <AppButton
        label={t('common.reset')}
        variant="text"
        fullWidth={false}
        onPress={() => setUrls(demoUrls)}
      />
    </>
  );
}

function MediaExamples() {
  const { t } = useTranslation();
  const c = useThemeColors();
  return (
    <Row>
      <View
        style={{
          padding: spacing.sm,
          backgroundColor: c.accentForeground,
          borderRadius: radius.md,
        }}
      >
        <QrCode data="PsstPsst Design Gallery" size={96} />
      </View>
      <View
        style={{
          padding: spacing.sm,
          backgroundColor: c.overlayStrong,
          borderRadius: radius.lg,
          gap: spacing.sm,
          alignItems: 'center',
        }}
      >
        <AppButton
          variant="overlay"
          label={t('media.speed_value', { speed: 1 })}
          accessibilityLabel={t('media.playback_speed', { speed: 1 })}
          labelVariant="caption"
          size="sm"
          compact
          minimumSize={uiDensity.headerActionSize}
          fullWidth={false}
          onPress={() => showToast(t('design_gallery.local_feedback'))}
        />
        <RoundOverlayAction
          label={t('common.close')}
          icon={<CloseIcon size={iconSize.row} color={c.onOverlay} />}
          onPress={() => showToast(t('design_gallery.local_feedback'))}
        />
      </View>
    </Row>
  );
}

export const componentExamples: readonly GalleryExample[] = [
  {
    title: 'design_gallery.button_examples',
    names: ['AppButton', 'ActionRow'],
    keywords: buttonVariants,
    labelKeys: ['design_gallery.disabled', 'design_gallery.busy'],
    Example: ButtonExamples,
  },
  {
    title: 'design_gallery.icon_buttons',
    names: ['IconButton', 'FloatingIconButton', 'ExclamationIcon', 'CloseIcon'],
    keywords: ['accent', 'secondary', 'warningSoft', 'dangerSoft'],
    Example: IconButtonExamples,
  },
  {
    title: 'design_gallery.toolbar',
    names: [
      'HeaderBackButton',
      'HeaderSearchButton',
      'SearchBar',
      'HeaderActionGroup',
      'HeaderActionMenuButton',
      'FloatingMaterial',
    ],
    Example: ToolbarExamples,
  },
  {
    title: 'design_gallery.fields',
    names: ['AppInput', 'InputClearButton'],
    labelKeys: [
      'design_gallery.disabled',
      'design_gallery.multiline',
      'design_gallery.invalid_value',
    ],
    Example: FieldExamples,
  },
  {
    title: 'design_gallery.selection',
    names: ['SegmentedControl', 'Toggle', 'OptionGroup', 'RadioIndicator'],
    keywords: ['compact', 'tabs', 'SelectionDot'],
    labelKeys: ['design_gallery.compact', 'date_time.time_format'],
    Example: SelectionExamples,
  },
  {
    title: 'design_gallery.list',
    names: [
      'ListGroup',
      'ListRow',
      'SectionLabel',
      'IdentityListItem',
      'SelectionDot',
      'DirectionalChevron',
    ],
    keywords: ['Toggle', 'RadioIndicator'],
    labelKeys: ['design_gallery.disabled'],
    Example: ListExamples,
  },
  { title: 'design_gallery.sortable', names: ['SortableUrlList'], Example: SortableExamples },
  {
    title: 'design_gallery.surfaces',
    names: ['AppCard', 'OrDivider'],
    keywords: ['plain', 'muted'],
    Example: SurfaceExamples,
  },
  {
    title: 'design_gallery.identity',
    names: [
      'Avatar',
      'GroupAvatar',
      'NoteToSelfAvatar',
      'AppBrandMark',
      'SelfBadge',
      'CountBadge',
      'NotificationDot',
      'MiddleEllipsizedText',
    ],
    Example: IdentityExamples,
  },
  {
    title: 'design_gallery.status',
    names: ['AppProgressBar', 'NearbyBadge', 'Toast'],
    labelKeys: ['design_gallery.toast'],
    Example: StatusExamples,
  },
  {
    title: 'design_gallery.overlays',
    names: [
      'BottomSheet',
      'SheetHeader',
      'InputDialog',
      'ConfirmationDialog',
      'TimeOfDayPicker',
      'ColorPickerSheet',
    ],
    labelKeys: [
      'design_gallery.sheet',
      'design_gallery.dialog',
      'design_gallery.confirmation',
      'design_gallery.color_picker',
      'date_time.title',
    ],
    Example: OverlayExamples,
  },
  {
    title: 'design_gallery.chat',
    names: ['MessageAppearancePreview', 'ChatContactPrompt'],
    Example: ChatExamples,
  },
  {
    title: 'design_gallery.media',
    names: ['QrCode', 'RoundOverlayAction'],
    keywords: ['overlay'],
    Example: MediaExamples,
  },
];
