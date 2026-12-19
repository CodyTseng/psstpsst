import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { ExploreApplicationSheet } from '../ExploreApplicationSheet';
import { ApplicationShortcutEditor } from '../ApplicationShortcutEditor';
import { AppInput } from '@/components/common/AppInput';
import { AppButton } from '@/components/common/AppButton';
import type { TextInput } from 'react-native';
import { platform } from '@/platform';
import { showToast } from '@/stores/toast.store';
import { BottomSheet } from '@/components/common/BottomSheet';
import type { ExploreEntry } from '@/services/explore/model';
import { exploreService } from '@/services/explore/service';
import { ApplicationOpenSetting } from '../ApplicationOpenSetting';
import { ApplicationPanel } from '../ApplicationPanel';

jest.mock('@/platform', () => ({
  platform: {
    napplet: { tasks: { shortcuts: { request: jest.fn() } } },
    urlOpener: { openExternalUrl: jest.fn(async () => true) },
  },
}));
jest.mock('@/hooks/use-open-publisher', () => ({ useOpenPublisher: () => jest.fn() }));
jest.mock('@/hooks/use-explore-share', () => ({ useExploreShare: () => jest.fn() }));
jest.mock('@/services/explore/service', () => ({
  exploreService: {
    isCurrentRun: jest.fn(() => true),
    signingSource: () => 'https://example.com',
    activate: jest.fn(async () => {}),
    reset: jest.fn(async () => {}),
  },
}));
jest.mock('@/stores/toast.store', () => ({ showToast: jest.fn() }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('@/components/common/BottomSheet', () => ({ BottomSheet: () => null }));
jest.mock('@/components/common/AppInput', () => ({ AppInput: () => null }));
jest.mock('@/components/common/AppButton', () => ({ AppButton: () => null }));
jest.mock('../ApplicationIcon', () => ({ ApplicationIcon: () => null }));
jest.mock('../NappletPanel', () => ({ NappletPanelActions: () => null }));
jest.mock('../SigningRequestDetails', () => ({ SigningAccountAvatar: () => null }));
jest.mock('../ApplicationPanel', () => ({ ApplicationPanel: () => null }));
jest.mock('../ApplicationOpenSetting', () => ({ ApplicationOpenSetting: () => null }));
jest.mock('../ApplicationSettings', () => ({ ApplicationSettings: () => null }));
jest.mock('../ApplicationAccessControls', () => ({ ApplicationAccessControls: () => null }));
jest.mock('@/theme', () => ({
  spacing: { lg: 16 },
  contentWidth: { focused: 600 },
}));

const website: ExploreEntry = {
  key: 'https://example.com/current?page=2',
  address: 'https://example.com/current?page=2',
  kind: 'website',
  title: 'Website',
  description: '',
  servers: [],
  required: [],
  desktopPosition: null,
  lastUsedAt: null,
};

it('shows the webpage preference after its information alongside the browser action', () => {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      <ExploreApplicationSheet
        entry={website}
        account="account"
        runId={1}
        page="about"
        onPageChange={jest.fn()}
      />,
    );
  });
  const sheet = renderer.root.findByType(BottomSheet);
  expect(sheet.props.children[0].type).toBe(ApplicationPanel);
  expect(sheet.props.children[0].props.application).toMatchObject({
    title: website.title,
    origin: 'https://example.com',
  });
  expect(sheet.props.children[1].type).toBe(ApplicationOpenSetting);
  expect(sheet.props.fixedFooter.props.onOpenExternal).toEqual(expect.any(Function));
  act(() => renderer.unmount());
});

it.each([true, false])('closes More before opening a window for a current run: %s', (current) => {
  let renderer!: ReactTestRenderer;
  const onPageChange = jest.fn(),
    onOpenWindow = jest.fn();
  jest.mocked(exploreService.isCurrentRun).mockReturnValueOnce(current);
  act(() => {
    renderer = create(
      <ExploreApplicationSheet
        entry={website}
        account="account"
        runId={1}
        page="about"
        onPageChange={onPageChange}
        onOpenWindow={onOpenWindow}
      />,
    );
  });
  const sheet = renderer.root.findByType(BottomSheet);
  act(() => {
    sheet.props.children[1].props.onOpenWindow();
  });
  expect(onPageChange).toHaveBeenCalledWith(null);
  expect(onOpenWindow).not.toHaveBeenCalled();
  act(() => {
    sheet.props.onClosed();
    sheet.props.onClosed();
  });
  expect(onOpenWindow).toHaveBeenCalledTimes(current ? 1 : 0);
  act(() => renderer.unmount());
});

it('keeps the opening switch out of permissions', async () => {
  let renderer!: ReactTestRenderer;
  jest.clearAllMocks();
  act(() => {
    renderer = create(
      <ExploreApplicationSheet
        entry={website}
        account="account"
        runId={0}
        page="settings"
        onPageChange={() => {}}
      />,
    );
  });
  const content = renderer.root.findByType(BottomSheet).props.children;
  expect(content[0].type).toBe(ApplicationPanel);
  expect(content[1]).toBeNull();
  const settings = content[0].props.settings;
  await act(async () => {
    await settings.props.onReset();
  });
  expect(exploreService.activate).not.toHaveBeenCalled();
  expect(exploreService.reset).toHaveBeenCalledWith(website, 'account');
  act(() => renderer.unmount());
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(platform.urlOpener.openExternalUrl).mockResolvedValue(true);
});

it('opens the current page in the default browser only after its sheet closes', async () => {
  let renderer!: ReactTestRenderer;
  const onPageChange = jest.fn();
  act(() => {
    renderer = create(
      <ExploreApplicationSheet
        entry={website}
        account="account"
        runId={1}
        page="about"
        onPageChange={onPageChange}
      />,
    );
  });
  const sheet = renderer.root.findByType(BottomSheet);
  act(() => {
    sheet.props.fixedFooter.props.onOpenExternal();
  });
  expect(onPageChange).toHaveBeenCalledWith(null);
  expect(platform.urlOpener.openExternalUrl).not.toHaveBeenCalled();
  await act(async () => {
    sheet.props.onClosed();
  });
  expect(platform.urlOpener.openExternalUrl).toHaveBeenCalledWith(website.address);
  act(() => renderer.unmount());
});

it.each(['napp', 'napplet', 'nsite'] as const)(
  'omits the browser action for %s without a public webpage URL',
  (kind) => {
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(
        <ExploreApplicationSheet
          entry={{ ...website, kind }}
          account="account"
          runId={1}
          page="about"
          onPageChange={jest.fn()}
        />,
      );
    });
    expect(
      renderer.root.findByType(BottomSheet).props.fixedFooter.props.onOpenExternal,
    ).toBeUndefined();
    act(() => renderer.unmount());
  },
);

it.each(['unavailable', 'failure'] as const)(
  'shows feedback when the default browser is %s',
  async (result) => {
    if (result === 'unavailable')
      jest.mocked(platform.urlOpener.openExternalUrl).mockResolvedValue(false);
    else
      jest.mocked(platform.urlOpener.openExternalUrl).mockRejectedValue(new Error('open-failed'));
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(
        <ExploreApplicationSheet
          entry={website}
          account="account"
          runId={1}
          page="about"
          onPageChange={jest.fn()}
        />,
      );
    });
    const sheet = renderer.root.findByType(BottomSheet);
    act(() => {
      sheet.props.fixedFooter.props.onOpenExternal();
    });
    await act(async () => {
      sheet.props.onClosed();
    });
    expect(showToast).toHaveBeenCalledWith('applications.request_failed', { variant: 'error' });
    act(() => renderer.unmount());
  },
);

it('follows late page titles only until the shortcut name is edited', () => {
  const editor = (title: string) => (
    <ApplicationShortcutEditor
      entry={{ ...website, title }}
      inputRef={{ current: null }}
      onClose={jest.fn()}
    />
  );
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(editor('example.com'));
  });
  const input = renderer.root.findByType(AppInput);
  act(() => renderer.update(editor('x'.repeat(79) + '😀')));
  expect(input.props.value).toBe('x'.repeat(79));
  act(() => renderer.update(editor('Article')));
  expect(input.props.value).toBe('Article');
  act(() => {
    input.props.onChangeText('Personal label');
  });
  act(() => renderer.update(editor('New title')));
  expect(input.props.value).toBe('Personal label');
  act(() => renderer.unmount());
});

it('defaults to the title, rejects blank names and retries if the launcher cannot pin', async () => {
  let renderer!: ReactTestRenderer;
  const request = jest.mocked(platform.napplet.tasks!.shortcuts!.request);
  request.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const onClose = jest.fn();
  act(() => {
    renderer = create(
      <ApplicationShortcutEditor
        entry={website}
        inputRef={{ current: {} as TextInput }}
        onClose={onClose}
      />,
    );
  });
  const input = renderer.root.findByType(AppInput);
  const save = renderer.root.findByType(AppButton);
  expect(input.props.value).toBe(website.title);
  act(() => {
    input.props.onChangeText('   ');
  });
  expect(save.props.disabled).toBe(true);
  await act(async () => input.props.onSubmitEditing());
  expect(request).not.toHaveBeenCalled();
  act(() => {
    input.props.onChangeText('  My site  ');
  });
  await act(async () => save.props.onPress());
  expect(request).toHaveBeenCalledWith(website.address, 'My site', null);
  expect(input.props.error).toBe('applications.shortcut_unavailable');
  expect(onClose).not.toHaveBeenCalled();
  await act(async () => input.props.onSubmitEditing());
  expect(onClose).toHaveBeenCalledTimes(1);
  act(() => renderer.unmount());
});
