import Check from 'lucide-react-native/icons/check';
import Plus from 'lucide-react-native/icons/plus';
import { Scanner } from '@solar-icons/react-native/category/security/Linear/Scanner';
import { type ComponentType, type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { ChatContactPrompt } from '@/components/chat/ChatContactPrompt';
import { MessageAppearancePreview } from '@/components/chat/MessageAppearancePreview';
import { ActionRow } from '@/components/common/ActionRow';
import { AppButton } from '@/components/common/AppButton';
import { AppCard } from '@/components/common/AppCard';
import { AppInput } from '@/components/common/AppInput';
import { AppProgressBar } from '@/components/common/AppProgressBar';
import { AppText } from '@/components/common/AppText';
import { Avatar } from '@/components/common/Avatar';
import { BottomSheet } from '@/components/common/BottomSheet';
import { ColorPickerSheet } from '@/components/common/ColorPickerSheet';
import { CountBadge } from '@/components/common/CountBadge';
import { DirectionalChevron } from '@/components/common/DirectionalChevron';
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
import { NotificationDot } from '@/components/common/NotificationDot';
import { OptionGroup } from '@/components/common/OptionGroup';
import { QrCode } from '@/components/common/QrCode';
import { RoundOverlayAction } from '@/components/common/RoundOverlayAction';
import { SectionLabel } from '@/components/common/SectionLabel';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { SelectionDot } from '@/components/common/SelectionDot';
import { SelfBadge } from '@/components/common/SelfBadge';
import { SortableUrlList } from '@/components/common/SortableUrlList';
import { TimeOfDayPicker } from '@/components/common/TimeOfDayPicker';
import { Toggle } from '@/components/common/Toggle';
import { HeaderSearchButton } from '@/components/search/HeaderSearchButton';
import { SearchBar } from '@/components/search/SearchBar';
import { platform } from '@/platform';
import { showToast } from '@/stores/toast.store';
import { iconSize, radius, spacing, uiDensity, useThemeColors } from '@/theme';
import { resolveAccentPair } from '@/theme/accents';
import { useEffectiveColorScheme } from '@/theme/effective-color-scheme';

export type GalleryExample = {
  title: string;
  names: readonly string[];
  Example: ComponentType;
};

const demoKey = 'a'.repeat(64);
const members = ['Avery', 'Maya', 'Jamie'].map((name, index) => ({
  name,
  pubkey: String(index + 1).repeat(64),
}));

function Row({ children }: { children: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm }}>
      {children}
    </View>
  );
}

function ButtonExamples() {
  const { t } = useTranslation();
  const c = useThemeColors();
  const showFeedback = () => showToast(t('design_gallery.local_feedback'));
  return (
    <>
      <Row>
        {(['primary', 'floating', 'ghost', 'text', 'accentText', 'danger'] as const).map(
          (variant) => (
            <AppButton
              key={variant}
              label={variant}
              variant={variant}
              tintedGlass={variant === 'primary' || variant === 'danger'}
              fullWidth={false}
              onPress={showFeedback}
            />
          ),
        )}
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
      <Row>
        <IconButton
          variant="accent"
          tintedGlass
          icon={<Plus size={iconSize.row} color={c.accentForeground} />}
          accessibilityLabel={t('design_gallery.button_examples')}
          onPress={showFeedback}
        />
        <FloatingIconButton
          size={uiDensity.headerActionSize}
          icon={<Check size={iconSize.row} color={c.text} />}
          accessibilityLabel={t('common.ok')}
          onPress={showFeedback}
        />
      </Row>
      <ActionRow
        layout="horizontal"
        dismiss={{ label: t('common.cancel'), onPress: showFeedback }}
        confirm={{ label: t('common.save'), onPress: showFeedback }}
      />
    </>
  );
}

function FieldExamples() {
  const { t } = useTranslation();
  const [value, setValue] = useState('');
  return (
    <>
      <AppInput
        label={t('design_gallery.fields')}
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
      <SearchBar value={value} onChangeText={setValue} />
    </>
  );
}

function SelectionExamples() {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(true);
  const [mode, setMode] = useState<'light' | 'dark'>('light');
  const options = [
    { value: 'light', label: t('appearance.light') },
    { value: 'dark', label: t('appearance.dark') },
  ] as const;
  return (
    <>
      <SegmentedControl compact value={mode} options={[...options]} onChange={setMode} />
      <SegmentedControl value={mode} options={[...options]} onChange={setMode} />
      <OptionGroup
        label={t('settings.appearance')}
        value={mode}
        onChange={setMode}
        options={[...options]}
      />
      <Row>
        <Toggle
          value={visible}
          onValueChange={setVisible}
          accessibilityLabel={t('design_gallery.toggle')}
        />
        <Toggle
          value={!visible}
          disabled
          onValueChange={setVisible}
          accessibilityLabel={t('design_gallery.disabled')}
        />
        <SelectionDot selected={visible} />
        <SelectionDot selected={!visible} />
      </Row>
    </>
  );
}

function ToolbarExamples() {
  const { t } = useTranslation();
  const c = useThemeColors();
  const [active, setActive] = useState(false);
  const toggle = () => setActive((previous) => !previous);
  return (
    <>
      <Row>
        <HeaderBackButton onBack={toggle} unreadCount={active ? 0 : 18} />
        <HeaderActionGroup>
          <HeaderSearchButton variant="plain" onPress={toggle} />
          <FloatingIconButton
            variant="plain"
            size={uiDensity.headerActionSize}
            icon={<Scanner size={uiDensity.headerActionIconSize} color={c.text} />}
            accessibilityLabel={t('scan.title')}
            onPress={toggle}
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
    </>
  );
}

function ListExamples() {
  const { t } = useTranslation();
  const c = useThemeColors();
  const [active, setActive] = useState(false);
  const toggle = () => setActive((value) => !value);
  return (
    <>
      <ListGroup>
        <ListRow
          title={t('settings.appearance')}
          value={t('appearance.dark')}
          active={active}
          trailing={<DirectionalChevron size={iconSize.compact} color={c.textMuted} />}
          onPress={toggle}
        />
        <ListRow
          title={t('settings.notifications')}
          trailing={
            <Toggle
              value={active}
              onValueChange={setActive}
              accessibilityLabel={t('settings.notifications')}
            />
          }
        />
        <ListRow title={t('design_gallery.disabled')} disabled onPress={toggle} />
      </ListGroup>
      <SectionLabel>A</SectionLabel>
      <IdentityListItem
        title="Avery Chen"
        leading={<Avatar pubkey={demoKey} />}
        active={active}
        onPress={toggle}
      />
    </>
  );
}

function SurfaceExamples() {
  const { t } = useTranslation();
  return (
    <Row>
      {(['plain', 'muted'] as const).map((variant) => (
        <AppCard key={variant} variant={variant} style={{ flexGrow: 1, padding: spacing.lg }}>
          <AppText variant="body">{variant}</AppText>
          <AppText variant="caption" tone="muted">
            {t(
              variant === 'plain' ? 'design_gallery.surface_plain' : 'design_gallery.surface_muted',
            )}
          </AppText>
        </AppCard>
      ))}
    </Row>
  );
}

function IdentityExamples() {
  const c = useThemeColors();
  return (
    <>
      <Row>
        <Avatar pubkey={demoKey} size={uiDensity.headerActionSize} />
        <GroupAvatar members={members} size={uiDensity.headerActionSize} />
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
      <Row>
        <AppButton
          label={t('design_gallery.sheet')}
          variant="floating"
          fullWidth={false}
          onPress={() => setOverlay('sheet')}
        />
        <AppButton
          label={title}
          variant="floating"
          fullWidth={false}
          onPress={() => setOverlay('dialog')}
        />
        <AppButton
          label={t('date_time.title')}
          variant="floating"
          fullWidth={false}
          onPress={() => setOverlay('time')}
        />
        <AppButton
          label={t('design_gallery.color_picker')}
          variant="floating"
          fullWidth={false}
          onPress={() => {
            setColorMounted(true);
            setColorOpen(true);
          }}
        />
        <AppButton
          label={t('design_gallery.confirmation')}
          variant="floating"
          fullWidth={false}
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
      </Row>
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
        style={{ padding: spacing.sm, backgroundColor: c.overlayStrong, borderRadius: radius.lg }}
      >
        <RoundOverlayAction
          label={t('common.close')}
          icon={<Check size={iconSize.row} color={c.onOverlay} />}
          onPress={() => showToast(t('design_gallery.local_feedback'))}
        />
      </View>
    </Row>
  );
}

export const componentExamples: readonly GalleryExample[] = [
  {
    title: 'design_gallery.button_examples',
    names: ['AppButton', 'IconButton', 'FloatingIconButton', 'ActionRow'],
    Example: ButtonExamples,
  },
  {
    title: 'design_gallery.toolbar',
    names: [
      'HeaderBackButton',
      'HeaderSearchButton',
      'HeaderActionGroup',
      'HeaderActionMenuButton',
      'FloatingMaterial',
    ],
    Example: ToolbarExamples,
  },
  {
    title: 'design_gallery.fields',
    names: ['AppInput', 'InputClearButton', 'SearchBar'],
    Example: FieldExamples,
  },
  {
    title: 'design_gallery.selection',
    names: ['SegmentedControl', 'OptionGroup', 'Toggle', 'SelectionDot'],
    Example: SelectionExamples,
  },
  {
    title: 'design_gallery.list',
    names: ['ListGroup', 'ListRow', 'SectionLabel', 'IdentityListItem', 'DirectionalChevron'],
    Example: ListExamples,
  },
  { title: 'design_gallery.surfaces', names: ['AppCard'], Example: SurfaceExamples },
  {
    title: 'design_gallery.identity',
    names: [
      'Avatar',
      'GroupAvatar',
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
    Example: OverlayExamples,
  },
  {
    title: 'design_gallery.chat',
    names: ['MessageAppearancePreview', 'ChatContactPrompt'],
    Example: ChatExamples,
  },
  { title: 'design_gallery.sortable', names: ['SortableUrlList'], Example: SortableExamples },
  {
    title: 'design_gallery.media',
    names: ['QrCode', 'RoundOverlayAction'],
    Example: MediaExamples,
  },
];
